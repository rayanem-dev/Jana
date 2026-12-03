// Contrôle des opérations sensibles : lecture du journal d'audit par catégorie et gravité, résumé par utilisateur, alertes
// (tentatives de connexion répétées, recours à un responsable, accès refusés, suppressions). Réservé à l'administrateur.

/** Pour chaque action du journal : catégorie et gravité (haute : à relire ; moyenne : à surveiller ; basse : information). */
export const ACTIONS = {
  connexion_echec: ['acces', 'haute'], acces_refuse: ['acces', 'haute'], mdp_change: ['acces', 'moyenne'], connexion: ['acces', 'basse'],
  validation_responsable: ['responsable', 'moyenne'], responsable_refuse: ['responsable', 'haute'],
  ticket_annule: ['ventes', 'moyenne'], echange: ['ventes', 'moyenne'], vente_remise: ['ventes', 'moyenne'], doc_supprime: ['ventes', 'haute'], doc_devalide: ['ventes', 'haute'], doc_valide: ['ventes', 'basse'],
  article_prix: ['ventes', 'moyenne'], article_supprime: ['ventes', 'haute'], article_fusionne: ['ventes', 'moyenne'], article_cree: ['ventes', 'basse'], produit_inconnu_cree: ['ventes', 'basse'],
  stock_ajuste: ['stock', 'moyenne'], stock_transfere: ['stock', 'basse'], perte_declaree: ['stock', 'moyenne'], reappro_commandes: ['stock', 'basse'], inventaire_clos: ['stock', 'moyenne'],
  reglement: ['argent', 'basse'], reglement_supprime: ['argent', 'haute'], cheque_statut: ['argent', 'moyenne'], charge_ajoutee: ['argent', 'basse'], charge_supprimee: ['argent', 'haute'],
  coffre: ['argent', 'moyenne'], derogation: ['responsable', 'moyenne'], commande_soldee: ['stock', 'moyenne'], caisse_cloturee: ['argent', 'basse'], tiroir_ouvert: ['argent', 'moyenne'], ticket_reimprime: ['ventes', 'basse'],
  utilisateur: ['droits', 'haute'], droits_modifies: ['droits', 'haute'], profil_modifie: ['droits', 'haute'], profil_supprime: ['droits', 'haute'],
  parametres: ['systeme', 'moyenne'], periode_fermee: ['systeme', 'moyenne'], periode_rouverte: ['systeme', 'haute'], exercice_cloture: ['systeme', 'moyenne'], restauration: ['systeme', 'haute'],
  import_articles: ['systeme', 'moyenne'], import_tiers: ['systeme', 'moyenne'], import_catalogue: ['systeme', 'moyenne'], sauvegarde: ['systeme', 'basse'], sauvegarde_echec: ['systeme', 'haute'],
};
export const CATEGORIES = ['acces', 'responsable', 'ventes', 'stock', 'argent', 'droits', 'systeme', 'autre'];
const GRAVITES = ['haute', 'moyenne', 'basse'];
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const classer = (action) => ACTIONS[action] || ['autre', 'basse'];

/** Résumé lisible d'un détail de journal : « net 238 · remise_pct 10 ». Les objets imbriqués sont abrégés. */
function resumer(detail) {
  if (detail == null) return '';
  let d = detail; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return d.slice(0, 160); } }
  if (typeof d !== 'object') return String(d).slice(0, 160);
  return Object.entries(d).filter(([, v]) => v !== null && v !== undefined && v !== '').slice(0, 6)
    .map(([k, v]) => `${k} ${typeof v === 'object' ? (Array.isArray(v) ? `[${v.length}]` : '{…}') : String(v).slice(0, 40)}`).join(' · ');
}

export function creerSurveillance(db, api, o) {
  const { autoriser, q, erreur, aujourdhui } = o;
  const debut = (d) => `${d || aujourdhui()} 00:00:00`; const fin = (d) => `${d || aujourdhui()} 23:59:59`;
  const jours = (n) => { const d = new Date(`${aujourdhui()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

  /** Tentatives de connexion échouées répétées : 3 échecs ou plus sur un même identifiant en moins de 15 minutes. */
  function tentativesRepetees(du, au) {
    const parLogin = new Map();
    for (const r of q("SELECT quand, COALESCE(login, '') AS login FROM journal WHERE action = 'connexion_echec' AND quand BETWEEN ? AND ? ORDER BY quand", debut(du), fin(au))) {
      if (!parLogin.has(r.login)) parLogin.set(r.login, []);
      parLogin.get(r.login).push(new Date(String(r.quand).replace(' ', 'T')).getTime());
    }
    const out = [];
    for (const [login, t] of parLogin) {
      let i = 0;
      for (let j = 0; j < t.length; j++) { while (t[j] - t[i] > 15 * 60e3) i++; if (j - i + 1 >= 3) { out.push({ login, essais: t.length, derniere: new Date(t[t.length - 1]).toISOString().slice(0, 16).replace('T', ' ') }); break; } }
    }
    return out;
  }

  return {
    /** Résumé de contrôle sur la période : compteurs, alertes et activité sensible par utilisateur. */
    controle_resume({ du, au } = {}, user) {
      autoriser(user, 'parametres');
      const d = du || jours(6); const a = au || aujourdhui();
      if (d > a) erreur('La date de début est après la date de fin');
      const lignes = q('SELECT action, COALESCE(login, \'—\') AS login FROM journal WHERE quand BETWEEN ? AND ?', debut(d), fin(a));
      const nb = (...actions) => lignes.filter((l) => actions.includes(l.action)).length;
      const parCat = Object.fromEntries(CATEGORIES.map((c) => [c, 0])); const parGrav = { haute: 0, moyenne: 0, basse: 0 };
      const users = new Map();
      for (const l of lignes) {
        const [cat, grav] = classer(l.action); parCat[cat] += 1; parGrav[grav] += 1;
        if (grav === 'basse') continue;
        const u = users.get(l.login) || { login: l.login, haute: 0, moyenne: 0, annulations: 0, remises: 0, responsable: 0, echecs: 0, refus: 0, suppressions: 0 };
        u[grav] += 1;
        if (l.action === 'ticket_annule') u.annulations += 1; if (l.action === 'vente_remise') u.remises += 1; if (l.action === 'validation_responsable') u.responsable += 1;
        if (l.action === 'connexion_echec') u.echecs += 1; if (l.action === 'acces_refuse') u.refus += 1; if (['doc_supprime', 'reglement_supprime', 'article_supprime', 'charge_supprimee'].includes(l.action)) u.suppressions += 1;
        users.set(l.login, u);
      }
      const ecarts = q("SELECT COUNT(*) AS n, COALESCE(SUM(ecart), 0) AS e FROM sessions_caisse WHERE ecart IS NOT NULL AND ABS(ecart) > 0.005 AND substr(ouvert_le, 1, 10) BETWEEN ? AND ?", d, a)[0];
      return {
        periode: { du: d, au: a },
        compteurs: { echecs_connexion: nb('connexion_echec'), acces_refuses: nb('acces_refuse'), validations_responsable: nb('validation_responsable'), responsable_refuses: nb('responsable_refuse'),
          annulations: nb('ticket_annule'), echanges: nb('echange'), remises: nb('vente_remise'), suppressions: nb('doc_supprime', 'reglement_supprime', 'article_supprime', 'charge_supprimee'),
          ajustements_stock: nb('stock_ajuste'), pertes: nb('perte_declaree'), droits_modifies: nb('droits_modifies', 'utilisateur', 'profil_modifie', 'profil_supprime'), prix_modifies: nb('article_prix'),
          ecarts_caisse: ecarts.n, montant_ecarts: r2(ecarts.e) },
        par_categorie: parCat, par_gravite: parGrav,
        tentatives_repetees: tentativesRepetees(d, a),
        utilisateurs: [...users.values()].sort((x, y) => y.haute - x.haute || y.moyenne - x.moyenne),
      };
    },

    /** Journal de contrôle : opérations classées par catégorie et gravité, avec un résumé lisible. Filtres : période, catégorie, gravité, utilisateur, recherche. */
    controle_operations({ du, au, categorie, gravite, login, recherche, limite = 1000 } = {}, user) {
      autoriser(user, 'parametres');
      if (categorie && !CATEGORIES.includes(categorie)) erreur('Catégorie inconnue');
      if (gravite && !GRAVITES.includes(gravite)) erreur('Gravité inconnue');
      const w = ['quand BETWEEN ? AND ?']; const p = [debut(du || jours(6)), fin(au)];
      if (login) { w.push('login = ?'); p.push(login); }
      if (recherche) { w.push('(ref LIKE ? OR detail LIKE ? OR action LIKE ?)'); p.push(`%${recherche}%`, `%${recherche}%`, `%${recherche}%`); }
      const lignes = q(`SELECT id, quand, login, action, entite, entite_id, ref, detail FROM journal WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT 5000`, ...p)
        .map((r) => { const [cat, grav] = classer(r.action); return { id: r.id, quand: r.quand, login: r.login ?? '—', action: r.action, categorie: cat, gravite: grav, entite: r.entite, ref: r.ref ?? '', resume: resumer(r.detail) }; })
        .filter((r) => (!categorie || r.categorie === categorie) && (!gravite || r.gravite === gravite));
      const total = lignes.length;
      return { total, tronque: total > Number(limite), lignes: lignes.slice(0, Math.min(5000, Number(limite) || 1000)) };
    },
  };
}
