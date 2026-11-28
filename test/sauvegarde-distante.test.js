import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import FtpSrv from 'ftp-srv';
import { chiffrer, dechiffrer } from '../core/chiffrement.js';
import { sauvegardeDue, prochaineSauvegarde, heureValide } from '../core/planification.js';
import { envoyerFtp, listerFtp, telechargerFtp, purgerFtp, testerFtp, envoyerInternet, listerInternet, telechargerInternet, purgerInternet, etatInternet, cleInternet } from '../electron/sauvegarde-distante.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jana-sd-'));

// envoyerInternet() envoie désormais le fichier en formulaire (multipart), pas en corps brut (voir sauvegarde-distante.js) :
// un petit décodeur, pour que les serveurs factices ci-dessous retrouvent les octets réels du champ « fichier ».
function depuisMultipart(req, brut) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(req.headers['content-type'] || '');
  if (!m) return brut;
  const frontiere = '--' + (m[1] || m[2]);
  const texte = brut.toString('latin1');
  for (const p of texte.split(frontiere).slice(1, -1)) {
    if (/name="fichier"/.test(p)) { const sep = p.indexOf('\r\n\r\n'); return Buffer.from(p.slice(sep + 4, -2), 'latin1'); }
  }
  return brut;
}

test('chiffrement : aller-retour, mauvaise phrase, fichier altéré, phrase trop courte', () => {
  const clair = Buffer.from('base de données Jana '.repeat(5000));
  const c = chiffrer(clair, 'ma phrase secrete');
  assert.ok(c.length < clair.length / 5, 'compressé');
  assert.ok(!c.includes(Buffer.from('Jana')), 'rien de lisible');
  assert.deepEqual(dechiffrer(c, 'ma phrase secrete'), clair);
  assert.throws(() => dechiffrer(c, 'autre phrase'), /incorrecte/);
  const abime = Buffer.from(c); abime[abime.length - 5] ^= 1;
  assert.throws(() => dechiffrer(abime, 'ma phrase secrete'), /altéré/);
  assert.throws(() => chiffrer(clair, 'court'), /8 caractères/);
  assert.throws(() => dechiffrer(Buffer.from('n importe quoi'), 'x'), /pas une sauvegarde/);
  assert.notDeepEqual(chiffrer(clair, 'ma phrase secrete'), c, 'sel et iv aléatoires');
});

test('planification : heure du jour, rattrapage si le PC était éteint, pas de doublon', () => {
  const J = (h, m = 0, jour = 26) => new Date(2026, 10, jour, h, m);
  assert.equal(sauvegardeDue({ heure: '00:01', maintenant: J(0, 0), derniere: null }), false, 'avant l\'heure');
  assert.equal(sauvegardeDue({ heure: '00:01', maintenant: J(0, 1), derniere: J(0, 1, 25) }), true, 'à l\'heure');
  assert.equal(sauvegardeDue({ heure: '00:01', maintenant: J(0, 2), derniere: J(0, 1) }), false, 'déjà faite à 00:01');
  assert.equal(sauvegardeDue({ heure: '00:01', maintenant: J(8, 30), derniere: J(0, 1, 25) }), true, 'PC éteint à minuit : rattrapage au démarrage');
  assert.equal(sauvegardeDue({ heure: '13:30', maintenant: J(9), derniere: J(13, 30, 25) }), false);
  assert.equal(sauvegardeDue({ heure: '13:30', maintenant: J(14), derniere: J(13, 30, 25) }), true);
  assert.equal(prochaineSauvegarde({ heure: '00:01', maintenant: J(9), derniere: J(0, 1) }).getDate(), 27, 'demain');
  assert.equal(heureValide('24:00'), false); assert.equal(heureValide('7:05'), true);
  assert.throws(() => sauvegardeDue({ heure: 'minuit' }), /Heure invalide/);
});

test('FTP : envoi, liste, téléchargement, purge des anciennes copies, test de connexion', async () => {
  const racine = tmp(); const srv = new FtpSrv({ url: 'ftp://127.0.0.1:0', pasv_url: '127.0.0.1', pasv_min: 41100, pasv_max: 41200, anonymous: false });
  srv.on('login', ({ username, password }, ok, ko) => (username === 'jana' && password === 'secret' ? ok({ root: racine }) : ko(new Error('refusé'))));
  await srv.listen();
  const port = srv.server.address().port;
  const cfg = { protocole: 'ftp', hote: '127.0.0.1', port, utilisateur: 'jana', mdp: 'secret', dossier: '/sauvegardes' };
  try {
    assert.equal(await testerFtp(cfg), true);
    await assert.rejects(testerFtp({ ...cfg, mdp: 'faux' }));
    const src = path.join(tmp(), 'x.bin'); fs.writeFileSync(src, chiffrer(Buffer.from('contenu'), 'phrase-secrete'));
    for (const j of ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']) await envoyerFtp(cfg, src, `jana-${j}.jbk`);
    assert.deepEqual((await listerFtp(cfg)).map((x) => x.nom), ['jana-2026-11-23.jbk', 'jana-2026-11-22.jbk', 'jana-2026-11-21.jbk', 'jana-2026-11-20.jbk']);
    assert.equal(await purgerFtp(cfg, 2), 2);
    assert.deepEqual((await listerFtp(cfg)).map((x) => x.nom), ['jana-2026-11-23.jbk', 'jana-2026-11-22.jbk']);
    const dst = path.join(tmp(), 'dl.bin'); await telechargerFtp(cfg, 'jana-2026-11-23.jbk', dst);
    assert.equal(dechiffrer(fs.readFileSync(dst), 'phrase-secrete').toString(), 'contenu');
    assert.ok(!fs.readdirSync(path.join(racine, 'sauvegardes')).some((f) => f.endsWith('.part')), 'aucun fichier partiel');
    await assert.rejects(envoyerFtp(cfg, src, '../evil.jbk'), /invalide/);
  } finally { srv.close(); }
});

test('Internet : espace du client reconnu par sa licence, taille max, copies max, purge', async () => {
  const stock = new Map(); let auth = '';
  const serveur = http.createServer(async (req, res) => {
    auth = req.headers.authorization; const u = new URL(req.url, 'http://x');
    const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer JETON-OK') return json({ erreur: 'Licence inconnue' }, 401);
    if (u.pathname.endsWith('/cle')) return json({ cle: 'CLE-DE-LA-LICENCE-0123456789-abcdefghijk' });
    if (u.pathname.endsWith('/etat')) return json({ quota_mo: 100, utilise_mo: 1, copies_max: 2, taille_max_mo: 1 });
    if (u.pathname.endsWith('/liste')) return json([...stock.keys()].map((nom) => ({ nom, taille: stock.get(nom).length })));
    if (u.pathname.endsWith('/depot')) { const parts = []; for await (const c of req) parts.push(c); stock.set(u.searchParams.get('nom'), depuisMultipart(req, Buffer.concat(parts))); return json({ ok: true }); }
    if (u.pathname.endsWith('/telecharger')) { res.writeHead(200); return res.end(stock.get(u.searchParams.get('nom'))); }
    if (u.pathname.endsWith('/supprimer')) { stock.delete(u.searchParams.get('nom')); return json({ ok: true }); }
    json({ erreur: 'inconnu' }, 404);
  });
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  const cfg = { url: `http://127.0.0.1:${serveur.address().port}/api`, jeton: 'JETON-OK', machine: 'm1' };
  try {
    assert.equal((await etatInternet(cfg)).copies_max, 2);
    const src = path.join(tmp(), 'x.bin'); fs.writeFileSync(src, Buffer.from('donnees'));
    for (const j of ['2026-11-21', '2026-11-22', '2026-11-23']) await envoyerInternet(cfg, src, `jana-${j}.jbk`);
    assert.equal(await purgerInternet(cfg, 30), 1, 'le pack n\'autorise que 2 copies : la plus ancienne part');
    assert.deepEqual((await listerInternet(cfg)).map((x) => x.nom).sort(), ['jana-2026-11-22.jbk', 'jana-2026-11-23.jbk']);
    const dst = path.join(tmp(), 'dl'); await telechargerInternet(cfg, 'jana-2026-11-23.jbk', dst);
    assert.equal(fs.readFileSync(dst).toString(), 'donnees');
    const gros = path.join(tmp(), 'gros.bin'); fs.writeFileSync(gros, Buffer.alloc(2 * 1048576));
    await assert.rejects(envoyerInternet(cfg, gros, 'jana-2026-11-24.jbk'), /dépasse l'espace de votre offre/);
    await assert.rejects(etatInternet({ ...cfg, jeton: 'FAUX' }), /Licence inconnue/);
    assert.equal(auth, 'Bearer FAUX');
  } finally { serveur.close(); }
});

test('Internet : chiffrement automatique par la clé de la licence, sans phrase, et une seule copie en ligne', async () => {
  const { chiffrer, dechiffrer } = await import('../core/chiffrement.js');
  const stock = new Map();
  const serveur = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer OK') return json({ erreur: 'Licence inconnue' }, 401);
    if (u.pathname.endsWith('/cle')) return json({ cle: 'cle-secrete-de-la-licence-0123456789ABCDEFG' });
    if (u.pathname.endsWith('/etat')) return json({ quota_mo: 100, utilise_mo: 0, copies_max: 1, taille_max_mo: 50 });
    if (u.pathname.endsWith('/liste')) return json([...stock.keys()].map((nom) => ({ nom, taille: stock.get(nom).length, quand: '2026-11-26T00:01:00' })));
    if (u.pathname.endsWith('/depot')) { const parts = []; for await (const c of req) parts.push(c); stock.clear(); stock.set(u.searchParams.get('nom'), depuisMultipart(req, Buffer.concat(parts))); return json({ ok: true }); }   // une seule copie : remplacée
    if (u.pathname.endsWith('/telecharger')) { res.writeHead(200); return res.end(stock.get(u.searchParams.get('nom'))); }
    json({ erreur: 'inconnu' }, 404);
  });
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  const cfg = { url: `http://127.0.0.1:${serveur.address().port}/api`, jeton: 'OK', machine: 'm1' };
  try {
    const cle = await cleInternet(cfg);
    assert.equal(cle.length, 43);
    await assert.rejects(cleInternet({ ...cfg, jeton: 'FAUX' }), /Licence inconnue/);
    const base1 = Buffer.from('base de données, première nuit'); const base2 = Buffer.from('base de données, deuxième nuit');
    for (const [jour, base] of [['1', base1], ['2', base2]]) {
      const f = path.join(tmp(), `enc${jour}`); fs.writeFileSync(f, chiffrer(base, cle));
      await envoyerInternet(cfg, f, 'jana-sauvegarde.jbk'); await purgerInternet(cfg, 1);
    }
    const l = await listerInternet(cfg);
    assert.equal(l.length, 1, 'une seule copie en ligne');
    const dl = path.join(tmp(), 'dl'); await telechargerInternet(cfg, l[0].nom, dl);
    assert.equal(dechiffrer(fs.readFileSync(dl), await cleInternet(cfg)).toString(), base2.toString(), 'restauration après une panne : la clé revient avec le compte');
    assert.throws(() => dechiffrer(fs.readFileSync(dl), 'une-autre-cle-0123456789'), /./, 'sans la bonne clé la copie est illisible');
  } finally { serveur.close(); }
});
