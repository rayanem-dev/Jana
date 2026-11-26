import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

const jour = (n = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function prepare() {
  const db = ouvrirBase(':memory:');
  const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (d) => api.articles_enregistrer({ code: 'A' + Math.random().toString(36).slice(2, 6), designation_fr: 'Article', tva_id: tva, prix_achat: 50, prix_vente: 100, ...d }, admin);
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client' }, admin);
  const fourn = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Fournisseur' }, admin);
  const doc = (type, tiers, lignes, extra = {}) => api.documents_valider({ id: api.documents_enregistrer({ type, tiers_id: tiers.id, lignes: lignes.map((l) => ({ prix_ht: 100, tva_taux: 19, ...l })), ...extra }, admin).id }, admin);
  const stock = (a) => api.stock_etat({}, admin).find((x) => x.id === a.id)?.qte ?? api.articles_liste({}, admin).find((x) => x.id === a.id).stock;
  return { db, api, admin, art, client, fourn, doc, stock };
}

test('lots : premier périmé, premier sorti, répartition sur plusieurs lots', () => {
  const { api, admin, art, client, fourn, doc } = prepare();
  const a = art({ multi_lots: 1 });
  doc('BR', fourn, [{ article_id: a.id, qte: 5, prix_ht: 50, lot_numero: 'L-LOIN', lot_dlc: jour(60) }]);
  doc('BR', fourn, [{ article_id: a.id, qte: 5, prix_ht: 50, lot_numero: 'L-PROCHE', lot_dlc: jour(10) }]);
  doc('FA', client, [{ article_id: a.id, qte: 7 }]);
  const lots = api.lots_liste({ article_id: a.id }, admin);
  assert.deepEqual(lots.map((l) => [l.numero, l.stock]), [['L-PROCHE', 0], ['L-LOIN', 3]], 'le lot le plus proche part en premier');
  const p = api.peremptions({ jours: 90 }, admin);
  assert.deepEqual(p.map((x) => x.numero), ['L-LOIN']);
  assert.equal(p[0].valeur, 150);
});

test('lots : un lot périmé n\'est pas vendu, un lot précis peut être choisi', () => {
  const { api, admin, art, client, fourn, doc } = prepare();
  const a = art({ multi_lots: 1 });
  doc('BR', fourn, [{ article_id: a.id, qte: 5, prix_ht: 50, lot_numero: 'VIEUX', lot_dlc: jour(-3) }]);
  doc('BR', fourn, [{ article_id: a.id, qte: 2, prix_ht: 50, lot_numero: 'FRAIS', lot_dlc: jour(30) }]);
  assert.throws(() => doc('FA', client, [{ article_id: a.id, qte: 4 }]), /Stock périmé/);
  assert.doesNotThrow(() => doc('FA', client, [{ article_id: a.id, qte: 2 }]), 'le stock non périmé suffit');
  const perimes = api.peremptions({ jours: 0 }, admin);
  assert.equal(perimes.length, 1);
  assert.equal(perimes[0].perime, true);
  const vieux = api.lots_liste({ article_id: a.id }, admin).find((l) => l.numero === 'VIEUX');
  assert.throws(() => doc('FA', client, [{ article_id: a.id, qte: 1, lot_id: vieux.id }]), /périmé/);
  api.parametres_ecrire({ bloquer_perimes: '0' }, admin);
  assert.doesNotThrow(() => doc('FA', client, [{ article_id: a.id, qte: 1, lot_id: vieux.id }]));
});

test('lots : dévalider une vente remet les quantités dans les bons lots', () => {
  const { api, admin, art, client, fourn, doc } = prepare();
  const a = art({ multi_lots: 1 });
  doc('BR', fourn, [{ article_id: a.id, qte: 5, prix_ht: 50, lot_numero: 'A', lot_dlc: jour(10) }]);
  const fa = doc('FA', client, [{ article_id: a.id, qte: 3 }]);
  assert.equal(api.lots_liste({ article_id: a.id }, admin)[0].stock, 2);
  api.documents_devalider({ id: fa.id, motif: 'correction de test' }, admin);
  assert.equal(api.lots_liste({ article_id: a.id }, admin)[0].stock, 5);
});

test('numéros de série et garantie : entrée, vente, doublon, retour, annulation', () => {
  const { api, admin, art, client, fourn, doc } = prepare();
  const a = art({ suivi_serie: 1, garantie_mois: 12 });
  assert.throws(() => doc('BR', fourn, [{ article_id: a.id, qte: 2, prix_ht: 50, series: ['S1'] }]), /numéro\(s\) de série/);
  const br = doc('BR', fourn, [{ article_id: a.id, qte: 2, prix_ht: 50, series: 'S1\nS2' }]);
  assert.throws(() => doc('BR', fourn, [{ article_id: a.id, qte: 1, prix_ht: 50, series: ['S1'] }]), /déjà en stock/);
  assert.throws(() => doc('FA', client, [{ article_id: a.id, qte: 1, series: ['INCONNU'] }]), /introuvable/);
  const fa = doc('FA', client, [{ article_id: a.id, qte: 1, series: ['S1'] }]);
  const s1 = api.series_liste({ article_id: a.id, recherche: 'S1' }, admin)[0];
  assert.equal(s1.statut, 'vendu');
  assert.equal(s1.client, 'Client');
  assert.equal(s1.sous_garantie, true);
  assert.equal(s1.garantie_fin.slice(0, 4), String(Number(jour(0).slice(0, 4)) + 1));
  assert.throws(() => doc('FA', client, [{ article_id: a.id, qte: 1, series: ['S1'] }]), /introuvable/, 'déjà vendu');
  assert.throws(() => api.documents_devalider({ id: br.id, motif: 'correction de test' }, admin), /déjà été vendu/);
  api.documents_devalider({ id: fa.id, motif: 'correction de test' }, admin);
  assert.equal(api.series_liste({ article_id: a.id, statut: 'stock' }, admin).length, 2, 'la dévalidation remet le numéro en stock');
  const fa2 = doc('FA', client, [{ article_id: a.id, qte: 1, series: ['S2'] }]);
  assert.equal(api.series_liste({ article_id: a.id, statut: 'stock' }, admin).length, 1);
  const av = api.documents_transformer({ id: fa2.id, type: 'AV' }, admin);   // les numéros de série suivent la transformation
  assert.deepEqual(JSON.parse(av.lignes[0].series), ['S2']);
  api.documents_valider({ id: av.id }, admin);
  assert.equal(api.series_liste({ article_id: a.id, statut: 'stock' }, admin).length, 2, 'le retour client remet le numéro en stock');
});

test('kits : la vente d\'un kit sort ses composants, le coût est celui des composants', () => {
  const { api, admin, art, client, fourn, doc, stock } = prepare();
  const crayon = art({ code: 'CR', prix_achat: 10 });
  const gomme = art({ code: 'GO', prix_achat: 20 });
  doc('BR', fourn, [{ article_id: crayon.id, qte: 20, prix_ht: 10 }, { article_id: gomme.id, qte: 5, prix_ht: 20 }]);
  const kit = art({ code: 'KIT', prix_vente: 100 });
  api.kit_enregistrer({ id: kit.id, composants: [{ composant_id: crayon.id, qte: 3 }, { composant_id: gomme.id, qte: 1 }] }, admin);
  assert.equal(api.articles_liste({ recherche: 'KIT' }, admin)[0].stock, 5, 'limité par les gommes : min(20/3, 5/1)');
  assert.throws(() => api.kit_enregistrer({ id: crayon.id, composants: [{ composant_id: kit.id, qte: 1 }] }, admin), /lui-même/);
  assert.throws(() => doc('FA', client, [{ article_id: kit.id, qte: 6 }]), /Stock insuffisant pour « Article » \(composant/);
  doc('FA', client, [{ article_id: kit.id, qte: 2 }]);
  assert.equal(stock(crayon), 14);
  assert.equal(stock(gomme), 3);
  const m = api.rapport_marges({}, admin)[0];
  assert.equal(m.cout, 100, '2 kits x (3 x 10 + 1 x 20)');
  assert.equal(m.marge, 100);
});

test('droits de douane : coût d\'un achat import majoré', () => {
  const { api, admin, art, fourn, doc } = prepare();
  const a = art({ taux_dd: 10, taux_tsc: 5 });
  doc('BR', fourn, [{ article_id: a.id, qte: 10, prix_ht: 100 }], { import_douane: 1 });
  assert.equal(api.articles_liste({}, admin).find((x) => x.id === a.id).cmp, 115);
  const local = art({ taux_dd: 10 });
  doc('BR', fourn, [{ article_id: local.id, qte: 10, prix_ht: 100 }]);
  assert.equal(api.articles_liste({}, admin).find((x) => x.id === local.id).cmp, 100, 'un achat local n\'est pas majoré');
});

test('export comptable : écritures équilibrées, comptes paramétrés, avoirs inversés, règlements', () => {
  const { api, admin, art, client, fourn, doc } = prepare();
  const a = art({});
  doc('BR', fourn, [{ article_id: a.id, qte: 20, prix_ht: 50 }]);
  const fa = doc('FA', client, [{ article_id: a.id, qte: 2 }], { timbre_actif: 1 });
  api.reglements_enregistrer({ tiers_id: client.id, compte_id: 1, sens: 'E', montant: 100, documents: [{ document_id: fa.id, montant: 100 }] }, admin);
  const av = api.documents_transformer({ id: fa.id, type: 'AV' }, admin);
  assert.ok(av);
  const r = api.export_compta({}, admin);
  assert.equal(r.equilibre, true);
  const v = r.lignes.filter((l) => l.journal === 'VT');
  assert.equal(v.find((l) => l.compte === '411').debit, 238 + fa.timbre);
  assert.equal(v.find((l) => l.compte === '70001').credit, 200);
  assert.equal(v.find((l) => l.compte === '4454').credit, 38);
  assert.equal(r.lignes.filter((l) => l.journal === 'AC').find((l) => l.compte === '401').credit, 1190);
  const cash = r.lignes.filter((l) => l.journal === 'CA');
  assert.equal(cash.find((l) => l.compte === '530').debit, 100);
  assert.equal(cash.find((l) => l.compte === '411').credit, 100);
  assert.match(r.csv, /^date;journal;piece;compte;libelle;debit;credit/);
  api.parametres_ecrire({ compte_vente_ht: '701' }, admin);
  assert.ok(api.export_compta({}, admin).lignes.some((l) => l.compte === '701'));
});

test('étiquettes : code-barres, prix TTC selon le client', () => {
  const { api, admin, art } = prepare();
  const a = art({ code_barre: '6130001', prix_vente_gros: 80 });
  const g = api.tiers_enregistrer({ code: 'G1', type: 'C', nom_fr: 'Gros', categorie_prix: 'G' }, admin);
  assert.equal(api.etiquettes_donnees({ article_ids: [a.id] }, admin)[0].prix_ttc, 119);
  assert.equal(api.etiquettes_donnees({ article_ids: [a.id], tiers_id: g.id }, admin)[0].prix_ttc, 95.2);
  assert.equal(api.etiquettes_donnees({ article_ids: [a.id] }, admin)[0].code_barre, '6130001');
});
