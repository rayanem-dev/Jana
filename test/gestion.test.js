import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:');
  const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva19 = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (d) => api.articles_enregistrer({ code: 'A1', designation_fr: 'Article', tva_id: tva19, prix_achat: 50, prix_vente: 100, ...d }, admin);
  const client = (d) => api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client', ...d }, admin);
  const fourn = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Fournisseur' }, admin);
  const achat = (a, qte, prix, date = '2026-01-10') => {
    const d = api.documents_enregistrer({ type: 'BR', date, tiers_id: fourn.id, lignes: [{ article_id: a.id, qte, prix_ht: prix, tva_taux: 19 }] }, admin);
    return api.documents_valider({ id: d.id }, admin);
  };
  const lire = (a) => api.articles_liste({}, admin).find((x) => x.id === a.id);
  return { db, api, admin, art, client, fourn, achat, lire, tva19 };
}

test('prix par niveau : catégorie du client, majoration, seuils de quantité', () => {
  const { api, admin, art, client } = prepare();
  const a = art({ prix_vente_gros: 80, prix_p3: 90, prix_p4: 85 });
  const t = (d) => api.tarif({ article_id: a.id, tiers_id: client(d).id }, admin).prix_ht;
  assert.equal(t({ categorie_prix: 'D' }), 100);
  assert.equal(api.tarif({ article_id: a.id, tiers_id: api.tiers_enregistrer({ code: 'C2', type: 'C', nom_fr: 'Gros', categorie_prix: 'G' }, admin).id }, admin).prix_ht, 80);
  assert.equal(api.tarif({ article_id: a.id, tiers_id: api.tiers_enregistrer({ code: 'C3', type: 'C', nom_fr: 'P3', categorie_prix: '3' }, admin).id }, admin).prix_ht, 90);
  assert.equal(api.tarif({ article_id: a.id, tiers_id: api.tiers_enregistrer({ code: 'C4', type: 'C', nom_fr: 'Maj', majoration_marge: 10 }, admin).id }, admin).prix_ht, 110);
  // prix variables : à partir de 10 unités, le prix de gros s'applique
  api.articles_enregistrer({ id: a.id, prix_variables: 1, seuil_gros: 10 }, admin);
  const c = client({ code: 'C5', nom_fr: 'Qte' });
  assert.equal(api.tarif({ article_id: a.id, tiers_id: c.id, qte: 5 }, admin).prix_ht, 100);
  assert.equal(api.tarif({ article_id: a.id, tiers_id: c.id, qte: 10 }, admin).prix_ht, 80);
});

test('remise automatique du client selon son mode', () => {
  const { api, admin, art } = prepare();
  const neg = art({ prix_negociable: 1 });
  const fixe = art({ code: 'A2', prix_negociable: 0 });
  const rem = (mode, a) => api.tarif({ article_id: a.id, tiers_id: api.tiers_enregistrer({ code: 'R' + mode + a.id, type: 'C', nom_fr: 'R', remise: 5, remise_mode: mode }, admin).id }, admin).remise_pct;
  assert.equal(rem('A', fixe), 5);
  assert.equal(rem('P', neg), 5);
  assert.equal(rem('P', fixe), 0);
  assert.equal(rem('N', neg), 0);
});

test('coût moyen pondéré : achats successifs, dévalidation, valeur du stock', () => {
  const { api, admin, art, achat, lire } = prepare();
  const a = art({});
  achat(a, 10, 50);
  assert.equal(lire(a).cmp, 50);
  const second = achat(a, 10, 70, '2026-01-20');
  assert.equal(lire(a).cmp, 60);
  assert.equal(lire(a).dernier_prix_achat, 70);
  assert.equal(api.stock_etat({}, admin).find((x) => x.id === a.id).valeur, 1200);
  api.documents_devalider({ id: second.id, motif: 'correction de test' }, admin);
  assert.equal(lire(a).cmp, 50, 'le CMP est recalculé après dévalidation');
});

test('frais d\'approche répartis dans le coût des achats', () => {
  const { api, admin, art, fourn, lire } = prepare();
  const a = art({});
  const d = api.documents_enregistrer({ type: 'BR', tiers_id: fourn.id, frais_approche: 100, lignes: [{ article_id: a.id, qte: 10, prix_ht: 50, tva_taux: 19 }] }, admin);
  api.documents_valider({ id: d.id }, admin);
  assert.equal(lire(a).cmp, 60, '500 de marchandise + 100 de frais pour 10 unités');
});

test('marge brute : coût figé à la vente, rapport par article et par famille, avoirs déduits', () => {
  const { api, admin, art, client, achat } = prepare();
  const fam = api.familles_enregistrer({ nom_fr: 'Papeterie' }, admin);
  const a = art({ famille_id: fam.id });
  achat(a, 20, 50);
  const c = client({});
  const fa = api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', tiers_id: c.id, date: '2026-02-01', lignes: [{ article_id: a.id, qte: 4, prix_ht: 100, tva_taux: 19 }] }, admin).id }, admin);
  achat(a, 10, 80, '2026-02-02'); // le CMP change après la vente : la marge de la vente ne bouge pas
  const r = api.rapport_marges({ du: '2026-02-01', au: '2026-02-28' }, admin);
  assert.equal(r.length, 1);
  assert.equal(r[0].ca_ht, 400);
  assert.equal(r[0].cout, 200);
  assert.equal(r[0].marge, 200);
  assert.equal(r[0].taux_marge, 50);
  const av = api.documents_transformer({ id: fa.id, type: 'AV' }, admin);
  api.documents_valider({ id: av.id }, admin);
  assert.equal(api.rapport_marges({ par: 'famille' }, admin)[0].ca_ht, 0, 'l\'avoir annule la vente');
  api.users_enregistrer({ login: 'ach', mdp: 'abcd', role: 'achats' }, admin);
  assert.throws(() => api.rapport_marges({}, api.login({ login: 'ach', mdp: 'abcd' })), /refusé/);
});

test('prix automatiques calculés depuis le coût et les marges par défaut', () => {
  const { api, admin, art, achat, lire } = prepare();
  const a = art({ prix_auto: 1 });
  achat(a, 10, 100);
  const x = lire(a);
  assert.equal(x.prix_vente_gros, 115);
  assert.equal(x.prix_vente, 125);
  assert.equal(x.prix_p3, 112);
  assert.equal(x.prix_p4, 120);
  const manuel = art({ code: 'A2' });
  achat(manuel, 10, 100);
  assert.equal(lire(manuel).prix_vente, 100, 'sans « prix automatiques », rien ne bouge');
  api.prix_recalculer({ article_ids: [manuel.id], forcer: true }, admin);
  assert.equal(lire(manuel).prix_vente, 125);
});

test('codes-barres multiples, carton et balance', () => {
  const { api, admin, art } = prepare();
  const a = art({ code_barre: '6130001', plu: '123', unite: 'KG' });
  api.article_details_enregistrer({ id: a.id, codes_barres: [{ code: '6130999', qte: 12, libelle: 'Carton de 12' }] }, admin);
  assert.deepEqual(api.articles_scanner({ code: '6130001' }, admin), { article_id: a.id, qte: 1 });
  assert.deepEqual(api.articles_scanner({ code: '6130999' }, admin), { article_id: a.id, qte: 12 });
  // balance : 2 + PLU (5 chiffres) + contrôle + valeur (5 chiffres) + contrôle ; 01500 g = 1,5 kg
  assert.deepEqual(api.articles_scanner({ code: '2001230015000' }, admin), { article_id: a.id, qte: 1.5, balance: true });
  assert.equal(api.articles_scanner({ code: '2999990015000' }, admin), null);
  const b = art({ code: 'A2' });
  assert.throws(() => api.article_details_enregistrer({ id: b.id, codes_barres: [{ code: '6130999' }] }, admin), /déjà utilisé/);
  assert.throws(() => api.article_details_enregistrer({ id: b.id, codes_barres: [{ code: '6130001' }] }, admin), /déjà utilisé/);
  assert.equal(api.articles_liste({ recherche: '6130999' }, admin).length, 1, 'la recherche trouve les codes équivalents');
});

test('réapprovisionnement : propositions et commandes fournisseurs groupées', () => {
  const { api, admin, art, fourn, achat } = prepare();
  const a = art({ seuil_alerte: 20, stock_max: 100 });
  const b = art({ code: 'A2', seuil_alerte: 5 });
  achat(a, 5, 50);
  achat(b, 50, 10);
  api.article_details_enregistrer({ id: a.id, fournisseurs: [{ tiers_id: fourn.id, prix_achat: 48, principal: 1 }] }, admin);
  const liste = api.reappro_liste({}, admin);
  assert.equal(liste.length, 1, 'seul l\'article sous son seuil est proposé');
  assert.equal(liste[0].a_commander, 95);
  assert.equal(liste[0].fournisseur_id, fourn.id);
  const docs = api.reappro_generer({ lignes: [{ article_id: a.id, qte: 95, fournisseur_id: fourn.id, prix: 48 }] }, admin);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].type, 'CA');
  assert.equal(docs[0].lignes[0].qte, 95);
  assert.equal(api.reappro_liste({}, admin).length, 0, 'la commande en cours est déduite');
  assert.throws(() => api.reappro_generer({ lignes: [{ article_id: a.id, qte: 5 }] }, admin), /fournisseur/);
});

test('article sans suivi de stock : jamais bloqué, absent de l\'état du stock', () => {
  const { api, admin, art, client } = prepare();
  const s = art({ suivi_stock: 0, code: 'SERV' });
  const d = api.documents_enregistrer({ type: 'FA', tiers_id: client({}).id, lignes: [{ article_id: s.id, qte: 3, prix_ht: 100, tva_taux: 19 }] }, admin);
  assert.doesNotThrow(() => api.documents_valider({ id: d.id }, admin));
  assert.equal(api.stock_etat({}, admin).some((x) => x.id === s.id), false);
});

test('familles hiérarchiques, marques, groupes et fiches tiers enrichies', () => {
  const { api, admin, art, client } = prepare();
  const parent = api.familles_enregistrer({ nom_fr: 'Alimentation' }, admin);
  const enfant = api.familles_enregistrer({ nom_fr: 'Laitages', parent_id: parent.id, commission: 2.5 }, admin);
  assert.equal(api.familles_liste({}, admin).find((f) => f.id === enfant.id).parent_id, parent.id);
  const m = api.marques_enregistrer({ nom: 'Soummam' }, admin);
  assert.equal(api.marques_enregistrer({ nom: 'Soummam' }, admin).id, m.id, 'pas de doublon');
  const a = art({ marque_id: m.id, reference2: 'REF-2', famille_id: enfant.id });
  assert.equal(api.articles_liste({ recherche: 'REF-2' }, admin).length, 1);
  const g = api.groupes_enregistrer({ nom: 'Grossistes' }, admin);
  const c = client({ groupe_id: g.id, delai_paiement: 30, objectif_ca: 100000 });
  assert.equal(api.tiers_liste({ recherche: 'Client' }, admin).find((t) => t.id === c.id).delai_paiement, 30);
  void a;
});
