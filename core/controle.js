// Contrôle (lot 2) : clôtures de période, échéancier et relances, droits fins avec mot de passe superviseur,
// modules activables (tout est actif par défaut).
import { verifMdp } from './db.js';

const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const plusJours = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ecartJours = (a, b) => Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000);

export const DROITS = ['marges', 'modif_prix', 'annuler_ticket', 'supprimer_doc', 'remise_haute', 'prix_bas', 'modifier_clotures', 'reception_excedent', 'reception_hors_commande', 'prix_achat_ecart', 'facture_ecart', 'antidater', 'voir_prix_achat', 'voir_ca', 'voir_finances'];
export const MODULES = ['ventes', 'achats', 'caisse', 'stock', 'tresorerie', 'fidelite', 'promotions', 'balance', 'echeancier', 'marges', 'lots', 'series', 'kits', 'import', 'compta', 'etiquettes', 'reseau', 'appweb'];
/** Modules qui ne sont pas actifs d'office (« tout » ne les inclut pas) : exposition sur le réseau, à activer volontairement. */
export const MODULES_OPTIONNELS = ['appweb'];

export function creerControle(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui, ext } = o;

  // ---------- Droits fins ----------
  const droitParRole = ext.droit;
  const surcharges = (userId) => { try { return JSON.parse(un('SELECT droits FROM users WHERE id = ?', userId)?.droits || '{}'); } catch { return {}; } };
  ext.droit = (u, d) => {
    if (!u) return false;
    if (u.role === 'admin') return true;
    const s = u.id ? surcharges(u.id) : {};
    return d in s ? !!s[d] : droitParRole(u, d);
  };
  /** Droit de l'utilisateur, ou à défaut celui d'un superviseur qui saisit son identifiant et son mot de passe. */
  ext.superviseurValide = (superviseur, d) => {
    if (!superviseur?.login) return false;
    const s = un('SELECT * FROM users WHERE login = ? AND actif = 1', String(superviseur.login));
    return !!s && verifMdp(superviseur.mdp, s.mdp) && ext.droit({ id: s.id, role: s.role }, d);
  };
  /** Le droit de l'utilisateur, ou à défaut celui d'un responsable qui saisit son identifiant et son mot de passe. Chaque recours à un responsable est journalisé (réussi ou refusé). */
  ext.permis = (u, d, superviseur) => {
    if (ext.droit(u, d)) return true;
    if (!superviseur?.login) return false;
    const ok = ext.superviseurValide(superviseur, d);
    try { api._journal?.(u, ok ? 'validation_responsable' : 'responsable_refuse', { entite: 'droit', ref: d, detail: { demandeur: u?.login ?? null, responsable: String(superviseur.login).slice(0, 40), droit: d } }); } catch { /* le journal ne bloque pas */ }
    return ok;
  };

  // ---------- Clôtures ----------
  const periodeFermee = (domaine, date) => !!un('SELECT 1 AS x FROM clotures WHERE annee = ? AND mois = ? AND domaine = ? AND ferme = 1', Number(date.slice(0, 4)), Number(date.slice(5, 7)), domaine);
  const verifierPeriode = (domaine, date) => { if (date && periodeFermee(domaine, date)) erreur(`La période ${date.slice(5, 7)}/${date.slice(0, 4)} est clôturée`); };
  ext.hooks.avantEcriture.push((d) => {
    verifierPeriode(d.domaine, d.date || aujourdhui());
    if (d.id) { const ex = un('SELECT date FROM documents WHERE id = ?', d.id); if (ex) verifierPeriode(d.domaine, ex.date); }
  });
  ext.hooks.avantValidation.push((d) => verifierPeriode(d.domaine, d.date));

  // ---------- Échéancier ----------
  const TYPES_DUS = { V: ['TK', 'BL', 'FA'], A: ['BR', 'FF'] };
  function docsDus(domaine, tiersId = null) {
    const t = TYPES_DUS[domaine];
    const auj = aujourdhui();
    return q(`SELECT d.id, d.ref, d.type, d.date, d.net_a_payer, d.tiers_id, t.nom_fr AS nom, t.tel, t.code, t.delai_paiement, t.appeler_avant_jours, t.bloquer_apres_jours,
        COALESCE((SELECT SUM(montant) FROM reglement_docs rd WHERE rd.document_id = d.id), 0) AS regle
      FROM documents d JOIN tiers t ON t.id = d.tiers_id
      WHERE d.domaine = ? AND d.statut = 'valide' AND d.type IN (${t.map(() => '?').join(',')})
        AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type IN ('FA','FF'))
        ${tiersId ? 'AND d.tiers_id = ' + Number(tiersId) : ''}`, domaine, ...t)
      .map((r) => {
        const echeance = plusJours(r.date, r.delai_paiement);
        return { ...r, reste: arrondi(r.net_a_payer - r.regle), echeance, retard: ecartJours(auj, echeance) };
      }).filter((r) => r.reste > 0.004);
  }
  const grouper = (docs) => {
    const m = new Map();
    for (const d of docs) {
      if (!m.has(d.tiers_id)) m.set(d.tiers_id, { tiers_id: d.tiers_id, nom: d.nom, tel: d.tel, code: d.code, total: 0, nb: 0, retard_max: -99999, prochaine_echeance: null, docs: [] });
      const g = m.get(d.tiers_id);
      g.total = arrondi(g.total + d.reste); g.nb++; g.docs.push(d); g.retard_max = Math.max(g.retard_max, d.retard);
      if (!g.prochaine_echeance || d.echeance < g.prochaine_echeance) g.prochaine_echeance = d.echeance;
    }
    return [...m.values()];
  };
  // Un client dont une facture dépasse « bloquer après X jours de retard » ne peut plus recevoir de vente à crédit.
  ext.hooks.avantValidation.push((d) => {
    if (d.domaine !== 'V' || !['TK', 'BL', 'FA'].includes(d.type)) return;
    const t = un('SELECT * FROM tiers WHERE id = ?', d.tiers_id);
    if (!t || t.code === 'COMPTOIR' || !(t.bloquer_apres_jours > 0)) return;
    const l = docsDus('V', t.id).find((x) => x.retard > t.bloquer_apres_jours);
    if (l) erreur(`Client bloqué : ${l.ref} est en retard de ${l.retard} jours (limite ${t.bloquer_apres_jours})`);
  });
  // Vente sous le prix minimum (coût + marge minimale) : réservée aux droits « prix bas » ou aux articles à prix négociable.
  ext.hooks.avantValidation.push((d, user) => {
    if (params().controle_marge_min !== '1' || d.domaine !== 'V' || !['TK', 'BL', 'FA'].includes(d.type)) return;
    if (ext.droit(user, 'prix_bas')) return;
    const marge = num(params().marge_min);
    for (const l of d.lignes) {
      const a = un('SELECT * FROM articles WHERE id = ?', l.article_id);
      if (!a || a.prix_negociable || a.code === 'DIVERS') continue;
      const cout = ext.coutDe(a);
      if (!(cout > 0)) continue;
      const net = l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100);
      if (net < cout * (1 + marge / 100) - 0.005) erreur(`Prix inférieur au minimum autorisé (${a.designation_fr})`);
    }
  });

  const methodes = {
    // ---------- Droits ----------
    droits_liste: (_a, user) => { autoriser(user, 'parametres'); return DROITS; },
    droits_utilisateur({ id }, user) {
      autoriser(user, 'parametres');
      const u = un('SELECT id, login, role FROM users WHERE id = ?', id);
      if (!u) erreur('Utilisateur introuvable');
      const s = surcharges(id);
      return { role: u.role, droits: Object.fromEntries(DROITS.map((d) => [d, ext.droit({ id: u.id, role: u.role }, d)])), surcharges: s };
    },
    droits_ecrire({ id, droits }, user) {
      autoriser(user, 'parametres', true);
      const propres = {};
      for (const [k, v] of Object.entries(droits || {})) if (DROITS.includes(k) && v !== null && v !== undefined) propres[k] = !!v;
      run('UPDATE users SET droits = ? WHERE id = ?', JSON.stringify(propres), id);
      return methodes.droits_utilisateur({ id }, user);
    },
    /** Mon propre profil de droits (pour afficher ou masquer des boutons). */
    mes_droits: (_a, user) => Object.fromEntries(DROITS.map((d) => [d, ext.droit(user, d)])),

    // ---------- Clôtures ----------
    cloture_liste({ annee } = {}, user) {
      autoriser(user, 'ventes');
      return q('SELECT * FROM clotures WHERE ferme = 1 AND (? IS NULL OR annee = ?) ORDER BY annee DESC, mois DESC, domaine', annee ?? null, annee ?? null);
    },
    cloture_fermer({ annee, mois, domaine }, user) {
      autoriser(user, 'parametres', true);
      if (!ext.droit(user, 'modifier_clotures')) erreur('Accès refusé : clôtures');
      if (!['V', 'A', '*'].includes(domaine)) erreur('Domaine inconnu');
      if (!(mois >= 1 && mois <= 12)) erreur('Mois invalide');
      for (const dom of domaine === '*' ? ['V', 'A'] : [domaine]) {
        run('INSERT INTO clotures (annee, mois, domaine, ferme, par) VALUES (?,?,?,1,?) ON CONFLICT(annee, mois, domaine) DO UPDATE SET ferme = 1, par = excluded.par, le = datetime(\'now\')', annee, mois, dom, user.id);
      }
      return methodes.cloture_liste({ annee }, user);
    },
    cloture_ouvrir({ annee, mois, domaine }, user) {
      autoriser(user, 'parametres', true);
      if (!ext.droit(user, 'modifier_clotures')) erreur('Accès refusé : clôtures');
      run(`DELETE FROM clotures WHERE annee = ? AND mois = ? AND (? = '*' OR domaine = ?)`, annee, mois, domaine, domaine);
      return methodes.cloture_liste({ annee }, user);
    },
    /** Passage d'exercice : tous les mois de l'année sont clôturés (ventes et achats). Les soldes se reportent d'eux-mêmes (base continue). */
    exercice_cloturer({ annee }, user) {
      autoriser(user, 'parametres', true);
      if (!ext.droit(user, 'modifier_clotures')) erreur('Accès refusé : clôtures');
      for (let m = 1; m <= 12; m++) methodes.cloture_fermer({ annee, mois: m, domaine: '*' }, user);
      return { annee, mois_fermes: 12 };
    },

    // ---------- Échéancier et relances ----------
    echeances({ domaine = 'V' } = {}, user) {
      autoriser(user, domaine === 'A' ? 'achats' : 'ventes');
      return docsDus(domaine).sort((a, b) => b.retard - a.retard);
    },
    /** Clients à appeler : factures en retard, ou arrivant à échéance dans le délai « appeler avant » de leur fiche. */
    clients_a_appeler(_a, user) {
      autoriser(user, 'ventes');
      const docs = docsDus('V').filter((d) => d.retard > 0 || (d.appeler_avant_jours > 0 && -d.retard <= d.appeler_avant_jours));
      return grouper(docs).sort((a, b) => b.retard_max - a.retard_max);
    },
    /** Ordres de paiement : dettes fournisseurs échues ou à échéance dans les « jours » à venir. */
    ordres_paiement({ jours = 7 } = {}, user) {
      autoriser(user, 'achats');
      return grouper(docsDus('A').filter((d) => d.retard >= -jours)).sort((a, b) => b.retard_max - a.retard_max);
    },
    /** Balance âgée par tiers : montants dus classés par ancienneté (périodes paramétrables, 30 / 60 / 90 jours par défaut). */
    balance_agee({ domaine = 'V' } = {}, user) {
      autoriser(user, domaine === 'A' ? 'achats' : 'ventes');
      const p = params(); const [p1, p2, p3] = [num(p.periode1, 30), num(p.periode2, 60), num(p.periode3, 90)];
      const auj = aujourdhui();
      const lignes = new Map();
      const total = { courant: 0, t1: 0, t2: 0, t3: 0, total: 0 };
      for (const d of docsDus(domaine)) {
        const age = ecartJours(auj, d.date);
        const cle = age <= p1 ? 'courant' : age <= p2 ? 't1' : age <= p3 ? 't2' : 't3';
        if (!lignes.has(d.tiers_id)) lignes.set(d.tiers_id, { tiers_id: d.tiers_id, nom: d.nom, courant: 0, t1: 0, t2: 0, t3: 0, total: 0 });
        const l = lignes.get(d.tiers_id);
        l[cle] = arrondi(l[cle] + d.reste); l.total = arrondi(l.total + d.reste);
        total[cle] = arrondi(total[cle] + d.reste); total.total = arrondi(total.total + d.reste);
      }
      return { periodes: [p1, p2, p3], lignes: [...lignes.values()].sort((a, b) => b.total - a.total), total };
    },

    // ---------- Modules activables ----------
    /** Modules activés : tout est actif par défaut, chaque module peut être désactivé dans les paramètres. */
    modules_lire(_a, user) {
      autoriser(user, 'accueil');
      const p = params();
      const actifs = p.modules === '*' || !p.modules ? MODULES.filter((m) => !MODULES_OPTIONNELS.includes(m)) : p.modules.split(',').map((x) => x.trim()).filter((x) => MODULES.includes(x));
      return { actifs, tous: MODULES };
    },
    modules_ecrire({ modules }, user) {
      autoriser(user, 'parametres', true);
      const liste = modules === '*' ? '*' : (modules || []).filter((m) => MODULES.includes(m)).join(',');
      run('INSERT INTO parametres (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', 'modules', liste);
      return methodes.modules_lire({}, user);
    },
  };
  return methodes;
}
