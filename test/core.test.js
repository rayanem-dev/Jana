import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi, calculerTotaux } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:');
  const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva19 = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = api.articles_enregistrer({ code: 'A1', designation_fr: 'Stylo', tva_id: tva19, prix_achat: 50, prix_vente: 100 }, admin);
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client 1' }, admin);
  const fourn = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Fournisseur 1' }, admin);
  return { db, api, admin, art, client, fourn };
}
const ligne = (art, qte, prix, tva = 19) => ({ article_id: art.id, qte, prix_ht: prix, tva_taux: tva });

test('connexion refusée avec un mauvais mot de passe', () => {
  const { api } = prepare();
  assert.throws(() => api.login({ login: 'admin', mdp: 'x' }), /incorrect/);
});

test('totaux : remise globale, TVA et timbre par tranches de 100 DA', () => {
  const t = calculerTotaux({ lignes: [{ qte: 10, prix_ht: 100, remise_pct: 10, tva_taux: 19 }], remise_pct: 5, timbre_actif: 1 },
    { timbre_tranche1: 1, timbre_autres: 1, timbre_min: 5, timbre_plafond: 2500 });
  assert.equal(t.total_remise, 45);
  assert.equal(t.total_ht, 855);          // 1000 -10% = 900, -5% = 855
  assert.equal(t.total_tva, 162.45);      // 19 % de 855
  assert.equal(t.timbre, 11);             // TTC 1 017,45 = 11 tranches de 100 DA
  assert.equal(t.net_a_payer, 1028.45);
  const petit = calculerTotaux({ lignes: [{ qte: 1, prix_ht: 50, tva_taux: 0 }], timbre_actif: 1 }, { timbre_min: 5 });
  assert.equal(petit.timbre, 5, 'minimum légal');
  const gros = calculerTotaux({ lignes: [{ qte: 1, prix_ht: 1000000, tva_taux: 0 }], timbre_actif: 1 }, { timbre_plafond: 2500 });
  assert.equal(gros.timbre, 2500, 'plafond');
});

test('tiers exonéré : pas de TVA', () => {
  const t = calculerTotaux({ lignes: [{ qte: 1, prix_ht: 100, tva_taux: 19 }], exonere: true });
  assert.equal(t.total_tva, 0);
});

test('achat puis vente : le stock suit les documents validés', () => {
  const { api, admin, art, client, fourn } = prepare();
  const br = api.documents_enregistrer({ type: 'BR', tiers_id: fourn.id, lignes: [ligne(art, 20, 50)] }, admin);
  assert.equal(api.stock_etat({}, admin)[0].qte, 0, 'un brouillon ne touche pas le stock');
  api.documents_valider({ id: br.id }, admin);
  assert.equal(api.stock_etat({}, admin)[0].qte, 20);
  const fa = api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [ligne(art, 5, 100)] }, admin);
  api.documents_valider({ id: fa.id }, admin);
  assert.equal(api.stock_etat({}, admin)[0].qte, 15);
  api.documents_devalider({ id: fa.id, motif: 'erreur de saisie' }, admin);
  assert.equal(api.stock_etat({}, admin)[0].qte, 20);
});

test('vente refusée si le stock est insuffisant', () => {
  const { api, admin, art, client } = prepare();
  const fa = api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [ligne(art, 1, 100)] }, admin);
  assert.throws(() => api.documents_valider({ id: fa.id }, admin), /Stock insuffisant/);
});

test('numérotation séquentielle par type et par année', () => {
  const { api, admin, art, client } = prepare();
  const a = api.documents_enregistrer({ type: 'DV', date: '2026-03-01', tiers_id: client.id, lignes: [ligne(art, 1, 10)] }, admin);
  const b = api.documents_enregistrer({ type: 'DV', date: '2026-03-02', tiers_id: client.id, lignes: [ligne(art, 1, 10)] }, admin);
  const c = api.documents_enregistrer({ type: 'DV', date: '2027-01-02', tiers_id: client.id, lignes: [ligne(art, 1, 10)] }, admin);
  assert.deepEqual([a.ref, b.ref, c.ref], ['DV26/00001', 'DV26/00002', 'DV27/00001']);
});

test('BL puis facture issue du BL : la créance n\'est pas comptée deux fois', () => {
  const { api, admin, art, client, fourn } = prepare();
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: fourn.id, lignes: [ligne(art, 50, 50)] }, admin).id }, admin);
  const bl = api.documents_valider({ id: api.documents_enregistrer({ type: 'BL', tiers_id: client.id, lignes: [ligne(art, 2, 100)] }, admin).id }, admin);
  assert.equal(api.tiers_solde({ id: client.id }, admin).solde, 238);
  const fa = api.documents_transformer({ id: bl.id, type: 'FA' }, admin);
  assert.equal(fa.origine_id, bl.id);
  api.documents_valider({ id: fa.id }, admin);
  assert.equal(api.tiers_solde({ id: client.id }, admin).solde, 238);
});

test('règlement : affectation, reste à payer et solde', () => {
  const { api, admin, art, client, fourn } = prepare();
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: fourn.id, lignes: [ligne(art, 50, 50)] }, admin).id }, admin);
  const fa = api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [ligne(art, 10, 100)] }, admin).id }, admin);
  assert.equal(fa.net_a_payer, 1190);
  api.reglements_enregistrer({ tiers_id: client.id, compte_id: 1, sens: 'E', montant: 500, documents: [{ document_id: fa.id, montant: 500 }] }, admin);
  assert.equal(api.documents_lire({ id: fa.id }, admin).reste, 690);
  assert.equal(api.tiers_solde({ id: client.id }, admin).solde, 690);
  assert.equal(api.compte_solde({ id: 1 }), 500);
  assert.throws(() => api.reglements_enregistrer({ tiers_id: client.id, compte_id: 1, sens: 'E', montant: 900, documents: [{ document_id: fa.id, montant: 900 }] }, admin), /dépasse/);
  assert.throws(() => api.documents_devalider({ id: fa.id, motif: 'correction de test' }, admin), /règlements/);
});

test('plafond de crédit client', () => {
  const { api, admin, art, client, fourn } = prepare();
  api.tiers_enregistrer({ ...client, solde_max: 1000 }, admin);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: fourn.id, lignes: [ligne(art, 50, 50)] }, admin).id }, admin);
  const fa = api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [ligne(art, 10, 100)] }, admin);
  assert.throws(() => api.documents_valider({ id: fa.id }, admin), /Plafond/);
});

test('droits : le profil trésorerie ne peut pas créer de facture', () => {
  const { api, admin, art, client } = prepare();
  api.users_enregistrer({ login: 'tres', mdp: 'abcd', nom: 'T', role: 'tresorerie' }, admin);
  const tres = api.login({ login: 'tres', mdp: 'abcd' });
  assert.throws(() => api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [ligne(art, 1, 1)] }, tres), /refusé/);
});

test('inventaire et transfert entre dépôts', () => {
  const { api, admin, art } = prepare();
  const d2 = api.depots_enregistrer({ nom_fr: 'Dépôt 2' }, admin);
  api.stock_ajuster({ article_id: art.id, depot_id: 1, qte_reelle: 12 }, admin);
  api.stock_transferer({ article_id: art.id, depot_source: 1, depot_dest: d2.id, qte: 5 }, admin);
  assert.equal(api.stock_etat({ depot_id: 1 }, admin)[0].qte, 7);
  assert.equal(api.stock_etat({ depot_id: d2.id }, admin)[0].qte, 5);
  assert.throws(() => api.stock_transferer({ article_id: art.id, depot_source: 1, depot_dest: d2.id, qte: 50 }, admin), /insuffisant/);
});

test('transfert de plusieurs articles en un seul bon', () => {
  const { api, admin, art } = prepare();
  const d2 = api.depots_enregistrer({ nom_fr: 'Dépôt 2' }, admin);
  const art2 = api.articles_enregistrer({ code: 'T2', designation_fr: 'Second article', unite: 'u', prix_vente: 10, prix_achat: 5 }, admin);
  api.stock_ajuster({ article_id: art.id, depot_id: 1, qte_reelle: 16 }, admin);
  api.stock_ajuster({ article_id: art2.id, depot_id: 1, qte_reelle: 4 }, admin);
  const bon = api.stock_transferer_lot({ depot_source: 1, depot_dest: d2.id, lignes: [{ article_id: art.id, qte: 16 }, { article_id: art2.id, qte: 3 }] }, admin);
  assert.equal(bon.lignes.length, 2);
  assert.equal(bon.dest_nom, 'Dépôt 2');
  assert.equal(api.stock_etat({ depot_id: 1 }, admin).find((x) => x.id === art.id).qte, 0);
  assert.equal(api.stock_etat({ depot_id: d2.id }, admin).find((x) => x.id === art2.id).qte, 3);
  // Tout ou rien : une ligne refusée n'écrit aucun mouvement, et le message nomme l'article et le stock disponible.
  assert.throws(() => api.stock_transferer_lot({ depot_source: d2.id, depot_dest: 1, lignes: [{ article_id: art2.id, qte: 1 }, { article_id: art.id, qte: 99 }] }, admin), /Stock insuffisant pour .* : 16 disponibles/);
  assert.equal(api.stock_etat({ depot_id: d2.id }, admin).find((x) => x.id === art2.id).qte, 3);
  // Une même fiche saisie deux fois est contrôlée sur le total ; quantité nulle, lot vide et dépôts identiques refusés.
  assert.throws(() => api.stock_transferer_lot({ depot_source: d2.id, depot_dest: 1, lignes: [{ article_id: art2.id, qte: 2 }, { article_id: art2.id, qte: 2 }] }, admin), /insuffisant/);
  assert.throws(() => api.stock_transferer_lot({ depot_source: d2.id, depot_dest: 1, lignes: [{ article_id: art2.id, qte: 0 }] }, admin), /Quantité invalide/);
  assert.throws(() => api.stock_transferer_lot({ depot_source: d2.id, depot_dest: 1, lignes: [] }, admin), /Aucun article/);
  assert.throws(() => api.stock_transferer_lot({ depot_source: 1, depot_dest: 1, lignes: [{ article_id: art.id, qte: 1 }] }, admin), /identiques/);
});

test('tableau de bord', () => {
  const { api, admin, art, client, fourn } = prepare();
  const jour = new Date().toISOString().slice(0, 10);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', date: jour, tiers_id: fourn.id, lignes: [ligne(art, 10, 50)] }, admin).id }, admin);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', date: jour, tiers_id: client.id, lignes: [ligne(art, 2, 100)] }, admin).id }, admin);
  const t = api.tableau_de_bord({}, admin);
  assert.equal(t.ca_mois, 200);
  assert.equal(t.achats_mois, 500, 'un bon de réception compte dans les achats du mois');
  assert.equal(t.creances, 238);
  assert.equal(t.valeur_stock, 400);
  assert.equal(t.factures_impayees, 1);
});
