import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { amorcerDemo } from '../core/demo.js';

test('données de démonstration : base cohérente, connexion demo/demo, tableau de bord alimenté', () => {
  const db = ouvrirBase(':memory:'); const api = creerApi(db);
  const r = amorcerDemo(api, db);
  assert.ok(r.articles >= 30 && r.factures >= 10);
  const u = api.login({ login: 'demo', mdp: 'demo' });
  const t = api.tableau_de_bord({}, u);
  assert.ok(t.valeur_stock > 0 && t.creances > 0);
  assert.equal(api.articles_liste({}, u).length, r.articles + 1, 'les articles de démonstration + l\'article « DIVERS » du logiciel');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});
