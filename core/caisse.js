// Point de vente (caisse) : tickets, paiements, sessions de caisse, ventes en attente,
// raccourcis, promotions et fidélité. Reprend le fonctionnement du module de caisse du logiciel d'origine
// (client comptoir, ventes en attente, raccourcis par utilisateur, promotions « X achetés = Y offerts », points de fidélité).
import { transaction } from './db.js';

const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function creerCaisse(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui, calculerTotaux, chargerDoc } = o;

  const sessionOuverte = (user) => un('SELECT * FROM sessions_caisse WHERE user_id = ? AND clos_le IS NULL', user.id);
  const estAdmin = (user) => user.role === 'admin';
  const prixRef = (a, tiers) => (tiers.categorie_prix === 'G' && a.prix_vente_gros > 0 ? a.prix_vente_gros : a.prix_vente);

  function tiersVente(id) {
    const t = un('SELECT * FROM tiers WHERE id = ?', id || Number(params().tiers_comptoir_id));
    if (!t) erreur('Client introuvable');
    if (t.bloque) erreur('Ce client est bloqué');
    return t;
  }

  /** Complète les lignes (prix, TVA, remise du client) et vérifie les articles. Les lignes offertes sont recalculées. */
  function normaliser(lignes, tiers) {
    if (!Array.isArray(lignes)) erreur('Ticket vide');
    return lignes.filter((l) => !l.offert).map((l) => {
      const a = un('SELECT a.*, t.taux AS tva_taux FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.id = ?', l.article_id);
      if (!a) erreur('Article introuvable');
      if (a.bloque_vente || !a.actif) erreur(`Article bloqué à la vente : ${a.designation_fr}`);
      if (!(num(l.qte) > 0)) erreur('Quantité invalide');
      const ref = prixRef(a, tiers);
      return {
        article_id: a.id, article_code: a.code, designation: a.designation_fr, designation_ar: a.designation_ar, qte: num(l.qte), unite: a.unite,
        prix_ht: l.prix_ht == null || l.prix_ht === '' ? ref : num(l.prix_ht), prix_ref: ref,
        remise_pct: l.remise_pct == null ? num(tiers.remise) : num(l.remise_pct), tva_taux: num(a.tva_taux), offert: false,
      };
    });
  }

  /** Ajoute les articles offerts des promotions actives (X achetés = Y offerts). */
  function promotions(lignes, tiers, date) {
    const actives = q("SELECT * FROM promotions WHERE debut <= ? AND fin >= ? AND (categorie = '*' OR categorie = ?)", date, date, tiers.categorie_prix);
    const offerts = [];
    for (const p of actives) {
      const vendu = lignes.filter((l) => l.article_id === p.article_vendu_id).reduce((s, l) => s + l.qte, 0);
      const n = Math.floor(vendu / p.qte_vendue);
      if (n < 1) continue;
      const a = un('SELECT a.*, t.taux AS tva_taux FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.id = ?', p.article_offert_id);
      offerts.push({
        article_id: a.id, article_code: a.code, designation: `${a.designation_fr} (offert)`, designation_ar: a.designation_ar ? `${a.designation_ar} (مجاني)` : undefined, qte: n * p.qte_offerte, unite: a.unite,
        prix_ht: 0, prix_ref: 0, remise_pct: 0, tva_taux: num(a.tva_taux), offert: true, promotion_id: p.id,
      });
    }
    return [...lignes, ...offerts];
  }

  function pointsGagnes(net, tiers) {
    const d = num(params().fidelite_dinars_par_point);
    if (d <= 0 || tiers.code === 'COMPTOIR') return 0;
    return Math.floor(net / d);
  }

  const methodes = {
    // ---------- Recherche et affichage ----------
    /** Articles vendables : par code-barres / code exact (un seul résultat), sinon par désignation. */
    pos_rechercher({ terme = '', famille_id, tiers_id } = {}, user) {
      autoriser(user, 'caisse');
      const tiers = tiersVente(tiers_id);
      const t = String(terme).trim();
      const base = `SELECT a.*, t.taux AS tva_taux, COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS stock
        FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.actif = 1 AND a.bloque_vente = 0`;
      let rows;
      if (t) {
        rows = q(`${base} AND (a.code_barre = ? OR a.code = ? OR a.reference = ?)`, t, t, t);
        if (!rows.length) rows = q(`${base} AND (a.designation_fr LIKE ? OR a.designation_ar LIKE ? OR a.code LIKE ?) ORDER BY a.designation_fr LIMIT 60`, `%${t}%`, `%${t}%`, `%${t}%`);
      } else {
        rows = q(`${base} ${famille_id ? 'AND a.famille_id = ' + Number(famille_id) : ''} ORDER BY a.designation_fr LIMIT 300`);
      }
      return rows.map((a) => ({
        id: a.id, code: a.code, designation_fr: a.designation_fr, designation_ar: a.designation_ar, famille_id: a.famille_id,
        unite: a.unite, prix_ht: prixRef(a, tiers), tva_taux: num(a.tva_taux), stock: a.stock, code_barre: a.code_barre,
      }));
    },

    /** Calcule le ticket (promotions, totaux, points) sans rien enregistrer : sert à l'affichage en direct. */
    pos_calculer({ lignes, tiers_id, remise_pct = 0 }, user) {
      autoriser(user, 'caisse');
      const tiers = tiersVente(tiers_id);
      const all = promotions(normaliser(lignes, tiers), tiers, aujourdhui());
      const t = calculerTotaux({ lignes: all, remise_pct, exonere: !!tiers.exonere_tva }, params());
      return { lignes: all, ...t, exonere: !!tiers.exonere_tva, points_gagnes: pointsGagnes(t.net_a_payer, tiers), points_solde: tiers.points, client: tiers.nom_fr };
    },

    // ---------- Session de caisse ----------
    pos_session(_a, user) {
      autoriser(user, 'caisse');
      const s = sessionOuverte(user);
      return s ? methodes.pos_bilan({ id: s.id }, user) : null;
    },
    /** Caisses (comptes de type caisse) que l'on peut ouvrir : accessible au caissier, sans les soldes. */
    pos_comptes_caisse(_a, user) {
      autoriser(user, 'caisse');
      return q("SELECT id, nom_fr, nom_ar FROM comptes WHERE type = 'C' AND bloque = 0 ORDER BY id");
    },
    pos_ouvrir({ compte_id, fond = 0 }, user) {
      autoriser(user, 'caisse', true);
      if (sessionOuverte(user)) erreur('Une caisse est déjà ouverte pour cet utilisateur');
      const compte = compte_id
        ? un('SELECT * FROM comptes WHERE id = ?', compte_id)
        : un("SELECT * FROM comptes WHERE type = 'C' AND bloque = 0 ORDER BY id LIMIT 1");
      if (!compte || compte.bloque) erreur('Compte de caisse introuvable ou bloqué');
      if (num(fond) < 0) erreur('Fond de caisse invalide');
      const id = Number(run('INSERT INTO sessions_caisse (user_id, compte_id, fond) VALUES (?,?,?)', user.id, compte.id, num(fond)).lastInsertRowid);
      return methodes.pos_bilan({ id }, user);
    },
    /** Bilan (« X de caisse ») d'une session : tickets, chiffre d'affaires, encaissements par mode, espèces attendues. */
    pos_bilan({ id }, user) {
      autoriser(user, 'caisse');
      const s = un('SELECT s.*, u.login AS caissier, c.nom_fr AS compte FROM sessions_caisse s JOIN users u ON u.id = s.user_id JOIN comptes c ON c.id = s.compte_id WHERE s.id = ?', id);
      if (!s) erreur('Session introuvable');
      if (s.user_id !== user.id && !['admin', 'ventes'].includes(user.role)) erreur('Accès refusé');
      const tk = un("SELECT COUNT(*) AS n, COALESCE(SUM(net_a_payer),0) AS m FROM documents WHERE session_id = ? AND type = 'TK' AND statut = 'valide'", id);
      const av = un("SELECT COUNT(*) AS n, COALESCE(SUM(net_a_payer),0) AS m FROM documents WHERE session_id = ? AND type = 'AV' AND statut = 'valide'", id);
      const parMode = {};
      for (const r of q("SELECT mode, sens, SUM(montant) AS m FROM reglements WHERE session_id = ? GROUP BY mode, sens", id)) {
        parMode[r.mode] = arrondi((parMode[r.mode] || 0) + (r.sens === 'E' ? r.m : -r.m));
      }
      const especes = parMode.E || 0;
      return {
        ...s, tickets: tk.n, annulations: av.n, ca_ttc: arrondi(tk.m - av.m), par_mode: parMode,
        especes_attendues: arrondi(s.fond + especes), ouverte: !s.clos_le,
      };
    },
    pos_cloturer({ especes_comptees }, user) {
      autoriser(user, 'caisse', true);
      const s = sessionOuverte(user);
      if (!s) erreur('Aucune caisse ouverte');
      if (especes_comptees == null || especes_comptees === '' || num(especes_comptees) < 0) erreur('Saisissez les espèces comptées');
      if (un('SELECT 1 AS x FROM ventes_attente WHERE user_id = ?', user.id)) erreur('Des ventes sont encore en attente : reprenez-les ou supprimez-les');
      const bilan = methodes.pos_bilan({ id: s.id }, user);
      const ecart = arrondi(num(especes_comptees) - bilan.especes_attendues);
      run("UPDATE sessions_caisse SET clos_le = datetime('now'), especes_comptees = ?, attendu = ?, ecart = ? WHERE id = ?", num(especes_comptees), bilan.especes_attendues, ecart, s.id);
      return methodes.pos_bilan({ id: s.id }, user);
    },
    pos_sessions_liste(_a, user) {
      autoriser(user, 'ventes');
      return q('SELECT s.*, u.login AS caissier FROM sessions_caisse s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 200');
    },

    // ---------- Ticket ----------
    pos_valider_ticket({ lignes, tiers_id, remise_pct = 0, paiements = [], points_utilises = 0 }, user) {
      autoriser(user, 'caisse', true);
      const session = sessionOuverte(user);
      if (!session) erreur('Ouvrez la caisse avant de vendre');
      const tiers = tiersVente(tiers_id);
      const comptoir = tiers.code === 'COMPTOIR';
      const norm = normaliser(lignes, tiers);
      if (!norm.length) erreur('Ticket vide');
      if (!estAdmin(user) && params().pos_modif_prix !== '1') {
        const l = norm.find((x) => Math.abs(x.prix_ht - x.prix_ref) > 0.005);
        if (l) erreur(`Modification de prix non autorisée (${l.designation})`);
      }
      const all = promotions(norm, tiers, aujourdhui());
      const tot = calculerTotaux({ lignes: all, remise_pct, exonere: !!tiers.exonere_tva }, params());
      const net = tot.net_a_payer;

      const pts = Math.floor(num(points_utilises));
      const valeurPoint = num(params().fidelite_valeur_point, 1);
      if (pts < 0) erreur('Points invalides');
      if (pts > 0) {
        if (comptoir) erreur('Les points de fidélité nécessitent un client identifié');
        if (pts > tiers.points) erreur(`Points insuffisants (${tiers.points} disponibles)`);
        if (arrondi(pts * valeurPoint) > net + 0.005) erreur('Les points dépassent le montant du ticket');
      }
      const montantPoints = arrondi(pts * valeurPoint);
      const autres = (m) => paiements.filter((p) => p.mode === m).reduce((s, p) => s + num(p.montant), 0);
      for (const p of paiements) {
        if (!['E', 'C', 'V', 'B'].includes(p.mode)) erreur('Mode de paiement inconnu');
        if (num(p.montant) < 0) erreur('Montant de paiement invalide');
      }
      const horsEspeces = autres('C') + autres('V') + autres('B');
      const reste = arrondi(net - montantPoints - horsEspeces);
      if (reste < -0.005) erreur('Les paiements dépassent le total (le rendu n\'est possible qu\'en espèces)');
      const recu = autres('E');
      const espAppliquees = Math.max(0, Math.min(recu, reste));
      const rendu = arrondi(recu - espAppliquees);
      const manque = arrondi(reste - espAppliquees);
      if (manque > 0.005 && comptoir) erreur(`Paiement insuffisant : il manque ${manque.toFixed(2)}`);

      return transaction(db, () => {
        const date = aujourdhui();
        let doc = api.documents_enregistrer({
          domaine: 'V', type: 'TK', date, tiers_id: tiers.id, depot_id: 1, remise_pct, timbre_actif: 0,
          lignes: all.map((l) => ({ article_id: l.article_id, designation: l.designation, qte: l.qte, prix_ht: l.prix_ht, remise_pct: l.remise_pct, tva_taux: l.tva_taux })),
        }, user);
        run('UPDATE documents SET session_id = ? WHERE id = ?', session.id, doc.id);
        doc = api.documents_valider({ id: doc.id }, user);

        const compteCarte = un("SELECT id FROM comptes WHERE type = 'B' AND bloque = 0 ORDER BY id LIMIT 1")?.id ?? session.compte_id;
        const regler = (mode, montant, compte) => {
          if (!(montant > 0.004)) return;
          const rid = Number(run("INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, libelle, user_id, session_id) VALUES (?,?,?,'E',?,?,?,?,?)",
            date, tiers.id, compte, mode, arrondi(montant), doc.ref, user.id, session.id).lastInsertRowid);
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', rid, doc.id, arrondi(montant));
        };
        regler('E', espAppliquees, session.compte_id);
        regler('C', autres('C'), session.compte_id);
        regler('V', autres('V'), compteCarte);
        regler('B', autres('B'), compteCarte);
        regler('P', montantPoints, session.compte_id);

        const gagnes = pointsGagnes(arrondi(net - montantPoints), tiers);
        if (pts || gagnes) run('UPDATE tiers SET points = points - ? + ? WHERE id = ?', pts, gagnes, tiers.id);
        return {
          document: chargerDoc(doc.id), rendu, credit: manque > 0.005 ? manque : 0,
          points_gagnes: gagnes, points_solde: un('SELECT points FROM tiers WHERE id = ?', tiers.id).points,
        };
      });
    },
    /** Annule un ticket : avoir qui remet les articles en stock, remboursement et restitution des points utilisés. */
    pos_annuler_ticket({ id }, user) {
      autoriser(user, 'caisse', true);
      if (!['admin', 'ventes'].includes(user.role)) erreur('Annulation réservée à un responsable');
      const tk = chargerDoc(id);
      if (tk.type !== 'TK' || tk.statut !== 'valide') erreur('Seul un ticket validé peut être annulé');
      if (un("SELECT 1 AS x FROM documents WHERE origine_id = ? AND statut = 'valide'", id)) erreur('Ce ticket est déjà annulé');
      return transaction(db, () => {
        const date = aujourdhui();
        const session = sessionOuverte(user);
        let av = api.documents_transformer({ id, type: 'AV' }, user);
        av = api.documents_valider({ id: av.id }, user);
        if (session) run('UPDATE documents SET session_id = ? WHERE id = ?', session.id, av.id);
        const paye = q('SELECT r.mode, r.compte_id, SUM(rd.montant) AS m FROM reglements r JOIN reglement_docs rd ON rd.reglement_id = r.id WHERE rd.document_id = ? GROUP BY r.mode, r.compte_id', id);
        let rendus = 0;
        for (const p of paye) {
          if (p.mode === 'P') { run('UPDATE tiers SET points = points + ? WHERE id = ?', Math.round(p.m / num(params().fidelite_valeur_point, 1)), tk.tiers_id); continue; }
          const rid = Number(run("INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, libelle, user_id, session_id) VALUES (?,?,?,'S',?,?,?,?,?)",
            date, tk.tiers_id, p.compte_id, p.mode, p.m, `Annulation ${tk.ref}`, user.id, session?.id ?? null).lastInsertRowid);
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', rid, av.id, p.m);
          rendus += p.m;
        }
        return { avoir: chargerDoc(av.id), rembourse: arrondi(rendus) };
      });
    },
    pos_tickets_recents({ limite = 30 } = {}, user) {
      autoriser(user, 'caisse');
      const s = sessionOuverte(user);
      if (!s) return [];
      return q("SELECT d.id, d.ref, d.net_a_payer, d.statut, d.cree_le, EXISTS(SELECT 1 FROM documents a WHERE a.origine_id = d.id AND a.statut = 'valide') AS annule FROM documents d WHERE d.session_id = ? AND d.type = 'TK' ORDER BY d.id DESC LIMIT ?", s.id, limite);
    },

    // ---------- Ventes en attente ----------
    pos_attente_mettre({ lignes, tiers_id, repere, remise_pct = 0 }, user) {
      autoriser(user, 'caisse', true);
      if (!Array.isArray(lignes) || !lignes.length) erreur('Ticket vide');
      return Number(run('INSERT INTO ventes_attente (user_id, repere, tiers_id, lignes, remise_pct) VALUES (?,?,?,?,?)', user.id, repere || null, tiers_id || null, JSON.stringify(lignes.filter((l) => !l.offert)), num(remise_pct)).lastInsertRowid);
    },
    pos_attente_liste(_a, user) {
      autoriser(user, 'caisse');
      return q('SELECT id, repere, tiers_id, cree_le, lignes FROM ventes_attente WHERE user_id = ? ORDER BY id', user.id)
        .map((v) => ({ ...v, lignes: JSON.parse(v.lignes), nb: JSON.parse(v.lignes).length }));
    },
    /** Reprend une vente en attente : la renvoie et la retire de la liste. */
    pos_attente_reprendre({ id }, user) {
      autoriser(user, 'caisse', true);
      const v = un('SELECT * FROM ventes_attente WHERE id = ? AND user_id = ?', id, user.id);
      if (!v) erreur('Vente en attente introuvable');
      run('DELETE FROM ventes_attente WHERE id = ?', id);
      return { ...v, lignes: JSON.parse(v.lignes) };
    },
    pos_attente_supprimer({ id }, user) {
      autoriser(user, 'caisse', true);
      run('DELETE FROM ventes_attente WHERE id = ? AND user_id = ?', id, user.id);
      return true;
    },

    // ---------- Raccourcis ----------
    pos_raccourcis_liste(_a, user) {
      autoriser(user, 'caisse');
      return q(`SELECT r.*, a.designation_fr FROM raccourcis r JOIN articles a ON a.id = r.article_id WHERE r.user_id = ? ORDER BY r.indice, r.id`, user.id);
    },
    pos_raccourcis_enregistrer({ id, texte, article_id, indice = 0 }, user) {
      autoriser(user, 'caisse', true);
      if (!String(texte || '').trim()) erreur('Texte du raccourci obligatoire');
      if (!un('SELECT 1 AS x FROM articles WHERE id = ?', article_id)) erreur('Article introuvable');
      if (id) { run('UPDATE raccourcis SET texte = ?, article_id = ?, indice = ? WHERE id = ? AND user_id = ?', texte, article_id, num(indice), id, user.id); return id; }
      return Number(run('INSERT INTO raccourcis (user_id, texte, article_id, indice) VALUES (?,?,?,?)', user.id, texte, article_id, num(indice)).lastInsertRowid);
    },
    pos_raccourcis_supprimer({ id }, user) {
      autoriser(user, 'caisse', true);
      run('DELETE FROM raccourcis WHERE id = ? AND user_id = ?', id, user.id);
      return true;
    },

    // ---------- Promotions ----------
    promotions_liste(_a, user) {
      autoriser(user, 'articles');
      return q(`SELECT p.*, v.designation_fr AS vendu, o.designation_fr AS offert FROM promotions p
        JOIN articles v ON v.id = p.article_vendu_id JOIN articles o ON o.id = p.article_offert_id ORDER BY p.debut DESC, p.id DESC`);
    },
    promotions_enregistrer(d, user) {
      autoriser(user, 'articles', true);
      if (!d.debut || !d.fin || d.fin < d.debut) erreur('Période invalide');
      if (!(num(d.qte_vendue) > 0) || !(num(d.qte_offerte) > 0)) erreur('Quantités invalides');
      if (!d.article_vendu_id || !d.article_offert_id) erreur('Choisissez les articles');
      const v = [d.libelle || null, d.debut, d.fin, d.categorie || '*', d.article_vendu_id, num(d.qte_vendue), d.article_offert_id, num(d.qte_offerte)];
      if (d.id) { run('UPDATE promotions SET libelle=?, debut=?, fin=?, categorie=?, article_vendu_id=?, qte_vendue=?, article_offert_id=?, qte_offerte=? WHERE id=?', ...v, d.id); return d.id; }
      return Number(run('INSERT INTO promotions (libelle, debut, fin, categorie, article_vendu_id, qte_vendue, article_offert_id, qte_offerte) VALUES (?,?,?,?,?,?,?,?)', ...v).lastInsertRowid);
    },
    promotions_supprimer({ id }, user) {
      autoriser(user, 'articles', true);
      run('DELETE FROM promotions WHERE id = ?', id);
      return true;
    },
  };
  return methodes;
}
