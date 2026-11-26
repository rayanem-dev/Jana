import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { comparer, plusRecente } from '../core/version.js';
import { genererCles, signerMiseAJour, verifierSignatureMiseAJour } from '../core/licence.js';
import { creerMaj, heureProchaine } from '../electron/maj.js';

test('versions : comparaison numérique, pas alphabétique', () => {
  assert.equal(comparer('0.10.0', '0.9.5'), 1); assert.equal(comparer('1.0.0', '1.0.0'), 0); assert.equal(comparer('v0.4.0', '0.4.1'), -1);
  assert.equal(plusRecente('0.5.0', '0.4.9'), true); assert.equal(plusRecente('0.4.0', '0.4.0'), false); assert.equal(plusRecente('0.4.0-pilote', '0.3.9'), true);
});

test('signature des mises à jour : une version ou un fichier modifié est refusé', () => {
  const c = genererCles(); const sha = 'a'.repeat(64);
  const sig = signerMiseAJour({ version: '0.5.0', sha256: sha }, c.secrete);
  assert.equal(verifierSignatureMiseAJour({ version: '0.5.0', sha256: sha, signature: sig }, c.publique), true);
  assert.equal(verifierSignatureMiseAJour({ version: '0.5.1', sha256: sha, signature: sig }, c.publique), false, 'autre version');
  assert.equal(verifierSignatureMiseAJour({ version: '0.5.0', sha256: 'b'.repeat(64), signature: sig }, c.publique), false, 'autre fichier');
  assert.equal(verifierSignatureMiseAJour({ version: '0.5.0', sha256: sha, signature: sig }, genererCles().publique), false, 'autre clé');
});

test('heure planifiée : la prochaine occurrence, jamais dans le passé', () => {
  const t = new Date(2026, 10, 26, 10, 0).getTime();
  const a = new Date(heureProchaine('00:00', t)); assert.deepEqual([a.getDate(), a.getHours(), a.getMinutes()], [27, 0, 0]);
  const b = new Date(heureProchaine('23:30', t)); assert.deepEqual([b.getDate(), b.getHours()], [26, 23]);
  assert.throws(() => heureProchaine('25:00'), /invalide/);
});

test('service de mises à jour : détection, téléchargement vérifié, planification à minuit', async () => {
  const cles = genererCles();
  const installateur = Buffer.from('FAUX INSTALLATEUR JANA 0.5.0 '.repeat(2000));
  const sha = createHash('sha256').update(installateur).digest('hex');
  let corrompu = false; let signature = signerMiseAJour({ version: '0.5.0', sha256: sha }, cles.secrete); let auth = '';
  const srv = http.createServer((req, res) => {
    auth = req.headers.authorization || '';
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/maj')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const v = u.searchParams.get('version');
      return res.end(JSON.stringify(v === '0.5.0' ? {} : { version: '0.5.0', notes: 'Vérificateur de prix, état Z complet', url: `http://127.0.0.1:${srv.address().port}/f.exe`, sha256: sha, taille: installateur.length, signature }));
    }
    res.writeHead(200); res.end(corrompu ? Buffer.concat([installateur.subarray(0, 100), Buffer.from('X'), installateur.subarray(101)]) : installateur);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/api`;
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'jana-maj-'));
  let t = new Date(2026, 10, 26, 18, 0).getTime();
  const m = creerMaj({ dossier, version: '0.4.0', cle: cles.publique, url, jeton: () => 'JETON', maintenant: () => t });
  try {
    assert.equal(m.etat().disponible, false);
    const e = await m.verifier();
    assert.deepEqual([e.disponible, e.version, e.prete], [true, '0.5.0', false]); assert.match(e.notes, /Vérificateur/);
    assert.equal(auth, 'Bearer JETON', 'le client est reconnu par sa licence');
    // fichier corrompu en route : refusé, rien n'est publié aux postes
    corrompu = true;
    await assert.rejects(m.telecharger(), /corrompu/);
    assert.equal(fs.existsSync(path.join(dossier, 'meta.json')), false);
    assert.equal(m.etat().prete, false);
    // signature falsifiée : refusée même si l'empreinte correspond
    corrompu = false; const bonne = signature; signature = signerMiseAJour({ version: '0.5.0', sha256: sha }, genererCles().secrete);
    await m.verifier(); fs.writeFileSync(path.join(dossier, 'maj.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dossier, 'maj.json'), 'utf8')), version: null }));
    await m.verifier();
    await assert.rejects(m.telecharger(), /Signature/);
    // bon téléchargement
    signature = bonne; fs.rmSync(path.join(dossier, 'maj.json')); await m.verifier();
    const p = await m.telecharger();
    assert.equal(p.prete, true);
    const meta = JSON.parse(fs.readFileSync(path.join(dossier, 'meta.json'), 'utf8'));
    assert.deepEqual([meta.version, meta.fichier, meta.sha256], ['0.5.0', 'Jana-Setup-0.5.0.exe', sha], 'prêt à être distribué aux postes');
    // planification cette nuit
    m.planifier(heureProchaine('00:00', t));
    assert.equal(m.due(), false, 'pas encore minuit');
    t = new Date(2026, 10, 27, 0, 0, 5).getTime();
    assert.equal(m.due(), true, 'minuit passé : l\'installation est due');
    m.planifier(null); assert.equal(m.due(), false);
    // déjà à jour
    const m2 = creerMaj({ dossier: fs.mkdtempSync(path.join(os.tmpdir(), 'jana-maj-')), version: '0.5.0', url });
    assert.equal((await m2.verifier()).disponible, false);
    assert.throws(() => m2.planifier(heureProchaine('00:00')), /Aucune mise à jour/);
  } finally { srv.close(); }
});
