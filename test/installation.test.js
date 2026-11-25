import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { demarrerServeur } from '../server/serveur.js';
import { repondreDecouverte, chercherServeurs } from '../server/decouverte.js';

test('premier démarrage : aucun compte par défaut, l\'assistant crée l\'administrateur', () => {
  const db = ouvrirBase(':memory:', { premierDemarrage: true });
  const api = creerApi(db);
  assert.equal(api.installation_etat().configure, false);
  assert.throws(() => api.login({ login: 'admin', mdp: 'admin' }), /incorrect/);
  assert.throws(() => api.installation_creer({ magasin: '', login: 'karim', mdp: 'secret1' }), /magasin/);
  assert.throws(() => api.installation_creer({ magasin: 'Sup', login: 'ka', mdp: 'secret1' }), /Identifiant/);
  assert.throws(() => api.installation_creer({ magasin: 'Sup', login: 'karim', mdp: '123' }), /Mot de passe/);
  assert.throws(() => api.installation_creer({ magasin: 'Sup', login: 'karim123', mdp: 'karim123' }), /différer/);
  const u = api.installation_creer({ magasin: 'Supérette Nour', nom: 'Karim', login: 'karim', mdp: 'secret1' });
  assert.equal(u.role, 'admin');
  assert.deepEqual(api.installation_etat(), { configure: true, magasin: 'Supérette Nour' });
  assert.equal(api.login({ login: 'karim', mdp: 'secret1' }).role, 'admin');
  assert.throws(() => api.installation_creer({ magasin: 'X', login: 'pirate', mdp: 'secret1' }), /déjà configuré/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
});

test('base existante ou tests : le comportement historique est conservé', () => {
  const api = creerApi(ouvrirBase(':memory:'));
  assert.equal(api.installation_etat().configure, true);
  assert.equal(api.login({ login: 'admin', mdp: 'admin' }).role, 'admin');
});

test('identité publique du serveur et installation impossible depuis le réseau', async () => {
  const api = creerApi(ouvrirBase(':memory:', { premierDemarrage: true }));
  const s = await demarrerServeur({ api, port: 0, host: '127.0.0.1', identite: () => ({ nom: 'Supérette Nour', version: '0.4.0' }) });
  try {
    const id = await (await fetch(`http://127.0.0.1:${s.port}/api/identite`)).json();
    assert.deepEqual(id, { app: 'jana', nom: 'Supérette Nour', version: '0.4.0' });
    const r = await fetch(`http://127.0.0.1:${s.port}/api/installation_creer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ magasin: 'X', login: 'pirate', mdp: 'secret1' }) });
    assert.equal(r.status, 401, 'sans session, impossible de prendre le contrôle');
    assert.equal(api.installation_etat().configure, false);
  } finally { await s.fermer(); }
});

test('découverte : un poste trouve le serveur sans saisir d\'adresse', async () => {
  const rep = await repondreDecouverte({ infos: () => ({ nom: 'Supérette Nour', port: 5174, version: '0.4.0', empreinte: 'AA:BB' }), portUdp: 0, host: '127.0.0.1' });
  try {
    const l = await chercherServeurs({ portUdp: rep.port, delai: 400, adresses: ['127.0.0.1'] });
    assert.deepEqual(l, [{ nom: 'Supérette Nour', version: '0.4.0', empreinte: 'AA:BB', url: 'https://127.0.0.1:5174' }]);
  } finally { await rep.fermer(); }
  assert.deepEqual(await chercherServeurs({ portUdp: 9, delai: 200, adresses: ['127.0.0.1'] }), []);
});
