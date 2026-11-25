import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { amorcerDemo } from '../core/demo.js';
import { creerHorsLigne } from '../electron/horsligne.js';

// Serveur simulé : même noyau, appelé directement (une « connexion » = un utilisateur).
function serveur() {
  const db = ouvrirBase(':memory:'); const api = creerApi(db); amorcerDemo(api, db);
  api.users_enregistrer({ login: 'sara', mdp: 'caisse1', nom: 'Sara', role: 'caissier' }, { role: 'admin', login: 'x' });
  const etat = { up: true, user: null };
  const transport = async (m, a) => {
    if (!etat.up) return { reseau: true, erreur: 'Serveur introuvable' };
    try {
      if (m === 'login') { etat.user = api.login(a); return { ok: etat.user }; }
      if (!etat.user) return { erreur: 'Non connecté' };
      return { ok: api[m](a, etat.user) };
    } catch (e) { return { erreur: e.message }; }
  };
  return { db, api, etat, transport };
}
const poste = (srv, dossier) => creerHorsLigne({ dossier, transport: srv.transport, sonder: async () => srv.etat.up, ouvrirBase, creerApi, poste: 'CAISSE-2', delaiSondeMs: 0, delaiSnapshotMs: 0 });
const nouveauDossier = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jana-hl-'));

test('instantané : catalogue et prix oui ; historique, coûts, fournisseurs, comptes non', async () => {
  const srv = serveur();
  const admin = srv.api.login({ login: 'admin', mdp: 'admin' });
  const { base64 } = srv.api.snapshot_hors_ligne({}, admin);
  const f = path.join(nouveauDossier(), 's.db'); fs.writeFileSync(f, Buffer.from(base64, 'base64'));
  const s = ouvrirBase(f); const a = creerApi(s);
  assert.ok(s.prepare('SELECT COUNT(*) n FROM articles').get().n > 30);
  assert.equal(s.prepare('SELECT COUNT(*) n FROM documents').get().n, 0, 'aucun historique');
  assert.equal(s.prepare('SELECT COUNT(*) n FROM users').get().n, 0, 'aucun compte (mots de passe)');
  assert.equal(s.prepare('SELECT COUNT(*) n FROM tiers WHERE type = ?').get('F').n, 0, 'aucun fournisseur');
  assert.equal(s.prepare('SELECT MAX(prix_achat) m FROM articles').get().m, 0, 'aucun prix d\'achat');
  const stockServeur = srv.api.stock_etat({}, admin).find((x) => x.code === 'EP001').qte;
  assert.equal(s.prepare("SELECT SUM(qte) q FROM stock_mouvements m JOIN articles a ON a.id = m.article_id WHERE a.code = 'EP001'").get().q, stockServeur, 'stock affiché juste');
  void a;
});

test('serveur coupé en pleine journée : la caisse continue, puis les ventes arrivent au retour, sans doublon', async () => {
  const srv = serveur(); const dossier = nouveauDossier(); const p = poste(srv, dossier);
  const admin = srv.api.login({ login: 'admin', mdp: 'admin' });
  const art = (code) => srv.api.articles_liste({}, admin).find((x) => x.code === code);
  const stock = (code) => srv.api.stock_etat({}, admin).find((x) => x.code === code).qte;
  const avant = stock('EP001');
  // Connexion en ligne : le poste retient la caissière et prend un instantané.
  const L = await p.appeler('login', { login: 'sara', mdp: 'caisse1' });
  assert.ok(L.ok);
  await p.appeler('pos_ouvrir', { fond: 1000 });
  await p.appeler('pos_session');                            // déclenche l'instantané
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(path.join(dossier, 'snapshot.db')), 'instantané pris');
  // Le serveur tombe.
  srv.etat.up = false;
  const r1 = await p.appeler('pos_rechercher', { terme: 'EP001' });
  assert.ok(r1.ok && r1.ok.length === 1, 'recherche locale');
  assert.equal(p.etat().hors, true, 'bascule en mode hors ligne');
  await p.appeler('pos_ouvrir', { fond: 500 });
  const lignes = [{ article_id: art('EP001').id, qte: 2 }, { article_id: art('BO001').id, qte: 3 }];
  const calc = await p.appeler('pos_calculer', { lignes });
  const total = calc.ok.net_a_payer;
  const v = await p.appeler('pos_valider_ticket', { lignes, paiements: [{ mode: 'E', montant: total + 100 }] });
  assert.ok(v.ok, v.erreur); assert.equal(v.ok.rendu, 100);
  assert.match(v.ok.document.ref, /^TK\d\d\/9\d{4}$/, 'numéro hors ligne dans une plage à part');
  const v2 = await p.appeler('pos_valider_ticket', { lignes: [{ article_id: art('LA001').id, qte: 1 }], paiements: [{ mode: 'E', montant: 500 }] });
  assert.ok(v2.ok);
  assert.equal(p.etat().en_attente, 2);
  assert.equal((await p.appeler('documents_enregistrer', { type: 'FA' })).erreur.startsWith('Indisponible hors ligne'), true, 'documents : serveur requis');
  assert.match((await p.appeler('pos_cloturer', { especes_comptees: 0 })).erreur, /Indisponible/);
  // Rien n'est encore sur le serveur.
  assert.equal(stock('EP001'), avant);
  // Le serveur revient : le poste le détecte, la caissière se reconnecte, les ventes partent.
  srv.etat.up = true;
  await p.appeler('pos_session'); assert.equal(p.etat().retour, true, 'serveur de retour détecté');
  await p.appeler('logout');
  const L2 = await p.appeler('login', { login: 'sara', mdp: 'caisse1' });
  assert.deepEqual([L2.envoi.envoyes, L2.envoi.conflits.length], [2, 0]);
  assert.equal(p.etat().en_attente, 0); assert.equal(p.etat().hors, false);
  assert.equal(stock('EP001'), avant - 2, 'le stock du serveur est à jour');
  const ventes = srv.db.prepare("SELECT ref, net_a_payer, date FROM documents WHERE type = 'TK' ORDER BY id DESC LIMIT 2").all();
  assert.equal(Math.round(ventes[1].net_a_payer * 100) / 100, Math.round(total * 100) / 100, 'même montant que celui payé au client');
  assert.ok(!ventes[0].ref.includes('/9'), 'numéros officiels du serveur');
  const encaisse = srv.db.prepare("SELECT ROUND(SUM(montant),2) m FROM reglements WHERE mode = 'E' AND session_id IN (SELECT id FROM sessions_caisse WHERE user_id = ?)").get(L2.ok.id).m;
  assert.equal(encaisse, Math.round((ventes[0].net_a_payer + ventes[1].net_a_payer) * 100) / 100, 'encaissements espèces = montant des deux ventes (le rendu n\'est pas compté)');
  // Idempotence : renvoyer la même file ne crée rien de plus.
  const nb = srv.db.prepare("SELECT COUNT(*) n FROM documents WHERE type = 'TK'").get().n;
  const rej = srv.api.pos_rejouer_hors_ligne({ tickets: [{ uid: 'inconnu-1', date: '2026-12-01', lignes: [{ article_id: art('EP001').id, qte: 1 }], paiements: [{ mode: 'E', montant: 500 }] }], poste: 'x' }, L2.ok);
  assert.ok(rej[0].ok);
  srv.api.pos_rejouer_hors_ligne({ tickets: [{ uid: 'inconnu-1', date: '2026-12-01', lignes: [{ article_id: art('EP001').id, qte: 1 }], paiements: [{ mode: 'E', montant: 500 }] }], poste: 'x' }, L2.ok);
  assert.equal(srv.db.prepare("SELECT COUNT(*) n FROM documents WHERE type = 'TK'").get().n, nb + 1, 'jamais deux fois la même vente');
});

test('hors ligne : connexion locale limitée aux comptes déjà connus ; rien sans instantané ; sceau impossible à forger', async () => {
  const srv = serveur(); const dossier = nouveauDossier(); const p = poste(srv, dossier);
  srv.etat.up = false;
  const inconnu = await p.appeler('login', { login: 'sara', mdp: 'caisse1' });
  assert.ok(inconnu.erreur, 'premier usage impossible sans serveur');
  srv.etat.up = true;
  await p.appeler('login', { login: 'sara', mdp: 'caisse1' }); await p.appeler('logout');
  await new Promise((r) => setTimeout(r, 50));
  srv.etat.up = false;
  const mauvais = await p.appeler('login', { login: 'sara', mdp: 'faux' });
  assert.ok(mauvais.erreur, 'mauvais mot de passe refusé même hors ligne');
  assert.ok((await p.appeler('login', { login: 'sara', mdp: 'caisse1' })).ok, 'compte déjà connu : accepté');
  // Un caissier ne peut pas contourner le contrôle des prix avec un faux « hors_ligne » envoyé au serveur.
  srv.etat.up = true;
  const sara = srv.api.login({ login: 'sara', mdp: 'caisse1' });
  srv.api.pos_ouvrir({ fond: 0 }, sara);
  const a = srv.api.articles_liste({}, srv.api.login({ login: 'admin', mdp: 'admin' })).find((x) => x.code === 'EP001');
  assert.throws(() => srv.api.pos_valider_ticket({ lignes: [{ article_id: a.id, qte: 1, prix_ht: 1 }], paiements: [{ mode: 'E', montant: 500 }], hors_ligne: { date: '2026-01-01' } }, sara), /Modification de prix non autorisée/);
});
