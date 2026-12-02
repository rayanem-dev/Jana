// Point de vente (caisse) : tickets, paiements, sessions de caisse, ventes en attente,
// raccourcis, promotions et fidélité. Reprend le fonctionnement du module de caisse du logiciel d'origine
// (client comptoir, ventes en attente, raccourcis par utilisateur, promotions « X achetés = Y offerts », points de fidélité).
import { transaction } from './db.js';

/** Sceau interne : marque un rejeu de vente hors ligne (jamais transmissible par le réseau). */
export const SCEAU_HL = Symbol('hors_ligne');
const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function creerCaisse(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui, calculerTotaux, chargerDoc } = o;

  const sessionOuverte = (user) => un('SELECT * FROM sessions_caisse WHERE user_id = ? AND clos_le IS NULL', user.id);
  const estAdmin = (user) => user.role === 'admin';
  const prixRef = (a, tiers, qte = 1) => o.ext.prixPour(a, tiers, qte);
  const fid = () => { const p = params(); return { val: num(p.fidelite_val_point), seuil: num(p.fidelite_seuil), pct: num(p.fidelite_pct), validite: num(p.fidelite_validite) }; };
  const plusJours = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const bonsValides = (tiersId, date) => q('SELECT id, date, date_fin, points, montant FROM bons_achat WHERE tiers_id = ? AND consomme = 0 AND (date_fin IS NULL OR date_fin >= ?) ORDER BY montant', tiersId, date);
  /** Convertit les points accumulés en bons d'achat : à chaque « seuil » de points, un bon de points × valeur du point × pourcentage. */
  function convertirPoints(tiersId, date) {
    const f = fid();
    const t = un('SELECT points FROM tiers WHERE id = ?', tiersId);
    if (f.seuil <= 0 || t.points < f.seuil) return [];
    const k = Math.floor(t.points / f.seuil);
    const pts = k * f.seuil;
    const montant = arrondi(pts * f.val * f.pct / 100);
    const id = Number(run('INSERT INTO bons_achat (tiers_id, date, date_fin, points, montant) VALUES (?,?,?,?,?)', tiersId, date, f.validite > 0 ? plusJours(date, f.validite) : null, pts, montant).lastInsertRowid);
    run('UPDATE tiers SET points = points - ? WHERE id = ?', pts, tiersId);
    return [{ id, points: pts, montant }];
  }

  function tiersVente(id) {
    const t = un('SELECT * FROM tiers WHERE id = ?', id || Number(params().tiers_comptoir_id));
    if (!t) erreur('Client introuvable');
    if (t.bloque) erreur('Ce client est bloqué');
    return t;
  }

  /** Complète les lignes (prix par niveau, TVA, remise du client) et vérifie les articles. Les lignes offertes sont recalculées. */
  function normaliser(lignes, tiers, user) {
    if (!Array.isArray(lignes)) erreur('Ticket vide');
    return lignes.filter((l) => !l.offert).map((l) => {
      if (l.manuel) {
        if (!(o.ext.droit(user, 'modif_prix') || params().pos_manuel === '1')) erreur('Saisie manuelle non autorisée');
        const a = un("SELECT id, code, unite FROM articles WHERE code = 'DIVERS'");
        const tva = l.manuel.tva_taux == null ? 19 : num(l.manuel.tva_taux);
        const ht = l.manuel.prix_ttc != null ? num(l.manuel.prix_ttc) / (1 + tva / 100) : num(l.manuel.prix_ht);
        const des = String(l.manuel.designation || '').trim();
        if (!des) erreur('Désignation obligatoire pour une ligne manuelle');
        if (!(num(l.qte) > 0)) erreur('Quantité invalide');
        if (ht < 0) erreur('Prix invalide');
        return { article_id: a.id, article_code: a.code, designation: des, qte: num(l.qte), unite: a.unite, prix_ht: ht, prix_ref: ht, remise_pct: 0, tva_taux: tva, offert: false, manuel: l.manuel, series: l.series, lot_id: l.lot_id };
      }
      const a = un('SELECT a.*, t.taux AS tva_taux FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.id = ?', l.article_id);
      if (!a) erreur('Article introuvable');
      if (a.bloque_vente || !a.actif) erreur(`Article bloqué à la vente : ${a.designation_fr}`);
      if (!(num(l.qte) > 0)) erreur('Quantité invalide');
      const ref = prixRef(a, tiers, num(l.qte));
      return {
        article_id: a.id, article_code: a.code, designation: a.designation_fr, designation_ar: a.designation_ar, qte: num(l.qte), unite: a.unite,
        prix_ht: l.prix_ht == null || l.prix_ht === '' ? ref : num(l.prix_ht), prix_ref: ref,
        remise_pct: l.remise_pct == null ? o.ext.remiseAuto(a, tiers) : num(l.remise_pct), tva_taux: num(a.tva_taux), offert: false, series: l.series, lot_id: l.lot_id,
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
    const f = fid();
    if (f.val <= 0 || tiers.code === 'COMPTOIR') return 0;
    return Math.floor(net / f.val);
  }

  const methodes = {
    // ---------- Recherche et affichage ----------
    /** Articles vendables : un code scanné (code-barres, carton, balance) donne l'article et sa quantité ; sinon recherche par désignation. */
    pos_rechercher({ terme = '', famille_id, tiers_id } = {}, user) {
      autoriser(user, 'caisse');
      const tiers = tiersVente(tiers_id);
      const t = String(terme).trim();
      const base = `SELECT a.*, t.taux AS tva_taux, COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS stock,
        COALESCE((SELECT SUM(CASE WHEN d.type = 'AV' THEN -l.qte ELSE l.qte END) FROM lignes l JOIN documents d ON d.id = l.document_id
          WHERE l.article_id = a.id AND d.domaine = 'V' AND d.statut = 'valide' AND d.date >= date('now','-90 days')),0) AS popularite
        FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.actif = 1 AND a.bloque_vente = 0 AND a.code <> 'DIVERS'`;
      const ordre = 'ORDER BY popularite DESC, a.designation_fr';
      let rows; let qteDefaut = null;
      if (t) {
        const sc = api.articles_scanner({ code: t, tiers_id: tiers.id }, user);
        if (sc) { rows = q(`${base} AND a.id = ?`, sc.article_id); qteDefaut = sc.qte; } else rows = [];
        if (!rows.length) rows = q(`${base} AND (a.designation_fr LIKE ? OR a.designation_ar LIKE ? OR a.code LIKE ? OR a.reference LIKE ?) ${ordre} LIMIT 60`, `%${t}%`, `%${t}%`, `%${t}%`, `%${t}%`);
      } else {
        rows = q(`${base} ${famille_id ? 'AND a.famille_id = ' + Number(famille_id) : ''} ${ordre} LIMIT 300`);
      }
      return rows.map((a) => ({
        id: a.id, code: a.code, designation_fr: a.designation_fr, designation_ar: a.designation_ar, famille_id: a.famille_id,
        unite: a.unite, prix_ht: prixRef(a, tiers, qteDefaut || 1), tva_taux: num(a.tva_taux), stock: a.stock, code_barre: a.code_barre,
        suivi_stock: a.suivi_stock, suivi_serie: a.suivi_serie, vente_vrac: a.vente_vrac, qte_defaut: rows.length === 1 && qteDefaut ? qteDefaut : 1,
      }));
    },

    /** Calcule le ticket (promotions, totaux, points) sans rien enregistrer : sert à l'affichage en direct. */
    pos_calculer({ lignes, tiers_id, remise_pct = 0 }, user) {
      autoriser(user, 'caisse');
      const tiers = tiersVente(tiers_id);
      const all = promotions(normaliser(lignes, tiers, user), tiers, aujourdhui());
      const t = calculerTotaux({ lignes: all, remise_pct, exonere: !!tiers.exonere_tva }, params());
      return { lignes: all, ...t, exonere: !!tiers.exonere_tva, points_gagnes: pointsGagnes(t.net_a_payer, tiers), points_solde: tiers.points, client: tiers.nom_fr, bons: tiers.code === 'COMPTOIR' ? [] : bonsValides(tiers.id, aujourdhui()) };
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
      // Dépenses payées par le tiroir, argent déposé au coffre ou repris au coffre pendant la session.
      const depenses = un('SELECT COALESCE(SUM(montant),0) AS m FROM charges WHERE session_id = ? AND compte_id = ?', id, s.compte_id).m;
      const cof = Object.fromEntries(q("SELECT sens, COALESCE(SUM(montant),0) AS m FROM coffre WHERE session_id = ? AND contrepartie = 'caisse' GROUP BY sens", id).map((r) => [r.sens, r.m]));
      const versCoffre = cof.E || 0; const depuisCoffre = cof.S || 0;
      return {
        ...s, tickets: tk.n, annulations: av.n, ca_ttc: arrondi(tk.m - av.m), par_mode: parMode,
        charges: arrondi(depenses), coffre_vers: arrondi(versCoffre), coffre_depuis: arrondi(depuisCoffre),
        especes_attendues: arrondi(s.fond + especes - depenses - versCoffre + depuisCoffre), ouverte: !s.clos_le,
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
      const toleree = o.ext.plafond(user, 'ecart_max');
      return { ...methodes.pos_bilan({ id: s.id }, user), ecart_hors_tolerance: toleree !== null && Math.abs(ecart) > toleree, ecart_max: toleree };
    },
    pos_sessions_liste(_a, user) {
      autoriser(user, 'ventes');
      return q('SELECT s.*, u.login AS caissier FROM sessions_caisse s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 200');
    },

    // ---------- Ticket ----------
    /** Valide un ticket : paiements (espèces avec rendu, carte, chèque, virement), bons d'achat de fidélité, crédit d'un avoir (échange). */
    pos_valider_ticket({ lignes, tiers_id, remise_pct = 0, paiements = [], bons = [], avoir_id = null, superviseur = null, hors_ligne = null }, user) {
      autoriser(user, 'caisse', true);
      // `hors_ligne` n'est reconnu que s'il porte le sceau interne (impossible à fabriquer depuis le réseau) : rejeu par le serveur uniquement.
      const hl = hors_ligne && hors_ligne[SCEAU_HL] ? hors_ligne : null;
      let session = sessionOuverte(user);
      // Vente faite hors ligne puis rejouée : la caisse est ouverte automatiquement si besoin, le prix et la date du moment sont conservés.
      if (!session && hl) {
        const compte = un("SELECT id FROM comptes WHERE type = 'C' AND bloque = 0 ORDER BY id LIMIT 1");
        if (!compte) erreur('Compte de caisse introuvable');
        const sid = Number(run('INSERT INTO sessions_caisse (user_id, compte_id, fond) VALUES (?,?,0)', user.id, compte.id).lastInsertRowid);
        session = un('SELECT * FROM sessions_caisse WHERE id = ?', sid);
      }
      if (!session) erreur('Ouvrez la caisse avant de vendre');
      const tiers = tiersVente(tiers_id);
      const comptoir = tiers.code === 'COMPTOIR';
      const norm = normaliser(lignes, tiers, user);
      if (!norm.length) erreur('Ticket vide');
      if (!hl && params().pos_modif_prix !== '1') {
        const l = norm.find((x) => !x.manuel && Math.abs(x.prix_ht - x.prix_ref) > 0.005);
        if (l && !o.ext.permis(user, 'modif_prix', superviseur)) erreur(`Modification de prix non autorisée (${l.designation})`);      // le recours à un responsable n'est journalisé que s'il était nécessaire
      }
      if (!hl && num(remise_pct) > 0 && num(remise_pct) > (o.ext.plafond(user, 'remise_max') ?? num(params().pos_remise_max, 100)) && !o.ext.permis(user, 'remise_haute', superviseur)) erreur('Remise supérieure au maximum autorisé');
      const date = hl?.date && /^\d{4}-\d{2}-\d{2}$/.test(hl.date) ? hl.date : aujourdhui();
      const all = promotions(norm, tiers, date);
      const tot = calculerTotaux({ lignes: all, remise_pct, exonere: !!tiers.exonere_tva }, params());
      const net = tot.net_a_payer;

      // Bons d'achat de fidélité : consommés en entier, jamais au-delà du total.
      const bonsUtilises = bons.map((id) => {
        const b = un('SELECT * FROM bons_achat WHERE id = ? AND tiers_id = ? AND consomme = 0', id, tiers.id);
        if (!b) erreur('Bon d\'achat introuvable ou déjà utilisé');
        if (b.date_fin && b.date_fin < date) erreur('Bon d\'achat expiré');
        return b;
      });
      const montantBons = arrondi(bonsUtilises.reduce((s2, b) => s2 + b.montant, 0));
      if (montantBons > net + 0.005) erreur('Les bons dépassent le montant du ticket');
      const avoir = avoir_id ? chargerDoc(avoir_id) : null;
      const creditAvoir = avoir ? Math.min(Math.max(0, avoir.net_a_payer - avoir.regle), arrondi(net - montantBons)) : 0;

      const autres = (m) => paiements.filter((p) => p.mode === m).reduce((s2, p) => s2 + num(p.montant), 0);
      for (const p of paiements) {
        if (!['E', 'C', 'V', 'B'].includes(p.mode)) erreur('Mode de paiement inconnu');
        if (num(p.montant) < 0) erreur('Montant de paiement invalide');
      }
      const horsEspeces = autres('C') + autres('V') + autres('B');
      const reste = arrondi(net - montantBons - creditAvoir - horsEspeces);
      if (reste < -0.005) erreur('Les paiements dépassent le total (le rendu n\'est possible qu\'en espèces)');
      const recu = autres('E');
      const espAppliquees = Math.max(0, Math.min(recu, reste));
      const rendu = arrondi(recu - espAppliquees);
      const manque = arrondi(reste - espAppliquees);
      if (manque > 0.005 && comptoir) erreur(`Paiement insuffisant : il manque ${manque.toFixed(2)}`);

      return transaction(db, () => {
        let doc = api.documents_enregistrer({
          domaine: 'V', type: 'TK', date, tiers_id: tiers.id, depot_id: o.ext.depotPos(user), remise_pct, timbre_actif: 0, origine_id: avoir ? avoir.origine_id : null,
          lignes: all.map((l) => ({ article_id: l.article_id, designation: l.designation, qte: l.qte, prix_ht: l.prix_ht, remise_pct: l.remise_pct, tva_taux: l.tva_taux, series: l.series, lot_id: l.lot_id })),
        }, user);
        run('UPDATE documents SET session_id = ? WHERE id = ?', session.id, doc.id);
        doc = api.documents_valider({ id: doc.id }, user);

        const compteCarte = un("SELECT id FROM comptes WHERE type = 'B' AND bloque = 0 ORDER BY id LIMIT 1")?.id ?? session.compte_id;
        const regler = (mode, montant, compte, docId = doc.id, sens = 'E', bonId = null, libelle = doc.ref) => {
          if (!(montant > 0.004)) return;
          const rid = Number(run('INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, libelle, user_id, session_id, bon_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
            date, tiers.id, compte, sens, mode, arrondi(montant), libelle, user.id, session.id, bonId).lastInsertRowid);
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', rid, docId, arrondi(montant));
        };
        regler('E', espAppliquees, session.compte_id);
        regler('C', autres('C'), session.compte_id);
        regler('V', autres('V'), compteCarte);
        regler('B', autres('B'), compteCarte);
        for (const b of bonsUtilises) {
          regler('F', b.montant, session.compte_id, doc.id, 'E', b.id);
          run('UPDATE bons_achat SET consomme = 1, document_id = ? WHERE id = ?', doc.id, b.id);
        }
        if (avoir && creditAvoir > 0) {
          regler('A', creditAvoir, session.compte_id, doc.id, 'E', null, `Avoir ${avoir.ref}`);
          regler('A', creditAvoir, session.compte_id, avoir.id, 'S', null, `Ticket ${doc.ref}`);
        }

        const gagnes = pointsGagnes(arrondi(net - montantBons), tiers);
        let nouveauxBons = [];
        if (gagnes) { run('UPDATE tiers SET points = points + ? WHERE id = ?', gagnes, tiers.id); nouveauxBons = convertirPoints(tiers.id, date); }
        return {
          document: chargerDoc(doc.id), rendu, credit: manque > 0.005 ? manque : 0,
          points_gagnes: gagnes, points_solde: un('SELECT points FROM tiers WHERE id = ?', tiers.id).points, bons_crees: nouveauxBons,
        };
      });
    },

    /** Échange ou retour : avoir sur les articles rendus, crédit appliqué aux nouveaux articles, solde payé ou remboursé. */
    pos_echange({ ticket_id, retours = [], lignes = [], tiers_id, paiements = [], superviseur = null }, user) {
      autoriser(user, 'caisse', true);
      const session = sessionOuverte(user);
      if (!session) erreur('Ouvrez la caisse avant de vendre');
      if (!o.ext.permis(user, 'annuler_ticket', superviseur)) erreur('Échange réservé à un responsable');
      const tk = chargerDoc(ticket_id);
      if (tk.type !== 'TK' || tk.statut !== 'valide') erreur('Seul un ticket validé peut donner lieu à un échange');
      if (!retours.length) erreur('Choisissez les articles rendus');
      const deja = {};
      for (const r of q("SELECT l.article_id, SUM(l.qte) AS qte FROM lignes l JOIN documents d ON d.id = l.document_id WHERE d.origine_id = ? AND d.type = 'AV' AND d.statut = 'valide' GROUP BY l.article_id", ticket_id)) deja[r.article_id] = r.qte;
      const rendus = retours.map((r) => {
        const l = tk.lignes.find((x) => x.article_id === r.article_id);
        if (!l) erreur('Cet article ne figure pas sur le ticket');
        if (!(num(r.qte) > 0) || num(r.qte) + (deja[l.article_id] || 0) > l.qte + 1e-9) erreur('Quantité rendue supérieure à la quantité vendue');
        return { article_id: l.article_id, designation: l.designation, qte: num(r.qte), prix_ht: l.prix_ht, remise_pct: l.remise_pct, tva_taux: l.tva_taux };
      });
      return transaction(db, () => {
        const date = aujourdhui();
        let av = api.documents_enregistrer({ domaine: 'V', type: 'AV', date, tiers_id: tk.tiers_id, depot_id: tk.depot_id, remise_pct: tk.remise_pct, origine_id: tk.id, observation: `Échange ${tk.ref}`, lignes: rendus }, user);
        av = api.documents_valider({ id: av.id }, user);
        run('UPDATE documents SET session_id = ? WHERE id = ?', session.id, av.id);
        let vente = null;
        if (lignes.length) vente = methodes.pos_valider_ticket({ lignes, tiers_id: tk.tiers_id, paiements, avoir_id: av.id, superviseur }, user);
        const apres = chargerDoc(av.id);
        const reste = arrondi(apres.net_a_payer - apres.regle);
        if (reste > 0.004) { // crédit non utilisé : remboursé en espèces
          const rid = Number(run("INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, libelle, user_id, session_id) VALUES (?,?,?,'S','E',?,?,?,?)", date, tk.tiers_id, session.compte_id, reste, `Remboursement ${av.ref}`, user.id, session.id).lastInsertRowid);
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', rid, av.id, reste);
        }
        return { avoir: chargerDoc(av.id), vente, rembourse: reste > 0.004 ? reste : 0, rendu: vente?.rendu ?? 0 };
      });
    },

    /** Annule un ticket : avoir qui remet les articles en stock, remboursement, bons de fidélité restitués. */
    pos_annuler_ticket({ id, superviseur = null }, user) {
      autoriser(user, 'caisse', true);
      if (!o.ext.permis(user, 'annuler_ticket', superviseur)) erreur('Annulation réservée à un responsable');
      const tk = chargerDoc(id);
      const plafondAnnul = o.ext.plafond(user, 'annulation_max');
      if (plafondAnnul !== null && Number(tk.net_a_payer) > plafondAnnul && !o.ext.superviseurValide(superviseur, 'annuler_ticket')) erreur(`Annulation au-dessus de votre plafond (${plafondAnnul}) : un responsable doit la valider`);
      if (tk.type !== 'TK' || tk.statut !== 'valide') erreur('Seul un ticket validé peut être annulé');
      if (un("SELECT 1 AS x FROM documents WHERE origine_id = ? AND statut = 'valide'", id)) erreur('Ce ticket est déjà annulé ou fait l\'objet d\'un échange');
      return transaction(db, () => {
        const date = aujourdhui();
        const session = sessionOuverte(user);
        let av = api.documents_transformer({ id, type: 'AV' }, user);
        av = api.documents_valider({ id: av.id }, user);
        if (session) run('UPDATE documents SET session_id = ? WHERE id = ?', session.id, av.id);
        const paye = q('SELECT r.mode, r.compte_id, r.bon_id, SUM(rd.montant) AS m FROM reglements r JOIN reglement_docs rd ON rd.reglement_id = r.id WHERE rd.document_id = ? AND r.sens = \'E\' GROUP BY r.mode, r.compte_id, r.bon_id', id);
        let rendus = 0;
        for (const p of paye) {
          if (p.mode === 'F' && p.bon_id) { run('UPDATE bons_achat SET consomme = 0, document_id = NULL WHERE id = ?', p.bon_id); continue; }
          if (p.mode === 'A') continue;
          const rid = Number(run("INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, libelle, user_id, session_id) VALUES (?,?,?,'S',?,?,?,?,?)",
            date, tk.tiers_id, p.compte_id, p.mode, p.m, `Annulation ${tk.ref}`, user.id, session?.id ?? null).lastInsertRowid);
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', rid, av.id, p.m);
          rendus += p.m;
        }
        // Les points gagnés sur ce ticket sont retirés (sans passer sous zéro).
        const perdus = pointsGagnes(arrondi(tk.net_a_payer - paye.filter((p) => p.mode === 'F').reduce((s2, p) => s2 + p.m, 0)), un('SELECT * FROM tiers WHERE id = ?', tk.tiers_id));
        if (perdus) run('UPDATE tiers SET points = MAX(0, points - ?) WHERE id = ?', perdus, tk.tiers_id);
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
