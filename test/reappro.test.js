import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (code, seuil, extra = {}) => api.articles_enregistrer({ code, designation_fr: `Produit ${code}`, tva_id: tva, prix_achat: 50, prix_vente: 100, seuil_alerte: seuil, ...extra }, admin);
  const f1 = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste A' }, admin);
  const f2 = api.tiers_enregistrer({ code: 'F2', type: 'F', nom_fr: 'Grossiste B' }, admin);
  const recevoir = (f, a, qte, date) => api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', date, tiers_id: f.id, lignes: [{ article_id: a.id, qte, prix_ht: 50, tva_taux: 19 }] }, admin).id }, admin);
  return { db, api, admin, art, f1, f2, recevoir };
}
const jour = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

test('alertes : fournisseur habituel détecté par l\'historique, commande pré-remplie avec la dernière quantité', () => {
  const { api, admin, art, f1, f2, recevoir } = prepare();
  const a = art('A1', 10); const b = art('B1', 10); const c = art('C1', 10); const d = art('D1', 0);
  recevoir(f1, a, 40, jour(30)); recevoir(f1, a, 60, jour(5));      // A1 : acheté 2 fois chez F1, dernière fois 60
  recevoir(f2, b, 25, jour(10));                                    // B1 : habituel chez F2
  recevoir(f1, c, 12, jour(3));                                     // C1
  api.stock_ajuster({ article_id: a.id, depot_id: 1, qte_reelle: 4 }, admin);
  api.stock_ajuster({ article_id: b.id, depot_id: 1, qte_reelle: 2 }, admin);
  api.stock_ajuster({ article_id: c.id, depot_id: 1, qte_reelle: 50 }, admin);   // au-dessus du seuil : pas d'alerte
  const i = api.reappro_instance({}, admin);
  assert.deepEqual(i.articles.map((x) => x.code).sort(), ['A1', 'B1']);
  assert.equal(i.articles.find((x) => x.code === 'A1').fournisseur, 'Grossiste A');
  assert.equal(i.articles.find((x) => x.code === 'A1').origine_fournisseur, 'historique');
  const p1 = api.reappro_proposition({ fournisseur_id: f1.id }, admin);
  assert.equal(p1.lignes.length, 1);
  assert.deepEqual([p1.lignes[0].article_code, p1.lignes[0].qte, p1.lignes[0].source, p1.lignes[0].derniere_qte], ['A1', 60, 'historique', 60], 'reprend la quantité de la dernière commande');
  assert.equal(api.reappro_proposition({ fournisseur_id: f2.id }, admin).lignes[0].article_code, 'B1');
  void d;
});

test('un article retiré de la commande reste en alerte ; report, désactivation et nouveau fournisseur', () => {
  const { api, admin, art, f1, f2, recevoir } = prepare();
  const a = art('A1', 10); const x = art('X1', 10);
  recevoir(f1, a, 30, jour(5));
  api.stock_ajuster({ article_id: a.id, depot_id: 1, qte_reelle: 3 }, admin);
  api.stock_ajuster({ article_id: x.id, depot_id: 1, qte_reelle: 1 }, admin);
  let i = api.reappro_instance({}, admin);
  assert.equal(i.articles.find((r) => r.code === 'X1').etat, 'sans_fournisseur', 'jamais acheté : à rattacher à un fournisseur');
  // l'acheteur crée la commande, puis enlève l'article du brouillon : il reste en alerte
  const doc = api.documents_enregistrer({ domaine: 'A', type: 'CA', tiers_id: f1.id, lignes: [{ article_id: a.id, qte: 30, prix_ht: 50, tva_taux: 19 }] }, admin);
  assert.equal(api.reappro_instance({}, admin).articles.find((r) => r.code === 'A1').etat, 'a_commander', 'un brouillon ne compte pas comme commandé');
  api.documents_valider({ id: doc.id }, admin);
  assert.equal(api.reappro_instance({}, admin).articles.find((r) => r.code === 'A1').etat, 'en_commande', 'commande envoyée');
  // report puis désactivation
  api.alerte_statut({ article_id: x.id, statut: 'reporte', jusqua: '2099-01-01' }, admin);
  assert.equal(api.reappro_instance({}, admin).articles.find((r) => r.code === 'X1').etat, 'reporte');
  api.alerte_statut({ article_id: x.id, statut: 'reporte', jusqua: '2000-01-01' }, admin);
  assert.equal(api.reappro_instance({}, admin).articles.find((r) => r.code === 'X1').etat, 'sans_fournisseur', 'report échu : l\'alerte revient');
  api.alerte_statut({ article_id: x.id, statut: 'desactive' }, admin);
  assert.equal(api.reappro_instance({}, admin).articles.find((r) => r.code === 'X1').etat, 'desactive');
  api.alerte_statut({ article_id: x.id, statut: 'actif', fournisseur_id: f2.id }, admin);
  i = api.reappro_instance({}, admin);
  assert.equal(i.articles.find((r) => r.code === 'X1').etat, 'a_commander');
  assert.equal(i.articles.find((r) => r.code === 'X1').fournisseur, 'Grossiste B', 'nouveau fournisseur attribué');
  assert.equal(api.reappro_proposition({ fournisseur_id: f2.id }, admin).lignes[0].article_code, 'X1');
  assert.throws(() => api.alerte_statut({ article_id: x.id, statut: 'reporte', jusqua: 'demain' }, admin), /invalide/);
});

test('produit inconnu saisi en caisse : vendable aussitôt, stock négatif accepté, l\'acheteur le complète', () => {
  const { db, api, admin, f1 } = prepare();
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'Caissier', role: 'caissier' }, admin);
  api.users_enregistrer({ login: 'ach', mdp: 'abcd12', nom: 'Acheteur', role: 'achats' }, admin);
  const cai = api.login({ login: 'cai', mdp: 'abcd12' }); const ach = api.login({ login: 'ach', mdp: 'abcd12' });
  api.pos_ouvrir({ fond: 0 }, cai);
  const p = api.pos_produit_inconnu({ code_barre: '6139999000099', designation: 'Gâteau maison', prix_ttc: 119, tva_taux: 19 }, cai);
  assert.equal(p.cree, true);
  assert.equal(db.prepare('SELECT prix_vente, provisoire FROM articles WHERE id = ?').get(p.id).prix_vente, 100);
  assert.throws(() => api.pos_produit_inconnu({ code_barre: '6139999000099', designation: 'Doublon', prix_ttc: 10 }, cai), /existe déjà/);
  const v = api.pos_valider_ticket({ lignes: [{ article_id: p.id, qte: 2 }], paiements: [{ mode: 'E', montant: 300 }] }, cai);
  assert.equal(v.document.net_a_payer, 238, 'vendu 2 × 119 TTC malgré un stock nul');
  const l = api.articles_provisoires({}, ach);
  assert.equal(l.length, 1); assert.equal(l[0].vendu, 2); assert.equal(l[0].stock, -2);
  assert.equal(api.reappro_instance({}, ach).resume.provisoires, 1);
  // l'acheteur complète : plus provisoire, le stock reste cohérent après réception
  api.article_completer({ id: p.id, designation_fr: 'Gâteau maison 500 g', designation_ar: 'حلوى منزلية', prix_achat: 60 }, ach);
  assert.equal(api.articles_provisoires({}, ach).length, 0);
  assert.equal(db.prepare('SELECT provisoire, designation_ar FROM articles WHERE id = ?').get(p.id).designation_ar, 'حلوى منزلية');
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f1.id, lignes: [{ article_id: p.id, qte: 10, prix_ht: 60, tva_taux: 19 }] }, ach).id }, ach);
  assert.equal(api.stock_etat({}, admin).find((x) => x.code === '6139999000099').qte, 8, 'réception 10 − 2 déjà vendus');
  assert.throws(() => api.article_completer({ id: p.id, designation_fr: 'x' }, ach), /introuvable/);
});

test('étiquette déchirée : le produit inconnu ressemble à un article existant → proposé, pas dupliqué ; sinon fusion par l\'acheteur', () => {
  const { db, api, admin, art, f1 } = prepare();
  const lait = art('LAIT1', 0, { designation_fr: 'Lait demi-écrémé 1 L Candia', designation_ar: 'حليب نصف دسم', code_barre: '6130001110001' });
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'C', role: 'caissier' }, admin);
  const cai = api.login({ login: 'cai', mdp: 'abcd12' });
  api.pos_ouvrir({ fond: 0 }, cai);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f1.id, lignes: [{ article_id: lait.id, qte: 20, prix_ht: 80, tva_taux: 19 }] }, admin).id }, admin);
  // 1. l'agent tape le nom approximatif : Jana propose l'article existant au lieu de créer un doublon
  const r = api.pos_produit_inconnu({ designation: 'lait demi 1L candia', prix_ttc: 119 }, cai);
  assert.equal(r.cree, false); assert.equal(r.similaires[0].code, 'LAIT1');
  assert.equal(api.articles_similaires({ designation: 'Candia lait' }, cai)[0].code, 'LAIT1');
  assert.equal(api.articles_similaires({ designation: 'Pneu tracteur' }, cai).length, 0, 'rien de ressemblant : création normale');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM articles WHERE provisoire = 1").get().n, 0, 'rien n\'a été créé');
  // 2. l'agent insiste (c'est un autre produit) : créé, vendu, puis l'acheteur constate le doublon et fusionne
  const p = api.pos_produit_inconnu({ designation: 'lait demi 1L candia', prix_ttc: 119, forcer: true, code_barre: '6130001119999' }, cai);
  assert.equal(p.cree, true);
  api.pos_valider_ticket({ lignes: [{ article_id: p.id, qte: 3 }], paiements: [{ mode: 'E', montant: 400 }] }, cai);
  const stock = (code) => api.stock_etat({}, admin).find((x) => x.code === code)?.qte;
  assert.equal(stock('LAIT1'), 20, 'avant fusion : le vrai produit n\'a pas vu ses 3 ventes');
  const f = api.article_fusionner({ source_id: p.id, cible_id: lait.id }, admin);
  assert.equal(f.lignes, 1);
  assert.equal(stock('LAIT1'), 17, 'après fusion : le stock est corrigé (20 − 3)');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM articles WHERE id = ?').get(p.id).n, 0, 'la fiche provisoire a disparu');
  assert.equal(db.prepare("SELECT article_id FROM codes_barres WHERE code = '6130001119999'").get().article_id, lait.id, 'l\'étiquette lue en caisse retrouvera le vrai article');
  assert.throws(() => api.article_fusionner({ source_id: lait.id, cible_id: lait.id }, admin), /autre article/);
  assert.throws(() => api.article_fusionner({ source_id: lait.id, cible_id: p.id }, admin), /introuvable/, 'on ne fusionne que des produits provisoires');
});

test('À commander : quantités proposées, fournisseur par ligne, erreur qui nomme l\'article, brouillons par fournisseur, fournisseur retenu', () => {
  const { api, admin, art, f1, f2, recevoir } = prepare();
  const a = art('A1', 10); const b = art('B1', 10); const s = art('S1', 10);     // S1 : jamais acheté, aucune fiche fournisseur
  recevoir(f1, a, 60, jour(5)); recevoir(f2, b, 25, jour(10));
  for (const x of [a, b, s]) api.stock_ajuster({ article_id: x.id, depot_id: 1, qte_reelle: 4 }, admin);
  const i = api.reappro_instance({}, admin);
  const A = i.articles.find((x) => x.code === 'A1'); const S = i.articles.find((x) => x.code === 'S1');
  assert.deepEqual([A.fournisseur_id, A.qte_proposee, A.prix, A.derniere_qte, A.brouillon], [f1.id, 60, 50, 60, false], 'proposé : la dernière quantité commandée à son fournisseur habituel');
  assert.deepEqual([S.etat, S.fournisseur_id, S.qte_proposee], ['sans_fournisseur', null, 16], 'sans historique : ce qu\'il faut pour atteindre le stock cible (2 × seuil − stock)');
  // refus nommant l'article, rien n'est créé
  assert.throws(() => api.reappro_commander({ lignes: [{ article_id: A.id, qte: 60, fournisseur_id: f1.id }, { article_id: S.id, qte: 16 }] }, admin), /Choisissez un fournisseur pour : Produit S1/);
  assert.throws(() => api.reappro_commander({ lignes: [] }, admin), /Rien à commander/);
  assert.throws(() => api.reappro_commander({ lignes: [{ article_id: A.id, qte: 5, fournisseur_id: 99999 }] }, admin), /invalide/);
  assert.equal(api.documents_liste({ domaine: 'A', type: 'CA' }, admin).length, 0);
  // création : un brouillon par fournisseur ; S1 est confié à F2 pour cette fois
  const r = api.reappro_commander({ lignes: [{ article_id: A.id, qte: 60, fournisseur_id: f1.id }, { article_id: b.id, qte: 30, fournisseur_id: f1.id }, { article_id: S.id, qte: 16, fournisseur_id: f2.id, prix: 45 }] }, admin);
  assert.equal(r.documents.length, 2); assert.equal(r.articles, 3);
  const docs = api.documents_liste({ domaine: 'A', type: 'CA' }, admin);
  assert.equal(docs.length, 2);
  const chezF1 = api.documents_lire({ id: r.documents.find((d) => d.fournisseur === 'Grossiste A').id }, admin);
  assert.deepEqual(chezF1.lignes.map((l) => [l.article_id, l.qte]).sort(), [[a.id, 60], [b.id, 30]].sort(), 'B1 habituellement chez F2 a été commandé chez F1 : choix de l\'acheteur respecté pour cette commande');
  assert.equal(chezF1.statut, 'brouillon');
  assert.equal(api.reappro_instance({}, admin).articles.find((x) => x.code === 'A1').brouillon, true, 'le brouillon est signalé');
  // le fournisseur retenu pour un article qui n'en avait pas ; les autres gardent leur fournisseur habituel
  assert.equal(api.article_details({ id: s.id }, admin).fournisseurs[0].tiers_id, f2.id);
  assert.equal(api.reappro_instance({}, admin).articles.find((x) => x.code === 'B1').fournisseur, 'Grossiste A', 'après la commande, l\'historique (brouillon compris) dit F1 pour B1');
  assert.throws(() => api.reappro_commander({ lignes: [{ article_id: A.id, qte: 5, fournisseur_id: f1.id }] }, api.login({ login: 'admin', mdp: 'admin' }) && { role: 'caissier' }), /Accès refusé|Non connecté/);
});
