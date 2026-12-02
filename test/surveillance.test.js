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
  api.users_enregistrer({ login: 'cai', mdp: 'abcd12', nom: 'Sara', role: 'caissier' }, admin);
  api.users_enregistrer({ login: 'resp', mdp: 'abcd12', nom: 'Chef', role: 'ventes' }, admin);
  return { db, api, admin, a, cai: api.login({ login: 'cai', mdp: 'abcd12' }) };
}

test('contrôle : tentatives de connexion répétées, accès refusés, recours à un responsable, opérations sensibles', () => {
  const { api, admin, a, cai } = prepare();
  for (let i = 0; i < 3; i++) assert.throws(() => api.login({ login: 'cai', mdp: 'faux' }), /incorrect/i);       // trois échecs de suite
  assert.throws(() => api.login({ login: 'inconnu', mdp: 'x' }));                                                  // un échec isolé, autre identifiant
  // accès refusé : tracé une seule fois par méthode et par utilisateur
  for (let i = 0; i < 3; i++) assert.throws(() => api._exposer('rapport_tva', {}, cai), /Accès refusé/);
  // recours à un responsable : remise trop forte validée par « resp », puis refusée avec un mauvais mot de passe
  api.acces_ecrire({ id: db_id(api, admin, 'cai'), modules: api.profils_liste({}, admin).profils.find((p) => p.id === 'role:caissier').modules, droits: {}, plafonds: { remise_max: 5 }, depots: [] }, admin);   // la caisse ne peut pas dépasser 5 % seule
  api.pos_ouvrir({ fond: 0 }, cai);
  assert.doesNotThrow(() => api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], remise_pct: 30, paiements: [{ mode: 'E', montant: 200 }], superviseur: { login: 'resp', mdp: 'abcd12' } }, cai));
  assert.throws(() => api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1 }], remise_pct: 30, paiements: [{ mode: 'E', montant: 200 }], superviseur: { login: 'resp', mdp: 'mauvais' } }, cai), /Remise supérieure/);
  const tk = api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 2 }], paiements: [{ mode: 'E', montant: 300 }] }, cai).document;
  api.pos_annuler_ticket({ id: tk.id, superviseur: { login: 'resp', mdp: 'abcd12' } }, cai);
  api.perte_declarer({ article_id: a.id, qte: 2, type: 'casse' }, admin);
  api.charge_ajouter({ designation: 'Loyer', montant: 500, type: 'loyer' }, admin);

  const r = api.controle_resume({ du: '2000-01-01' }, admin);
  assert.equal(r.compteurs.echecs_connexion, 4);
  assert.equal(r.compteurs.acces_refuses, 1, 'dédoublonné : une seule trace pour trois essais');
  assert.deepEqual([r.compteurs.validations_responsable, r.compteurs.responsable_refuses], [2, 1]);
  assert.deepEqual([r.compteurs.annulations, r.compteurs.remises, r.compteurs.pertes, r.compteurs.droits_modifies], [1, 1, 1, 3], 'droits : deux comptes créés et un réglage d\'accès');
  assert.deepEqual(r.tentatives_repetees.map((x) => [x.login, x.essais]), [['cai', 3]], 'trois échecs du même identifiant : tentative répétée');
  const sara = r.utilisateurs.find((u) => u.login === 'cai');
  assert.ok(sara.haute >= 5 && sara.annulations === 1 && sara.responsable === 2 && sara.echecs === 3 && sara.refus === 1);
  assert.equal(r.utilisateurs[0].login, 'cai', 'classé du plus au moins signalé');
  assert.ok(r.par_gravite.haute > 0 && r.par_categorie.responsable === 3);

  const ops = api.controle_operations({ du: '2000-01-01', categorie: 'responsable' }, admin);
  assert.deepEqual(ops.lignes.map((l) => l.action).sort(), ['responsable_refuse', 'validation_responsable', 'validation_responsable']);
  assert.ok(ops.lignes.every((l) => l.gravite !== 'basse'));
  assert.match(ops.lignes.find((l) => l.action === 'responsable_refuse').resume, /resp/);
  assert.ok(api.controle_operations({ du: '2000-01-01', gravite: 'haute' }, admin).lignes.every((l) => l.gravite === 'haute'));
  assert.equal(api.controle_operations({ du: '2000-01-01', login: 'cai', recherche: 'rapport_tva' }, admin).lignes[0].action, 'acces_refuse');
  assert.throws(() => api.controle_operations({ categorie: 'xx' }, admin), /inconnue/);
  // réservé à l'administrateur ; le tableau de bord lui signale les tentatives du jour
  assert.throws(() => api.controle_resume({}, cai), /Accès refusé/);
  assert.equal(api.analyse_tableau({}, admin).alertes.controle.repetees, 1);
});

function db_id(api, admin, login) { return api.users_liste({}, admin).find((u) => u.login === login).id; }
