import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (code, pa = 50, pv = 100) => api.articles_enregistrer({ code, designation_fr: `Produit ${code}`, tva_id: tva, prix_achat: pa, prix_vente: pv }, admin);
  const f = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste' }, admin);
  const client = api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client crédit' }, admin);
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'Caissier', role: 'caissier' }, admin);
  api.users_enregistrer({ login: 'cai2', mdp: 'abcd12', nom: 'Caissier 2', role: 'caissier' }, admin);
  const a = art('A1'); const b = art('B1', 20, 40);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f.id, lignes: [{ article_id: a.id, qte: 20, prix_ht: 50, tva_taux: 19 }, { article_id: b.id, qte: 10, prix_ht: 20, tva_taux: 19 }] }, admin).id }, admin);
  return { db, api, admin, a, b, client, cai: api.login({ login: 'cai', mdp: 'abcd12' }), cai2: api.login({ login: 'cai2', mdp: 'abcd12' }) };
}

test('charges, pertes et coffre : le tiroir, le stock et le coffre suivent', () => {
  const { db, api, admin, a, cai } = prepare();
  api.pos_ouvrir({ fond: 1000 }, cai);
  const v = api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 238 }] }, cai);
  assert.equal(v.document.net_a_payer, 238);
  api.charge_ajouter({ designation: 'Livraison pain', montant: 200, type: 'transport' }, cai);               // payé avec le tiroir
  api.coffre_mouvement({ sens: 'E', montant: 500, contrepartie: 'caisse', note: 'versement au coffre' }, cai);   // 500 du tiroir vers le coffre
  let b = api.pos_bilan({ id: db.prepare('SELECT id FROM sessions_caisse').get().id }, cai);
  assert.deepEqual([b.charges, b.coffre_vers, b.especes_attendues], [200, 500, 1000 + 238 - 200 - 500], 'tiroir = fond + espèces − dépense − versement au coffre');
  assert.equal(api.coffre_solde({}, cai).solde, 500);
  assert.throws(() => api.coffre_mouvement({ sens: 'S', montant: 900, contrepartie: 'autre' }, cai), /insuffisant/);
  api.coffre_mouvement({ sens: 'S', montant: 100, contrepartie: 'caisse' }, cai);                                // 100 repris au coffre pour le fond
  b = api.pos_bilan({ id: b.id }, cai);
  assert.equal(b.especes_attendues, 1000 + 238 - 200 - 500 + 100);
  // perte : le stock baisse et la valeur est au coût
  const stock0 = api.stock_etat({}, admin).find((x) => x.code === 'A1').qte;
  api.users_enregistrer({ login: 'mag', mdp: 'abcd12', nom: 'Magasinier', role: 'stock' }, admin);
  const mag = api.login({ login: 'mag', mdp: 'abcd12' });
  const p = api.perte_declarer({ article_id: a.id, qte: 3, type: 'casse', note: 'palette tombée' }, mag);
  assert.equal(p.valeur, 150); assert.equal(api.stock_etat({}, admin).find((x) => x.code === 'A1').qte, stock0 - 3);
  assert.throws(() => api.perte_declarer({ article_id: a.id, qte: 0 }, mag), /Quantité/);
  assert.throws(() => api.perte_declarer({ article_id: a.id, qte: 1, type: 'autre chose' }, mag), /inconnu/);
  // charge : suppression réservée à l'administrateur avec motif
  const c = api.charges_liste({}, admin)[0];
  assert.throws(() => api.charge_supprimer({ id: c.id, motif: 'erreur' }, cai), /refusé|Accès/);
  assert.throws(() => api.charge_supprimer({ id: c.id, motif: 'x' }, admin), /Motif/);
  api.charge_supprimer({ id: c.id, motif: 'saisie en double' }, admin);
  assert.equal(api.journal_liste({ action: 'charge_supprimee' }, admin).length, 1);
});

test('état Z de la journée : ventes, modes, TVA, crédit, achats, charges, pertes, coffre, écart', () => {
  const { db, api, admin, a, b, client, cai, cai2 } = prepare();
  api.pos_ouvrir({ fond: 1000 }, cai);
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 238 }] }, cai);                                    // anonyme, espèces
  api.pos_valider_ticket({ lignes: [{ article_id: b.id, qte: 5 }], tiers_id: client.id, paiements: [{ mode: 'E', montant: 100 }] }, cai);             // client : 238 dont 100 payés → crédit 138
  api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], paiements: [{ mode: 'B', montant: 119 }] }, cai);                                    // carte
  api.charge_ajouter({ designation: 'Électricité', montant: 300, type: 'electricite' }, cai);
  api.coffre_mouvement({ sens: 'E', montant: 400, contrepartie: 'caisse' }, cai);
  api.perte_declarer({ article_id: b.id, qte: 4, type: 'perime' }, admin);
  const sid = db.prepare('SELECT id FROM sessions_caisse').get().id;
  const attendu = api.pos_bilan({ id: sid }, cai).especes_attendues;
  assert.equal(attendu, 1000 + 238 + 100 - 300 - 400);
  api.pos_cloturer({ especes_comptees: attendu - 5 }, cai);                                  // 5 DA manquent
  const z = api.etat_z({}, cai);
  assert.deepEqual([z.tickets, z.ventes_total, z.ventes_anonymes, z.ventes_clients], [3, 595, 357, 238]);
  assert.deepEqual([z.par_mode.E, z.par_mode.B], [338, 119]);
  assert.equal(z.credit_clients, 138);
  assert.deepEqual(z.tva.map((x) => [x.taux, x.base_ht, x.tva]), [[19, 500, 95]], 'TVA collectée par taux');
  assert.deepEqual([z.charges, z.pertes, z.coffre_entrees, z.coffre_solde], [300, 80, 400, 400]);
  assert.equal(z.achats, 1428, 'bon de réception du jour : (20×50 + 10×20) + 19 % de TVA');
  assert.deepEqual([z.ouverture, z.fermeture_prevue, z.fermeture_comptee, z.ecart], [1000, attendu, attendu - 5, -5]);
  // un caissier ne voit pas l'état Z d'un autre ; l'état d'une session précise est accessible à son auteur
  assert.throws(() => api.etat_z({ session_id: sid }, cai2), /refusé/);
  assert.equal(api.etat_z({ session_id: sid }, cai).tickets, 3);
  assert.equal(api.etat_z({ date: '2000-01-01' }, admin).tickets, 0, 'jour sans activité');
});

test('charge payée par la banque : le solde du compte baisse, pas le tiroir', () => {
  const { api, admin, db } = prepare();
  const banque = api.comptes_enregistrer({ nom_fr: 'Banque', type: 'B', solde_initial: 10000 }, admin);
  api.charge_ajouter({ designation: 'Loyer novembre', montant: 3000, type: 'loyer', compte_id: banque.id }, admin);
  assert.equal(api.compte_solde({ id: banque.id }), 7000);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM charges WHERE session_id IS NOT NULL').get().n, 0);
});
