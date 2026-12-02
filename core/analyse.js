// Analyse de gestion : tableau de bord intelligent et rapports (ventes, produits rentables, caissiers, familles, clients,
// fournisseurs, stock, créances). Tout est calculé dans le noyau ; l'interface ne fait que dessiner.
// Les chiffres qui dévoilent la marge ou le coût exigent le droit « marges » ; le reste dépend de la visibilité du profil.
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const JOUR = 86400e3;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const ajouterJours = (d, n) => iso(new Date(`${d}T12:00:00Z`).getTime() + n * JOUR);
const ecartJours = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / JOUR);
const variation = (cur, prec) => (prec ? r2(((cur - prec) / Math.abs(prec)) * 100) : (cur ? null : 0));

// Documents de vente à compter : ticket, bon, facture, avoir validés ; un bon déjà facturé n'est pas compté deux fois.
const BASE = `d.domaine = 'V' AND d.statut = 'valide' AND d.type IN ('TK','BL','FA','AV')
  AND NOT EXISTS (SELECT 1 FROM documents f2 WHERE f2.origine_id = d.id AND f2.statut = 'valide' AND f2.type = 'FA')`;
const SIGNE = "CASE d.type WHEN 'AV' THEN -1 ELSE 1 END";

export function creerAnalyse(db, api, o) {
  const { autoriser, q, un, erreur, aujourdhui, ext } = o;

  const periodePar = (du, au) => {
    const fin = au || aujourdhui();
    const debut = du || `${fin.slice(0, 7)}-01`;
    if (debut > fin) erreur('La date de début est après la date de fin');
    const nb = ecartJours(debut, fin) + 1;
    return { du: debut, au: fin, nb, prec_du: ajouterJours(debut, -nb), prec_au: ajouterJours(debut, -1) };
  };

  function indicateurs(du, au, avecMarge) {
    const v = un(`SELECT COALESCE(SUM(${SIGNE} * d.total_ht), 0) AS ca, COUNT(DISTINCT CASE WHEN d.type <> 'AV' THEN d.id END) AS tickets,
        COALESCE(SUM(CASE WHEN d.type = 'AV' THEN d.total_ht ELSE 0 END), 0) AS retours
      FROM documents d WHERE ${BASE} AND d.date BETWEEN ? AND ?`, du, au);
    const cout = avecMarge ? un(`SELECT COALESCE(SUM(${SIGNE} * l.qte * COALESCE(l.cout, 0)), 0) AS c FROM lignes l JOIN documents d ON d.id = l.document_id WHERE ${BASE} AND d.date BETWEEN ? AND ?`, du, au).c : null;
    const achats = un(`SELECT COALESCE(SUM(CASE d.type WHEN 'AF' THEN -1 ELSE 1 END * d.total_ht), 0) AS a FROM documents d
      WHERE d.domaine = 'A' AND d.statut = 'valide' AND d.type IN ('BR','FF','AF')
        AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type = 'FF')
        AND d.date BETWEEN ? AND ?`, du, au).a;
    const ca = r2(v.ca);
    return { ca, tickets: v.tickets, panier: v.tickets ? r2(ca / v.tickets) : 0, retours: r2(v.retours), achats: r2(achats), marge: avecMarge ? r2(ca - cout) : null, taux_marge: avecMarge && ca ? r2(((ca - cout) / ca) * 100) : null };
  }

  /** Chiffre d'affaires par jour (ou par mois au-delà de 93 jours), jours sans vente compris. */
  function serie(du, au) {
    const parMois = ecartJours(du, au) + 1 > 93;
    const rows = q(`SELECT substr(d.date, 1, ${parMois ? 7 : 10}) AS k, COALESCE(SUM(${SIGNE} * d.total_ht), 0) AS ca FROM documents d WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY k`, du, au);
    const m = new Map(rows.map((r) => [r.k, r2(r.ca)]));
    const out = [];
    if (parMois) {
      for (let d = `${du.slice(0, 7)}-01`; d.slice(0, 7) <= au.slice(0, 7); d = iso(new Date(`${d}T12:00:00Z`).setUTCMonth(new Date(`${d}T12:00:00Z`).getUTCMonth() + 1))) out.push({ k: d.slice(0, 7), ca: m.get(d.slice(0, 7)) || 0 });
    } else for (let d = du; d <= au; d = ajouterJours(d, 1)) out.push({ k: d, ca: m.get(d) || 0 });
    return out;
  }

  return {
    /** Rapport de ventes regroupé : par jour, mois, article, famille, client, caissier ou heure. */
    rapport_ventes({ du, au, par = 'article' } = {}, user) {
      autoriser(user, 'ventes');
      if (!ext.droit(user, 'voir_ca')) erreur('Accès refusé : chiffre d\'affaires');
      const marges = !!ext.droit(user, 'marges');
      const p = periodePar(du, au);
      const cles = {
        jour: ['d.date', 'd.date'], mois: ["substr(d.date, 1, 7)", "substr(d.date, 1, 7)"], article: ['a.id', 'a.designation_fr'], famille: ['COALESCE(f.id, 0)', "COALESCE(f.nom_fr, '—')"],
        client: ['COALESCE(d.tiers_id, 0)', "COALESCE(t.nom_fr, 'Client comptoir')"], caissier: ['COALESCE(d.user_id, 0)', "COALESCE(u.nom, u.login, '—')"],
      };
      if (!cles[par]) erreur('Regroupement inconnu');
      const [cle, lib] = cles[par];
      const rows = q(`SELECT ${cle} AS cle, ${lib} AS libelle, COUNT(DISTINCT d.id) AS docs, SUM(${SIGNE} * l.qte) AS qte,
          SUM(${SIGNE} * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS ca, SUM(${SIGNE} * l.qte * COALESCE(l.cout, 0)) AS cout
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN familles f ON f.id = a.famille_id
          LEFT JOIN tiers t ON t.id = d.tiers_id LEFT JOIN users u ON u.id = d.user_id
        WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY ${cle} ORDER BY ${par === 'jour' || par === 'mois' ? 'cle' : 'ca DESC'}`, p.du, p.au);
      const total = rows.reduce((t, r) => t + r.ca, 0);
      return { periode: p, marges, par, lignes: rows.map((r) => ({ cle: r.cle, libelle: r.libelle, docs: r.docs, qte: r2(r.qte), ca: r2(r.ca), part: total ? r2((r.ca / total) * 100) : 0, marge: marges ? r2(r.ca - r.cout) : null, taux_marge: marges && r.ca ? r2(((r.ca - r.cout) / r.ca) * 100) : null })) };
    },

    /** Achats par fournisseur, article ou mois. */
    rapport_achats({ du, au, par = 'fournisseur' } = {}, user) {
      autoriser(user, 'achats');
      const p = periodePar(du, au);
      const cles = { fournisseur: ['COALESCE(d.tiers_id, 0)', "COALESCE(t.nom_fr, '—')"], article: ['a.id', 'a.designation_fr'], mois: ['substr(d.date, 1, 7)', 'substr(d.date, 1, 7)'] };
      if (!cles[par]) erreur('Regroupement inconnu');
      const [cle, lib] = cles[par];
      const sg = "CASE d.type WHEN 'AF' THEN -1 ELSE 1 END";
      const rows = q(`SELECT ${cle} AS cle, ${lib} AS libelle, COUNT(DISTINCT d.id) AS docs, SUM(${sg} * l.qte) AS qte, SUM(${sg} * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS montant
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN tiers t ON t.id = d.tiers_id
        WHERE d.domaine = 'A' AND d.statut = 'valide' AND d.type IN ('BR','FF','AF') AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type = 'FF')
          AND d.date BETWEEN ? AND ? GROUP BY ${cle} ORDER BY ${par === 'mois' ? 'cle' : 'montant DESC'}`, p.du, p.au);
      const total = rows.reduce((t, r) => t + r.montant, 0);
      return { periode: p, par, lignes: rows.map((r) => ({ cle: r.cle, libelle: r.libelle, docs: r.docs, qte: r2(r.qte), montant: r2(r.montant), part: total ? r2((r.montant / total) * 100) : 0 })) };
    },

    /** Stock valorisé, rotation (ventes des 90 derniers jours) et couverture en jours. */
    rapport_stock_valorise(_a, user) {
      autoriser(user, 'stock');
      if (!ext.droit(user, 'marges') && !ext.droit(user, 'voir_prix_achat')) erreur('Accès refusé : valorisation du stock');
      const dep = ajouterJours(aujourdhui(), -90);
      const rows = q(`SELECT a.id, a.code, a.designation_fr, COALESCE(f.nom_fr, '—') AS famille,
          COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id), 0) AS stock, CASE WHEN a.cmp > 0 THEN a.cmp ELSE a.prix_achat END AS cout,
          COALESCE((SELECT SUM(CASE d.type WHEN 'AV' THEN -l.qte ELSE l.qte END) FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.article_id = a.id AND ${BASE} AND d.date >= ?), 0) AS vendu90
        FROM articles a LEFT JOIN familles f ON f.id = a.famille_id WHERE a.actif = 1 ORDER BY a.designation_fr`, dep);
      const lignes = rows.map((r) => {
        const parJour = r.vendu90 / 90;
        return { id: r.id, code: r.code, designation_fr: r.designation_fr, famille: r.famille, stock: r2(r.stock), cout: r2(r.cout), valeur: r2(r.stock * r.cout), vendu_90j: r2(r.vendu90), couverture_jours: parJour > 0 && r.stock > 0 ? Math.round(r.stock / parJour) : null };
      });
      return { total: r2(lignes.reduce((t, l) => t + (l.valeur > 0 ? l.valeur : 0), 0)), lignes };
    },

    /** TVA collectée (ventes) et déductible (achats) par taux sur la période. */
    rapport_tva({ du, au } = {}, user) {
      autoriser(user, 'tresorerie');
      const p = periodePar(du, au);
      const calc = (domaine, types, signeNeg) => q(`SELECT CASE WHEN d.total_tva > 0 THEN l.tva_taux ELSE 0 END AS taux,
          SUM(CASE WHEN d.type = ? THEN -1 ELSE 1 END * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS base
        FROM lignes l JOIN documents d ON d.id = l.document_id WHERE d.domaine = ? AND d.statut = 'valide' AND d.type IN (${types.map(() => '?').join(',')})
          AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type = ?) AND d.date BETWEEN ? AND ? GROUP BY taux ORDER BY taux`,
        signeNeg, domaine, ...types, domaine === 'V' ? 'FA' : 'FF', p.du, p.au).map((r) => ({ taux: r.taux, base: r2(r.base), tva: r2((r.base * r.taux) / 100) }));
      const collectee = calc('V', ['TK', 'BL', 'FA', 'AV'], 'AV'); const deductible = calc('A', ['BR', 'FF', 'AF'], 'AF');
      const somme = (l) => r2(l.reduce((t, x) => t + x.tva, 0));
      return { periode: p, collectee, deductible, total_collectee: somme(collectee), total_deductible: somme(deductible), a_payer: r2(somme(collectee) - somme(deductible)) };
    },

    /** Recettes (encaissements) regroupées par mode de règlement, jour, mois, compte ou client. Les règlements « points » et « avoirs » ne sont pas de l'argent encaissé : exclus. */
    rapport_recettes({ du, au, par = 'mode' } = {}, user) {
      autoriser(user, 'tresorerie');
      if (!ext.droit(user, 'voir_finances')) erreur('Accès refusé : trésorerie');
      const p = periodePar(du, au);
      const cles = { mode: ['r.mode', 'r.mode'], jour: ['r.date', 'r.date'], mois: ['substr(r.date, 1, 7)', 'substr(r.date, 1, 7)'], compte: ['r.compte_id', 'c.nom_fr'], tiers: ['COALESCE(r.tiers_id, 0)', "COALESCE(t.nom_fr, 'Comptoir')"] };
      if (!cles[par]) erreur('Regroupement inconnu');
      const [cle, lib] = cles[par];
      const rows = q(`SELECT ${cle} AS cle, ${lib} AS libelle, MAX(c.nom_ar) AS nom_ar, COUNT(*) AS nb, SUM(r.montant) AS montant
        FROM reglements r JOIN comptes c ON c.id = r.compte_id LEFT JOIN tiers t ON t.id = r.tiers_id
        WHERE r.sens = 'E' AND r.mode NOT IN ('P','F','A') AND r.date BETWEEN ? AND ? GROUP BY ${cle} ORDER BY ${par === 'jour' || par === 'mois' ? 'cle' : 'montant DESC'}`, p.du, p.au);
      const total = rows.reduce((t, r) => t + r.montant, 0);
      return { periode: p, par, total: r2(total), lignes: rows.map((r) => ({ cle: r.cle, libelle: r.libelle, nom_ar: par === 'compte' ? r.nom_ar : null, nb: r.nb, montant: r2(r.montant), part: total ? r2((r.montant / total) * 100) : 0 })) };
    },

    /** Dépenses : charges de la caisse (loyer, salaires…) et règlements sortants (fournisseurs, autres), par catégorie, jour, mois ou compte. */
    rapport_depenses({ du, au, par = 'categorie' } = {}, user) {
      autoriser(user, 'tresorerie');
      if (!ext.droit(user, 'voir_finances')) erreur('Accès refusé : trésorerie');
      const p = periodePar(du, au);
      if (!['categorie', 'jour', 'mois', 'compte'].includes(par)) erreur('Regroupement inconnu');
      const lignesBrutes = [
        ...q('SELECT c.date, c.type AS cat, c.montant, c.compte_id FROM charges c WHERE c.date BETWEEN ? AND ?', p.du, p.au),
        ...q(`SELECT r.date, CASE WHEN t.type IN ('F','CF') THEN 'fournisseurs' ELSE 'autres_sorties' END AS cat, r.montant, r.compte_id
              FROM reglements r LEFT JOIN tiers t ON t.id = r.tiers_id WHERE r.sens = 'S' AND r.mode NOT IN ('P','F','A') AND r.date BETWEEN ? AND ?`, p.du, p.au),
      ];
      const noms = new Map(q('SELECT id, nom_fr FROM comptes').map((c) => [c.id, c.nom_fr]));
      const regr = new Map();
      for (const l of lignesBrutes) {
        const cle = par === 'categorie' ? l.cat : par === 'jour' ? l.date : par === 'mois' ? l.date.slice(0, 7) : (l.compte_id ?? 0);
        const x = regr.get(cle) || { cle, libelle: par === 'compte' ? (noms.get(cle) ?? '—') : String(cle), nb: 0, montant: 0 };
        x.nb += 1; x.montant += l.montant; regr.set(cle, x);
      }
      let rows = [...regr.values()];
      rows = par === 'jour' || par === 'mois' ? rows.sort((a, b) => String(a.cle).localeCompare(String(b.cle))) : rows.sort((a, b) => b.montant - a.montant);
      const total = rows.reduce((t, r) => t + r.montant, 0);
      return { periode: p, par, total: r2(total), lignes: rows.map((r) => ({ ...r, montant: r2(r.montant), part: total ? r2((r.montant / total) * 100) : 0 })) };
    },

    /** Flux de trésorerie : entrées, sorties, net et solde cumulé (jour par jour, ou mois par mois au-delà de 93 jours), à partir du solde d'ouverture. */
    rapport_flux({ du, au, compte_id } = {}, user) {
      autoriser(user, 'tresorerie');
      if (!ext.droit(user, 'voir_finances')) erreur('Accès refusé : trésorerie');
      const p = periodePar(du, au);
      const parMois = p.nb > 93;
      const filtre = compte_id ? ' AND compte_id = ' + Number(compte_id) : '';
      const hors = "mode NOT IN ('P','F','A')";
      const initial = un(`SELECT COALESCE(SUM(solde_initial), 0) AS s FROM comptes WHERE 1 = 1${compte_id ? ' AND id = ' + Number(compte_id) : ''}`).s;
      const avant = (sens) => un(`SELECT COALESCE(SUM(montant), 0) AS s FROM reglements WHERE sens = ? AND ${hors} AND date < ?${filtre}`, sens, p.du).s;
      const chargesAvant = un(`SELECT COALESCE(SUM(montant), 0) AS s FROM charges WHERE date < ?${filtre}`, p.du).s;
      const ouverture = r2(initial + avant('E') - avant('S') - chargesAvant);
      const k = parMois ? 'substr(date, 1, 7)' : 'date';
      const entrees = new Map(q(`SELECT ${k} AS k, SUM(montant) AS m FROM reglements WHERE sens = 'E' AND ${hors} AND date BETWEEN ? AND ?${filtre} GROUP BY k`, p.du, p.au).map((r) => [r.k, r.m]));
      const sorties = new Map(q(`SELECT ${k} AS k, SUM(montant) AS m FROM reglements WHERE sens = 'S' AND ${hors} AND date BETWEEN ? AND ?${filtre} GROUP BY k`, p.du, p.au).map((r) => [r.k, r.m]));
      for (const r of q(`SELECT ${k} AS k, SUM(montant) AS m FROM charges WHERE date BETWEEN ? AND ?${filtre} GROUP BY k`, p.du, p.au)) sorties.set(r.k, (sorties.get(r.k) || 0) + r.m);
      const periodes = [];
      if (parMois) { const fin = p.au.slice(0, 7); for (let m = p.du.slice(0, 7); m <= fin; m = iso(new Date(`${m}-15T12:00:00Z`).setUTCMonth(new Date(`${m}-15T12:00:00Z`).getUTCMonth() + 1)).slice(0, 7)) periodes.push(m); }
      else for (let d = p.du; d <= p.au; d = ajouterJours(d, 1)) periodes.push(d);
      let solde = ouverture;
      const lignes = periodes.map((kk) => { const e = r2(entrees.get(kk) || 0); const sx = r2(sorties.get(kk) || 0); solde = r2(solde + e - sx); return { k: kk, entrees: e, sorties: sx, net: r2(e - sx), solde }; });
      return { periode: p, ouverture, cloture: solde, total_entrees: r2(lignes.reduce((t, l) => t + l.entrees, 0)), total_sorties: r2(lignes.reduce((t, l) => t + l.sorties, 0)), lignes };
    },

    /** Suivi des chèques sur la période : statut (reçu, remis en banque, encaissé, impayé), échéance, banque ; totaux par statut. */
    rapport_cheques({ du, au, statut } = {}, user) {
      autoriser(user, 'tresorerie');
      if (!ext.droit(user, 'voir_finances')) erreur('Accès refusé : trésorerie');
      const p = periodePar(du, au);
      const lignes = api.cheques_liste({ du: p.du, au: p.au, statut }, user);
      const somme = (f) => r2(lignes.filter(f).reduce((t, l) => t + l.montant, 0));
      return {
        periode: p, lignes,
        recus: somme((l) => l.sens === 'E'), emis: somme((l) => l.sens === 'S'),
        a_encaisser: somme((l) => l.sens === 'E' && l.a_traiter), encaisses: somme((l) => l.sens === 'E' && l.statut === 'encaisse'), impayes: somme((l) => l.sens === 'E' && l.statut === 'impaye'),
      };
    },

    /** Caisse par vendeur / caissier : ventes, panier moyen, remises, annulations, encaissements par mode, sessions et écarts de caisse.
     *  `par` : vendeur (une ligne par vendeur), jour (toutes caisses confondues) ou vendeur_jour. Réservé au droit « voir_ca » : il dévoile le travail des autres. */
    rapport_caisse({ du, au, par = 'vendeur', user_id } = {}, user) {
      autoriser(user, 'ventes');
      if (!ext.droit(user, 'voir_ca')) erreur('Accès refusé : chiffre d\'affaires');
      if (!['vendeur', 'jour', 'vendeur_jour'].includes(par)) erreur('Regroupement inconnu');
      const marges = !!ext.droit(user, 'marges');
      const p = periodePar(du, au);
      const filtre = user_id ? Number(user_id) : null;
      const cle = (jour, uid) => (par === 'vendeur' ? String(uid ?? 0) : par === 'jour' ? jour : `${jour}|${uid ?? 0}`);
      const noms = new Map(q('SELECT id, COALESCE(nom, login) AS nom FROM users').map((u) => [u.id, u.nom]));
      const lignes = new Map();
      const ligne = (jour, uid) => {
        const k = cle(jour, uid);
        if (!lignes.has(k)) lignes.set(k, { cle: k, jour: par === 'vendeur' ? null : jour, user_id: par === 'jour' ? null : (uid ?? 0), vendeur: par === 'jour' ? null : (noms.get(uid) ?? '—'),
          tickets: 0, ca_ht: 0, ca_ttc: 0, remises: 0, annulations: 0, montant_annul: 0, especes: 0, cheques: 0, cartes: 0, virements: 0, autres: 0, sessions: 0, ecart: 0, sessions_ecart: 0, cout: 0 });
        return lignes.get(k);
      };
      const ou = (col) => (filtre ? ` AND ${col} = ${filtre}` : '');
      // Tickets de caisse et annulations (avoirs issus d'un ticket)
      for (const d of q(`SELECT d.id, d.date, d.user_id, d.type, d.total_ht, d.net_a_payer, d.total_remise,
            COALESCE((SELECT SUM(l.qte * l.prix_ht * l.remise_pct / 100) FROM lignes l WHERE l.document_id = d.id), 0) AS remises_lignes,
            COALESCE((SELECT SUM(l.qte * COALESCE(l.cout, 0)) FROM lignes l WHERE l.document_id = d.id), 0) AS cout
          FROM documents d WHERE d.domaine = 'V' AND d.statut = 'valide' AND (d.type = 'TK' OR (d.type = 'AV' AND d.origine_id IN (SELECT id FROM documents WHERE type = 'TK')))
            AND d.date BETWEEN ? AND ?${ou('d.user_id')}`, p.du, p.au)) {
        const l = ligne(d.date, d.user_id);
        if (d.type === 'TK') { l.tickets += 1; l.ca_ht += d.total_ht; l.ca_ttc += d.net_a_payer; l.remises += d.total_remise + d.remises_lignes; l.cout += d.cout; }
        else { l.annulations += 1; l.montant_annul += d.net_a_payer; }
      }
      // Encaissements de la caisse, par mode (argent réellement reçu : les bons, points et avoirs vont dans « autres »)
      for (const r of q(`SELECT r.date, r.user_id, r.mode, r.sens, r.montant FROM reglements r WHERE r.session_id IS NOT NULL AND r.date BETWEEN ? AND ?${ou('r.user_id')}`, p.du, p.au)) {
        const l = ligne(r.date, r.user_id); const m = r.sens === 'E' ? r.montant : -r.montant;
        if (r.mode === 'E') l.especes += m; else if (r.mode === 'C') l.cheques += m; else if (r.mode === 'B') l.cartes += m; else if (r.mode === 'V') l.virements += m; else l.autres += m;
      }
      // Sessions de caisse et écarts à la clôture
      for (const s of q(`SELECT substr(ouvert_le, 1, 10) AS jour, user_id, ecart FROM sessions_caisse WHERE substr(ouvert_le, 1, 10) BETWEEN ? AND ?${ou('user_id')}`, p.du, p.au)) {
        const l = ligne(s.jour, s.user_id); l.sessions += 1;
        if (s.ecart !== null && Math.abs(s.ecart) > 0.005) { l.ecart += s.ecart; l.sessions_ecart += 1; }
      }
      let rows = [...lignes.values()].map((l) => ({
        cle: l.cle, jour: l.jour, user_id: l.user_id, vendeur: l.vendeur, tickets: l.tickets, ca_ht: r2(l.ca_ht), ca_ttc: r2(l.ca_ttc), panier: l.tickets ? r2(l.ca_ttc / l.tickets) : 0,
        remises: r2(l.remises), taux_remise: l.ca_ht + l.remises ? r2((l.remises / (l.ca_ht + l.remises)) * 100) : 0, annulations: l.annulations, montant_annul: r2(l.montant_annul),
        especes: r2(l.especes), cheques: r2(l.cheques), cartes: r2(l.cartes), virements: r2(l.virements), autres: r2(l.autres), sessions: l.sessions, ecart: r2(l.ecart), sessions_ecart: l.sessions_ecart,
        marge: marges ? r2(l.ca_ht - l.cout) : null, taux_marge: marges && l.ca_ht ? r2(((l.ca_ht - l.cout) / l.ca_ht) * 100) : null,
      }));
      rows = par === 'vendeur' ? rows.sort((a, b) => b.ca_ttc - a.ca_ttc) : rows.sort((a, b) => String(a.cle).localeCompare(String(b.cle)));
      const somme = (k) => r2(rows.reduce((t, r) => t + (r[k] || 0), 0));
      const tickets = rows.reduce((t, r) => t + r.tickets, 0);
      return { periode: p, par, marges, lignes: rows, total: { tickets, ca_ht: somme('ca_ht'), ca_ttc: somme('ca_ttc'), panier: tickets ? r2(somme('ca_ttc') / tickets) : 0, remises: somme('remises'), annulations: rows.reduce((t, r) => t + r.annulations, 0), montant_annul: somme('montant_annul'), ecart: somme('ecart'), marge: marges ? somme('marge') : null } };
    },

    // ------------------------------------------------------------------ Stock
    /** Mouvements de stock (entrées / sorties) par période, article et dépôt. Avec un article : c'est sa fiche de stock (carte) avec solde progressif. */
    rapport_stock_mouvements({ du, au, article_id, depot_id } = {}, user) {
      autoriser(user, 'stock');
      const p = periodePar(du, au);
      const w = ['m.date BETWEEN ? AND ?']; const prm = [p.du, p.au];
      if (article_id) { w.push('m.article_id = ?'); prm.push(Number(article_id)); }
      if (depot_id) { w.push('m.depot_id = ?'); prm.push(Number(depot_id)); }
      const origine = (m) => {
        if (m.source === 'doc') {
          if (['TK', 'BL', 'FA'].includes(m.doc_type)) return 'vente'; if (m.doc_type === 'AV') return 'retour_client';
          if (['BR', 'FF'].includes(m.doc_type)) return 'achat'; if (m.doc_type === 'AF') return 'retour_fournisseur'; return 'document';
        }
        return ['ajustement', 'transfert', 'perte', 'initial'].includes(m.source) ? m.source : 'autre';
      };
      const rows = q(`SELECT m.id, m.date, m.qte, m.source, m.note, a.id AS article_id, a.code, a.designation_fr, a.designation_ar, d.nom_fr AS depot, d.nom_ar AS depot_ar, doc.type AS doc_type, doc.ref AS doc_ref
        FROM stock_mouvements m JOIN articles a ON a.id = m.article_id JOIN depots d ON d.id = m.depot_id LEFT JOIN documents doc ON doc.id = m.document_id
        WHERE ${w.join(' AND ')} ORDER BY m.date, m.id LIMIT 5000`, ...prm);
      let ouverture = null;
      if (article_id) ouverture = r2(un(`SELECT COALESCE(SUM(qte), 0) AS s FROM stock_mouvements WHERE article_id = ? AND date < ?${depot_id ? ' AND depot_id = ' + Number(depot_id) : ''}`, Number(article_id), p.du).s);
      let solde = ouverture ?? 0;
      const lignes = rows.map((m) => { solde = r2(solde + m.qte); return { date: m.date, code: m.code, designation_fr: m.designation_fr, designation_ar: m.designation_ar, depot: m.depot, depot_ar: m.depot_ar, origine: origine(m), reference: m.doc_ref ?? '', note: m.note ?? '', entree: m.qte > 0 ? r2(m.qte) : 0, sortie: m.qte < 0 ? r2(-m.qte) : 0, solde: article_id ? solde : null }; });
      return { periode: p, article_id: article_id ? Number(article_id) : null, ouverture, cloture: article_id ? solde : null, total_entrees: r2(lignes.reduce((t, l) => t + l.entree, 0)), total_sorties: r2(lignes.reduce((t, l) => t + l.sortie, 0)), tronque: rows.length >= 5000, lignes };
    },

    /** Ruptures, stocks négatifs et sous le seuil d'alerte, avec ce qui manque, les ventes des 30 derniers jours et la couverture restante en jours. */
    rapport_stock_ruptures({ depot_id } = {}, user) {
      autoriser(user, 'stock');
      const aujourd = aujourdhui(); const depuis = ajouterJours(aujourd, -30);
      const stockSql = `(SELECT COALESCE(SUM(qte), 0) FROM stock_mouvements WHERE article_id = a.id${depot_id ? ' AND depot_id = ' + Number(depot_id) : ''})`;
      const rows = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, COALESCE(f.nom_fr, '—') AS famille, COALESCE(f.nom_ar, f.nom_fr, '—') AS famille_ar, a.seuil_alerte, ${stockSql} AS stock,
          COALESCE((SELECT SUM(CASE d.type WHEN 'AV' THEN -l.qte ELSE l.qte END) FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.article_id = a.id AND ${BASE} AND d.date >= ?), 0) AS vendu30
        FROM articles a LEFT JOIN familles f ON f.id = a.famille_id WHERE a.actif = 1 AND a.suivi_stock = 1 AND a.code <> 'DIVERS' AND (${stockSql} <= 0 OR (a.seuil_alerte > 0 AND ${stockSql} <= a.seuil_alerte))`, depuis);
      const lignes = rows.map((r) => {
        const parJour = r.vendu30 / 30; const etat = r.stock < -0.0005 ? 'negatif' : r.stock <= 0.0005 ? 'rupture' : 'sous_seuil';
        return { id: r.id, code: r.code, designation_fr: r.designation_fr, designation_ar: r.designation_ar, famille: r.famille, famille_ar: r.famille_ar, stock: r2(r.stock), seuil: r.seuil_alerte, manque: r2(Math.max(0, r.seuil_alerte - r.stock)), vendu_30j: r2(r.vendu30), couverture_jours: parJour > 0 && r.stock > 0 ? Math.round(r.stock / parJour) : null, etat };
      }).sort((a, b) => ({ negatif: 0, rupture: 1, sous_seuil: 2 }[a.etat] - { negatif: 0, rupture: 1, sous_seuil: 2 }[b.etat]) || b.vendu_30j - a.vendu_30j);
      const nb = (e) => lignes.filter((l) => l.etat === e).length;
      return { lignes, nb_negatifs: nb('negatif'), nb_ruptures: nb('rupture'), nb_sous_seuil: nb('sous_seuil') };
    },

    /** Péremptions (DLC) : lots périmés ou qui le seront dans les « jours » à venir. La valeur n'est donnée qu'aux profils qui voient les prix d'achat. */
    rapport_peremptions({ jours = 60 } = {}, user) {
      autoriser(user, 'stock');
      const aj = aujourdhui(); const voit = !!ext.droit(user, 'voir_prix_achat');
      const lignes = api.peremptions({ jours: Number(jours) || 60 }, { ...user, role: 'admin' }).map((l) => ({ code: l.code, designation_fr: l.designation_fr, numero: l.numero, dlc: l.dlc, jours_restants: ecartJours(aj, l.dlc), perime: l.perime, stock: r2(l.stock), valeur: voit ? l.valeur : null }));
      const somme = (f) => (voit ? r2(lignes.filter(f).reduce((t, l) => t + (l.valeur || 0), 0)) : null);
      return { jours: Number(jours) || 60, lignes, nb_perimes: lignes.filter((l) => l.perime).length, valeur_perimes: somme((l) => l.perime), valeur_a_venir: somme((l) => !l.perime) };
    },

    /** Numéros de série et garanties : en stock ou vendus, client, dates et fin de garantie. */
    rapport_series({ statut, recherche = '' } = {}, user) {
      autoriser(user, 'stock');
      const aj = aujourdhui();
      const lignes = q(`SELECT ns.serie, ns.statut, ns.date_entree, ns.date_sortie, ns.garantie_fin, a.code, a.designation_fr, t.nom_fr AS client, t.nom_ar AS client_ar
        FROM numeros_serie ns JOIN articles a ON a.id = ns.article_id LEFT JOIN tiers t ON t.id = ns.tiers_id
        WHERE (? IS NULL OR ns.statut = ?) AND (ns.serie LIKE ? OR a.designation_fr LIKE ? OR COALESCE(t.nom_fr, '') LIKE ?) ORDER BY a.designation_fr, ns.serie LIMIT 5000`, statut ?? null, statut ?? null, `%${recherche}%`, `%${recherche}%`, `%${recherche}%`)
        .map((r) => ({ ...r, garantie: !r.garantie_fin ? 'aucune' : r.garantie_fin >= aj ? 'en_cours' : 'expiree' }));
      return { lignes, en_stock: lignes.filter((l) => l.statut === 'stock').length, vendus: lignes.filter((l) => l.statut === 'vendu').length, sous_garantie: lignes.filter((l) => l.garantie === 'en_cours').length };
    },

    /** Analyse ABC (Pareto) : classe A = les articles qui font les 80 % premiers du critère, B les 15 % suivants, C le reste. Critère : ca, marge ou qte. */
    rapport_abc({ du, au, critere = 'ca' } = {}, user) {
      autoriser(user, 'stock');
      if (!['ca', 'marge', 'qte'].includes(critere)) erreur('Critère inconnu');
      if (critere !== 'qte' && !ext.droit(user, 'voir_ca')) erreur('Accès refusé : chiffre d\'affaires');
      if (critere === 'marge' && !ext.droit(user, 'marges')) erreur('Accès refusé : consultation des marges');
      const p = periodePar(du, au);
      const rows = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, COALESCE(f.nom_fr, '—') AS famille,
          SUM(${SIGNE} * l.qte) AS qte, SUM(${SIGNE} * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS ca, SUM(${SIGNE} * l.qte * COALESCE(l.cout, 0)) AS cout
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN familles f ON f.id = a.famille_id
        WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY a.id`, p.du, p.au)
        .map((r) => ({ ...r, valeur: critere === 'qte' ? r.qte : critere === 'ca' ? r.ca : r.ca - r.cout })).filter((r) => r.valeur > 0).sort((a, b) => b.valeur - a.valeur);
      const total = rows.reduce((t, r) => t + r.valeur, 0);
      let cumul = 0;
      const lignes = rows.map((r, i) => { const avant = cumul; cumul += r.valeur; const part = total ? (cumul / total) * 100 : 0; return { rang: i + 1, code: r.code, designation_fr: r.designation_fr, designation_ar: r.designation_ar, famille: r.famille, valeur: r2(r.valeur), part: r2(total ? (r.valeur / total) * 100 : 0), cumul: r2(part), classe: (total ? (avant / total) * 100 : 0) < 80 ? 'A' : (total ? (avant / total) * 100 : 0) < 95 ? 'B' : 'C' }; });
      const classe = (c) => { const l = lignes.filter((x) => x.classe === c); return { nb: l.length, part: r2(l.reduce((t, x) => t + x.part, 0)) }; };
      return { periode: p, critere, total: r2(total), classes: { A: classe('A'), B: classe('B'), C: classe('C') }, lignes };
    },

    /** Pertes et casses (déclarées en caisse ou au stock) : par type, article, jour ou mois, avec leur valeur au coût. */
    rapport_pertes({ du, au, par = 'type' } = {}, user) {
      autoriser(user, 'stock');
      const p = periodePar(du, au);
      const cles = { type: ['p.type', 'p.type'], article: ['a.id', 'a.designation_fr'], jour: ['p.date', 'p.date'], mois: ['substr(p.date, 1, 7)', 'substr(p.date, 1, 7)'] };
      if (!cles[par]) erreur('Regroupement inconnu');
      const voit = !!ext.droit(user, 'voir_prix_achat');
      const [cle, lib] = cles[par];
      const rows = q(`SELECT ${cle} AS cle, ${lib} AS libelle, COUNT(*) AS nb, SUM(p.qte) AS qte, SUM(p.qte * p.cout) AS valeur FROM pertes p JOIN articles a ON a.id = p.article_id
        WHERE p.date BETWEEN ? AND ? GROUP BY ${cle} ORDER BY ${par === 'jour' || par === 'mois' ? 'cle' : 'valeur DESC'}`, p.du, p.au);
      return { periode: p, par, voit_valeur: voit, total: voit ? r2(rows.reduce((t, r) => t + r.valeur, 0)) : null, lignes: rows.map((r) => ({ cle: r.cle, libelle: r.libelle, nb: r.nb, qte: r2(r.qte), valeur: voit ? r2(r.valeur) : null })) };
    },

    /** Créances et dettes par ancienneté (courant, 1-30, 31-60, plus de 60 jours) : de quoi relancer ou payer dans l'ordre. */
    rapport_anciennete({ sens = 'C' } = {}, user) {
      autoriser(user, 'tresorerie');
      const admin = { ...user, role: 'admin' };
      const tranches = [0, 0, 0, 0];
      const lignes = [];
      for (const t of api.tiers_liste({ type: sens }, admin)) {
        if ((t.solde || 0) <= 0.005) continue;
        const imp = api.tiers_impayes({ id: t.id }, admin);
        const r = [0, 0, 0, 0];
        for (const d of imp) { const age = Math.max(0, ecartJours(d.echeance || d.date, aujourdhui())); r[age <= 0 ? 0 : age <= 30 ? 1 : age <= 60 ? 2 : 3] += d.reste; }
        const reste = r.reduce((a, b) => a + b, 0);
        const ecart = t.solde - reste;     // solde initial et mouvements hors documents : rangés en « courant »
        if (ecart > 0.005) r[0] += ecart;
        r.forEach((x, i) => { tranches[i] += x; });
        lignes.push({ id: t.id, nom_fr: t.nom_fr, nom_ar: t.nom_ar, courant: r2(r[0]), t1: r2(r[1]), t2: r2(r[2]), t3: r2(r[3]), total: r2(t.solde) });
      }
      lignes.sort((a, b) => b.total - a.total);
      return { sens, tranches: tranches.map(r2), lignes };
    },

    /** Tableau de bord : indicateurs comparés à la période précédente, tendances, classements et alertes à traiter. */
    analyse_tableau({ du, au } = {}, user) {
      autoriser(user, 'tableau');
      if (!ext.droit(user, 'voir_ca')) erreur('Accès refusé : chiffre d\'affaires');
      const marges = !!ext.droit(user, 'marges');
      const p = periodePar(du, au);
      const cur = indicateurs(p.du, p.au, marges); const prec = indicateurs(p.prec_du, p.prec_au, marges);
      const v = (k) => variation(cur[k], prec[k]);
      const kpi = { ...cur, var_ca: v('ca'), var_tickets: v('tickets'), var_panier: v('panier'), var_achats: v('achats'), var_marge: marges ? v('marge') : null, prec: { ca: prec.ca, tickets: prec.tickets, panier: prec.panier, marge: prec.marge } };
      const courbe = serie(p.du, p.au); const courbePrec = serie(p.prec_du, p.prec_au);
      const aujourd = aujourdhui();
      const jour = indicateurs(aujourd, aujourd, marges); const hier = indicateurs(ajouterJours(aujourd, -1), ajouterJours(aujourd, -1), marges);
      const sem = indicateurs(ajouterJours(aujourd, -6), aujourd, marges); const semPrec = indicateurs(ajouterJours(aujourd, -13), ajouterJours(aujourd, -7), marges);

      // Ventes par heure de la journée (tickets de caisse de la période, heure locale)
      const heures = Array.from({ length: 24 }, (_, h) => ({ h, ca: 0, n: 0 }));
      for (const r of q("SELECT d.cree_le, d.total_ht FROM documents d WHERE d.domaine = 'V' AND d.statut = 'valide' AND d.type = 'TK' AND d.date BETWEEN ? AND ?", p.du, p.au)) {
        const t = new Date(`${String(r.cree_le).replace(' ', 'T')}Z`); const h = Number.isNaN(t.getTime()) ? null : t.getHours();
        if (h !== null) { heures[h].ca += r.total_ht; heures[h].n += 1; }
      }
      heures.forEach((x) => { x.ca = r2(x.ca); });

      // Produits : chiffre d'affaires, quantités, marge
      const produits = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, COALESCE(f.nom_fr, '—') AS famille, COALESCE(f.nom_ar, f.nom_fr, '—') AS famille_ar,
          SUM(${SIGNE} * l.qte) AS qte, SUM(${SIGNE} * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS ca,
          SUM(${SIGNE} * l.qte * COALESCE(l.cout, 0)) AS cout
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN familles f ON f.id = a.famille_id
        WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY a.id ORDER BY ca DESC LIMIT 60`, p.du, p.au)
        .map((r) => ({ id: r.id, code: r.code, designation_fr: r.designation_fr, designation_ar: r.designation_ar, famille: r.famille, famille_ar: r.famille_ar, qte: r2(r.qte), ca: r2(r.ca), marge: marges ? r2(r.ca - r.cout) : null, taux_marge: marges && r.ca ? r2(((r.ca - r.cout) / r.ca) * 100) : null }));

      // Familles
      const familles = q(`SELECT COALESCE(f.nom_fr, '—') AS nom_fr, COALESCE(f.nom_ar, f.nom_fr, '—') AS nom_ar,
          SUM(${SIGNE} * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS ca, SUM(${SIGNE} * l.qte * COALESCE(l.cout, 0)) AS cout
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN familles f ON f.id = a.famille_id
        WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY f.id ORDER BY ca DESC`, p.du, p.au)
        .map((r) => ({ nom_fr: r.nom_fr, nom_ar: r.nom_ar, ca: r2(r.ca), marge: marges ? r2(r.ca - r.cout) : null }));

      // Caissiers (ventes de caisse), avec annulations, remises et écarts de caisse
      const caissiers = q(`SELECT u.id, COALESCE(u.nom, u.login) AS nom, COUNT(DISTINCT CASE WHEN d.type = 'TK' THEN d.id END) AS tickets,
          COALESCE(SUM(CASE WHEN d.type = 'TK' THEN d.total_ht ELSE 0 END), 0) AS ca, COALESCE(SUM(CASE WHEN d.type = 'TK' THEN d.total_remise ELSE 0 END), 0) AS remises,
          COUNT(DISTINCT CASE WHEN d.type = 'AV' THEN d.id END) AS annulations, COALESCE(SUM(CASE WHEN d.type = 'AV' THEN d.total_ht ELSE 0 END), 0) AS montant_annul
        FROM documents d JOIN users u ON u.id = d.user_id WHERE ${BASE} AND d.type IN ('TK','AV') AND d.date BETWEEN ? AND ? GROUP BY u.id ORDER BY ca DESC`, p.du, p.au)
        .map((r) => {
          const marge = marges ? un(`SELECT COALESCE(SUM(l.qte * COALESCE(l.cout, 0)), 0) AS c FROM lignes l JOIN documents d ON d.id = l.document_id WHERE ${BASE} AND d.type = 'TK' AND d.user_id = ? AND d.date BETWEEN ? AND ?`, r.id, p.du, p.au).c : null;
          const ec = un("SELECT COALESCE(SUM(ecart), 0) AS e, COUNT(CASE WHEN ecart IS NOT NULL AND ABS(ecart) > 0.005 THEN 1 END) AS n FROM sessions_caisse WHERE user_id = ? AND substr(ouvert_le, 1, 10) BETWEEN ? AND ?", r.id, p.du, p.au);
          return { id: r.id, nom: r.nom, tickets: r.tickets, ca: r2(r.ca), panier: r.tickets ? r2(r.ca / r.tickets) : 0, marge: marges ? r2(r.ca - marge) : null, remises: r2(r.remises), annulations: r.annulations, montant_annul: r2(r.montant_annul), ecart_caisse: r2(ec.e), sessions_ecart: ec.n };
        });

      // Clients et fournisseurs
      const clients = q(`SELECT t.id, t.nom_fr, t.nom_ar, SUM(${SIGNE} * d.total_ht) AS ca, COUNT(DISTINCT CASE WHEN d.type <> 'AV' THEN d.id END) AS nb FROM documents d JOIN tiers t ON t.id = d.tiers_id
        WHERE ${BASE} AND d.date BETWEEN ? AND ? GROUP BY t.id ORDER BY ca DESC LIMIT 8`, p.du, p.au).map((r) => ({ ...r, ca: r2(r.ca) }));
      const admin = { ...user, role: 'admin' };
      const creances = api.tiers_liste({ type: 'C' }, admin).filter((t) => (t.solde || 0) > 0.005).sort((a, b) => b.solde - a.solde).slice(0, 6).map((t) => ({ id: t.id, nom_fr: t.nom_fr, nom_ar: t.nom_ar, solde: r2(t.solde), plafond: t.solde_max || 0 }));
      const dettes = api.tiers_liste({ type: 'F' }, admin).filter((t) => (t.solde || 0) > 0.005).sort((a, b) => b.solde - a.solde).slice(0, 6).map((t) => ({ id: t.id, nom_fr: t.nom_fr, nom_ar: t.nom_ar, solde: r2(t.solde) }));

      // Alertes à traiter
      const stockSql = '(SELECT COALESCE(SUM(qte), 0) FROM stock_mouvements WHERE article_id = a.id)';
      const bas = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, a.seuil_alerte, ${stockSql} AS stock FROM articles a WHERE a.actif = 1 AND a.seuil_alerte > 0 AND ${stockSql} <= a.seuil_alerte ORDER BY (${stockSql} - a.seuil_alerte) LIMIT 8`);
      const nbRuptures = un(`SELECT COUNT(*) AS n FROM articles a WHERE a.actif = 1 AND ${stockSql} <= 0`).n;
      const negatifs = un(`SELECT COUNT(*) AS n FROM articles a WHERE a.actif = 1 AND ${stockSql} < -0.0005`).n;
      const limiteDormant = ajouterJours(aujourd, -60);
      const dormants = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, ${stockSql} AS stock, ${stockSql} * CASE WHEN a.cmp > 0 THEN a.cmp ELSE a.prix_achat END AS valeur
        FROM articles a WHERE a.actif = 1 AND ${stockSql} > 0 AND NOT EXISTS (SELECT 1 FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.article_id = a.id AND d.domaine = 'V' AND d.statut = 'valide' AND d.date >= ?)
        ORDER BY valeur DESC LIMIT 8`, limiteDormant).map((r) => ({ ...r, stock: r2(r.stock), valeur: marges ? r2(r.valeur) : null }));
      const retard = q(`SELECT d.id, d.ref, d.date, t.nom_fr AS fournisseur, d.net_a_payer FROM documents d LEFT JOIN tiers t ON t.id = d.tiers_id
        WHERE d.domaine = 'A' AND d.type = 'CA' AND d.statut = 'valide' AND d.date < ? AND NOT EXISTS (SELECT 1 FROM documents r WHERE r.origine_id = d.id AND r.statut = 'valide' AND r.type IN ('BR','FF'))
        ORDER BY d.date LIMIT 8`, ajouterJours(aujourd, -7)).map((r) => ({ ...r, jours: ecartJours(r.date, aujourd) }));
      const ecarts = q("SELECT s.id, substr(s.ouvert_le, 1, 10) AS date, COALESCE(u.nom, u.login) AS caissier, s.ecart FROM sessions_caisse s JOIN users u ON u.id = s.user_id WHERE s.ecart IS NOT NULL AND ABS(s.ecart) > 0.005 AND substr(s.ouvert_le, 1, 10) BETWEEN ? AND ? ORDER BY ABS(s.ecart) DESC LIMIT 8", p.du, p.au);

      const chq = ext.droit(user, 'voir_finances') && ext.modulesDe(user).some((m) => m === '*' || m === 'tresorerie' || m === 'tresorerie:lecture') ? api.cheques_resume({}, admin) : null;
      const base = api.tableau_de_bord({}, admin);
      const peutBase = !!ext.droit(user, 'voir_finances');
      return {
        periode: p, marges, kpi,
        jours: { aujourdhui: jour, hier, semaine: sem, semaine_prec: semPrec },
        courbe, courbe_prec: courbePrec, heures, produits, familles, caissiers, clients,
        creances: peutBase ? creances : [], dettes: peutBase ? dettes : [],
        finances: peutBase ? { creances: base.creances, dettes: base.dettes, tresorerie: base.tresorerie, valeur_stock: marges ? base.valeur_stock : null, factures_impayees: base.factures_impayees } : null,
        alertes: { stock_bas: bas.map((r) => ({ ...r, stock: r2(r.stock) })), nb_ruptures: nbRuptures, stock_negatif: negatifs, dormants, commandes_retard: retard, ecarts_caisse: ecarts, controle: user.role === 'admin' ? (() => { const c = api.controle_resume({ du: ajouterJours(aujourd, -1), au: aujourd }, user); return { echecs: c.compteurs.echecs_connexion, repetees: c.tentatives_repetees.length, responsable_refuses: c.compteurs.responsable_refuses, acces_refuses: c.compteurs.acces_refuses }; })() : null, cheques: chq ? { echus: chq.echus, impayes: chq.impayes, a_encaisser: chq.a_encaisser } : null },
      };
    },
  };
}
