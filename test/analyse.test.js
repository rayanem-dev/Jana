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

test('trésorerie : recettes, dépenses, flux et chèques cohérents avec le solde des comptes', () => {
  const { api, admin, a, cai, db } = prepare();
  api.pos_ouvrir({ fond: 0 }, cai);
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 238 }] }, cai);   // 238 en espèces
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client' }, admin);
  const fac = api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [{ article_id: a.id, qte: 3, prix_ht: 100, tva_taux: 19 }] }, admin).id }, admin);
  api.reglements_enregistrer({ tiers_id: client.id, compte_id: 1, sens: 'E', mode: 'C', num_piece: 'CHQ-001', montant: 357, documents: [{ document_id: fac.id, montant: 357 }] }, admin);     // chèque 357
  api.charge_ajouter({ designation: 'Loyer', montant: 100, type: 'loyer', compte_id: 1 }, cai);
  const r = api.rapport_recettes({ par: 'mode' }, admin);
  assert.equal(r.total, 595); assert.deepEqual(r.lignes.map((l) => [l.libelle, l.montant]).sort(), [['C', 357], ['E', 238]]);
  assert.equal(api.rapport_recettes({ par: 'jour' }, admin).lignes.length, 1);
  assert.ok(api.rapport_recettes({ par: 'compte' }, admin).lignes[0].libelle);
  const d = api.rapport_depenses({ par: 'categorie' }, admin);
  assert.equal(d.total, d.lignes.reduce((t, l) => t + l.montant, 0)); assert.equal(d.lignes.find((l) => l.cle === 'loyer').montant, 100);
  const f = api.rapport_flux({}, admin);
  const solde = api.compte_solde({ id: 1 });
  assert.equal(f.cloture, solde, 'le solde de clôture du flux est celui du compte');
  assert.equal(f.total_entrees - f.total_sorties, f.cloture - f.ouverture);
  const ch = api.rapport_cheques({}, admin);
  assert.deepEqual([ch.recus, ch.emis, ch.lignes.length, ch.lignes[0].num_piece], [357, 0, 1, 'CHQ-001']);
  assert.throws(() => api.rapport_recettes({}, cai), /Accès refusé/, 'la caisse ne voit pas la trésorerie');
  assert.throws(() => api.rapport_recettes({ par: 'xx' }, admin), /inconnu/);
  void db;
});

test('chèques : suivi reçu → remis → encaissé, impayé avec annulation de son effet, échéance, historique', () => {
  const { api, admin, a, cai } = prepare();
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client' }, admin);
  const facture = () => api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', tiers_id: client.id, lignes: [{ article_id: a.id, qte: 3, prix_ht: 100, tva_taux: 19 }] }, admin).id }, admin);   // 357 TTC
  const soldeClient = () => api.tiers_solde({ id: client.id }, admin).solde; const soldeCompte = () => api.compte_solde({ id: 1 });
  const f1 = facture(); const f2 = facture();
  const avantClient = soldeClient(); const avantCompte = soldeCompte();
  const cheque = (fac, piece, extra = {}) => api.reglements_enregistrer({ tiers_id: client.id, compte_id: 1, sens: 'E', mode: 'C', num_piece: piece, montant: 357, documents: [{ document_id: fac.id, montant: 357 }], ...extra }, admin);
  const c1 = cheque(f1, 'CHQ-1', { cheque_echeance: '2020-01-01', cheque_banque: 'BNA' });
  assert.equal(c1.cheque_statut, 'recu', 'un chèque saisi est « reçu » d\'office');
  assert.equal(api.documents_lire({ id: f1.id }, admin).reste, 0, 'la facture est payée par le chèque');
  const ligne = () => api.cheques_liste({}, admin).find((x) => x.id === c1.id);
  assert.deepEqual([ligne().statut, ligne().echeance, ligne().banque, ligne().echu], ['recu', '2020-01-01', 'BNA', true]);
  assert.deepEqual(api.cheques_resume({}, admin).echus, { nb: 1, montant: 357 });
  assert.throws(() => api.cheque_statut({ id: c1.id, statut: 'recu' }, admin), /Statut inconnu/);
  assert.throws(() => api.cheque_statut({ id: c1.id, statut: 'n\'importe quoi' }, admin), /Statut inconnu/);
  assert.equal(api.cheque_statut({ id: c1.id, statut: 'remis', note: 'bordereau 12' }, admin).statut, 'remis');
  assert.throws(() => api.reglements_supprimer({ id: c1.id }, admin), /suivi/, 'un chèque remis ne se supprime plus');
  assert.equal(api.cheque_statut({ id: c1.id, statut: 'encaisse' }, admin).statut, 'encaisse');
  assert.throws(() => api.cheque_statut({ id: c1.id, statut: 'remis' }, admin), /ne peut pas passer/, 'pas de retour en arrière');
  assert.throws(() => api.cheque_modifier({ id: c1.id, echeance: '2030-01-01' }, admin), /déjà encaissé/);
  assert.deepEqual(api.cheque_historique({ id: c1.id }, admin).map((h) => h.statut), ['recu', 'remis', 'encaisse']);
  assert.equal(api.cheques_resume({}, admin).a_encaisser.nb, 0);
  // un second chèque, sans banque : la remise exige la banque ; puis il revient impayé
  const c2 = cheque(f2, 'CHQ-2');
  assert.throws(() => api.cheque_statut({ id: c2.id, statut: 'remis' }, admin), /banque/);
  assert.equal(api.cheque_modifier({ id: c2.id, echeance: '2030-05-05', banque: 'CPA' }, admin).echeance, '2030-05-05');
  assert.equal(api.cheques_resume({}, admin).a_encaisser.montant, 357);
  assert.equal(soldeClient(), avantClient - 714 + 0, 'les deux chèques ont soldé les deux factures');
  const apres = api.cheque_statut({ id: c2.id, statut: 'impaye', note: 'sans provision' }, admin);
  assert.equal(apres.statut, 'impaye');
  assert.equal(api.documents_lire({ id: f2.id }, admin).reste, 357, 'la facture redevient à payer');
  assert.equal(soldeClient(), avantClient - 357, 'le client redoit le chèque impayé');
  assert.equal(soldeCompte(), avantCompte + 357, 'seul le chèque encaissé reste sur le compte');
  assert.deepEqual(api.cheques_liste({}, admin).map((x) => x.statut).sort(), ['encaisse', 'impaye'], 'la contre-écriture n\'est pas un chèque de plus');
  assert.deepEqual([api.cheques_resume({}, admin).impayes.nb, api.cheques_resume({}, admin).impayes.montant], [1, 357]);
  assert.equal(api.rapport_cheques({}, admin).impayes, 357);
  assert.ok(api.analyse_tableau({}, admin).alertes.cheques, 'l\'alerte chèques figure au tableau de bord');
  assert.throws(() => api.cheque_statut({ id: c2.id, statut: 'encaisse' }, admin), /ne peut pas passer/);
  assert.throws(() => api.cheques_liste({}, cai), /Accès refusé/, 'la caisse n\'a pas la trésorerie');
  assert.throws(() => api.reglements_enregistrer({ compte_id: 1, sens: 'E', mode: 'C', montant: 10, cheque_echeance: 'demain' }, admin), /échéance invalide/);
});

test('caisse par vendeur : tickets, panier, remises, annulations, encaissements, écarts, regroupements et droits', () => {
  const { api, admin, a, b, cai, cai2, db } = prepare();
  api.users_enregistrer({ login: 'resp', mdp: 'abcd12', nom: 'Responsable', role: 'ventes' }, admin);
  const sup = { login: 'resp', mdp: 'abcd12' };
  api.pos_ouvrir({ fond: 100 }, cai); api.pos_ouvrir({ fond: 100 }, cai2);
  const t1 = api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 238 }] }, cai).document;                               // 200 HT, 238 TTC
  api.pos_valider_ticket({ lignes: [{ article_id: b.id, qte: 5 }], remise_pct: 10, paiements: [{ mode: 'E', montant: 214.2 }], superviseur: sup }, cai);             // 200 - 10 % = 180 HT, 214,20 TTC
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], paiements: [{ mode: 'E', montant: 119 }] }, cai2);                                                 // 100 HT, 119 TTC
  api.pos_annuler_ticket({ id: t1.id, superviseur: sup }, cai);                                                                                                         // annulation du premier ticket de cai
  const sessions = db.prepare('SELECT id, user_id FROM sessions_caisse ORDER BY id').all();
  const bilan = api.pos_bilan({ id: sessions[0].id }, cai);
  api.pos_cloturer({ especes_comptees: bilan.especes_attendues - 5 }, cai);                                                                                             // écart de −5 pour cai

  const r = api.rapport_caisse({}, admin);
  const sara = r.lignes.find((l) => l.vendeur === 'Sara'); const omar = r.lignes.find((l) => l.vendeur === 'Omar');
  assert.deepEqual([sara.tickets, sara.ca_ht, sara.ca_ttc, sara.panier], [2, 380, 452.2, 226.1]);
  assert.deepEqual([sara.remises, sara.taux_remise, sara.annulations, sara.montant_annul], [20, 5, 1, 238]);
  assert.deepEqual([sara.sessions, sara.ecart, sara.sessions_ecart], [1, -5, 1]);
  assert.equal(sara.especes, 214.2, 'les espèces encaissées, nettes du remboursement de l\'annulation');
  assert.deepEqual([omar.tickets, omar.ca_ttc, omar.especes, omar.ecart, omar.sessions_ecart], [1, 119, 119, 0, 0]);
  assert.equal(r.lignes[0].vendeur, 'Sara', 'classé par chiffre d\'affaires décroissant');
  assert.deepEqual([r.total.tickets, r.total.ca_ttc, r.total.panier, r.total.annulations], [3, 571.2, 190.4, 1]);
  assert.equal(sara.marge, 380 - (2 * 50 + 5 * 20), 'marge sur les tickets de la vendeuse (hors annulation, comptée à part)');
  // regroupements et filtre
  assert.equal(api.rapport_caisse({ par: 'jour' }, admin).lignes.length, 1);
  assert.equal(api.rapport_caisse({ par: 'jour' }, admin).lignes[0].tickets, 3);
  assert.equal(api.rapport_caisse({ par: 'vendeur_jour' }, admin).lignes.length, 2);
  assert.deepEqual(api.rapport_caisse({ user_id: cai2.id }, admin).lignes.map((l) => l.vendeur), ['Omar']);
  assert.throws(() => api.rapport_caisse({ par: 'xx' }, admin), /inconnu/);
  // droits : la caisse ne voit pas le travail des autres ; sans « marges », pas de marge
  assert.throws(() => api.rapport_caisse({}, cai), /Accès refusé/);
  const ven = api.login({ login: 'resp', mdp: 'abcd12' });
  api.users_enregistrer({ id: ven.id, login: 'resp', nom: 'Responsable', role: 'ventes' }, admin);
  api.acces_ecrire({ id: ven.id, modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:ventes').modules, droits: { voir_ca: true, marges: false }, plafonds: {}, depots: [] }, admin);
  const sansMarge = api.rapport_caisse({}, api.login({ login: 'resp', mdp: 'abcd12' }));
  assert.equal(sansMarge.lignes[0].marge, null);
});

test('rapports de stock : mouvements et fiche d\'un article, ruptures, péremptions, séries, ABC, pertes', () => {
  const { api, admin, a, b, cai, db } = prepare();
  const jour = (n = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client' }, admin);
  const fourn = db.prepare("SELECT id FROM tiers WHERE type = 'F'").get();
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const doc = (type, tiers, lignes) => api.documents_valider({ id: api.documents_enregistrer({ type, tiers_id: tiers.id, lignes: lignes.map((l) => ({ prix_ht: 100, tva_taux: 19, ...l })) }, admin).id }, admin);
  // stock : A1 = 20 reçus, 8 vendus, 3 perdus, un ajustement de +1 ; B1 = 10 reçus, 10 vendus (rupture)
  doc('FA', client, [{ article_id: a.id, qte: 8, prix_ht: 100 }]); doc('FA', client, [{ article_id: b.id, qte: 10, prix_ht: 40 }]);
  api.perte_declarer({ article_id: a.id, qte: 3, type: 'casse' }, admin);
  api.stock_ajuster({ article_id: a.id, depot_id: 1, qte_reelle: 10, note: 'Inventaire' }, admin);      // 20 - 8 - 3 = 9 → 10 : +1
  const mv = api.rapport_stock_mouvements({ article_id: a.id }, admin);
  assert.deepEqual(mv.lignes.map((l) => l.origine), ['achat', 'vente', 'perte', 'ajustement']);
  assert.deepEqual([mv.ouverture, mv.cloture, mv.total_entrees, mv.total_sorties], [0, 10, 21, 11]);
  assert.deepEqual(mv.lignes.map((l) => l.solde), [20, 12, 9, 10], 'solde progressif de la fiche de stock');
  assert.equal(api.rapport_stock_mouvements({}, admin).lignes.every((l) => l.solde === null), true, 'sans article : pas de solde');
  assert.deepEqual(api.rapport_stock_mouvements({ du: jour(1), au: jour(2) }, admin).lignes, [], 'période sans mouvement');
  // ruptures
  const ru = api.rapport_stock_ruptures({}, admin);
  assert.equal(ru.lignes.find((l) => l.code === 'B1').etat, 'rupture');
  assert.equal(ru.lignes.find((l) => l.code === 'B1').vendu_30j, 10);
  assert.equal(ru.nb_ruptures, 1);
  api.articles_enregistrer({ id: a.id, code: 'A1', designation_fr: 'Produit A', tva_id: tva, prix_achat: 50, prix_vente: 100, seuil_alerte: 20 }, admin);
  const ru2 = api.rapport_stock_ruptures({}, admin);
  assert.deepEqual([ru2.lignes.find((l) => l.code === 'A1').etat, ru2.lignes.find((l) => l.code === 'A1').manque, ru2.nb_sous_seuil], ['sous_seuil', 10, 1]);
  // péremptions et séries
  const l = api.articles_enregistrer({ code: 'LOT1', designation_fr: 'Yaourt', tva_id: tva, prix_achat: 50, prix_vente: 100, multi_lots: 1 }, admin);
  doc('BR', fourn, [{ article_id: l.id, qte: 5, prix_ht: 50, lot_numero: 'VIEUX', lot_dlc: jour(-3) }]); doc('BR', fourn, [{ article_id: l.id, qte: 2, prix_ht: 50, lot_numero: 'FRAIS', lot_dlc: jour(30) }]);
  const pe = api.rapport_peremptions({ jours: 60 }, admin);
  assert.deepEqual([pe.lignes.length, pe.nb_perimes, pe.valeur_perimes, pe.valeur_a_venir], [2, 1, 250, 100]);
  assert.equal(pe.lignes[0].numero, 'VIEUX'); assert.ok(pe.lignes[0].jours_restants < 0);
  assert.equal(api.rapport_peremptions({ jours: 5 }, admin).lignes.length, 1, 'l\'horizon limite aux lots proches');
  const sr = api.articles_enregistrer({ code: 'SER1', designation_fr: 'Téléphone', tva_id: tva, prix_achat: 50, prix_vente: 100, suivi_serie: 1, garantie_mois: 12 }, admin);
  doc('BR', fourn, [{ article_id: sr.id, qte: 2, prix_ht: 50, series: 'S1\nS2' }]); doc('FA', client, [{ article_id: sr.id, qte: 1, series: ['S1'] }]);
  const se = api.rapport_series({}, admin);
  assert.deepEqual([se.en_stock, se.vendus, se.sous_garantie], [1, 1, 1]);
  assert.equal(api.rapport_series({ statut: 'vendu' }, admin).lignes[0].client, 'Client');
  // ABC : A1 (800) fait le gros du chiffre d'affaires, B1 (400) vient ensuite
  const abc = api.rapport_abc({}, admin);
  assert.equal(abc.lignes[0].code, 'A1'); assert.equal(abc.lignes[0].classe, 'A'); assert.equal(abc.total, abc.lignes.reduce((t, x) => t + x.valeur, 0));
  assert.equal(abc.lignes.at(-1).cumul, 100);
  assert.equal(api.rapport_abc({ critere: 'qte' }, admin).lignes[0].code, 'B1', 'par quantité, B1 (10) devance A1 (8)');
  assert.throws(() => api.rapport_abc({ critere: 'xx' }, admin), /inconnu/);
  // pertes
  const pt = api.rapport_pertes({}, admin);
  assert.deepEqual([pt.lignes[0].libelle, pt.lignes[0].qte, pt.lignes[0].valeur, pt.total], ['casse', 3, 150, 150]);
  assert.equal(api.rapport_pertes({ par: 'article' }, admin).lignes[0].libelle, 'Produit A');
  // droits : la caisse n'a pas le stock ; sans voir_prix_achat, pas de valeurs
  assert.throws(() => api.rapport_stock_mouvements({}, cai), /Accès refusé/);
  api.users_enregistrer({ login: 'mag', mdp: 'abcd12', nom: 'Mag', role: 'stock' }, admin);
  const mag = api.login({ login: 'mag', mdp: 'abcd12' }); const id = db.prepare("SELECT id FROM users WHERE login = 'mag'").get().id;
  api.acces_ecrire({ id, modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:stock').modules, droits: { voir_prix_achat: false }, plafonds: {}, depots: [] }, admin);
  const m2 = api.login({ login: 'mag', mdp: 'abcd12' });
  assert.equal(api.rapport_peremptions({}, m2).valeur_perimes, null); assert.equal(api.rapport_pertes({}, m2).total, null);
  assert.throws(() => api.rapport_abc({}, m2), /Accès refusé/, 'le chiffre d\'affaires reste réservé');
  void mag;
});
