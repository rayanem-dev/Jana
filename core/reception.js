// Réceptions liées aux commandes fournisseurs : commandé / déjà reçu / reçu / écart, lignes refusées avec motif,
// reliquat laissé ouvert ou soldé, contrôles anti-fraude (excédent, produit hors commande, écart de prix, séparation des tâches,
// antidatage) et motif obligatoire pour toute correction d'un document validé. Les dérogations passent par un responsable.
export function creerReception(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui, ext, chargerDoc } = o;
  const EPS = 1e-9;
  const arrondi3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
  const ecartPct = (a, b) => (num(b) ? (Math.abs(num(a) - num(b)) / Math.abs(num(b))) * 100 : (num(a) ? 100 : 0));
  const jourMoins = (n) => { const d = new Date(`${aujourdhui()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const nomLigne = (l) => l.designation || un('SELECT designation_fr FROM articles WHERE id = ?', l.article_id)?.designation_fr || l.article_code || '?';
  const avecSup = (f) => (args, user) => f(args, args?.superviseur && user ? { ...user, superviseur: args.superviseur } : user);

  /** Quantité déjà reçue (réceptions validées) pour une ligne de commande, sans compter la réception `sauf`. */
  const recu = (ligneId, sauf = 0) => un("SELECT COALESCE(SUM(l.qte),0) AS n FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.origine_ligne_id = ? AND d.type = 'BR' AND d.statut = 'valide' AND d.id <> ?", ligneId, sauf).n;
  /** Ligne de la pièce d'origine (commande, réception) correspondant à un article. */
  const ligneOrigine = (docId, articleId) => un('SELECT id, qte, prix_ht FROM lignes WHERE document_id = ? AND article_id = ? ORDER BY id LIMIT 1', docId, articleId);

  function suivi(id) {
    const c = chargerDoc(id);
    if (c.type !== 'CA') erreur('Ce document n\'est pas une commande fournisseur');
    const lignes = c.lignes.map((l) => {
      const r = arrondi3(recu(l.id));
      const refuse = un("SELECT COALESCE(SUM(1),0) AS n FROM lignes x JOIN documents d ON d.id = x.document_id WHERE x.origine_ligne_id = ? AND d.type = 'BR' AND d.statut = 'valide' AND x.ecart_motif IS NOT NULL", l.id).n;
      return { id: l.id, article_id: l.article_id, article_code: l.article_code, designation: l.designation, commande: l.qte, recu: r, reste: Math.max(0, arrondi3(l.qte - r)), prix_ht: l.prix_ht, tva_taux: l.tva_taux, remise_pct: l.remise_pct, refus: refuse };
    });
    const receptions = q("SELECT id, ref, date, statut, net_a_payer FROM documents WHERE origine_id = ? AND type = 'BR' ORDER BY id", id);
    let etat = 'non_recue';
    if (c.statut !== 'valide') etat = 'non_envoyee';
    else if (c.solde) etat = 'soldee';
    else if (lignes.every((l) => l.reste <= EPS)) etat = 'complete';
    else if (lignes.some((l) => l.recu > EPS)) etat = 'partielle';
    return { id: c.id, ref: c.ref, date: c.date, tiers_id: c.tiers_id, tiers_nom: c.tiers_nom, statut: c.statut, solde: !!c.solde, solde_motif: c.solde_motif, etat, lignes, receptions };
  }

  // ----- Contrôles à la validation -----
  ext.hooks.avantValidation.push((d, user) => {
    if (d.domaine !== 'A' || !d.origine_id) return;
    const sup = user?.superviseur;
    const exiger = (droit, message) => {
      const propre = ext.droit(user, droit);
      if (!propre && !ext.permis(user, droit, sup)) erreur(`${message} : validation d'un responsable requise`);
      // Dérogation accordée par un responsable : tracée au journal avec son nom.
      if (!propre) api._journal(user, 'derogation', { entite: 'document', entite_id: d.id, ref: d.ref, detail: { droit, autorise_par: sup?.login, constat: message } });
    };
    const ecartPrix = num(params().achat_ecart_prix_pct, 10);
    if (d.type === 'BR') {
      const cmd = un("SELECT id, user_id FROM documents WHERE id = ? AND type = 'CA'", d.origine_id);
      if (!cmd) return;
      if (params().reception_separation === '1' && cmd.user_id && user && cmd.user_id === user.id && user.role !== 'admin') {
        erreur('Séparation des tâches : la réception doit être validée par une autre personne que celle qui a passé la commande');
      }
      const tol = num(params().reception_tolerance_pct, 0);
      for (const l of d.lignes) {
        const lc = l.origine_ligne_id ? un('SELECT id, qte, prix_ht FROM lignes WHERE id = ?', l.origine_ligne_id) : ligneOrigine(cmd.id, l.article_id);
        if (!lc) { if (l.qte > EPS) exiger('reception_hors_commande', `Produit non commandé « ${nomLigne(l)} »`); continue; }
        const reste = lc.qte - recu(lc.id, d.id);
        if (l.qte > reste * (1 + tol / 100) + EPS) exiger('reception_excedent', `Quantité reçue supérieure à la commande pour « ${nomLigne(l)} » (reste ${arrondi3(reste)}, reçu ${l.qte})`);
        if (l.qte > EPS && ecartPct(l.prix_ht, lc.prix_ht) > ecartPrix) exiger('prix_achat_ecart', `Prix différent de la commande pour « ${nomLigne(l)} » (${lc.prix_ht} → ${l.prix_ht})`);
      }
    }
    if (d.type === 'FF') {
      for (const l of d.lignes) {
        const lo = ligneOrigine(d.origine_id, l.article_id);
        if (!lo) { if (l.qte > EPS) exiger('facture_ecart', `Article facturé mais absent de la pièce d'origine « ${nomLigne(l)} »`); continue; }
        if (l.qte > lo.qte + EPS) exiger('facture_ecart', `Quantité facturée supérieure à celle reçue pour « ${nomLigne(l)} » (${lo.qte} → ${l.qte})`);
        if (l.qte > EPS && ecartPct(l.prix_ht, lo.prix_ht) > ecartPrix) exiger('facture_ecart', `Prix facturé différent de la pièce d'origine pour « ${nomLigne(l)} » (${lo.prix_ht} → ${l.prix_ht})`);
      }
    }
  });

  // ----- Antidatage -----
  ext.hooks.avantEcriture.push((d, user) => {
    const n = num(params().antidatage_jours, 0);
    if (n > 0 && d.date && d.date < jourMoins(n) && !ext.permis(user, 'antidater', user?.superviseur)) erreur(`Date trop ancienne (plus de ${n} jours) : validation d'un responsable requise`);
  });

  // ----- Méthodes -----
  const methodes = {
    commande_suivi({ id }, user) { autoriser(user, 'achats'); return suivi(id); },

    /** Crée (ou rouvre) la réception d'une commande : une ligne par article restant à recevoir. */
    reception_depuis_commande({ commande_id }, user) {
      autoriser(user, 'achats', true);
      const s = suivi(commande_id);
      if (s.statut !== 'valide') erreur('Validez (envoyez) d\'abord la commande');
      if (s.solde) erreur('Cette commande est soldée');
      const brouillon = un("SELECT id FROM documents WHERE origine_id = ? AND type = 'BR' AND statut = 'brouillon'", commande_id);
      if (brouillon) return chargerDoc(brouillon.id);
      const restants = s.lignes.filter((l) => l.reste > EPS);
      if (!restants.length) erreur('Tout est déjà reçu');
      const c = chargerDoc(commande_id);
      const aveugle = params().reception_aveugle === '1';
      return api.documents_enregistrer({
        domaine: 'A', type: 'BR', tiers_id: c.tiers_id, depot_id: c.depot_id, origine_id: c.id, num_bon_cmd: c.num_bon_cmd, observation: `Réception de ${c.ref}`,
        lignes: restants.map((l) => ({ article_id: l.article_id, designation: l.designation, qte: aveugle ? 0 : l.reste, prix_ht: l.prix_ht, remise_pct: l.remise_pct, tva_taux: l.tva_taux, origine_ligne_id: l.id, qte_commandee: l.reste })),
      }, user);
    },

    /** Abandonne le reliquat d'une commande (le fournisseur ne livrera plus) : la commande est soldée, avec son motif. */
    commande_solder({ id, motif }, user) {
      autoriser(user, 'achats', true);
      if (String(motif || '').trim().length < 3) erreur('Motif obligatoire');
      const s = suivi(id);
      if (s.statut !== 'valide') erreur('Commande non validée');
      run('UPDATE documents SET solde = 1, solde_motif = ? WHERE id = ?', String(motif).trim(), id);
      api._journal(user, 'commande_soldee', { entite: 'document', entite_id: id, ref: s.ref, detail: { motif, reste: s.lignes.filter((l) => l.reste > EPS).map((l) => ({ article: l.designation, reste: l.reste })) } });
      return suivi(id);
    },
  };

  // Champs de réception conservés à l'enregistrement ; la quantité commandée est masquée au réceptionniste en mode « à l'aveugle ».
  const enregistrer = api.documents_enregistrer;
  methodes.documents_enregistrer = avecSup((data, user) => {
    const doc = enregistrer(data, user);
    if (!(data.lignes || []).some((l) => l.origine_ligne_id !== undefined || l.qte_commandee !== undefined || l.ecart_motif !== undefined)) return doc;
    doc.lignes.forEach((l, i) => {
      const src = data.lignes[i] || {};
      run('UPDATE lignes SET origine_ligne_id = ?, qte_commandee = ?, ecart_motif = ? WHERE id = ?', src.origine_ligne_id ?? null, src.qte_commandee ?? null, src.ecart_motif || null, l.id);
    });
    return chargerDoc(doc.id);
  });
  const valider = api.documents_valider;
  methodes.documents_valider = avecSup(valider);
  const lire = api.documents_lire;
  methodes.documents_lire = (args, user) => {
    const d = lire(args, user);
    if (params().reception_aveugle === '1' && d.type === 'BR' && d.statut === 'brouillon' && user?.role !== 'admin') d.lignes = d.lignes.map((l) => ({ ...l, qte_commandee: null }));
    return d;
  };
  // Correction d'un document validé : motif obligatoire (administrateur uniquement, tracé au journal).
  const devalider = api.documents_devalider;
  methodes.documents_devalider = (args, user) => {
    if (user?.role === 'admin' && String(args?.motif || '').trim().length < 5) erreur('Motif obligatoire pour corriger un document validé (5 caractères au moins)');
    return devalider(args, user);
  };
  return methodes;
}
