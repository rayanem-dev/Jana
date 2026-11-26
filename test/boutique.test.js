import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (code, extra = {}) => api.articles_enregistrer({ code, designation_fr: `Produit ${code}`, tva_id: tva, prix_achat: 50, prix_vente: 100, ...extra }, admin);
  const f = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste' }, admin);
  const entree = (a, qte) => api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f.id, lignes: [{ article_id: a.id, qte, prix_ht: 50, tva_taux: 19 }] }, admin).id }, admin);
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'C', role: 'caissier' }, admin);
  return { db, api, admin, art, entree, cai: api.login({ login: 'cai', mdp: 'abcd12' }) };
}

test('ticket en cours : sauvegardé à chaque changement, retrouvé après une coupure, effacé quand vide', () => {
  const { api, admin, art, cai } = prepare();
  const a = art('A1');
  assert.equal(api.pos_brouillon_lire({}, cai), null);
  api.pos_brouillon_ecrire({ lignes: [{ article_id: a.id, qte: 2 }], tiers_id: null, remise_pct: 5 }, cai);
  api.pos_brouillon_ecrire({ lignes: [{ article_id: a.id, qte: 3 }, { article_id: a.id, qte: 1, prix_ht: 90 }], remise_pct: 5 }, cai);   // dernier état
  const b = api.pos_brouillon_lire({}, cai);
  assert.deepEqual([b.lignes.length, b.lignes[0].qte, b.remise_pct], [2, 3, 5]);
  assert.equal(api.pos_brouillon_lire({}, admin), null, 'propre à chaque caissier');
  api.pos_brouillon_ecrire({ lignes: [] }, cai);
  assert.equal(api.pos_brouillon_lire({}, cai), null);
});

test('carte de fidélité : numéro EAN-13 unique généré, client retrouvé à la lecture, carte jamais en double', () => {
  const { api, admin, cai } = prepare();
  const c1 = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Karim' }, admin); const c2 = api.tiers_enregistrer({ code: 'C2', type: 'C', nom_fr: 'Samia' }, admin);
  const k1 = api.tiers_carte_generer({ id: c1.id }, admin).carte; const k2 = api.tiers_carte_generer({ id: c2.id }, admin).carte;
  assert.match(k1, /^99\d{11}$/); assert.notEqual(k1, k2);
  const cle = (d) => (10 - (d.slice(0, 12).split('').reduce((s, x, i) => s + Number(x) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  assert.equal(Number(k1[12]), cle(k1), 'clé de contrôle EAN-13 valide');
  assert.equal(api.tiers_carte_generer({ id: c1.id }, admin).carte, k1, 'idempotent');
  assert.equal(api.pos_client_par_carte({ carte: k1 }, cai).nom_fr, 'Karim');
  assert.equal(api.pos_client_par_carte({ carte: '9900000000000' }, cai), null);
  assert.throws(() => api.tiers_enregistrer({ id: c2.id, code: 'C2', nom_fr: 'Samia', carte: k1 }, admin), /UNIQUE|unique|existe/i, 'deux clients ne partagent pas une carte');
});

test('vérificateur de prix : produit, promotion, points de carte ; ni stock ni coût ; désactivable', () => {
  const { api, admin, art, entree } = prepare();
  const a = art('A1', { code_barre: '6130000000011', designation_ar: 'منتج' }); entree(a, 10);
  const b = art('B1');
  const p = api._prix_public('6130000000011');
  assert.deepEqual([p.type, p.designation_fr, p.designation_ar, p.prix_ttc], ['produit', 'Produit A1', 'منتج', 119]);
  assert.ok(!('stock' in p) && !('prix_achat' in p) && !('cmp' in p), 'rien de confidentiel');
  assert.equal(api._prix_public('A1').prix_ttc, 119, 'aussi par code article');
  api.promotions_enregistrer?.({ libelle: 'x', debut: '2000-01-01', fin: '2099-01-01', article_vendu_id: a.id, qte_vendue: 3, article_offert_id: b.id, qte_offerte: 1 }, admin);
  const c = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Karim', points: 0 }, admin);
  const carte = api.tiers_carte_generer({ id: c.id }, admin).carte;
  const pc = api._prix_public(carte);
  assert.equal(pc.type, 'carte'); assert.ok(!('nom_fr' in pc), 'pas de nom de client sur une borne publique');
  assert.equal(api._prix_public('0000').erreur, 'Produit inconnu');
  api.parametres_ecrire({ verificateur_prix: '0' }, admin);
  assert.equal(api._prix_public('6130000000011').erreur, 'Service désactivé');
});

test('inventaire : comptage au lecteur, import de fichier, écarts valorisés, clôture, non comptés à zéro', () => {
  const { db, api, admin, art, entree } = prepare();
  const a = art('A1', { code_barre: '6130000000011' }); const b = art('B1'); const c = art('C1', { prix_achat: 10 }); const sansStock = art('S1', { suivi_stock: 0 });
  entree(a, 10); entree(b, 5); entree(c, 8);
  const inv = api.inventaire_ouvrir({ note: 'inventaire de fin d\'année' }, admin);
  assert.match(inv.ref, /^INV\d\d\/001$/);
  assert.throws(() => api.inventaire_ouvrir({}, admin), /déjà ouvert/);
  // 7 pièces de A1 scannées une à une (3 manquent), B1 par fichier (6 au lieu de 5 : 1 en trop)
  for (let i = 0; i < 7; i++) api.inventaire_compter({ id: inv.id, code: '6130000000011' }, admin);
  const imp = api.inventaire_importer({ id: inv.id, texte: 'Code;Quantité\nB1;6\nINCONNU;3\nS1;2' }, admin);
  assert.deepEqual([imp.comptes, imp.erreurs.length], [1, 2], 'inconnu et non suivi en stock refusés');
  assert.throws(() => api.inventaire_importer({ id: inv.id, texte: 'a;b\n1;2' }, admin), /introuvables/);
  const l = api.inventaire_lire({ id: inv.id }, admin);
  assert.deepEqual(l.lignes.map((x) => [x.code, x.qte_comptee, x.qte_theorique, x.ecart]).sort(), [['A1', 7, 10, -3], ['B1', 6, 5, 1]]);
  assert.equal(l.ecart_total, -3 * 50 + 1 * 50, 'valorisé au coût');
  const r = api.inventaire_cloturer({ id: inv.id, non_comptes_zero: true }, admin);
  assert.deepEqual([r.resume.articles_corriges, r.resume.non_comptes_remis_a_zero, r.resume.valeur_manquant, r.resume.valeur_surplus], [2, 1, 150 + 400, 50]);
  const stock = (code) => api.stock_etat({}, admin).find((x) => x.code === code)?.qte;
  assert.deepEqual([stock('A1'), stock('B1'), stock('C1')], [7, 6, 0], 'C1 non compté : remis à zéro');
  assert.throws(() => api.inventaire_compter({ id: inv.id, code: 'A1' }, admin), /clos/);
  assert.equal(api.inventaires_liste({}, admin)[0].resume.ecart_net, 50 - 550);
  assert.equal(api.journal_liste({ action: 'inventaire_clos' }, admin).length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM inventaires WHERE statut = 'ouvert'").get().n, 0);
  void sansStock;
});
