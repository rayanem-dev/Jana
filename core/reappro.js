// Achats intelligents : alertes de stock persistantes (report / désactivation), commande fournisseur pré-remplie
// avec le fournisseur habituel et les quantités des commandes précédentes, produits inconnus saisis en caisse.
import { transaction } from './db.js';

const arrondi3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const arrondi2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function creerReappro(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui } = o;

  /** Articles dont le stock a atteint le seuil d'alerte, avec leur état (à commander, en commande, reporté, désactivé…). */
  function alertes() {
    const aujour = aujourdhui();
    const rows = q(`SELECT a.id, a.code, a.designation_fr, a.designation_ar, a.seuil_alerte, a.stock_critique, a.stock_max, a.prix_achat, a.cmp, a.dernier_prix_achat, a.unite, a.provisoire,
        COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS qte,
        COALESCE((SELECT SUM(l.qte) FROM lignes l JOIN documents d ON d.id = l.document_id
          WHERE l.article_id = a.id AND d.type = 'CA' AND d.statut <> 'annule'
            AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide')),0) AS commandee,
        (SELECT COALESCE(SUM(l.qte),0) FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.article_id = a.id AND d.type = 'CA' AND d.statut = 'brouillon') AS en_brouillon,
        s.statut AS suspendu, s.jusqua
      FROM articles a LEFT JOIN alertes_stock s ON s.article_id = a.id
      WHERE a.actif = 1 AND a.suivi_stock = 1 AND (a.seuil_alerte > 0 OR a.stock_critique > 0)`);
    return rows.filter((r) => r.qte <= Math.max(r.seuil_alerte, r.stock_critique)).map((r) => {
      const habituel = fournisseurHabituel(r.id);
      const cible = r.stock_max > 0 ? r.stock_max : Math.max(r.seuil_alerte, r.stock_critique) * 2;
      const manque = Math.max(0, arrondi3(cible - r.qte));
      let etat = 'a_commander';
      if (r.suspendu === 'desactive') etat = 'desactive';
      else if (r.suspendu === 'reporte' && (!r.jusqua || r.jusqua >= aujour)) etat = 'reporte';
      else if (r.commandee - r.en_brouillon >= manque - 1e-9 && manque > 0) etat = 'en_commande';
      else if (!habituel) etat = 'sans_fournisseur';
      // Quantité proposée : la dernière quantité commandée à ce fournisseur, ou ce qu'il faut pour atteindre le stock cible (hors commandes déjà validées).
      const reste = Math.max(0, arrondi3(manque - (r.commandee - r.en_brouillon)));
      const der = habituel ? derniereQte(r.id, habituel.tiers_id) : null;
      const prix = der?.prix_ht > 0 ? der.prix_ht : coutDe(r);
      const tva = un('SELECT t.taux FROM articles x LEFT JOIN tva t ON t.id = x.tva_id WHERE x.id = ?', r.id)?.taux ?? 0;
      return { ...r, critique: r.stock_critique > 0 && r.qte <= r.stock_critique, manque, fournisseur_id: habituel?.tiers_id ?? null, fournisseur: habituel?.nom ?? null, origine_fournisseur: habituel?.origine ?? null, etat,
        qte_proposee: Math.max(1, der ? Math.max(der.qte, reste) : reste), prix: arrondi2(prix), tva_taux: tva, derniere_qte: der?.qte ?? null, brouillon: r.en_brouillon > 0 && r.commandee >= manque - 1e-9 };
    });
  }

  /** Fournisseur habituel d'un article : le plus fréquent sur les achats validés des 12 derniers mois, à défaut le fournisseur principal de la fiche. */
  function fournisseurHabituel(articleId) {
    const h = un(`SELECT d.tiers_id, t.nom_fr AS nom, COUNT(*) AS n, MAX(d.date) AS dernier
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN tiers t ON t.id = d.tiers_id
        WHERE l.article_id = ? AND d.domaine = 'A' AND d.type IN ('BR','FF','CA') AND d.statut IN ('valide','brouillon') AND d.type <> 'AF'
          AND d.date >= date('now','-12 months')
        GROUP BY d.tiers_id ORDER BY n DESC, dernier DESC LIMIT 1`, articleId);
    if (h) return { tiers_id: h.tiers_id, nom: h.nom, origine: 'historique' };
    const f = un('SELECT af.tiers_id, t.nom_fr AS nom FROM article_fournisseurs af JOIN tiers t ON t.id = af.tiers_id WHERE af.article_id = ? ORDER BY af.principal DESC, af.id LIMIT 1', articleId);
    return f ? { tiers_id: f.tiers_id, nom: f.nom, origine: 'fiche' } : null;
  }

  /** Quantité commandée la dernière fois à ce fournisseur pour cet article (commande ou réception). */
  const derniereQte = (articleId, fournisseurId) => un(`SELECT l.qte, l.prix_ht, d.date FROM lignes l JOIN documents d ON d.id = l.document_id
      WHERE l.article_id = ? AND d.tiers_id = ? AND d.domaine = 'A' AND d.type IN ('CA','BR','FF') AND d.statut IN ('valide','brouillon') AND l.qte > 0
      ORDER BY d.date DESC, d.id DESC LIMIT 1`, articleId, fournisseurId);

  // La création d'un produit provisoire par la caisse, et sa mise à jour par l'acheteur, sont des actes prévus : les droits sont vérifiés ici.
  const interne = (user) => ({ id: user.id, login: user.login, role: 'admin' });
  const coutDe = (a) => (a.dernier_prix_achat > 0 ? a.dernier_prix_achat : a.cmp > 0 ? a.cmp : a.prix_achat);

  // ----- Garde-fou contre les doublons : un produit « inconnu » existe peut-être déjà (étiquette déchirée, nom mal écrit) -----
  const normaliser = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '')
    .toLowerCase().replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^a-z0-9\u0600-\u06ff ]/g, ' ');
  const jetons = (x) => [...new Set(normaliser(x).split(/\s+/).filter((t) => t.length >= 3))];
  /** Articles existants dont la désignation ressemble à `designation` (jetons communs), les plus proches d'abord. */
  function similaires(designation, exclureId = 0) {
    const J = jetons(designation);
    if (!J.length) return [];
    const rows = q("SELECT id, code, code_barre, designation_fr, designation_ar, prix_vente, provisoire, COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS stock FROM articles a WHERE actif = 1 AND code <> 'DIVERS' AND id <> ?", exclureId);
    return rows.map((r) => {
      const K = new Set([...jetons(r.designation_fr), ...jetons(r.designation_ar)]);
      const communs = J.filter((j) => K.has(j) || [...K].some((k) => k.length >= 4 && j.length >= 4 && (k.startsWith(j) || j.startsWith(k)))).length;
      return { ...r, score: communs / Math.min(J.length, Math.max(1, K.size)) };
    }).filter((r) => r.score >= 0.5 && !r.provisoire).sort((a, b) => b.score - a.score).slice(0, 6);
  }

  return {
    /** Articles qui ressemblent à une désignation (caisse : avant de créer un produit ; acheteur : avant de compléter). */
    articles_similaires({ designation, id = 0 }, user) {
      autoriser(user, 'accueil');
      return similaires(designation, Number(id) || 0).map(({ score, ...a }) => ({ ...a, ressemblance: Math.round(score * 100) }));
    },

    /** Alertes de stock : tout ce qui est sous le seuil, avec son état. */
    reappro_instance(_a, user) {
      autoriser(user, 'achats');
      const l = alertes();
      return { articles: l, resume: { a_commander: l.filter((x) => x.etat === 'a_commander').length, sans_fournisseur: l.filter((x) => x.etat === 'sans_fournisseur').length, en_commande: l.filter((x) => x.etat === 'en_commande').length, reportes: l.filter((x) => x.etat === 'reporte').length, desactives: l.filter((x) => x.etat === 'desactive').length, provisoires: un('SELECT COUNT(*) AS n FROM articles WHERE provisoire = 1').n } };
    },

    /**
     * Commande pré-remplie pour un fournisseur : ses articles en alerte, avec la quantité de sa dernière commande
     * (à défaut, ce qu'il faut pour atteindre le stock cible). Rien n'est enregistré : l'acheteur ajuste puis valide.
     */
    reappro_proposition({ fournisseur_id }, user) {
      autoriser(user, 'achats');
      const lignes = alertes().filter((a) => a.etat === 'a_commander' && a.fournisseur_id === Number(fournisseur_id)).map((a) => {
        const der = derniereQte(a.id, Number(fournisseur_id));
        const prix = der?.prix_ht > 0 ? der.prix_ht : coutDe(a);
        const tva = un('SELECT t.taux FROM articles x LEFT JOIN tva t ON t.id = x.tva_id WHERE x.id = ?', a.id)?.taux ?? 0;
        const qte = der ? Math.max(der.qte, arrondi3(a.manque - a.commandee)) : arrondi3(a.manque - a.commandee);
        return { article_id: a.id, article_code: a.code, designation: a.designation_fr, qte: Math.max(1, qte), prix_ht: arrondi2(prix), tva_taux: tva, stock: a.qte, seuil: a.seuil_alerte, critique: a.critique, derniere_qte: der?.qte ?? null, derniere_date: der?.date ?? null, source: der ? 'historique' : 'calcul' };
      });
      return { fournisseur_id: Number(fournisseur_id), lignes };
    },

    /**
     * Écran « À commander » (Achats) : crée un brouillon de commande fournisseur par fournisseur, d'après les lignes cochées.
     * Chaque ligne porte son fournisseur et sa quantité. Le fournisseur choisi pour un article qui n'en avait pas devient son fournisseur principal.
     */
    reappro_commander({ lignes, depot_id = 1 }, user) {
      autoriser(user, 'achats', true);
      const ls = (lignes || []).filter((l) => num(l.qte) > 0);
      if (!ls.length) erreur('Rien à commander : cochez au moins un article avec une quantité');
      const nom = (id) => un('SELECT designation_fr FROM articles WHERE id = ?', id)?.designation_fr ?? `article ${id}`;
      const sans = ls.filter((l) => !l.fournisseur_id).map((l) => nom(l.article_id));
      if (sans.length) erreur(`Choisissez un fournisseur pour : ${sans.slice(0, 3).join(', ')}${sans.length > 3 ? ` (+${sans.length - 3} autres)` : ''}`);
      for (const l of ls) if (!un("SELECT 1 AS x FROM tiers WHERE id = ? AND type IN ('F','CF') AND bloque = 0", l.fournisseur_id)) erreur(`Fournisseur invalide ou bloqué pour : ${nom(l.article_id)}`);
      const aMemoriser = ls.filter((l) => !fournisseurHabituel(l.article_id));      // à calculer avant la création : le brouillon deviendrait lui-même l'« historique »
      return transaction(db, () => {
        const parF = new Map();
        for (const l of ls) { if (!parF.has(Number(l.fournisseur_id))) parF.set(Number(l.fournisseur_id), []); parF.get(Number(l.fournisseur_id)).push(l); }
        const documents = [...parF].map(([tiers_id, items]) => {
          const d = api.documents_enregistrer({ domaine: 'A', type: 'CA', tiers_id, depot_id, lignes: items.map((l) => {
            const a = un('SELECT a.*, t.taux AS tva_taux FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.id = ?', l.article_id);
            if (!a) erreur('Article introuvable');
            const der = derniereQte(a.id, tiers_id);
            return { article_id: a.id, designation: a.designation_fr, qte: num(l.qte), prix_ht: num(l.prix, der?.prix_ht > 0 ? der.prix_ht : coutDe(a)), tva_taux: num(a.tva_taux) };
          }) }, user);
          return { id: d.id, ref: d.ref ?? '', fournisseur: un('SELECT nom_fr FROM tiers WHERE id = ?', tiers_id)?.nom_fr, nb_lignes: items.length, total_ht: d.total_ht ?? null };
        });
        for (const l of aMemoriser) {
          run('UPDATE article_fournisseurs SET principal = 0 WHERE article_id = ?', l.article_id);
          if (!un('SELECT 1 AS x FROM article_fournisseurs WHERE article_id = ? AND tiers_id = ?', l.article_id, l.fournisseur_id)) run('INSERT INTO article_fournisseurs (article_id, tiers_id, principal) VALUES (?,?,1)', l.article_id, l.fournisseur_id);
          else run('UPDATE article_fournisseurs SET principal = 1 WHERE article_id = ? AND tiers_id = ?', l.article_id, l.fournisseur_id);
        }
        return { documents, articles: ls.length };
      });
    },

    /** Reporte (jusqu'à une date), désactive ou réactive l'alerte d'un article ; ou lui attribue un nouveau fournisseur. */
    alerte_statut({ article_id, statut, jusqua = null, note = null, fournisseur_id = null }, user) {
      autoriser(user, 'achats', true);
      if (!un('SELECT 1 AS x FROM articles WHERE id = ?', article_id)) erreur('Article introuvable');
      return transaction(db, () => {
        if (fournisseur_id) {
          run('UPDATE article_fournisseurs SET principal = 0 WHERE article_id = ?', article_id);
          const ex = un('SELECT id FROM article_fournisseurs WHERE article_id = ? AND tiers_id = ?', article_id, fournisseur_id);
          if (ex) run('UPDATE article_fournisseurs SET principal = 1 WHERE id = ?', ex.id);
          else run('INSERT INTO article_fournisseurs (article_id, tiers_id, principal) VALUES (?,?,1)', article_id, fournisseur_id);
        }
        if (statut === 'actif') run('DELETE FROM alertes_stock WHERE article_id = ?', article_id);
        else if (statut === 'reporte' || statut === 'desactive') {
          if (statut === 'reporte' && !/^\d{4}-\d{2}-\d{2}$/.test(String(jusqua || ''))) erreur('Date de fin du report invalide');
          run("INSERT INTO alertes_stock (article_id, statut, jusqua, note, maj) VALUES (?,?,?,?,datetime('now')) ON CONFLICT(article_id) DO UPDATE SET statut = excluded.statut, jusqua = excluded.jusqua, note = excluded.note, maj = excluded.maj", article_id, statut, statut === 'reporte' ? jusqua : null, note);
        } else if (statut) erreur('Statut inconnu');
        return { ok: true };
      });
    },

    // ---------- Produits inconnus saisis en caisse ----------
    /** Caisse : article provisoire créé à la volée (code-barres inconnu), vendable tout de suite, à compléter par l'acheteur. */
    pos_produit_inconnu({ code_barre = '', designation, prix_ttc, tva_taux = 19, forcer = false }, user) {
      autoriser(user, 'caisse', true);
      if (params().pos_produit_inconnu === '0' && user.role !== 'admin') erreur('Création de produit en caisse non autorisée');
      const des = String(designation || '').trim();
      if (!des) erreur('Désignation obligatoire');
      const ttc = num(prix_ttc);
      if (!(ttc > 0)) erreur('Prix invalide');
      const cb = String(code_barre || '').trim();
      if (cb) {
        const ex = un('SELECT id FROM articles WHERE code_barre = ? OR code = ?', cb, cb);
        if (ex) erreur('Ce code-barres existe déjà : cherchez-le dans la liste');
      }
      // Un produit qui ressemble à un article existant n'est créé qu'après confirmation : on évite la fiche fantôme et le stock faussé.
      if (!forcer) { const sim = similaires(des); if (sim.length) return { cree: false, similaires: sim.map(({ score, ...a }) => ({ ...a, ressemblance: Math.round(score * 100) })) }; }
      const tva = un('SELECT id, taux FROM tva WHERE taux = ?', num(tva_taux)) || un('SELECT id, taux FROM tva ORDER BY taux DESC LIMIT 1');
      const code = cb || `PROV${Date.now().toString(36).toUpperCase()}`;
      const a = api.articles_enregistrer({ code, code_barre: cb || undefined, designation_fr: des, tva_id: tva.id, prix_vente: arrondi2(ttc / (1 + tva.taux / 100)), provisoire: 1, provisoire_le: aujourdhui(), provisoire_par: user.login }, interne(user));
      return { cree: true, id: a.id, code, designation_fr: des };
    },

    /** Acheteur : produits créés en caisse, avec les ventes déjà faites, à compléter. */
    articles_provisoires(_a, user) {
      autoriser(user, 'achats');
      return q(`SELECT a.id, a.code, a.code_barre, a.designation_fr, a.designation_ar, a.prix_vente, a.provisoire_le, a.provisoire_par, a.famille_id, a.tva_id, a.prix_achat,
          COALESCE((SELECT SUM(l.qte) FROM lignes l JOIN documents d ON d.id = l.document_id WHERE l.article_id = a.id AND d.statut = 'valide' AND d.domaine = 'V'),0) AS vendu,
          COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS stock
        FROM articles a WHERE a.provisoire = 1 ORDER BY a.provisoire_le DESC, a.id DESC`);
    },
    /**
     * Fusionne un produit provisoire dans l'article réel qu'il double : ses ventes et son stock passent sur l'article réel
     * (le stock se corrige), son code-barres devient un code secondaire de l'article réel, la fiche provisoire disparaît.
     */
    article_fusionner({ source_id, cible_id }, user) {
      autoriser(user, 'achats', true);
      if (Number(source_id) === Number(cible_id)) erreur('Choisissez un autre article');
      const src = un('SELECT * FROM articles WHERE id = ? AND provisoire = 1', source_id);
      if (!src) erreur('Produit provisoire introuvable');
      const cib = un('SELECT * FROM articles WHERE id = ? AND provisoire = 0', cible_id);
      if (!cib) erreur('Article cible introuvable (ou lui-même provisoire)');
      return transaction(db, () => {
        const lignes = run('UPDATE lignes SET article_id = ? WHERE article_id = ?', cib.id, src.id).changes;
        const mouvements = run('UPDATE stock_mouvements SET article_id = ? WHERE article_id = ?', cib.id, src.id).changes;
        const cb = src.code_barre || (/^\d{6,14}$/.test(src.code) ? src.code : '');
        run('UPDATE articles SET code = ?, code_barre = NULL WHERE id = ?', `FUSION-${src.id}-${Date.now()}`, src.id);   // libère le code-barres avant de le réaffecter
        if (cb) {
          if (!cib.code_barre) run('UPDATE articles SET code_barre = ? WHERE id = ?', cb, cib.id);
          else if (!un('SELECT 1 AS x FROM codes_barres WHERE code = ?', cb)) run('INSERT INTO codes_barres (article_id, code, qte, libelle) VALUES (?,?,1,?)', cib.id, cb, 'fusion produit provisoire');
        }
        run('DELETE FROM articles WHERE id = ?', src.id);
        return { ok: true, lignes, mouvements, cible: cib.designation_fr };
      });
    },

    /** L'acheteur complète la fiche (désignations, famille, prix d'achat…) : le produit devient un article normal. */
    article_completer({ id, ...champs }, user) {
      autoriser(user, 'achats', true);
      const a = un('SELECT * FROM articles WHERE id = ? AND provisoire = 1', id);
      if (!a) erreur('Produit provisoire introuvable');
      return api.articles_enregistrer({ ...champs, id, provisoire: 0 }, interne(user));
    },
  };
}
