import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { demarrerServeur } from '../server/serveur.js';

async function demarrer(opts = {}) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-'));
  fs.writeFileSync(path.join(racine, 'index.html'), '<html>ok</html>');
  fs.writeFileSync(path.join(os.tmpdir(), 'secret-gc.txt'), 'secret');
  const api = creerApi(ouvrirBase(':memory:'));
  const s = await demarrerServeur({ api, port: 0, host: '127.0.0.1', racine, ...opts });
  const appel = async (m, a = {}, jeton = '', entetes = {}) => {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}`, ...entetes }, body: JSON.stringify(a) });
    return { code: r.status, ...(await r.json()) };
  };
  return { s, appel, api };
}

test('API par HTTP : connexion, appel authentifié, refus sans session', async () => {
  const { s, appel } = await demarrer();
  try {
    assert.equal((await appel('articles_liste')).code, 401);
    const l = await appel('login', { login: 'admin', mdp: 'admin' });
    assert.equal(l.ok.role, 'admin');
    const r = await appel('depots_liste', {}, l.token);
    assert.equal(r.ok.length, 1);
    assert.equal((await appel('methode_inconnue', {}, l.token)).code, 404);
    await appel('logout', {}, l.token);
    assert.equal((await appel('depots_liste', {}, l.token)).code, 401);
  } finally { await s.fermer(); }
});

test('postes connectés : liste réservée à l\'administrateur, déconnexion d\'un poste', async () => {
  const { s, appel, api } = await demarrer();
  try {
    const admin = await appel('login', { login: 'admin', mdp: 'admin' }, '', { 'X-Poste': 'CAISSE-1' });
    api.users_enregistrer({ login: 'cai', mdp: 'abcd', role: 'caissier' }, { id: 1, role: 'admin' });
    const cai = await appel('login', { login: 'cai', mdp: 'abcd' }, '', { 'X-Poste': 'CAISSE-2' });
    const liste = (await appel('postes_connectes', {}, admin.token)).ok;
    assert.equal(liste.length, 2);
    assert.deepEqual(liste.map((p) => p.poste).sort(), ['CAISSE-1', 'CAISSE-2']);
    assert.equal(liste.find((p) => p.moi).login, 'admin');
    assert.equal((await appel('postes_connectes', {}, cai.token)).code, 400);
    await appel('deconnecter_poste', { id: liste.find((p) => p.login === 'cai').id }, admin.token);
    assert.equal((await appel('depots_liste', {}, cai.token)).code, 401);
    assert.equal((await appel('depots_liste', {}, admin.token)).code, 200);
  } finally { await s.fermer(); }
});

test('limite d\'essais de connexion et expiration des sessions', async () => {
  const { s, appel } = await demarrer({ essaisMax: 3, dureeSession: 50 });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await appel('login', { login: 'admin', mdp: 'faux' })).code, 400);
    assert.equal((await appel('login', { login: 'admin', mdp: 'admin' })).code, 429, 'même avec le bon mot de passe : le poste est bloqué');
  } finally { await s.fermer(); }
  const b = await demarrer({ dureeSession: 50 });
  try {
    const l = await b.appel('login', { login: 'admin', mdp: 'admin' });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal((await b.appel('depots_liste', {}, l.token)).code, 401, 'session expirée');
  } finally { await b.s.fermer(); }
});

test('fichiers statiques : interface servie, pas de sortie du dossier', async () => {
  const { s } = await demarrer();
  try {
    const ok = await (await fetch(`http://127.0.0.1:${s.port}/`)).text();
    assert.match(ok, /ok/);
    const hors = await (await fetch(`http://127.0.0.1:${s.port}/..%2Fsecret-gc.txt`)).text();
    assert.equal(hors.includes('secret'), false);
    const r = await fetch(`http://127.0.0.1:${s.port}/`);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  } finally { await s.fermer(); }
});
