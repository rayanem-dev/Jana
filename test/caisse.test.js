import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:');
  const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  api.users_enregistrer({ login: 'caisse1', mdp: 'abcd', nom: 'Caissier', role: 'caissier' }, admin);
  const caissier = api.login({ login: 'caisse1', mdp: 'abcd' });
  const tva19 = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const stylo = api.articles_enregistrer({ code: 'S1', designation_fr: 'Stylo', tva_id: tva19, prix_achat: 50, prix_vente: 100, code_barre: '6130001' }, admin);
  const cahier = api.articles_enregistrer({ code: 'C1', designation_fr: 'Cahier', tva_id: tva19, prix_achat: 80, prix_vente: 200 }, admin);
  api.stock_ajuster({ article_id: stylo.id, depot_id: 1, qte_reelle: 100 }, admin);
  api.stock_ajuster({ article_id: cahier.id, depot_id: 1, qte_reelle: 100 }, admin);
  const stock = (a) => api.stock_etat({}, admin).find((x) => x.id === a.id).qte;
  return { db, api, admin, caissier, stylo, cahier, stock, tva19 };
}
const l = (a, qte = 1, extra = {}) => ({ article_id: a.id, qte, ...extra });

test('vente impossible sans caisse ouverte', () => {
  const { api, caissier, stylo } = prepare();
  assert.throws(() => api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 119 }] }, caissier), /Ouvrez la caisse/);
});

test('recherche par code-barres, par code et par désignation', () => {
  const { api, caissier, stylo, cahier } = prepare();
  assert.deepEqual(api.pos_rechercher({ terme: '6130001' }, caissier).map((a) => a.id), [stylo.id]);
  assert.deepEqual(api.pos_rechercher({ terme: 'C1' }, caissier).map((a) => a.id), [cahier.id]);
  assert.deepEqual(api.pos_rechercher({ terme: 'cahi' }, caissier).map((a) => a.id), [cahier.id]);
  assert.equal(api.pos_rechercher({}, caissier).length, 2);
});

test('ticket en espèces : rendu, stock, caisse et bilan', () => {
  const { api, caissier, stylo, stock } = prepare();
  api.pos_ouvrir({ fond: 1000 }, caissier);
  const r = api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 200 }] }, caissier);
  assert.equal(r.document.net_a_payer, 119);
  assert.equal(r.rendu, 81);
  assert.equal(r.document.reste, 0);
  assert.equal(r.document.ref, 'TK' + String(new Date().getFullYear()).slice(2) + '/00001');
  assert.equal(stock(stylo), 99);
  const bilan = api.pos_session({}, caissier);
  assert.equal(bilan.tickets, 1);
  assert.equal(bilan.ca_ttc, 119);
  assert.equal(bilan.especes_attendues, 1119);
  assert.equal(api.compte_solde({ id: 1 }), 119);
});

test('paiement insuffisant refusé pour le client comptoir', () => {
  const { api, caissier, stylo, stock } = prepare();
  api.pos_ouvrir({}, caissier);
  assert.throws(() => api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 100 }] }, caissier), /insuffisant/);
  assert.equal(stock(stylo), 100, 'rien n\'est enregistré en cas d\'erreur');
});

test('vente à crédit à un client identifié, avec plafond', () => {
  const { api, admin, caissier, stylo } = prepare();
  const c = api.tiers_enregistrer({ code: 'C9', type: 'C', nom_fr: 'Client crédit', solde_max: 200 }, admin);
  api.pos_ouvrir({}, caissier);
  const r = api.pos_valider_ticket({ tiers_id: c.id, lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 19 }] }, caissier);
  assert.equal(r.credit, 100);
  assert.equal(api.tiers_solde({ id: c.id }, admin).solde, 100);
  assert.throws(() => api.pos_valider_ticket({ tiers_id: c.id, lignes: [l(stylo, 2)], paiements: [] }, caissier), /Plafond/);
});

test('paiement mixte : carte vers la banque, espèces en caisse', () => {
  const { api, admin, caissier, stylo } = prepare();
  const banque = api.comptes_enregistrer({ nom_fr: 'Banque', type: 'B' }, admin);
  api.pos_ouvrir({}, caissier);
  api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'B', montant: 69 }, { mode: 'E', montant: 50 }] }, caissier);
  assert.equal(api.compte_solde({ id: banque.id }), 69);
  assert.equal(api.compte_solde({ id: 1 }), 50);
  assert.throws(() => api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'B', montant: 500 }] }, caissier), /dépassent/);
});

test('promotion : 2 achetés = 1 offert, appliquée côté noyau', () => {
  const { api, admin, caissier, stylo, cahier, stock } = prepare();
  const jour = new Date().toISOString().slice(0, 10);
  api.promotions_enregistrer({ debut: jour, fin: jour, article_vendu_id: stylo.id, qte_vendue: 2, article_offert_id: cahier.id, qte_offerte: 1 }, admin);
  api.pos_ouvrir({}, caissier);
  const calc = api.pos_calculer({ lignes: [l(stylo, 5)] }, caissier);
  assert.equal(calc.lignes.filter((x) => x.offert)[0].qte, 2);
  assert.equal(calc.net_a_payer, 595, '5 stylos TTC, les cahiers offerts sont gratuits');
  // un client ne peut pas se servir lui-même : les lignes « offertes » envoyées sont ignorées
  const r = api.pos_valider_ticket({ lignes: [l(stylo, 5), { ...l(cahier, 50), offert: true }], paiements: [{ mode: 'E', montant: 595 }] }, caissier);
  assert.equal(stock(cahier), 98);
  assert.equal(r.document.net_a_payer, 595);
});

test('prix : modification refusée au caissier, autorisée à l\'administrateur ou par réglage', () => {
  const { api, admin, caissier, stylo } = prepare();
  api.pos_ouvrir({}, caissier);
  api.users_enregistrer({ login: 'resp', mdp: 'abcd', role: 'admin' }, admin);
  assert.throws(() => api.pos_valider_ticket({ lignes: [l(stylo, 1, { prix_ht: 80 })], paiements: [{ mode: 'E', montant: 200 }] }, caissier), /Modification de prix/);
  api.parametres_ecrire({ pos_modif_prix: '1' }, admin);
  const r = api.pos_valider_ticket({ lignes: [l(stylo, 1, { prix_ht: 80 })], paiements: [{ mode: 'E', montant: 200 }] }, caissier);
  assert.equal(r.document.total_ht, 80);
});

test('fidélité : gain de points puis paiement par points', () => {
  const { api, admin, caissier, stylo } = prepare();
  api.parametres_ecrire({ fidelite_dinars_par_point: '10', fidelite_valeur_point: '2' }, admin);
  const c = api.tiers_enregistrer({ code: 'C8', type: 'C', nom_fr: 'Fidèle' }, admin);
  api.pos_ouvrir({}, caissier);
  const r1 = api.pos_valider_ticket({ tiers_id: c.id, lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 119 }] }, caissier);
  assert.equal(r1.points_gagnes, 11);
  assert.equal(r1.points_solde, 11);
  // 11 points x 2 = 22 de réduction : reste 97 à payer
  const r2 = api.pos_valider_ticket({ tiers_id: c.id, lignes: [l(stylo)], points_utilises: 11, paiements: [{ mode: 'E', montant: 97 }] }, caissier);
  assert.equal(r2.document.reste, 0);
  assert.equal(r2.points_solde, 9, '11 utilisés, 9 gagnés sur 97');
  assert.equal(api.compte_solde({ id: 1 }), 119 + 97, 'les points ne sont pas de l\'argent en caisse');
  assert.throws(() => api.pos_valider_ticket({ tiers_id: c.id, lignes: [l(stylo)], points_utilises: 500, paiements: [] }, caissier), /Points insuffisants/);
  const comptoir = api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 119 }] }, caissier);
  assert.equal(comptoir.points_gagnes, 0);
});

test('vente en attente : mise de côté puis reprise', () => {
  const { api, caissier, stylo } = prepare();
  const id = api.pos_attente_mettre({ lignes: [l(stylo, 3)], repere: 'Dame au manteau rouge', remise_pct: 10 }, caissier);
  assert.equal(api.pos_attente_liste({}, caissier).length, 1);
  const v = api.pos_attente_reprendre({ id }, caissier);
  assert.equal(v.lignes[0].qte, 3);
  assert.equal(v.remise_pct, 10, 'la remise suit la vente');
  assert.equal(api.pos_attente_liste({}, caissier).length, 0);
});

test('annulation d\'un ticket : stock rendu, remboursement, réservée aux responsables', () => {
  const { api, admin, caissier, stylo, stock } = prepare();
  api.pos_ouvrir({}, admin);
  const r = api.pos_valider_ticket({ lignes: [l(stylo, 2)], paiements: [{ mode: 'E', montant: 238 }] }, admin);
  assert.equal(stock(stylo), 98);
  assert.throws(() => api.pos_annuler_ticket({ id: r.document.id }, caissier), /réservée/);
  const a = api.pos_annuler_ticket({ id: r.document.id }, admin);
  assert.equal(a.rembourse, 238);
  assert.equal(stock(stylo), 100);
  assert.equal(api.compte_solde({ id: 1 }), 0);
  assert.throws(() => api.pos_annuler_ticket({ id: r.document.id }, admin), /déjà annulé/);
  assert.equal(api.tiers_solde({ id: Number(api.parametres_publics({}, admin).tiers_comptoir_id) }, admin).solde, 0);
});

test('clôture de caisse : écart, ventes en attente bloquantes, plus de vente après', () => {
  const { api, caissier, stylo } = prepare();
  api.pos_ouvrir({ fond: 500 }, caissier);
  api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 119 }] }, caissier);
  const att = api.pos_attente_mettre({ lignes: [l(stylo)] }, caissier);
  assert.throws(() => api.pos_cloturer({ especes_comptees: 619 }, caissier), /en attente/);
  api.pos_attente_supprimer({ id: att }, caissier);
  assert.throws(() => api.pos_cloturer({}, caissier), /espèces comptées/);
  const b = api.pos_cloturer({ especes_comptees: 600 }, caissier);
  assert.equal(b.attendu, 619);
  assert.equal(b.ecart, -19);
  assert.equal(b.ouverte, false);
  assert.throws(() => api.pos_valider_ticket({ lignes: [l(stylo)], paiements: [{ mode: 'E', montant: 119 }] }, caissier), /Ouvrez la caisse/);
});

test('un caissier ne voit pas les réglages ni les autres modules', () => {
  const { api, caissier } = prepare();
  assert.throws(() => api.parametres_lire({}, caissier), /refusé/);
  assert.throws(() => api.reglements_liste({}, caissier), /refusé/);
  assert.throws(() => api.users_liste({}, caissier), /refusé/);
});

test('raccourcis par utilisateur', () => {
  const { api, admin, caissier, stylo } = prepare();
  const id = api.pos_raccourcis_enregistrer({ texte: 'Stylo', article_id: stylo.id }, caissier);
  assert.equal(api.pos_raccourcis_liste({}, caissier)[0].texte, 'Stylo');
  assert.equal(api.pos_raccourcis_liste({}, admin).length, 0);
  api.pos_raccourcis_supprimer({ id }, caissier);
  assert.equal(api.pos_raccourcis_liste({}, caissier).length, 0);
});

test('consultations de base ouvertes à tous les profils, tableau de bord réservé', () => {
  const { api, admin, caissier } = prepare();
  api.users_enregistrer({ login: 'v1', mdp: 'abcd', role: 'ventes' }, admin);
  const vendeur = api.login({ login: 'v1', mdp: 'abcd' });
  for (const u of [vendeur, caissier]) {
    assert.ok(api.depots_liste({}, u).length);
    assert.ok(api.tva_liste({}, u).length);
    assert.ok(api.parametres_publics({}, u).societe_nom !== undefined);
  }
  assert.ok(api.tableau_de_bord({}, vendeur));
  assert.throws(() => api.tableau_de_bord({}, caissier), /refusé/);
  assert.equal(api.parametres_publics({}, caissier).parametres_lire, undefined);
  assert.equal(api.parametres_publics({}, caissier).tiers_comptoir_id !== undefined, true);
});

test('le caissier liste les caisses sans accéder à la trésorerie', () => {
  const { api, caissier } = prepare();
  const c = api.pos_comptes_caisse({}, caissier);
  assert.equal(c.length, 1);
  assert.equal(c[0].solde, undefined);
  assert.throws(() => api.comptes_liste({}, caissier), /refusé/);
});
