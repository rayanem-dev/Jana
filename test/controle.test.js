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
  const a = api.articles_enregistrer({ code: 'A1', designation_fr: 'Article', tva_id: tva, prix_achat: 50, prix_vente: 100 }, admin);
  api.stock_ajuster({ article_id: a.id, depot_id: 1, qte_reelle: 1000 }, admin);
  const client = (d) => api.tiers_enregistrer({ code: 'C' + Math.random().toString(36).slice(2, 6), type: 'C', nom_fr: 'Client', ...d }, admin);
  const facture = (c, date, qte = 1, type = 'FA') => api.documents_valider({ id: api.documents_enregistrer({ type, date, tiers_id: c.id, lignes: [{ article_id: a.id, qte, prix_ht: 100, tva_taux: 19 }] }, admin).id }, admin);
  const user = (login, role) => { api.users_enregistrer({ login, mdp: 'abcd', role }, admin); return api.login({ login, mdp: 'abcd' }); };
  return { db, api, admin, a, client, facture, user };
}

test('clôture de période : plus aucune écriture dans un mois fermé, réouverture par l\'administrateur', () => {
  const { api, admin, a, client, facture, user } = prepare();
  const c = client({});
  const f = facture(c, '2026-03-10');
  api.cloture_fermer({ annee: 2026, mois: 3, domaine: 'V' }, admin);
  assert.throws(() => facture(c, '2026-03-20'), /clôturée/);
  assert.throws(() => api.documents_devalider({ id: f.id, motif: 'correction de test' }, admin), /clôturée/);
  assert.doesNotThrow(() => facture(c, '2026-04-02'), 'le mois suivant reste ouvert');
  assert.doesNotThrow(() => api.documents_enregistrer({ domaine: 'A', type: 'BR', date: '2026-03-20', tiers_id: api.tiers_enregistrer({ code: 'F9', type: 'F', nom_fr: 'F' }, admin).id, lignes: [{ article_id: a.id, qte: 1, prix_ht: 50, tva_taux: 19 }] }, admin), 'achats non fermés');
  assert.throws(() => api.cloture_ouvrir({ annee: 2026, mois: 3, domaine: 'V' }, user('v1', 'ventes')), /refusé/);
  api.cloture_ouvrir({ annee: 2026, mois: 3, domaine: 'V' }, admin);
  assert.doesNotThrow(() => facture(c, '2026-03-20'));
  assert.equal(api.exercice_cloturer({ annee: 2025 }, admin).mois_fermes, 12);
  assert.equal(api.cloture_liste({ annee: 2025 }, admin).length, 24);
});

test('échéancier : clients à appeler, appel avant échéance, balance âgée', () => {
  const { api, admin, client, facture } = prepare();
  const retard = client({ nom_fr: 'En retard', delai_paiement: 30 });
  facture(retard, jour(-40));                       // échue depuis 10 jours
  const bientot = client({ nom_fr: 'Bientôt', delai_paiement: 30, appeler_avant_jours: 5 });
  facture(bientot, jour(-27));                      // échéance dans 3 jours
  const tranquille = client({ nom_fr: 'Tranquille', delai_paiement: 30, appeler_avant_jours: 5 });
  facture(tranquille, jour(-5));
  const ancien = client({ nom_fr: 'Ancien', delai_paiement: 0 });
  facture(ancien, jour(-100));
  const appels = api.clients_a_appeler({}, admin);
  assert.deepEqual(appels.map((x) => x.nom).sort(), ['Ancien', 'Bientôt', 'En retard']);
  assert.equal(appels[0].nom, 'Ancien', 'le plus en retard d\'abord');
  assert.equal(appels.find((x) => x.nom === 'En retard').retard_max, 10);
  // le paiement sort le client de la liste
  const doc = api.echeances({}, admin).find((e) => e.nom === 'En retard');
  api.reglements_enregistrer({ tiers_id: retard.id, compte_id: 1, sens: 'E', montant: doc.reste, documents: [{ document_id: doc.id, montant: doc.reste }] }, admin);
  assert.equal(api.clients_a_appeler({}, admin).some((x) => x.nom === 'En retard'), false);
  const b = api.balance_agee({}, admin);
  assert.deepEqual(b.periodes, [30, 60, 90]);
  assert.equal(b.total.t3, 119, 'la facture de 100 jours est dans la dernière tranche');
  assert.equal(b.total.courant, 238, 'les deux factures récentes');
  assert.equal(b.total.total, 357);
});

test('ordres de paiement : dettes fournisseurs échues ou proches', () => {
  const { api, admin, a } = prepare();
  const f = api.tiers_enregistrer({ code: 'F2', type: 'F', nom_fr: 'Fournisseur', delai_paiement: 30 }, admin);
  api.documents_valider({ id: api.documents_enregistrer({ type: 'FF', date: jour(-25), tiers_id: f.id, lignes: [{ article_id: a.id, qte: 10, prix_ht: 50, tva_taux: 19 }] }, admin).id }, admin);
  const o = api.ordres_paiement({ jours: 7 }, admin);
  assert.equal(o.length, 1);
  assert.equal(o[0].total, 595);
  assert.equal(api.ordres_paiement({ jours: 2 }, admin).length, 0, 'échéance dans 5 jours : hors fenêtre');
});

test('blocage de la vente après X jours de retard (sauf client comptoir)', () => {
  const { api, admin, client, facture } = prepare();
  const c = client({ delai_paiement: 10, bloquer_apres_jours: 5 });
  facture(c, jour(-20));                            // retard de 10 jours > 5
  assert.throws(() => facture(c, jour(0)), /Client bloqué/);
  const ok = client({ delai_paiement: 10, bloquer_apres_jours: 30 });
  facture(ok, jour(-20));
  assert.doesNotThrow(() => facture(ok, jour(0)));
  assert.deepEqual(api.echeances({}, admin).filter((e) => e.nom === 'Client').length > 0, true);
});

test('droits fins : surcharge par utilisateur et mot de passe superviseur', () => {
  const { api, admin, a, client, facture, user } = prepare();
  const caissier = user('cai', 'caissier');
  const resp = user('resp', 'ventes');
  const brouillon = api.documents_enregistrer({ type: 'DV', tiers_id: client({}).id, lignes: [{ article_id: a.id, qte: 1, prix_ht: 100, tva_taux: 19 }] }, resp);
  assert.throws(() => api.documents_supprimer({ id: brouillon.id }, caissier), /non autorisée/);
  assert.equal(api.mes_droits({}, caissier).supprimer_doc, false);
  assert.equal(api.mes_droits({}, resp).marges, true);
  const uid = api.users_liste({}, admin).find((u) => u.login === 'cai').id;
  api.droits_ecrire({ id: uid, droits: { supprimer_doc: true, marges: false } }, admin);
  assert.equal(api.mes_droits({}, caissier).supprimer_doc, true);
  assert.doesNotThrow(() => api.documents_supprimer({ id: brouillon.id }, caissier));
  api.droits_ecrire({ id: api.users_liste({}, admin).find((u) => u.login === 'resp').id, droits: { marges: false } }, admin);
  assert.throws(() => api.rapport_marges({}, resp), /refusé/, 'droit retiré à un profil qui l\'avait');
  void facture;
});

test('annulation d\'un ticket par un caissier avec le mot de passe d\'un superviseur', () => {
  const { api, a, user } = prepare();
  const caissier = user('cai', 'caissier');
  user('chef', 'ventes');
  api.pos_ouvrir({}, caissier);
  const t = api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], paiements: [{ mode: 'E', montant: 119 }] }, caissier).document;
  assert.throws(() => api.pos_annuler_ticket({ id: t.id }, caissier), /réservée/);
  assert.throws(() => api.pos_annuler_ticket({ id: t.id, superviseur: { login: 'chef', mdp: 'faux' } }, caissier), /réservée/);
  assert.throws(() => api.pos_annuler_ticket({ id: t.id, superviseur: { login: 'cai', mdp: 'abcd' } }, caissier), /réservée/, 'un caissier ne peut pas se superviser lui-même');
  const r = api.pos_annuler_ticket({ id: t.id, superviseur: { login: 'chef', mdp: 'abcd' } }, caissier);
  assert.equal(r.rembourse, 119);
});

test('prix minimum (coût + marge) : contrôle, article négociable et droit « prix bas »', () => {
  const { api, admin, a, client, user } = prepare();
  api.parametres_ecrire({ controle_marge_min: '1', marge_min: '4' }, admin);
  const vente = (prix, u) => { const d = api.documents_enregistrer({ type: 'FA', tiers_id: client({}).id, lignes: [{ article_id: a.id, qte: 1, prix_ht: prix, tva_taux: 19 }] }, u); return api.documents_valider({ id: d.id }, u); };
  const resp = user('resp', 'ventes');
  assert.throws(() => vente(51, resp), /minimum/);   // coût 50 + 4 % = 52
  assert.doesNotThrow(() => vente(52, resp));
  api.droits_ecrire({ id: api.users_liste({}, admin).find((u) => u.login === 'resp').id, droits: { prix_bas: true } }, admin);
  assert.doesNotThrow(() => vente(40, resp));
  assert.doesNotThrow(() => vente(40, admin), 'l\'administrateur n\'est pas bridé');
  api.droits_ecrire({ id: api.users_liste({}, admin).find((u) => u.login === 'resp').id, droits: { prix_bas: false } }, admin);
  api.articles_enregistrer({ id: a.id, prix_negociable: 1 }, admin);
  assert.doesNotThrow(() => vente(40, resp), 'prix négociable');
});

test('modules : tout est actif par défaut, chaque module se désactive, réservé à l\'administrateur', () => {
  const { api, admin, user } = prepare();
  const m = api.modules_lire({}, admin);
  assert.equal(m.actifs.length, m.tous.length - 1);
  const r = api.modules_ecrire({ modules: ['caisse', 'ventes', 'stock', 'lots', 'inconnu'] }, admin);
  assert.deepEqual([...r.actifs].sort(), ['caisse', 'lots', 'stock', 'ventes'], 'les modules inconnus sont ignorés');
  const v = user('v', 'ventes');
  assert.equal(api.modules_lire({}, v).actifs.includes('lots'), true, 'visible par tous les profils connectés');
  assert.equal(api.modules_lire({}, v).actifs.includes('series'), false);
  assert.equal(api.modules_ecrire({ modules: '*' }, admin).actifs.length, m.tous.length - 1);
  assert.throws(() => api.modules_ecrire({ modules: [] }, user('v2', 'ventes')), /refusé/);
});
