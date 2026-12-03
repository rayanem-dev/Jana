// Journal d'audit : chaque acte sensible (validation, dévalidation, suppression, changement de prix, annulation de ticket,
// ajustement de stock, mots de passe, paramètres…) est écrit avec son auteur. Il ne peut ni se modifier ni s'effacer depuis l'application.
export function creerAudit(db, api, o) {
  const { autoriser, q, run, erreur } = o;
  const ecrire = (user, action, { entite = null, entite_id = null, ref = null, detail = null } = {}) =>
    run('INSERT INTO journal (user_id, login, action, entite, entite_id, ref, detail) VALUES (?,?,?,?,?,?,?)',
      user?.id ?? null, user?.login ?? null, action, entite, entite_id, ref, detail ? JSON.stringify(detail).slice(0, 4000) : null);

  return {
    _journal: ecrire,
    /** Consultation (administrateur) : filtres par période, action, utilisateur, entité. */
    journal_liste({ du, au, action, login, entite, recherche, limite = 300 } = {}, user) {
      autoriser(user, 'parametres');
      const w = []; const p = [];
      if (du) { w.push('quand >= ?'); p.push(`${du} 00:00:00`); }
      if (au) { w.push('quand <= ?'); p.push(`${au} 23:59:59`); }
      if (action) { w.push('action = ?'); p.push(action); }
      if (login) { w.push('login = ?'); p.push(login); }
      if (entite) { w.push('entite = ?'); p.push(entite); }
      if (recherche) { w.push('(ref LIKE ? OR detail LIKE ?)'); p.push(`%${recherche}%`, `%${recherche}%`); }
      return q(`SELECT * FROM journal ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...p, Math.min(2000, Number(limite) || 300))
        .map((r) => ({ ...r, detail: r.detail ? (() => { try { return JSON.parse(r.detail); } catch { return r.detail; } })() : null }));
    },
    journal_actions(_a, user) {
      autoriser(user, 'parametres');
      return { actions: q('SELECT action, COUNT(*) AS n FROM journal GROUP BY action ORDER BY n DESC'), utilisateurs: q('SELECT DISTINCT login FROM journal WHERE login IS NOT NULL ORDER BY login').map((x) => x.login) };
    },
    /** Évènement venant de l'interface (ex. réimpression d'un ticket, ouverture manuelle du tiroir). */
    journal_evenement({ action, detail }, user) {
      autoriser(user, 'accueil');
      if (!['tiroir_ouvert', 'ticket_reimprime', 'impression_document'].includes(action)) erreur('Évènement inconnu');
      ecrire(user, action, { detail });
      return true;
    },
  };
}

/** Enveloppe les méthodes sensibles : l'acte réussi est journalisé (les appels internes, déjà dans une transaction, ne le sont pas deux fois). */
export function auditerMethodes(db, api, journal) {
  const un = (sql, ...p) => db.prepare(sql).get(...p);
  const doc = (id) => un('SELECT ref, type, net_a_payer, statut FROM documents WHERE id = ?', id);
  const art = (id) => un('SELECT code, designation_fr, prix_achat, prix_vente, prix_vente_gros, bloque_vente, actif FROM articles WHERE id = ?', id);
  const PRIX = ['prix_achat', 'prix_vente', 'prix_vente_gros', 'bloque_vente', 'actif'];
  const REGLES = {
    documents_valider: { action: 'doc_valide', entite: 'document', id: (a) => a.id, ref: (a, r) => r.ref, detail: (a, r) => ({ type: r.type, net: r.net_a_payer }) },
    documents_devalider: { action: 'doc_devalide', entite: 'document', id: (a) => a.id, ref: (a, r) => r.ref, detail: (a, r) => ({ type: r.type, net: r.net_a_payer, motif: a.motif ?? null }) },
    documents_supprimer: { action: 'doc_supprime', entite: 'document', id: (a) => a.id, avant: (a) => doc(a.id), ref: (a, r, av) => av?.ref, detail: (a, r, av) => ({ type: av?.type, net: av?.net_a_payer }) },
    reglements_enregistrer: { action: 'reglement', entite: 'reglement', id: (a, r) => r?.id, detail: (a) => ({ montant: a.montant, sens: a.sens, tiers_id: a.tiers_id }) },
    cheque_statut: { action: 'cheque_statut', entite: 'reglement', id: (a) => a.id, detail: (a) => ({ statut: a.statut, banque: a.banque ?? null, note: a.note ?? null }) },
    reglements_supprimer: { action: 'reglement_supprime', entite: 'reglement', id: (a) => a.id, avant: (a) => un('SELECT montant, sens, tiers_id FROM reglements WHERE id = ?', a.id), detail: (a, r, av) => av },
    articles_enregistrer: {
      action: 'article', entite: 'article', id: (a, r) => r?.id, avant: (a) => (a.id ? art(a.id) : null), ref: (a, r) => r?.code,
      saute: (a, r, av) => av && !PRIX.some((k) => a[k] !== undefined && Number(a[k]) !== Number(av[k])),                 // fiche modifiée sans toucher aux prix : pas de trace
      nom: (a, r, av) => (av ? 'article_prix' : 'article_cree'),
      detail: (a, r, av) => (av ? { avant: Object.fromEntries(PRIX.map((k) => [k, av[k]])), apres: Object.fromEntries(PRIX.map((k) => [k, r[k]])) } : { designation: r?.designation_fr, prix_vente: r?.prix_vente }),
    },
    articles_supprimer: { action: 'article_supprime', entite: 'article', id: (a) => a.id, avant: (a) => art(a.id), ref: (a, r, av) => av?.code, detail: (a, r, av) => ({ designation: av?.designation_fr }) },
    article_fusionner: { action: 'article_fusionne', entite: 'article', id: (a) => a.cible_id, detail: (a, r) => r },
    pos_produit_inconnu: { action: 'produit_inconnu_cree', entite: 'article', id: (a, r) => r?.id, ref: (a, r) => r?.code, saute: (a, r) => !r?.cree, detail: (a, r) => ({ designation: r?.designation_fr }) },
    pos_annuler_ticket: { action: 'ticket_annule', entite: 'ticket', id: (a) => a.id, avant: (a) => doc(a.id), ref: (a, r, av) => av?.ref, detail: (a, r, av) => ({ net: av?.net_a_payer }) },
    pos_echange: { action: 'echange', entite: 'ticket', id: (a) => a.ticket_id, detail: (a) => ({ retours: (a.retours || []).length }) },
    pos_cloturer: { action: 'caisse_cloturee', entite: 'session', id: (a, r) => r?.id, detail: (a, r) => ({ attendu: r?.especes_attendues, compte: r?.especes_comptees, ecart: r?.ecart }) },
    pos_valider_ticket: { action: 'vente_remise', entite: 'ticket', id: (a, r) => r?.document?.id, ref: (a, r) => r?.document?.ref, saute: (a) => !(Number(a.remise_pct) > 0), detail: (a, r) => ({ remise_pct: a.remise_pct, net: r?.document?.net_a_payer }) },
    stock_ajuster: { action: 'stock_ajuste', entite: 'article', id: (a) => a.article_id, detail: (a) => ({ depot: a.depot_id, qte_reelle: a.qte_reelle, note: a.note }) },
    stock_transferer: { action: 'stock_transfere', entite: 'article', id: (a) => a.article_id, detail: (a) => ({ de: a.depot_source, vers: a.depot_dest, qte: a.qte }) },
    stock_transferer_lot: { action: 'stock_transfere', entite: 'transfert', detail: (a, r) => ({ de: a.depot_source, vers: a.depot_dest, articles: r?.lignes?.length, lignes: (r?.lignes ?? []).map((l) => ({ code: l.code, qte: l.qte })) }) },
    reappro_commander: { action: 'reappro_commandes', entite: 'commande', detail: (a, r) => ({ commandes: (r?.documents ?? []).map((d) => d.ref || d.id), articles: r?.articles }) },
    perte_declarer: { action: 'perte_declaree', entite: 'article', id: (a) => a.article_id, detail: (a, r) => ({ article: r?.article, qte: a.qte, type: a.type ?? 'casse', valeur: r?.valeur, note: a.note ?? null }) },
    charge_ajouter: { action: 'charge_ajoutee', entite: 'charge', detail: (a) => ({ designation: a.designation, montant: a.montant, type: a.type ?? 'autre' }) },
    acces_ecrire: { action: 'droits_modifies', entite: 'utilisateur', id: (a) => a.id, detail: (a) => ({ profil_id: a.profil_id ?? null, droits: a.droits, plafonds: a.plafonds, depots: a.depots }) },
    droits_ecrire: { action: 'droits_modifies', entite: 'utilisateur', id: (a) => a.id, detail: (a) => ({ droits: a.droits }) },
    profils_enregistrer: { action: 'profil_modifie', entite: 'profil', id: (a, r) => r, ref: (a) => a.nom, detail: (a) => ({ base_role: a.base_role, droits: a.droits, plafonds: a.plafonds }) },
    profils_supprimer: { action: 'profil_supprime', entite: 'profil', id: (a) => a.id },
    users_enregistrer: { action: 'utilisateur', entite: 'utilisateur', id: (a, r) => r?.id, ref: (a) => a.login, detail: (a) => ({ role: a.role, actif: a.actif, mdp_change: !!a.mdp }) },
    users_changer_mdp: { action: 'mdp_change', entite: 'utilisateur' },
    parametres_ecrire: { action: 'parametres', entite: 'parametres', detail: (a) => ({ cles: Object.keys(a) }) },
    cloture_fermer: { action: 'periode_fermee', entite: 'cloture', detail: (a) => a },
    cloture_ouvrir: { action: 'periode_rouverte', entite: 'cloture', detail: (a) => a },
    exercice_cloturer: { action: 'exercice_cloture', entite: 'cloture', detail: (a) => a },
    articles_importer: { action: 'import_articles', entite: 'article', saute: (a) => !!a.simulation, detail: (a, r) => ({ crees: r?.crees, mis_a_jour: r?.mis_a_jour, erreurs: r?.erreurs?.length }) },
    inventaire_cloturer: { action: 'inventaire_clos', entite: 'inventaire', id: (a) => a.id, detail: (a, r) => r?.resume },
    tiers_importer: { action: 'import_tiers', entite: 'tiers', saute: (a) => !!a.simulation, detail: (a, r) => ({ type: a.options?.type, crees: r?.crees, mis_a_jour: r?.mis_a_jour, erreurs: r?.erreurs?.length }) },
    catalogue_demarrage_importer: { action: 'import_catalogue', entite: 'article', saute: (a) => !!a.simulation, detail: (a, r) => ({ crees: r?.crees }) },
  };
  for (const [nom, c] of Object.entries(REGLES)) {
    const f = api[nom];
    if (typeof f !== 'function') continue;
    api[nom] = (args, user) => {
      if (db.isTransaction) return f(args, user);                    // appel interne : l'appel externe sera journalisé
      const a = args || {};
      const av = c.avant ? c.avant(a) : null;
      const r = f(args, user);
      try {
        if (!(c.saute && c.saute(a, r, av))) {
          const action = c.nom ? c.nom(a, r, av) : c.action;
          journal(user, action, { entite: c.entite, entite_id: c.id ? c.id(a, r) : null, ref: c.ref ? c.ref(a, r, av) : null, detail: c.detail ? c.detail(a, r, av) : null });
        }
      } catch { /* le journal ne doit jamais bloquer l'opération */ }
      return r;
    };
  }
  // Connexions : réussites et échecs
  const login = api.login;
  api.login = (args) => {
    try { const u = login(args); try { journal(u, 'connexion'); } catch { /* ignoré */ } return u; }
    catch (e) { try { journal({ login: String(args?.login || '').slice(0, 40) }, 'connexion_echec'); } catch { /* ignoré */ } throw e; }
  };
}
