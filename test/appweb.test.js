import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { demarrerServeur } from '../server/serveur.js';

async function demarrer() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-m-'));
  fs.writeFileSync(path.join(racine, 'index.html'), '<html>ok</html>'); fs.writeFileSync(path.join(racine, 'm.html'), '<html>appweb</html>');
  const api = creerApi(ouvrirBase(':memory:'));
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  const s = await demarrerServeur({ api, port: 0, host: '127.0.0.1', racine });
  const base = `http://127.0.0.1:${s.port}`;
  const m = async (methode, args = {}, jeton = '') => { const r = await fetch(`${base}/m-api/${methode}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}` }, body: JSON.stringify(args) }); return { code: r.status, ...(await r.json().catch(() => ({}))) }; };
  const activer = () => api.modules_ecrire({ modules: [...api.modules_lire({}, admin).actifs, 'appweb'] }, admin);
  return { s, api, admin, base, m, activer };
}

test('application web : désactivée par défaut (404), activée par le module « appweb »', async () => {
  const { s, api, admin, base, m, activer } = await demarrer();
  try {
    assert.equal(api.modules_lire({}, admin).actifs.includes('appweb'), false, 'jamais actif d\'office');
    assert.equal((await fetch(`${base}/m`)).status, 404);
    assert.equal((await m('login', { login: 'admin', mdp: 'admin' })).code, 404);
    activer();
    const p = await fetch(`${base}/m`); assert.equal(p.status, 200); assert.match(await p.text(), /appweb/);
    assert.equal((await m('login', { login: 'admin', mdp: 'admin' })).code, 200);
    api.modules_ecrire({ modules: ['caisse'] }, admin);
    assert.equal((await fetch(`${base}/m`)).status, 404, 'désactivé de nouveau');
    api.modules_ecrire({ modules: '*' }, admin);
    assert.equal((await fetch(`${base}/m`)).status, 404, '« tout » n\'inclut pas l\'application web');
  } finally { await s.fermer(); }
});

test('application web : connexion sans place de poste, liste blanche, droits du profil, lecteur de prix', async () => {
  const { s, api, admin, m, activer } = await demarrer();
  try {
    activer();
    api.users_enregistrer({ login: 'gestion', mdp: 'abcd12', nom: 'Gérant', role: 'ventes' }, admin);
    api.users_enregistrer({ login: 'magasin', mdp: 'abcd12', nom: 'Magasinier', role: 'stock' }, admin);
    assert.equal((await m('articles_liste')).code, 401, 'refus sans session');
    assert.equal((await m('login', { login: 'gestion', mdp: 'mauvais' })).code, 400);
    const g = await m('login', { login: 'gestion', mdp: 'abcd12' }); assert.ok(g.token);
    assert.equal(s.sessionsWeb(), 1); assert.equal(s.sessions(), 0, 'aucune place de poste consommée');
    assert.equal((await m('users_enregistrer', { login: 'x', mdp: 'abcd12', nom: 'x', role: 'admin' }, g.token)).code, 404);
    assert.equal((await m('_prix_public', {}, g.token)).code, 404);
    assert.equal((await m('modules_ecrire', { modules: '*' }, g.token)).code, 404);
    assert.equal((await m('mon_acces', {}, g.token)).ok.role, 'ventes');
    const mg = await m('login', { login: 'magasin', mdp: 'abcd12' });
    const t = await m('analyse_tableau', {}, mg.token); assert.equal(t.code, 400); assert.match(t.erreur, /refusé/);
    assert.equal((await m('rapport_stock_ruptures', {}, mg.token)).code, 200);
    const pr = await m('prix', { code: 'inconnu-123' }, mg.token); assert.equal(pr.code, 200); assert.ok(pr.ok.erreur);
    assert.equal((await m('prix', { code: 'x' })).code, 401, 'le lecteur de prix demande une connexion');
    await m('logout', {}, g.token);
    assert.equal((await m('mon_acces', {}, g.token)).code, 401);
  } finally { await s.fermer(); }
});

test('application web : inventaire par scan et limite d\'essais de connexion', async () => {
  const { s, m, activer } = await demarrer();
  try {
    activer();
    const a = await m('login', { login: 'admin', mdp: 'admin' });
    const inv = await m('inventaire_ouvrir', {}, a.token); assert.equal(inv.code, 200);
    assert.equal((await m('inventaire_compter', { id: inv.ok.id, code: 'zzz', qte: 1 }, a.token)).code, 400, 'code inconnu refusé');
    assert.equal((await m('inventaires_liste', {}, a.token)).ok.length, 1);
    let dernier = 0; for (let i = 0; i < 10; i++) dernier = (await m('login', { login: 'admin', mdp: 'faux' })).code;
    assert.equal(dernier, 429, 'trop d\'essais');
  } finally { await s.fermer(); }
});
