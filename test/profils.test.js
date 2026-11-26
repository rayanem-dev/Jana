import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const a = api.articles_enregistrer({ code: 'A1', designation_fr: 'Produit A', tva_id: tva, prix_achat: 50, prix_vente: 100 }, admin);
  const f = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste' }, admin);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', tiers_id: f.id, lignes: [{ article_id: a.id, qte: 50, prix_ht: 50, tva_taux: 19 }] }, admin).id }, admin);
  const util = (login, role) => { api.users_enregistrer({ login, mdp: 'abcd12', nom: login, role }, admin); return api.login({ login, mdp: 'abcd12' }); };
  return { db, api, admin, a, util };
}

test('prix d\'achat : visibles pour les profils autorisés, masqués (et non modifiables) pour la caisse', () => {
  const { api, admin, a, util } = prepare();
  const cai = util('cai', 'caissier'); const ven = util('ven', 'ventes');
  assert.equal(api._exposer('articles_liste', {}, cai).find((x) => x.code === 'A1').prix_achat, null, 'la caisse ne voit pas le prix d\'achat');
  assert.equal(api._exposer('articles_liste', {}, cai).find((x) => x.code === 'A1').cmp, null);
  assert.equal(api._exposer('articles_liste', {}, cai).find((x) => x.code === 'A1').prix_vente, 100, 'mais voit le prix de vente');
  assert.equal(api._exposer('articles_liste', {}, ven).find((x) => x.code === 'A1').prix_achat, 50);
  assert.ok(!('prix_achat' in api._exposer('pos_rechercher', { terme: 'A1' }, cai)[0]));
  // le caissier ne peut pas réécrire un prix d'achat qu'il ne voit pas
  api._exposer('articles_enregistrer', { id: a.id, code: 'A1', designation_fr: 'Produit A2', prix_achat: 1, prix_vente: 100 }, ven);
  assert.equal(api.articles_liste({}, admin).find((x) => x.id === a.id).prix_achat, 1, 'un profil autorisé modifie le prix d\'achat');
  assert.throws(() => api._exposer('articles_enregistrer', { id: a.id, code: 'A1', designation_fr: 'X', prix_vente: 100 }, cai), /Accès refusé/, 'la caisse n\'écrit pas dans les articles');
});

test('profils personnalisés : droits cochés d\'office, menus propres à chaque utilisateur', () => {
  const { api, admin, util } = prepare();
  const l = api.profils_liste({}, admin);
  const caissier = l.profils.find((p) => p.id === 'role:caissier');
  assert.equal(caissier.modules.caisse, 'complet'); assert.equal(caissier.modules.tableau, 'aucun'); assert.equal(caissier.droits.voir_prix_achat, false); assert.equal(caissier.droits.annuler_ticket, false);
  assert.equal(l.profils.find((p) => p.id === 'role:ventes').droits.marges, true);
  const idProfil = api.profils_enregistrer({ nom: 'Chef de rayon', nom_ar: 'رئيس القسم', base_role: 'caissier', modules: { caisse: 'complet', ventes: 'complet', stock: 'lecture', rapports: 'complet' }, droits: { annuler_ticket: true, voir_prix_achat: false }, plafonds: { remise_max: 5 } }, admin);
  assert.throws(() => api.profils_enregistrer({ nom: 'ventes', base_role: 'caissier' }, admin), /profil de base/);
  const p = api.profils_liste({}, admin).profils.find((x) => x.id === idProfil);
  assert.deepEqual([p.modules.stock, p.modules.tableau, p.droits.annuler_ticket, p.plafonds.remise_max], ['lecture', 'aucun', true, 5]);
  // un utilisateur créé avec ce profil, puis ajusté au cas par cas
  const id = api.users_enregistrer({ login: 'chef', mdp: 'abcd12', nom: 'Chef', role: 'caissier' }, admin);
  api.acces_ecrire({ id, profil_id: idProfil, modules: { ...p.modules, tableau: 'complet' }, droits: { ...p.droits, voir_ca: true }, plafonds: p.plafonds, depots: [] }, admin);
  const chef = api.login({ login: 'chef', mdp: 'abcd12' });
  const acces = api.mon_acces({}, chef);
  assert.deepEqual([acces.modules.tableau, acces.modules.stock, acces.modules.achats, acces.droits.voir_ca, acces.droits.annuler_ticket], ['complet', 'lecture', 'aucun', true, true]);
  assert.doesNotThrow(() => api.stock_etat({}, chef)); assert.throws(() => api.stock_ajuster({ article_id: 1, qte: 1 }, chef), /Accès refusé/); assert.throws(() => api.documents_liste({ domaine: 'A' }, chef) && api.documents_enregistrer({ domaine: 'A', type: 'BR', lignes: [] }, chef), /Accès refusé/);
  // l'administrateur garde tout, et ses accès ne se règlent pas
  assert.equal(api.acces_utilisateur({ id: 1 }, admin).modules.achats, 'complet');
  void util;
});

test('plafonds : remise maximale, annulation de gros ticket, écart de caisse toléré', () => {
  const { api, admin, a, util } = prepare();
  const id = api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'cai', role: 'caissier' }, admin);
  const resp = util('resp', 'ventes');
  api.acces_ecrire({ id, modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:caissier').modules, droits: { annuler_ticket: true }, plafonds: { remise_max: 5, annulation_max: 150, ecart_max: 2 }, depots: [] }, admin);
  const cai = api.login({ login: 'cai', mdp: 'abcd12' });
  api.pos_ouvrir({ fond: 0 }, cai);
  const vente = (qte, remise, sup) => api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte }], remise_pct: remise, paiements: [{ mode: 'E', montant: 1000 }], superviseur: sup }, cai);
  assert.doesNotThrow(() => vente(1, 5), 'remise dans le plafond');
  assert.throws(() => vente(1, 10), /Remise supérieure/, 'au-dessus du plafond personnel, même si le paramètre général est plus large');
  assert.doesNotThrow(() => vente(1, 10, { login: 'resp', mdp: 'abcd12' }), 'un responsable peut valider');
  const gros = vente(3, 0).document;                                         // 300 HT ≈ 357 TTC > 150
  assert.throws(() => api.pos_annuler_ticket({ id: gros.id }, cai), /plafond/);
  assert.doesNotThrow(() => api.pos_annuler_ticket({ id: gros.id, superviseur: { login: 'resp', mdp: 'abcd12' } }, cai));
  const petit = vente(1, 0).document;                                        // 119 TTC ≤ 150
  assert.doesNotThrow(() => api.pos_annuler_ticket({ id: petit.id }, cai));
  const bilan = api.pos_bilan({ id: api.pos_sessions_liste({}, admin)[0].id }, cai);
  const cl = api.pos_cloturer({ especes_comptees: bilan.especes_attendues - 5 }, cai);
  assert.equal(cl.ecart_hors_tolerance, true); assert.equal(cl.ecart_max, 2);
});

test('dépôts : un utilisateur limité à un dépôt ne voit et n\'écrit que celui-là', () => {
  const { api, admin, db, a } = prepare();
  const d2 = api.depots_enregistrer({ nom_fr: 'Réserve' }, admin).id;
  const id = api.users_enregistrer({ login: 'mag', mdp: 'abcd12', nom: 'mag', role: 'stock' }, admin);
  api.acces_ecrire({ id, modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:stock').modules, droits: {}, plafonds: {}, depots: [d2] }, admin);
  const mag = api.login({ login: 'mag', mdp: 'abcd12' });
  assert.deepEqual(api.depots_liste({}, mag).map((x) => x.id), [d2]);
  assert.throws(() => api.stock_etat({ depot_id: 1 }, mag), /Dépôt non autorisé/);
  assert.doesNotThrow(() => api.stock_etat({}, mag));
  const f = db.prepare("SELECT id FROM tiers WHERE type = 'F'").get().id;
  assert.throws(() => api.documents_enregistrer({ type: 'BR', depot_id: 1, tiers_id: f, lignes: [{ article_id: a.id, qte: 1, prix_ht: 50, tva_taux: 19 }] }, mag), /Dépôt non autorisé|Accès refusé/);
});

test('chiffre d\'affaires : réservé au droit « voir_ca »', () => {
  const { api, admin, util } = prepare();
  const id = api.users_enregistrer({ login: 'ach', mdp: 'abcd12', nom: 'ach', role: 'achats' }, admin);
  const ach = api.login({ login: 'ach', mdp: 'abcd12' });
  assert.doesNotThrow(() => api.analyse_tableau({}, ach));                  // l'acheteur a le droit par défaut
  api.acces_ecrire({ id, modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:achats').modules, droits: { voir_ca: false }, plafonds: {}, depots: [] }, admin);
  assert.throws(() => api.analyse_tableau({}, ach), /chiffre d'affaires/);
  void util;
});
