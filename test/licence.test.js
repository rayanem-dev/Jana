import test from 'node:test';
import assert from 'node:assert/strict';
import { genererCles, signerLicence, verifierLicence, etatLicence, empreinteMachine } from '../core/licence.js';

const J = 86400e3;
const cles = genererCles();
const autres = genererCles();
const M = empreinteMachine('GUID-1', 'PC-PRINCIPAL');
const jeton = (o = {}) => signerLicence({ id: 'L1', client: 'Supérette Nour', places: 5, expire: '2027-12-31', machine: M, ...o }, cles.secrete);
const t0 = new Date('2026-12-01T10:00:00').getTime();
const base = { cle: cles.publique, machine: M, maintenant: t0, derniereVerif: t0, premierUsage: t0 - 5 * J };

test('signature : une licence fabriquée ou modifiée est refusée', () => {
  const j = jeton();
  assert.equal(verifierLicence(j, cles.publique).places, 5);
  assert.throws(() => verifierLicence(j, autres.publique), /invalide/);
  const [corps, sig] = j.split('.');
  const triche = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corps, 'base64url')), places: 99 })).toString('base64url');
  assert.throws(() => verifierLicence(`${triche}.${sig}`, cles.publique), /invalide/, '5 places changées en 99');
  assert.throws(() => verifierLicence('nimportequoi', cles.publique), /illisible/);
});

test('état : active, tolérance, vérification requise, expirée, autre PC, révoquée', () => {
  assert.equal(etatLicence({ ...base, jeton: jeton() }).etat, 'active');
  assert.equal(etatLicence({ ...base, jeton: jeton() }).places, 5);
  const e3 = etatLicence({ ...base, jeton: jeton(), derniereVerif: t0 - 3 * J });
  assert.equal(e3.etat, 'tolerance'); assert.equal(e3.bloquee, false); assert.equal(e3.jours_restants, 4);
  const e8 = etatLicence({ ...base, jeton: jeton(), derniereVerif: t0 - 8 * J });
  assert.equal(e8.etat, 'verification_requise'); assert.equal(e8.bloquee, true);
  assert.equal(etatLicence({ ...base, jeton: jeton({ tolerance_j: 14 }), derniereVerif: t0 - 8 * J }).etat, 'tolerance', 'tolérance réglable côté service');
  assert.equal(etatLicence({ ...base, jeton: jeton({ expire: '2026-11-30' }) }).etat, 'expiree');
  assert.equal(etatLicence({ ...base, jeton: jeton(), machine: empreinteMachine('GUID-2', 'AUTRE') }).etat, 'autre_machine');
  assert.equal(etatLicence({ ...base, jeton: jeton(), revoquee: true }).etat, 'revoquee');
  assert.equal(etatLicence({ ...base, jeton: jeton().slice(0, -4) + 'AAAA' }).etat, 'invalide');
});

test('sans licence : verrouillée immédiatement (pas d\'évaluation) ; sans clé publique : non protégée', () => {
  const v = etatLicence({ ...base, jeton: '' });
  assert.equal(v.etat, 'verrouillee'); assert.equal(v.bloquee, true); assert.equal(v.verrouillee, true);
  assert.equal(etatLicence({ ...base, cle: null, jeton: '' }).etat, 'non_protegee');
  const demo = etatLicence({ ...base, jeton: jeton({ demo: true, duree_demo_min: 20 }) });
  assert.equal(demo.etat, 'demo'); assert.equal(demo.bloquee, false); assert.equal(demo.verrouillee, undefined, 'la démo n\'est pas verrouillée');
});

test('horloge reculée : bloqué jusqu\'à la prochaine vérification en ligne', () => {
  const e = etatLicence({ ...base, jeton: jeton(), horlogeMax: t0 + 10 * J });
  assert.equal(e.etat, 'horloge'); assert.equal(e.bloquee, true);
  assert.equal(etatLicence({ ...base, jeton: jeton(), horlogeMax: t0 + 3600e3 }).etat, 'active', 'une heure de décalage (changement d\'heure) est toléré');
});

// ---------- Gestionnaire (activation, vérification quotidienne, révocation, hors ligne) ----------
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { creerGestionnaire } from '../electron/licence.js';

test('gestionnaire : verrouillée sans licence, activation, vérification, tolérance, révocation, horloge', async () => {
  const db = ouvrirBase(':memory:'); const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'jana-lic-'));
  let t = new Date('2026-12-01T09:00:00').getTime();
  let enLigne = true; const appels = [];
  const service = {
    activer: (b) => (b.code === 'ABC-123' ? { jeton: signerLicence({ id: 'L1', client: 'Nour', places: 3, expire: '2027-12-31', machine: b.machine }, cles.secrete) } : { erreur: 'Code inconnu' }),
    verifier: (b) => { appels.push(b); return service.revoque ? { revoquee: true } : { jeton: signerLicence({ id: 'L1', client: 'Nour', places: 4, expire: '2027-12-31', machine: b.machine }, cles.secrete) }; },
  };
  const fetchImpl = async (url, o) => { if (!enLigne) throw new Error('hors ligne'); const r = service[url.split('/').pop()](JSON.parse(o.body)); return { ok: !r.erreur, status: r.erreur ? 400 : 200, json: async () => r }; };
  const g = creerGestionnaire({ dossier, api, cle: cles.publique, machine: M, nomPc: 'PC', version: '0.4.0', fetchImpl, maintenant: () => t, url: 'https://x/api' });
  const art = () => api.articles_enregistrer({ code: `A${t}`, designation_fr: 'X', prix_vente: 10 }, admin);

  assert.equal(g.evaluer().etat, 'verrouillee'); assert.equal(api._lic.verrouillee, true);
  assert.throws(() => art(), /Aucune licence activée/, 'écriture bloquée dès le départ, sans délai d\'évaluation');
  assert.throws(() => api.articles_liste({}, admin), /Aucune licence activée/, 'verrouillée : même la lecture est bloquée (pas seulement les écritures)');
  await assert.rejects(g.activer('FAUX'), /Code inconnu/);
  assert.equal((await g.activer('ABC-123')).etat, 'active');
  assert.equal(api._lic.places, 3); art();
  t += 2 * J; await g.tictac();                              // plus d'un jour : renouvellement automatique
  assert.equal(appels.length, 1); assert.equal(api._lic.places, 4, 'le jeton renouvelé apporte les nouvelles places');
  assert.equal(appels[0].machine, M); assert.deepEqual(Object.keys(appels[0]).sort(), ['id', 'machine', 'postes', 'version'], 'aucune donnée commerciale envoyée');
  enLigne = false;
  t += 5 * J; await g.tictac(); assert.equal(g.etat().etat, 'tolerance');
  t += 4 * J; await g.tictac(); assert.equal(g.etat().etat, 'verification_requise'); assert.throws(() => art(), /vérification en ligne/);
  enLigne = true; await g.tictac(); assert.equal(g.etat().etat, 'active'); art();
  const avant = t; t = avant - 10 * J; assert.equal(g.evaluer().etat, 'horloge', 'horloge reculée'); assert.throws(() => art(), /horloge/);
  t = avant;
  service.revoque = true; t += 2 * J; await g.tictac(); assert.equal(g.etat().etat, 'revoquee'); assert.throws(() => art(), /désactivée/);
  fs.rmSync(g.fichier);                                       // supprimer licence.json reverrouille (pas de retour à un essai)
  const r = g.evaluer(); assert.equal(r.etat, 'verrouillee'); assert.equal(r.verrouillee, true);
});

// ---------- Intégrité des fichiers ----------
import { calculerEmpreintes, verifierIntegrite } from '../core/integrite.js';
test('intégrité : une modification, un ajout ou une suppression de fichier est détecté', () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'jana-int-'));
  for (const d of ['core', 'electron', 'dist']) fs.mkdirSync(path.join(r, d));
  fs.writeFileSync(path.join(r, 'core', 'a.js'), 'export const a = 1;');
  fs.writeFileSync(path.join(r, 'electron', 'main.js'), 'console.log(1)');
  fs.writeFileSync(path.join(r, 'dist', 'index.html'), '<html/>');
  const ref = calculerEmpreintes(r);
  fs.writeFileSync(path.join(r, 'electron', 'integrite.json'), JSON.stringify(ref));   // exclu du calcul
  assert.deepEqual(verifierIntegrite(r, ref), []);
  fs.writeFileSync(path.join(r, 'core', 'a.js'), 'export const a = 2; // licence contournée');
  assert.deepEqual(verifierIntegrite(r, ref), ['modifié : core/a.js']);
  fs.writeFileSync(path.join(r, 'core', 'b.js'), 'x'); fs.rmSync(path.join(r, 'dist', 'index.html'));
  assert.deepEqual(verifierIntegrite(r, ref).sort(), ['ajouté : core/b.js', 'manquant : dist/index.html', 'modifié : core/a.js']);
});
