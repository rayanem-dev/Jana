import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { lireCsv } from '../core/csv.js';

const prepare = () => { const db = ouvrirBase(':memory:'); const api = creerApi(db); return { db, api, admin: api.login({ login: 'admin', mdp: 'admin' }) }; };

test('CSV : séparateurs, guillemets, BOM, lignes vides, tableau collé depuis Excel', () => {
  assert.deepEqual(lireCsv('﻿a;b\r\n1;"x;y"\r\n\r\n2;"he said ""hi"""').lignes, [['1', 'x;y'], ['2', 'he said "hi"']]);
  assert.equal(lireCsv('a,b\n1,2').separateur, ',');
  assert.equal(lireCsv('code\tnom\n1\tPain').separateur, '\t');
  assert.deepEqual(lireCsv('').colonnes, []);
});

test('import : colonnes reconnues, aperçu sans écriture, import, familles créées, TTC → HT', () => {
  const { db, api, admin } = prepare();
  const txt = 'Code barre;Désignation;Famille;Prix TTC;TVA\n6130000000011;Lait 1 L;Laitiers;119;19\n6130000000028;Pain;Boulangerie;"11,90";19\n;sans code;Divers;5;19\n6130000000035;;Laitiers;5;19';
  const n0 = db.prepare('SELECT COUNT(*) n FROM articles').get().n;
  const ap = api.articles_importer({ texte: txt, simulation: true, options: { prix_ttc: true } }, admin);
  assert.equal(ap.mapping.code_barre, 0); assert.equal(ap.mapping.designation_fr, 1); assert.equal(ap.mapping.prix_vente, 3);
  assert.deepEqual([ap.crees, ap.erreurs.length, ap.familles_creees], [2, 2, 2]);
  assert.deepEqual(ap.erreurs.map((e) => e.ligne), [4, 5]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM articles').get().n, n0, 'l\'aperçu n\'écrit rien');
  const r = api.articles_importer({ texte: txt, options: { prix_ttc: true } }, admin);
  assert.equal(r.crees, 2);
  const lait = db.prepare("SELECT * FROM articles WHERE code = '6130000000011'").get();
  assert.equal(lait.code_barre, '6130000000011'); assert.equal(lait.prix_vente, 100, '119 TTC = 100 HT à 19 %');
  assert.equal(db.prepare('SELECT nom_fr FROM familles WHERE id = ?').get(lait.famille_id).nom_fr, 'Laitiers');
  // relance : les existants sont ignorés, ou mis à jour sur demande
  assert.equal(api.articles_importer({ texte: txt, options: { prix_ttc: true } }, admin).ignores, 2);
  const maj = api.articles_importer({ texte: 'code barre;designation;prix ttc\n6130000000011;Lait demi 1 L;238', options: { prix_ttc: true, maj: 'mettre_a_jour' } }, admin);
  assert.equal(maj.mis_a_jour, 1);
  assert.equal(db.prepare("SELECT prix_vente, designation_fr FROM articles WHERE code = '6130000000011'").get().prix_vente, 200);
});

test('import : en-têtes « Désignation arabe » / « Nom en arabe » reconnus', () => {
  const { db, api, admin } = prepare();
  const r = api.articles_importer({ texte: 'Code barre\tDésignation\tDésignation arabe\tPrix TTC\n6139999000011\tConfiture\tمربى\t240', options: { prix_ttc: true } }, admin);
  assert.equal(r.crees, 1); assert.equal(r.mapping.designation_ar, 2); assert.equal(r.mapping.designation_fr, 1);
  assert.equal(db.prepare("SELECT designation_ar FROM articles WHERE code = '6139999000011'").get().designation_ar, 'مربى');
});

test('import : désignation arabe seule, code-barres abîmé par Excel, droits, fichier vide', () => {
  const { db, api, admin } = prepare();
  const r = api.articles_importer({ texte: 'code_barre;designation_ar;prix\n6131111111110;حليب 1 لتر;120\n6,13E+12;خبز;10', options: {} }, admin);
  assert.equal(r.crees, 1); assert.match(r.erreurs[0].message, /abîmé par Excel/);
  const a = db.prepare("SELECT designation_fr, designation_ar FROM articles WHERE code = '6131111111110'").get();
  assert.equal(a.designation_ar, 'حليب 1 لتر'); assert.equal(a.designation_fr, 'حليب 1 لتر', 'à défaut de français, l\'arabe sert aussi de désignation');
  assert.throws(() => api.articles_importer({ texte: '' }, admin), /vide/);
  assert.throws(() => api.articles_importer({ texte: 'a;b\n1;2' }, admin), /colonne/);
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'C', role: 'caissier' }, admin);
  assert.throws(() => api.articles_importer({ texte: 'code;designation\n1;x' }, api.login({ login: 'cai', mdp: 'abcd12' })), /refusé/);
});

test('catalogue de démarrage : 875 produits, codes internes préfixés, prix TTC conservés, relance sans doublon', () => {
  const { db, api, admin } = prepare();
  assert.equal(api.catalogue_demarrage_info({}, admin).produits, 875);
  const sim = api.catalogue_demarrage_importer({ simulation: true }, admin);
  assert.equal(sim.crees, 875); assert.equal(sim.erreurs.length, 0);
  const r = api.catalogue_demarrage_importer({ appliquer_prix: true }, admin);
  assert.equal(r.crees, 875);
  const n = db.prepare("SELECT COUNT(*) n FROM articles WHERE code <> 'DIVERS'").get().n; assert.equal(n, 875);
  const interne = db.prepare("SELECT * FROM articles WHERE code = 'P006045'").get();
  assert.ok(interne && !interne.code_barre, 'code interne : code seulement, pas de code-barres');
  const ean = db.prepare("SELECT * FROM articles WHERE code = '6130234004926'").get();
  assert.equal(ean.code_barre, '6130234004926'); assert.equal(Math.round(ean.prix_vente * 1.19 * 100) / 100, 180, 'le prix TTC affiché reste 180 DA');
  assert.equal(api.catalogue_demarrage_importer({}, admin).ignores, 875, 'relance : tout est ignoré');
  const sans = (() => { const d2 = ouvrirBase(':memory:'); const a2 = creerApi(d2); a2.catalogue_demarrage_importer({ appliquer_prix: false }, a2.login({ login: 'admin', mdp: 'admin' })); return d2.prepare("SELECT MAX(prix_vente) m FROM articles").get().m; })();
  assert.equal(sans, 0, 'sans prix indicatifs : tous les prix à zéro');
});

test('import de clients et fournisseurs : colonnes reconnues, codes automatiques, soldes de reprise, doublons ignorés', () => {
  const { db, api, admin } = prepare();
  const txt = 'Nom;Téléphone;Adresse;Ville;NIF;Solde;Plafond\nSupérette Nour;0550 11 22 33;12 rue Didouche;Alger;001234567890123;15 000,50;100000\nKarim Benali;0661 00 00 01;;Oran;;-2500;\n;sans nom;;;;;\nSupérette Nour;0550 11 22 33;;;;;';
  const ap = api.tiers_importer({ texte: txt, simulation: true, options: { type: 'C' } }, admin);
  assert.equal(ap.mapping.nom_fr, 0); assert.equal(ap.mapping.tel, 1); assert.equal(ap.mapping.mf, 4); assert.equal(ap.mapping.solde_initial, 5);
  assert.deepEqual([ap.crees, ap.ignores, ap.erreurs.length], [2, 1, 1]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tiers WHERE code <> 'COMPTOIR'").get().n, 0, 'l\'aperçu n\'écrit rien');
  const r = api.tiers_importer({ texte: txt, options: { type: 'C' } }, admin);
  assert.equal(r.crees, 2);
  const nour = db.prepare("SELECT * FROM tiers WHERE nom_fr = 'Supérette Nour'").get();
  assert.deepEqual([nour.code, nour.type, nour.solde_initial, nour.solde_max, nour.mf, nour.ville], ['C0001', 'C', 15000.5, 100000, '001234567890123', 'Alger']);
  assert.equal(api.tiers_solde({ id: nour.id }, admin).solde, 15000.5, 'le solde de reprise est pris en compte');
  assert.equal(db.prepare("SELECT code FROM tiers WHERE nom_fr = 'Karim Benali'").get().code, 'C0002');
  assert.equal(db.prepare("SELECT solde_initial FROM tiers WHERE nom_fr = 'Karim Benali'").get().solde_initial, -2500, 'avance du client (solde négatif)');
  // fournisseurs : numérotation propre
  const f = api.tiers_importer({ texte: 'Raison sociale;Code\nGrossiste Sud;F77\nLaiterie du Centre;', options: { type: 'F' } }, admin);
  assert.equal(f.crees, 2);
  assert.deepEqual(db.prepare("SELECT code, type FROM tiers WHERE nom_fr IN ('Grossiste Sud','Laiterie du Centre') ORDER BY id").all().map((x) => [x.code, x.type]), [['F77', 'F'], ['F0078', 'F']]);
  // mise à jour sur demande
  const m = api.tiers_importer({ texte: 'nom;tel\nSupérette Nour;0770 99 99 99', options: { type: 'C', maj: 'mettre_a_jour' } }, admin);
  assert.equal(m.mis_a_jour, 1); assert.equal(db.prepare('SELECT tel FROM tiers WHERE id = ?').get(nour.id).tel, '0770 99 99 99');
  assert.throws(() => api.tiers_importer({ texte: 'a;b\n1;2' }, admin), /nom/);
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'C', role: 'caissier' }, admin);
  assert.throws(() => api.tiers_importer({ texte: 'nom\nX', options: { type: 'C' } }, api.login({ login: 'cai', mdp: 'abcd12' })), /refusé/);
  assert.ok(api.journal_liste({ action: 'import_tiers' }, admin).length >= 1);
});
