// Poste de caisse hors ligne : quand le serveur du magasin est injoignable, la caisse continue sur un instantané local
// (catalogue, prix, clients, promotions, stock), les ventes sont mises en file puis rejouées au retour, sans doublon.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hashMdp, verifMdp } from '../core/db.js';

const ROLES_CAISSE = ['admin', 'ventes', 'caissier'];
// Écritures permises hors ligne (la caisse seulement) ; tout le reste en écriture est refusé.
const ECRITURES_OK = new Set(['pos_ouvrir', 'pos_valider_ticket', 'pos_attente_mettre', 'pos_attente_reprendre', 'pos_attente_supprimer']);
const ECRITURE = /(enregistrer|valider|devalider|annuler|ouvrir|cloturer|echange|transformer|ajuster|transferer|generer|supprimer|importer|reprendre|attente|recalculer|rejouer|ecrire|changer|fermer|liberer|reserver|approuver|deconnecter|activer|mettre)/;
const MSG_INDISPO = 'Indisponible hors ligne : cette action demande le serveur du magasin.';

/**
 * transport(methode, args) → Promise<{ ok?, erreur?, reseau?: true }> ; `reseau: true` = serveur injoignable.
 * sonder() → Promise<boolean> : le serveur répond-il ?
 */
export function creerHorsLigne({ dossier, transport, sonder, ouvrirBase, creerApi, poste = '', maintenant = () => Date.now(), delaiSondeMs = 5000, delaiSnapshotMs = 10 * 60e3 }) {
  fs.mkdirSync(dossier, { recursive: true });
  const f = (n) => path.join(dossier, n);
  const lireJson = (n, d) => { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { return d; } };
  const ecrireJson = (n, v) => fs.writeFileSync(f(n), JSON.stringify(v, null, 1));

  let connecte = null;      // utilisateur connecté en ligne dans CETTE exécution (jamais relu du disque)
  let hors = false; let retour = false; let local = null; let utilisateur = null; let dernierSonde = 0; let dernierSnapshot = 0; let snapshotEnCours = false;
  const file = () => lireJson('file-attente.json', []);

  /** Mémorise de quoi identifier un utilisateur déjà connecté en ligne sur ce poste (empreinte du mot de passe, jamais le mot de passe). */
  const retenir = (user, mdp) => { const c = lireJson('connus.json', {}); c[user.login] = { user, hash: hashMdp(mdp) }; ecrireJson('connus.json', c); };
  const verifierLocal = (login, mdp) => { const c = lireJson('connus.json', {})[login]; return c && verifMdp(mdp, c.hash) ? c.user : null; };

  function preparerLocal(user) {
    if (local) local.db.close();
    fs.copyFileSync(f('snapshot.db'), f('local.db'));
    for (const suf of ['-wal', '-shm']) fs.rmSync(f('local.db') + suf, { force: true });
    const db = ouvrirBase(f('local.db'));
    db.prepare("INSERT OR REPLACE INTO users (id, login, mdp, nom, role) VALUES (?,?,?,?,?)").run(user.id, user.login, '!', user.nom ?? null, user.role);
    // Numéros de tickets hors ligne dans une plage à part (jamais confondus avec ceux du serveur).
    const an = new Date(maintenant()).getFullYear();
    db.prepare("INSERT OR REPLACE INTO compteurs (type, annee, dernier) VALUES ('TK', ?, 90000)").run(an);
    local = { db, api: creerApi(db) };
    local.api._lic.bloquee = false;
  }
  function basculer(user) {
    if (!fs.existsSync(f('snapshot.db'))) return false;
    preparerLocal(user); utilisateur = user; hors = true; retour = false;
    return true;
  }

  async function rafraichirSnapshot() {
    if (snapshotEnCours || hors || maintenant() - dernierSnapshot < delaiSnapshotMs) return;
    snapshotEnCours = true;
    try {
      const r = await transport('snapshot_hors_ligne', {});
      if (r.ok?.base64) { fs.writeFileSync(f('snapshot.tmp'), Buffer.from(r.ok.base64, 'base64')); fs.renameSync(f('snapshot.tmp'), f('snapshot.db')); dernierSnapshot = maintenant(); }
    } catch { /* prochain essai plus tard */ } finally { snapshotEnCours = false; }
  }

  /** Envoie les ventes en attente au serveur (après connexion en ligne) ; les refus sont conservés comme conflits à examiner. */
  async function envoyer() {
    const attente = file();
    if (!attente.length) return { envoyes: 0, conflits: [] };
    const r = await transport('pos_rejouer_hors_ligne', { tickets: attente, poste });
    if (r.erreur || !Array.isArray(r.ok)) return { envoyes: 0, conflits: [], erreur: r.erreur };
    const ok = new Set(r.ok.filter((x) => x.ok).map((x) => x.uid));
    ecrireJson('file-attente.json', attente.filter((t) => !ok.has(t.uid) && !r.ok.some((x) => x.uid === t.uid && !x.ok)));
    const conflits = r.ok.filter((x) => !x.ok).map((x) => ({ ...x, quand: new Date(maintenant()).toISOString() }));
    if (conflits.length) ecrireJson('conflits.json', [...lireJson('conflits.json', []), ...conflits]);
    return { envoyes: ok.size, conflits };
  }

  /** Vente hors ligne : calcul et enregistrement local, puis mise en file pour le serveur. */
  function vendreLocal(args, user) {
    const calc = local.api.pos_calculer({ lignes: args.lignes, tiers_id: args.tiers_id, remise_pct: args.remise_pct }, user);
    const r = local.api.pos_valider_ticket({ ...args, bons: [], avoir_id: null }, user);
    const entrees = (args.lignes || []).filter((l) => !l.offert);
    const prises = calc.lignes.filter((l) => !l.offert);
    // Le prix et la remise réellement appliqués sont figés pour que le serveur facture exactement ce que le client a payé.
    const lignes = entrees.map((l, i) => ({ ...l, prix_ht: prises[i]?.prix_ht ?? l.prix_ht, remise_pct: prises[i]?.remise_pct ?? l.remise_pct }));
    ecrireJson('file-attente.json', [...file(), { uid: randomUUID(), ref_locale: r.document.ref, date: new Date(maintenant()).toISOString(), lignes, tiers_id: args.tiers_id, remise_pct: args.remise_pct || 0, paiements: args.paiements || [], net_a_payer: r.document.net_a_payer, login: user.login }]);
    return r;
  }

  function appelLocal(methode, args) {
    const lecture = !ECRITURE.test(methode);
    if (!lecture && !ECRITURES_OK.has(methode)) return { erreur: MSG_INDISPO };
    if (typeof local.api[methode] !== 'function' || methode.startsWith('_')) return { erreur: 'Méthode inconnue' };
    try {
      if (methode === 'pos_valider_ticket') return { ok: vendreLocal(args || {}, utilisateur) };
      return { ok: local.api[methode](args || {}, utilisateur) };
    } catch (e) { return { erreur: e.message }; }
  }

  return {
    /** Point d'entrée de tous les appels de l'interface en mode poste. */
    async appeler(methode, args) {
      if (hors) {
        if (methode === 'logout') { hors = false; retour = false; utilisateur = null; connecte = null; return { ok: true }; }
        if (methode === 'session') return { ok: utilisateur };
        if (methode === 'login') {
          const u = verifierLocal(args?.login, args?.mdp);
          if (!u) return { erreur: 'Identifiant ou mot de passe incorrect (serveur injoignable : seuls les comptes déjà utilisés sur ce poste fonctionnent)' };
          utilisateur = u; return { ok: u };
        }
        if (!retour && maintenant() - dernierSonde >= delaiSondeMs) { dernierSonde = maintenant(); if (await sonder()) retour = true; }
        return appelLocal(methode, args);
      }
      const r = await transport(methode, args);
      if (r.reseau) {
        // Serveur injoignable : si le poste connaît déjà cet utilisateur et possède un instantané, la caisse continue.
        if (methode === 'login') {
          const u = verifierLocal(args?.login, args?.mdp);
          if (u && ROLES_CAISSE.includes(u.role) && basculer(u)) return { ok: u, hors_ligne: true };
          return { erreur: r.erreur };
        }
        if (connecte && ROLES_CAISSE.includes(connecte.role) && methode.startsWith('pos_') && basculer(connecte)) return this.appeler(methode, args);
        return r;
      }
      if (methode === 'login' && r.ok) {
        retenir(r.ok, args.mdp); connecte = r.ok;
        const e = await envoyer();                      // ventes faites hors ligne : envoyées dès la reconnexion
        r.envoi = e;
        dernierSnapshot = 0;
      }
      if (methode === 'logout') connecte = null;
      if (!r.erreur) void rafraichirSnapshot();
      return r;
    },
    /** Sonde le serveur si on est hors ligne (appelé par l'interface) : le retour du serveur est signalé sans attendre une action. */
    async verifierRetour() {
      if (hors && !retour && maintenant() - dernierSonde >= delaiSondeMs) { dernierSonde = maintenant(); if (await sonder()) retour = true; }
    },
    /** Pour l'interface : mode hors ligne ? ventes en attente ? serveur de retour ? conflits à examiner. */
    etat: () => ({ hors, retour, en_attente: file().length, conflits: lireJson('conflits.json', []) }),
    acquitter: () => { ecrireJson('conflits.json', []); return true; },
    envoyer,
  };
}
