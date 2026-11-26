// Vie du magasin : ticket en cours sauvegardé (reprise après une coupure de courant), carte de fidélité à code-barres,
// vérificateur de prix public (borne en libre-service), inventaires par sessions.
import { transaction } from './db.js';
import { lireCsv } from './csv.js';

const arrondi3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const arrondi2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** Clé de contrôle EAN-13 d'un préfixe de 12 chiffres. */
const cleEan = (d12) => (10 - (String(d12).split('').reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10;

export function creerBoutique(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui } = o;
  const stockDe = (articleId, depotId) => un(`SELECT COALESCE(SUM(qte),0) AS n FROM stock_mouvements WHERE article_id = ?${depotId ? ' AND depot_id = ?' : ''}`, ...(depotId ? [articleId, depotId] : [articleId])).n;

  /** Recherche d'un article à partir d'un code lu (code article, code-barres, code-barres secondaire). */
  function articleParCode(code) {
    const c = String(code ?? '').trim();
    if (!c) return null;
    return un('SELECT a.* FROM articles a WHERE a.actif = 1 AND (a.code = ? OR a.code_barre = ?)', c, c)
      || un('SELECT a.* FROM articles a JOIN codes_barres cb ON cb.article_id = a.id WHERE a.actif = 1 AND cb.code = ?', c) || null;
  }

  return {
    // ---------- Ticket en cours : reprise après coupure ----------
    /** Enregistre le ticket affiché en caisse (appelé à chaque changement) ; un ticket vide efface la sauvegarde. */
    pos_brouillon_ecrire({ lignes = [], tiers_id = null, remise_pct = 0 }, user) {
      autoriser(user, 'caisse', true);
      if (!Array.isArray(lignes) || !lignes.length) { run('DELETE FROM ticket_en_cours WHERE user_id = ?', user.id); return { ok: true, vide: true }; }
      run("INSERT INTO ticket_en_cours (user_id, contenu, maj) VALUES (?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET contenu = excluded.contenu, maj = excluded.maj", user.id, JSON.stringify({ lignes, tiers_id, remise_pct }).slice(0, 200000));
      return { ok: true };
    },
    pos_brouillon_lire(_a, user) {
      autoriser(user, 'caisse');
      const r = un('SELECT contenu, maj FROM ticket_en_cours WHERE user_id = ?', user.id);
      if (!r) return null;
      try { return { ...JSON.parse(r.contenu), maj: r.maj }; } catch { return null; }
    },

    // ---------- Carte de fidélité ----------
    /** Client d'une carte lue au lecteur de codes-barres (nom et points). */
    pos_client_par_carte({ carte }, user) {
      autoriser(user, 'caisse');
      const t = un("SELECT id, code, nom_fr, nom_ar, points FROM tiers WHERE carte = ? AND carte <> '' AND bloque = 0", String(carte ?? '').trim());
      return t || null;
    },
    /** Génère un numéro de carte EAN-13 unique (préfixe 99, jamais confondu avec un produit ni une pesée) pour un client. */
    tiers_carte_generer({ id }, user) {
      autoriser(user, 'tiers', true);
      const t = un('SELECT id, carte FROM tiers WHERE id = ?', id);
      if (!t) erreur('Client introuvable');
      if (t.carte) return { carte: t.carte };
      let n = Number(un("SELECT COALESCE(MAX(CAST(SUBSTR(carte, 3, 10) AS INTEGER)),0) AS m FROM tiers WHERE carte LIKE '99%' AND LENGTH(carte) = 13").m) + 1;
      for (;;) {
        const d12 = `99${String(n).padStart(10, '0')}`; const carte = `${d12}${cleEan(d12)}`;
        if (!un('SELECT 1 AS x FROM tiers WHERE carte = ?', carte)) { run('UPDATE tiers SET carte = ? WHERE id = ?', carte, id); return { carte }; }
        n++;
      }
    },

    // ---------- Vérificateur de prix (borne en libre-service) ----------
    /** Données publiques d'un code lu : désignation, prix TTC, promotion, ou points d'une carte de fidélité. Jamais de stock ni de coût. */
    _prix_public(code) {
      if (params().verificateur_prix === '0') return { erreur: 'Service désactivé' };
      const c = String(code ?? '').trim().slice(0, 40);
      if (!c) return { erreur: 'Code vide' };
      const carte = un("SELECT points FROM tiers WHERE carte = ? AND carte <> '' AND bloque = 0", c);
      if (carte) {
        const p = params(); const bon = un("SELECT COALESCE(SUM(montant),0) AS m FROM bons_achat b JOIN tiers t ON t.id = b.tiers_id WHERE t.carte = ? AND b.consomme = 0 AND (b.date_fin IS NULL OR b.date_fin >= date('now'))", c).m;
        return { type: 'carte', points: carte.points, bons: arrondi2(bon), seuil: num(p.fidelite_seuil) };
      }
      const a = articleParCode(c);
      if (!a) return { erreur: 'Produit inconnu' };
      const taux = un('SELECT COALESCE(t.taux,0) AS taux FROM articles x LEFT JOIN tva t ON t.id = x.tva_id WHERE x.id = ?', a.id).taux;
      const promo = un("SELECT qte_vendue, qte_offerte, article_offert_id FROM promotions WHERE article_vendu_id = ? AND debut <= date('now') AND fin >= date('now') LIMIT 1", a.id);
      return { type: 'produit', designation_fr: a.designation_fr, designation_ar: a.designation_ar || null, prix_ttc: arrondi2(a.prix_vente * (1 + taux / 100)), unite: a.unite || 'U', promo: promo ? { achetez: promo.qte_vendue, offert: promo.qte_offerte, article: un('SELECT designation_fr FROM articles WHERE id = ?', promo.article_offert_id)?.designation_fr } : null };
    },

    // ---------- Inventaires par sessions ----------
    inventaires_liste(_a, user) {
      autoriser(user, 'stock');
      return q("SELECT i.*, u.login AS auteur, (SELECT COUNT(*) FROM inventaire_lignes WHERE inventaire_id = i.id) AS lignes FROM inventaires i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT 100")
        .map((i) => ({ ...i, resume: i.resume ? JSON.parse(i.resume) : null }));
    },
    inventaire_ouvrir({ depot_id = 1, note = null }, user) {
      autoriser(user, 'stock', true);
      if (un("SELECT 1 AS x FROM inventaires WHERE statut = 'ouvert' AND depot_id = ?", depot_id)) erreur('Un inventaire est déjà ouvert pour ce dépôt');
      const n = un("SELECT COUNT(*) AS n FROM inventaires WHERE substr(date,1,4) = ?", aujourdhui().slice(0, 4)).n + 1;
      const id = Number(run('INSERT INTO inventaires (ref, date, depot_id, note, user_id) VALUES (?,?,?,?,?)', `INV${aujourdhui().slice(2, 4)}/${String(n).padStart(3, '0')}`, aujourdhui(), depot_id, note, user.id).lastInsertRowid);
      return un('SELECT * FROM inventaires WHERE id = ?', id);
    },
    /** Compte un article : `code` lu au lecteur (ajoute `qte`, 1 par défaut) ou quantité fixée (`remplacer: true`). */
    inventaire_compter({ id, code, article_id, qte = 1, remplacer = false }, user) {
      autoriser(user, 'stock', true);
      const inv = un("SELECT * FROM inventaires WHERE id = ? AND statut = 'ouvert'", id);
      if (!inv) erreur('Inventaire introuvable ou clos');
      const a = article_id ? un('SELECT * FROM articles WHERE id = ?', article_id) : articleParCode(code);
      if (!a) erreur(`Code inconnu : ${code}`);
      if (!a.suivi_stock) erreur(`« ${a.designation_fr} » n'est pas suivi en stock`);
      if (!(Number.isFinite(num(qte))) || (remplacer ? num(qte) < 0 : num(qte) === 0)) erreur('Quantité invalide');
      const theorique = stockDe(a.id, inv.depot_id);
      run(`INSERT INTO inventaire_lignes (inventaire_id, article_id, qte_comptee, qte_theorique, maj) VALUES (?,?,?,?,datetime('now'))
           ON CONFLICT(inventaire_id, article_id) DO UPDATE SET qte_comptee = ${remplacer ? 'excluded.qte_comptee' : 'qte_comptee + excluded.qte_comptee'}, qte_theorique = excluded.qte_theorique, maj = excluded.maj`, id, a.id, num(qte), theorique);
      const l = un('SELECT * FROM inventaire_lignes WHERE inventaire_id = ? AND article_id = ?', id, a.id);
      return { article_id: a.id, code: a.code, designation_fr: a.designation_fr, designation_ar: a.designation_ar, qte_comptee: arrondi3(l.qte_comptee), qte_theorique: arrondi3(l.qte_theorique) };
    },
    /** Import d'un fichier de comptage (terminal mobile, Excel) : colonnes code (ou code-barres) et quantité. */
    inventaire_importer({ id, texte, remplacer = false }, user) {
      autoriser(user, 'stock', true);
      const { colonnes, lignes } = lireCsv(texte);
      const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const ic = colonnes.findIndex((c) => ['code', 'codebarre', 'codebarres', 'codeabarre', 'ean', 'gencod', 'reference', 'article'].includes(norm(c)));
      const iq = colonnes.findIndex((c) => ['qte', 'quantite', 'qty', 'compte', 'stock', 'comptage'].includes(norm(c)));
      if (ic < 0 || iq < 0) erreur('Colonnes « code » et « quantité » introuvables');
      const rapport = { total: lignes.length, comptes: 0, erreurs: [] };
      transaction(db, () => lignes.forEach((l, i) => {
        try { api.inventaire_compter({ id, code: l[ic], qte: Number(String(l[iq]).replace(',', '.')), remplacer }, user); rapport.comptes++; } catch (e) { if (rapport.erreurs.length < 100) rapport.erreurs.push({ ligne: i + 2, message: e.message }); }
      }));
      return rapport;
    },
    inventaire_lire({ id }, user) {
      autoriser(user, 'stock');
      const inv = un('SELECT * FROM inventaires WHERE id = ?', id);
      if (!inv) erreur('Inventaire introuvable');
      const lignes = q(`SELECT l.article_id, a.code, a.designation_fr, a.designation_ar, a.cmp, a.prix_achat, l.qte_comptee, l.qte_theorique, l.maj FROM inventaire_lignes l JOIN articles a ON a.id = l.article_id WHERE l.inventaire_id = ? ORDER BY l.maj DESC, l.id DESC`, id)
        .map((l) => ({ ...l, ecart: arrondi3(l.qte_comptee - l.qte_theorique), valeur_ecart: arrondi2((l.qte_comptee - l.qte_theorique) * (l.cmp > 0 ? l.cmp : l.prix_achat)) }));
      return { ...inv, resume: inv.resume ? JSON.parse(inv.resume) : null, lignes, ecart_total: arrondi2(lignes.reduce((s, l) => s + l.valeur_ecart, 0)) };
    },
    /**
     * Clôture : chaque écart devient un mouvement d'ajustement (stock corrigé, valorisé au coût).
     * `non_comptes_zero` : les articles suivis en stock qui n'ont pas été comptés sont ramenés à zéro.
     */
    inventaire_cloturer({ id, non_comptes_zero = false }, user) {
      autoriser(user, 'stock', true);
      const inv = un("SELECT * FROM inventaires WHERE id = ? AND statut = 'ouvert'", id);
      if (!inv) erreur('Inventaire introuvable ou déjà clos');
      return transaction(db, () => {
        const note = `Inventaire ${inv.ref}`; const d = aujourdhui();
        const ajuster = (a, delta, cout) => { if (Math.abs(delta) > 1e-9) run("INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note, cout) VALUES (?,?,?,?, 'ajustement', ?, ?)", d, a, inv.depot_id, arrondi3(delta), note, cout); };
        let surplus = 0; let manquant = 0; let corriges = 0;
        for (const l of q('SELECT l.*, a.cmp, a.prix_achat FROM inventaire_lignes l JOIN articles a ON a.id = l.article_id WHERE l.inventaire_id = ?', id)) {
          const delta = l.qte_comptee - l.qte_theorique; const cout = l.cmp > 0 ? l.cmp : l.prix_achat;
          if (Math.abs(delta) > 1e-9) { corriges++; (delta > 0 ? (surplus += delta * cout) : (manquant += -delta * cout)); ajuster(l.article_id, delta, cout); }
        }
        let remis = 0;
        if (non_comptes_zero) {
          for (const a of q('SELECT id, cmp, prix_achat FROM articles WHERE suivi_stock = 1 AND actif = 1 AND id NOT IN (SELECT article_id FROM inventaire_lignes WHERE inventaire_id = ?)', id)) {
            const s = stockDe(a.id, inv.depot_id);
            if (Math.abs(s) > 1e-9) { remis++; manquant += Math.max(0, s) * (a.cmp > 0 ? a.cmp : a.prix_achat); ajuster(a.id, -s, a.cmp > 0 ? a.cmp : a.prix_achat); }
          }
        }
        const resume = { articles_corriges: corriges, non_comptes_remis_a_zero: remis, valeur_surplus: arrondi2(surplus), valeur_manquant: arrondi2(manquant), ecart_net: arrondi2(surplus - manquant) };
        run("UPDATE inventaires SET statut = 'clos', clos_le = datetime('now'), resume = ? WHERE id = ?", JSON.stringify(resume), id);
        return { id, ref: inv.ref, resume };
      });
    },
  };
}
