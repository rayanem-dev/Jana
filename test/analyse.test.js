import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const fam = api.familles_enregistrer({ nom_fr: 'Épicerie', nom_ar: 'بقالة' }, admin);
  const art = (code, pa, pv) => api.articles_enregistrer({ code, designation_fr: `Produit ${code}`, tva_id: tva, famille_id: fam.id, prix_achat: pa, prix_vente: pv, seuil_alerte: 5 }, admin);
  const f = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste' }, admin);
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'Sara', role: 'caissier' }, admin);
  api.users_enregistrer({ login: 'cai2', mdp: 'abcd12', nom: 'Omar', role: 'caissier' }, admin);
  const a = art('A1', 50, 100); const b = art('B1', 20, 40);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f.id, lignes: [{ article_id: a.id, qte: 20, prix_ht: 50, tva_taux: 19 }, { article_id: b.id, qte: 10, prix_ht: 20, tva_taux: 19 }] }, admin).id }, admin);
  return { db, api, admin, a, b, cai: api.login({ login: 'cai', mdp: 'abcd12' }), cai2: api.login({ login: 'cai2', mdp: 'abcd12' }) };
}

test('tableau de bord : chiffres, marge, caissiers, classement des produits rentables', () => {
  const { api, admin, a, b, cai, cai2 } = prepare();
  api.pos_ouvrir({ fond: 0 }, cai); api.pos_ouvrir({ fond: 0 }, cai2);
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 238 }] }, cai);       // CA 200, coût 100
  api.pos_valider_ticket({ lignes: [{ article_id: b.id, qte: 5 }], paiements: [{ mode: 'E', montant: 238 }] }, cai);       // CA 200, coût 100 (marge identique, taux différent)
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], paiements: [{ mode: 'E', montant: 119 }] }, cai2);      // CA 100, coût 50
  const r = api.analyse_tableau({}, admin);
  assert.equal(r.kpi.ca, 500); assert.equal(r.kpi.tickets, 3); assert.equal(r.kpi.panier, 166.67); assert.equal(r.kpi.marge, 250); assert.equal(r.kpi.taux_marge, 50);
  assert.equal(r.courbe.at(-1).ca, 500, 'la dernière journée de la courbe est aujourd\'hui');
  assert.equal(r.heures.reduce((t, h) => t + h.n, 0), 3, 'chaque ticket est rangé dans une heure');
  const top = [...r.produits].sort((x, y) => y.marge - x.marge)[0];
  assert.equal(top.code, 'A1'); assert.equal(top.marge, 150); assert.equal(top.qte, 3);
  assert.equal(r.familles[0].nom_ar, 'بقالة');
  const sara = r.caissiers.find((c) => c.nom === 'Sara'); const omar = r.caissiers.find((c) => c.nom === 'Omar');
  assert.deepEqual([sara.tickets, sara.ca, sara.panier, sara.marge], [2, 400, 200, 200]); assert.deepEqual([omar.tickets, omar.ca], [1, 100]);
  assert.ok(r.alertes.stock_bas.every((x) => x.stock <= x.seuil_alerte));
  assert.equal(r.kpi.var_ca, null, 'aucune vente avant : pas de pourcentage trompeur');
  // sans le droit « marges » : aucune marge ni coût dans la réponse
  api.users_enregistrer({ login: 'ach', mdp: 'abcd12', nom: 'Acheteur', role: 'achats' }, admin);
  assert.throws(() => api.analyse_tableau({}, cai), /Accès refusé/, 'un caissier n\'a pas le tableau de bord');
  const sans = api.analyse_tableau({}, api.login({ login: 'ach', mdp: 'abcd12' }));
  assert.equal(sans.kpi.marge, null); assert.equal(sans.produits[0].marge, null); assert.equal(sans.caissiers[0].marge, null);
});

test('rapports : ventes regroupées, achats, TVA, stock valorisé, ancienneté', () => {
  const { api, admin, a, cai } = prepare();
  api.pos_ouvrir({ fond: 0 }, cai);
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 4 }], paiements: [{ mode: 'E', montant: 476 }] }, cai);
  for (const par of ['jour', 'mois', 'article', 'famille', 'client', 'caissier']) assert.ok(api.rapport_ventes({ par }, admin).lignes.length >= 1, par);
  assert.throws(() => api.rapport_ventes({ par: 'n\'importe quoi' }, admin), /inconnu/);
  const v = api.rapport_ventes({ par: 'article' }, admin).lignes[0];
  assert.deepEqual([v.ca, v.marge, v.taux_marge, v.part], [400, 200, 50, 100]);
  assert.equal(api.rapport_achats({ par: 'fournisseur' }, admin).lignes[0].montant, 1200);
  const tva = api.rapport_tva({}, admin);
  assert.equal(tva.total_collectee, 76); assert.equal(tva.total_deductible, 228); assert.equal(tva.a_payer, -152);
  const sv = api.rapport_stock_valorise({}, admin);
  assert.equal(sv.total, 16 * 50 + 10 * 20); assert.equal(sv.lignes.find((l) => l.code === 'A1').vendu_90j, 4);
  assert.throws(() => api.rapport_stock_valorise({}, cai), /Accès refusé/);
  assert.deepEqual(api.rapport_anciennete({ sens: 'F' }, admin).tranches.slice(0, 1).length, 1);
});
