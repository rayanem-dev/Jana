import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { demarrerServeur } from '../server/serveur.js';
import { genererCertificat } from '../server/certificat.js';
import { requeteEpinglee } from '../server/epingle.js';

const nouveau = () => { const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' }); return { db, api, admin }; };
const vieillir = (db, id, heures) => db.prepare('UPDATE postes SET derniere = ? WHERE id = ?').run(new Date(Date.now() - heures * 3600e3).toISOString(), id);

test('places : le principal compte, les postes gardent leur place, un absent est remplacé', () => {
  const { db, api, admin } = nouveau();
  api._lic.places = 3;
  api._poste_principal({ nom: 'CAISSE-PRINCIPALE' });
  api._poste_connexion({ id: 'a', nom: 'CAISSE-2', ip: '10.0.0.2' });
  api._poste_connexion({ id: 'b', nom: 'BUREAU', ip: '10.0.0.3' });
  assert.equal(api.postes_liste({}, admin).utilises, 3);
  assert.throws(() => api._poste_connexion({ id: 'c', nom: 'STOCK' }), /places sont prises \(3\/3\)/);
  assert.equal(api.postes_journal({}, admin)[0].type, 'refus', 'le refus est journalisé');
  vieillir(db, 'a', 1);   // absent depuis 1 h seulement : pas remplaçable (seuil 2 h)
  assert.throws(() => api._poste_connexion({ id: 'c', nom: 'STOCK' }), /places sont prises/);
  vieillir(db, 'a', 3);
  api._poste_connexion({ id: 'c', nom: 'STOCK' });
  const l = api.postes_liste({}, admin);
  assert.equal(l.postes.find((p) => p.id === 'a').statut, 'remplace');
  assert.equal(l.postes.find((p) => p.id === 'c').statut, 'actif');
  assert.match(api.postes_journal({}, admin)[0].detail, /Remplace CAISSE-2/);
  assert.throws(() => api._poste_verifier('a'), /remplacé par STOCK/, 'le poste remplacé voit un message clair');
});

test('places : même nom d\'ordinateur = même place ; réservation ; libération immédiate ; délai réglable', () => {
  const { db, api, admin } = nouveau();
  api._lic.places = 2;
  api._poste_principal({ nom: 'PRINCIPAL' });
  api._poste_connexion({ id: 'a', nom: 'CAISSE-2' });
  api._poste_connexion({ id: 'a2', nom: 'CAISSE-2' });                       // réinstallation : nouvel identifiant, même nom
  assert.equal(api.postes_liste({}, admin).postes.filter((p) => p.nom === 'CAISSE-2').length, 1);
  assert.equal(api.postes_liste({}, admin).utilises, 2);
  api.poste_reserver({ id: 'a2', reserve: true }, admin);
  vieillir(db, 'a2', 100);
  assert.throws(() => api._poste_connexion({ id: 'z', nom: 'AUTRE' }), /prises/, 'une place réservée n\'est jamais remplacée');
  api.poste_reserver({ id: 'a2', reserve: false }, admin);
  assert.throws(() => api.postes_reglages({ delai_h: 200 }, admin), /entre 1 et 72/);
  api.postes_reglages({ delai_h: 72 }, admin);
  api._poste_connexion({ id: 'z', nom: 'AUTRE' });   // absent depuis 100 h > 72 h : remplaçable
  assert.equal(api.postes_liste({}, admin).postes.find((p) => p.id === 'a2').statut, 'remplace');
});

test('places : libération par l\'administrateur, principal protégé, approbation manuelle', () => {
  const { api, admin } = nouveau();
  api._lic.places = 3;
  api._poste_principal({ nom: 'PRINCIPAL' });
  api._poste_connexion({ id: 'a', nom: 'P-A' });
  assert.throws(() => api.poste_liberer({ id: 'principal' }, admin), /principal/);
  api.poste_liberer({ id: 'a' }, admin);
  assert.equal(api.postes_liste({}, admin).utilises, 1);
  api.postes_reglages({ auto: false }, admin);
  assert.throws(() => api._poste_connexion({ id: 'n', nom: 'NOUVEAU' }), /approbation/);
  assert.equal(api.postes_liste({}, admin).postes.find((p) => p.id === 'n').statut, 'attente');
  api.poste_approuver({ id: 'n' }, admin);
  assert.equal(api._poste_connexion({ id: 'n', nom: 'NOUVEAU' }).statut, 'actif');
});

test('certificat auto-signé valide et épinglage : connexion chiffrée, empreinte vérifiée avant tout envoi', async () => {
  const c = genererCertificat({ nom: 'Jana test', ips: ['127.0.0.1'] });
  const x = new X509Certificate(c.cert);
  assert.ok(x.verify(x.publicKey), 'auto-signature valide');
  assert.ok(x.checkIP('127.0.0.1'));
  const { api } = nouveau();
  const s = await demarrerServeur({ api, port: 0, host: '127.0.0.1', tls: { cle: c.cle, cert: c.cert }, version: '0.4.0', identite: () => ({ nom: 'Supérette' }) });
  const url = `https://127.0.0.1:${s.port}`;
  try {
    const premier = await requeteEpinglee({ url: `${url}/api/identite`, methode: 'GET' });
    assert.equal(premier.empreinte, c.empreinte);
    assert.equal(JSON.parse(premier.corps).nom, 'Supérette');
    const ok = await requeteEpinglee({ url: `${url}/api/login`, entetes: { 'Content-Type': 'application/json' }, corps: JSON.stringify({ login: 'admin', mdp: 'admin' }), empreinte: c.empreinte });
    assert.equal(JSON.parse(ok.corps).ok.role, 'admin');
    await assert.rejects(requeteEpinglee({ url: `${url}/api/login`, corps: '{}', empreinte: 'AA:BB' }), (e) => e.code === 'EMPREINTE');
  } finally { await s.fermer(); }
});

test('serveur : identité du poste, remplacement visible, version différente refusée, méthodes internes fermées', async () => {
  const { api } = nouveau();
  api._lic.places = 2;
  api._poste_principal({ nom: 'PRINCIPAL' });
  const s = await demarrerServeur({ api, port: 0, host: '127.0.0.1', version: '0.4.0' });
  const appel = async (m, a = {}, jeton = '', h = {}) => { const r = await fetch(`http://127.0.0.1:${s.port}/api/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}`, ...h }, body: JSON.stringify(a) }); return { statut: r.status, ...(await r.json()) }; };
  try {
    const A = await appel('login', { login: 'admin', mdp: 'admin' }, '', { 'X-Poste-Id': 'a', 'X-Poste': 'CAISSE-2', 'X-Version': '0.4.0' });
    assert.ok(A.token);
    const B = await appel('login', { login: 'admin', mdp: 'admin' }, '', { 'X-Poste-Id': 'b', 'X-Poste': 'CAISSE-3', 'X-Version': '0.4.0' });
    assert.match(B.erreur, /places sont prises/);
    assert.equal(B.token, undefined, 'pas de session sans place');
    const v = await appel('articles_liste', {}, A.token, { 'X-Version': '0.3.0' });
    assert.equal(v.statut, 426); assert.equal(v.code, 'VERSION'); assert.match(v.erreur, /Version différente/);
    assert.equal((await appel('_poste_principal', {}, A.token)).statut, 404);
    api.poste_liberer({ id: 'a' }, { role: 'admin', login: 'admin' });
    const r = await appel('articles_liste', {}, A.token);
    assert.equal(r.statut, 401); assert.match(r.erreur, /remplacé/);
  } finally { await s.fermer(); }
});
