import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

function prepare() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); const admin = api.login({ login: 'admin', mdp: 'admin' });
  const tva = db.prepare('SELECT id FROM tva WHERE taux = 19').get().id;
  const art = (code) => api.articles_enregistrer({ code, designation_fr: `Produit ${code}`, tva_id: tva, prix_achat: 50, prix_vente: 100 }, admin);
  const f = api.tiers_enregistrer({ code: 'F1', type: 'F', nom_fr: 'Grossiste' }, admin);
  api.users_enregistrer({ login: 'recep', mdp: 'abcd12', nom: 'Réceptionniste', role: 'achats' }, admin);
  api.users_enregistrer({ login: 'ach2', mdp: 'abcd12', nom: 'Acheteur 2', role: 'achats' }, admin);
  const recep = api.login({ login: 'recep', mdp: 'abcd12' });
  const a = art('A1'); const b = art('B1'); const c = art('C1');
  const commande = (user = admin, lignes = [{ article_id: a.id, qte: 10, prix_ht: 50, tva_taux: 19 }, { article_id: b.id, qte: 5, prix_ht: 20, tva_taux: 19 }]) =>
    api.documents_valider({ id: api.documents_enregistrer({ type: 'CA', tiers_id: f.id, lignes }, user).id }, user);
  const stock = (code) => api.stock_etat({}, admin).find((x) => x.code === code)?.qte ?? 0;
  return { db, api, admin, recep, a, b, c, f, commande, stock };
}
const modif = (api, doc, user, fn) => api.documents_enregistrer({ ...doc, lignes: doc.lignes.map(fn) }, user);

test('réception partielle puis reliquat : commandé / reçu / reste suivis, stock exact', () => {
  const { api, admin, a, b, commande, stock } = prepare();
  const ca = commande();
  assert.equal(api.commande_suivi({ id: ca.id }, admin).etat, 'non_recue');
  let br = api.reception_depuis_commande({ commande_id: ca.id }, admin);
  assert.deepEqual(br.lignes.map((l) => [l.qte, l.qte_commandee]), [[10, 10], [5, 5]]);
  assert.equal(api.reception_depuis_commande({ commande_id: ca.id }, admin).id, br.id, 'une seule réception en cours à la fois');
  br = modif(api, br, admin, (l) => (l.article_id === a.id ? { ...l, qte: 6 } : { ...l, qte: 0, ecart_motif: 'non_recu' }));   // 6 sur 10 ; B non livré
  api.documents_valider({ id: br.id }, admin);
  assert.equal(stock('A1'), 6); assert.equal(stock('B1'), 0);
  let s = api.commande_suivi({ id: ca.id }, admin);
  assert.equal(s.etat, 'partielle');
  assert.deepEqual(s.lignes.map((l) => [l.recu, l.reste]), [[6, 4], [0, 5]]);
  assert.equal(s.lignes[1].refus, 1, 'la ligne non livrée porte son motif');
  // reliquat : nouvelle réception avec le reste
  const br2 = api.reception_depuis_commande({ commande_id: ca.id }, admin);
  assert.deepEqual(br2.lignes.map((l) => l.qte), [4, 5]);
  api.documents_valider({ id: br2.id }, admin);
  s = api.commande_suivi({ id: ca.id }, admin);
  assert.equal(s.etat, 'complete'); assert.equal(stock('A1'), 10); assert.equal(stock('B1'), 5);
  assert.throws(() => api.reception_depuis_commande({ commande_id: ca.id }, admin), /déjà reçu/);
  void b;
});

test('solder le reliquat : motif obligatoire, la commande est soldée', () => {
  const { api, admin, a, commande } = prepare();
  const ca = commande();
  let br = api.reception_depuis_commande({ commande_id: ca.id }, admin);
  br = modif(api, br, admin, (l) => (l.article_id === a.id ? { ...l, qte: 7 } : { ...l, qte: 5 }));
  api.documents_valider({ id: br.id }, admin);
  assert.throws(() => api.commande_solder({ id: ca.id, motif: '' }, admin), /Motif/);
  const s = api.commande_solder({ id: ca.id, motif: 'le fournisseur ne livrera pas le reste' }, admin);
  assert.equal(s.etat, 'soldee');
  assert.throws(() => api.reception_depuis_commande({ commande_id: ca.id }, admin), /soldée/);
  assert.equal(api.journal_liste({ action: 'commande_soldee' }, admin).length, 1);
});

test('anti-fraude : excédent, produit hors commande, écart de prix → responsable requis ; dérogation par mot de passe', () => {
  const { api, admin, recep, a, c, commande } = prepare();
  const ca = commande();
  const sup = { login: 'admin', mdp: 'admin' };
  // excédent
  let br = api.reception_depuis_commande({ commande_id: ca.id }, recep);
  br = modif(api, br, recep, (l) => (l.article_id === a.id ? { ...l, qte: 12 } : l));
  assert.throws(() => api.documents_valider({ id: br.id }, recep), /supérieure à la commande.*responsable/);
  assert.throws(() => api.documents_valider({ id: br.id, superviseur: { login: 'admin', mdp: 'faux' } }, recep), /responsable/);
  api.documents_valider({ id: br.id, superviseur: sup }, recep);
  const der = api.journal_liste({ action: 'derogation' }, admin);
  assert.equal(der.length, 1); assert.deepEqual([der[0].login, der[0].detail.autorise_par, der[0].detail.droit], ['recep', 'admin', 'reception_excedent'], 'qui a demandé, qui a autorisé, pour quoi');
  // produit non commandé (nouvelle commande)
  const ca2 = commande();
  let br2 = api.reception_depuis_commande({ commande_id: ca2.id }, recep);
  br2 = api.documents_enregistrer({ ...br2, lignes: [...br2.lignes, { article_id: c.id, qte: 3, prix_ht: 10, tva_taux: 19 }] }, recep);
  assert.throws(() => api.documents_valider({ id: br2.id }, recep), /non commandé/);
  // écart de prix > 10 %
  const ca3 = commande();
  let br3 = api.reception_depuis_commande({ commande_id: ca3.id }, recep);
  br3 = modif(api, br3, recep, (l) => (l.article_id === a.id ? { ...l, prix_ht: 65 } : l));
  assert.throws(() => api.documents_valider({ id: br3.id }, recep), /Prix différent/);
  br3 = modif(api, br3, recep, (l) => (l.article_id === a.id ? { ...l, prix_ht: 52 } : l));   // 4 % : toléré
  api.documents_valider({ id: br3.id }, recep);
  // l'administrateur n'a pas besoin de dérogation
  const ca4 = commande();
  let br4 = api.reception_depuis_commande({ commande_id: ca4.id }, admin);
  br4 = modif(api, br4, admin, (l) => ({ ...l, qte: l.qte + 1 }));
  api.documents_valider({ id: br4.id }, admin);
  void admin;
});

test('droit accordé à un utilisateur : plus de mot de passe nécessaire ; tolérance en pourcentage', () => {
  const { api, admin, recep, a, commande } = prepare();
  api.parametres_ecrire({ reception_tolerance_pct: '10' }, admin);
  const ca = commande();
  let br = api.reception_depuis_commande({ commande_id: ca.id }, recep);
  br = modif(api, br, recep, (l) => (l.article_id === a.id ? { ...l, qte: 11 } : l));      // 10 % de plus : toléré
  api.documents_valider({ id: br.id }, recep);
  const ca2 = commande();
  let br2 = api.reception_depuis_commande({ commande_id: ca2.id }, recep);
  br2 = modif(api, br2, recep, (l) => (l.article_id === a.id ? { ...l, qte: 13 } : l));
  assert.throws(() => api.documents_valider({ id: br2.id }, recep), /responsable/);
  const u = api.users_liste({}, admin).find((x) => x.login === 'recep');
  api.droits_ecrire({ id: u.id, droits: { reception_excedent: true } }, admin);
  const recep2 = api.login({ login: 'recep', mdp: 'abcd12' });
  api.documents_valider({ id: br2.id }, recep2);
});

test('réception à l\'aveugle et séparation des tâches', () => {
  const { api, admin, recep, commande } = prepare();
  api.parametres_ecrire({ reception_aveugle: '1', reception_separation: '1' }, admin);
  const ach2 = api.login({ login: 'ach2', mdp: 'abcd12' });
  const ca = commande(ach2);
  const br = api.reception_depuis_commande({ commande_id: ca.id }, recep);
  assert.deepEqual(br.lignes.map((l) => l.qte), [0, 0], 'les quantités sont à saisir');
  assert.ok(api.documents_lire({ id: br.id }, recep).lignes.every((l) => l.qte_commandee === null), 'le réceptionniste ne voit pas ce qui a été commandé');
  assert.ok(api.documents_lire({ id: br.id }, admin).lignes.every((l) => l.qte_commandee > 0), 'l\'administrateur le voit');
  const rempli = modif(api, br, recep, (l) => ({ ...l, qte: 1 }));
  // séparation : celui qui a passé la commande ne valide pas sa réception
  assert.throws(() => api.documents_valider({ id: rempli.id }, ach2), /Séparation des tâches/);
  api.documents_valider({ id: rempli.id }, recep);
});

test('facture fournisseur : écart avec la réception → responsable ; correction d\'un document validé : motif obligatoire et traçabilité', () => {
  const { api, admin, recep, a, commande } = prepare();
  const ca = commande();
  const br = api.reception_depuis_commande({ commande_id: ca.id }, admin);
  api.documents_valider({ id: br.id }, admin);
  let ff = api.documents_transformer({ id: br.id, type: 'FF' }, recep);
  ff = modif(api, ff, recep, (l) => (l.article_id === a.id ? { ...l, qte: 11 } : l));
  assert.throws(() => api.documents_valider({ id: ff.id }, recep), /facturée supérieure/);
  ff = modif(api, ff, recep, (l) => ({ ...l, qte: l.article_id === a.id ? 10 : l.qte }));
  api.documents_valider({ id: ff.id }, recep);
  // correction : administrateur seulement, motif obligatoire
  assert.throws(() => api.documents_devalider({ id: ff.id }, recep), /refusé|Accès/);
  assert.throws(() => api.documents_devalider({ id: ff.id }, admin), /Motif obligatoire/);
  api.documents_devalider({ id: ff.id, motif: 'facture saisie deux fois' }, admin);
  const j = api.journal_liste({ action: 'doc_devalide' }, admin);
  assert.equal(j.length, 1); assert.equal(j[0].detail.motif, 'facture saisie deux fois'); assert.equal(j[0].login, 'admin');
  // suppression d'un document validé impossible
  assert.throws(() => api.documents_supprimer({ id: br.id }, admin), /Dévalidez/);
});

test('antidatage : au-delà de N jours, validation d\'un responsable requise', () => {
  const { api, admin, recep, a, f } = prepare();
  api.parametres_ecrire({ antidatage_jours: '7' }, admin);
  const vieux = new Date(); vieux.setDate(vieux.getDate() - 30);
  const d = vieux.toISOString().slice(0, 10);
  const lignes = [{ article_id: a.id, qte: 1, prix_ht: 50, tva_taux: 19 }];
  assert.throws(() => api.documents_enregistrer({ type: 'BR', date: d, tiers_id: f.id, lignes }, recep), /Date trop ancienne/);
  api.documents_enregistrer({ type: 'BR', date: d, tiers_id: f.id, lignes, superviseur: { login: 'admin', mdp: 'admin' } }, recep);
  api.documents_enregistrer({ type: 'BR', date: d, tiers_id: f.id, lignes }, admin);
});

test('journal d\'audit : connexions, prix, validations, suppressions, tickets annulés ; ni modifiable ni effaçable', () => {
  const { db, api, admin, a, commande } = prepare();
  assert.throws(() => api.login({ login: 'admin', mdp: 'faux' }), /incorrect/);
  const ca = commande();
  api.articles_enregistrer({ id: a.id, code: 'A1', designation_fr: 'Produit A1 bis', prix_vente: 100 }, admin);       // pas de changement de prix : rien
  api.articles_enregistrer({ id: a.id, code: 'A1', designation_fr: 'Produit A1', prix_vente: 120 }, admin);            // prix modifié
  const acts = api.journal_liste({}, admin).map((x) => x.action);
  assert.ok(acts.includes('connexion') && acts.includes('connexion_echec') && acts.includes('doc_valide') && acts.includes('article_cree'));
  assert.equal(acts.filter((x) => x === 'article_prix').length, 1);
  const prix = api.journal_liste({ action: 'article_prix' }, admin)[0];
  assert.deepEqual([prix.detail.avant.prix_vente, prix.detail.apres.prix_vente, prix.login], [100, 120, 'admin']);
  assert.equal(api.journal_liste({ recherche: ca.ref }, admin).length >= 1, true, 'recherche par numéro');
  assert.throws(() => api.journal_liste({}, api.login({ login: 'recep', mdp: 'abcd12' })), /refusé/);
  assert.equal(typeof api.journal_supprimer, 'undefined'); assert.equal(typeof api.journal_modifier, 'undefined');
  assert.ok(db.prepare('SELECT COUNT(*) n FROM journal').get().n > 4);
});
