// Gestion commerciale (lot 1) : tarifs par niveau de prix et par quantité, coût moyen pondéré (CMP),
// marges, réapprovisionnement, codes-barres multiples et balance, fiche article et tiers enrichies.
import { transaction } from './db.js';

const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const arrondi4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
const arrondi3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

export function creerGestion(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, ext, enregistrer, EFFET_STOCK } = o;

  const article = (id) => un('SELECT a.*, t.taux AS tva_taux FROM articles a LEFT JOIN tva t ON t.id = a.tva_id WHERE a.id = ?', id);
  const stockTotal = (id) => un('SELECT COALESCE(SUM(qte),0) AS s FROM stock_mouvements WHERE article_id = ?', id).s;
  /** Coût de référence : coût moyen pondéré s'il existe, sinon le prix d'achat saisi. */
  const coutDe = (a) => {
    if (a.est_kit) return q('SELECT k.qte, c.cmp, c.prix_achat FROM kits k JOIN articles c ON c.id = k.composant_id WHERE k.kit_id = ?', a.id).reduce((s2, c) => s2 + c.qte * (c.cmp > 0 ? c.cmp : c.prix_achat), 0);
    return a.cmp > 0 ? a.cmp : a.prix_achat;
  };

  // ---------- Tarifs ----------
  const base = (a, cat) => {
    switch (cat) {
      case 'G': return a.prix_vente_gros > 0 ? a.prix_vente_gros : a.prix_vente;
      case '3': return a.prix_p3 > 0 ? a.prix_p3 : a.prix_vente;
      case '4': return a.prix_p4 > 0 ? a.prix_p4 : a.prix_vente;
      case 'R': return coutDe(a);
      case 'A': return a.dernier_prix_achat > 0 ? a.dernier_prix_achat : a.prix_achat;
      default: return a.prix_vente;
    }
  };
  /** Niveau de prix applicable : seuils de quantité de l'article (prix variables), sinon catégorie du client. */
  function niveau(a, tiers, qte) {
    if (a.prix_variables) {
      const c = [{ s: a.seuil_gros, cat: 'G' }, { s: a.seuil_p3, cat: '3' }, { s: a.seuil_detail, cat: 'D' }]
        .filter((x) => x.s > 0 && qte >= x.s).sort((x, y) => y.s - x.s)[0];
      if (c) return c.cat;
    }
    return tiers?.categorie_prix || 'D';
  }
  /** Prix de vente HT d'un article pour un client et une quantité. */
  function prixPour(a, tiers, qte = 1) {
    const cat = niveau(a, tiers, qte);
    const maj = num(tiers?.majoration_marge);
    return arrondi(base(a, cat) * (1 + maj / 100));
  }
  /** Remise automatique du client selon son mode : A toujours, P si l'article a un prix négociable, N jamais. */
  function remiseAuto(a, tiers) {
    if (!tiers) return 0;
    if (tiers.remise_mode === 'A') return num(tiers.remise);
    if (tiers.remise_mode === 'P' && a.prix_negociable) return num(tiers.remise);
    return 0;
  }
  ext.prixPour = prixPour;
  ext.remiseAuto = remiseAuto;
  ext.coutDe = coutDe;

  // ---------- Prix calculés depuis le coût ----------
  function recalculerPrix(a, forcer = false) {
    if (!a.prix_auto && !forcer) return a;
    const c = coutDe(a);
    if (!(c > 0)) return a;
    const p = params();
    const f = (cle) => arrondi(c * (1 + num(p[cle]) / 100));
    run('UPDATE articles SET prix_vente_gros = ?, prix_vente = ?, prix_p3 = ?, prix_p4 = ? WHERE id = ?', f('marge_gros'), f('marge_detail'), f('marge_p3'), f('marge_p4'), a.id);
    return article(a.id);
  }

  // ---------- Stock, coût moyen pondéré ----------
  function majCMP(a, qte, cout) {
    const avant = Math.max(0, stockTotal(a.id));
    const ancien = coutDe(a);
    const cmp = avant + qte > 0 ? (avant * ancien + qte * cout) / (avant + qte) : cout;
    run('UPDATE articles SET cmp = ?, dernier_prix_achat = ? WHERE id = ?', arrondi4(cmp), arrondi4(cout), a.id);
    recalculerPrix(article(a.id));
  }
  /** Rejoue l'historique des mouvements pour retrouver le CMP exact (après une dévalidation). */
  function recalculerCMP(articleId) {
    const a = article(articleId);
    let qte = 0; let cmp = 0; let dernier = 0;
    for (const r of q(`SELECT m.qte, m.cout, d.type FROM stock_mouvements m LEFT JOIN documents d ON d.id = m.document_id
                       WHERE m.article_id = ? ORDER BY m.date, m.id`, articleId)) {
      if (['BR', 'FF'].includes(r.type) && r.qte > 0 && r.cout != null) {
        const av = Math.max(0, qte);
        const anc = cmp > 0 ? cmp : a.prix_achat;
        cmp = (av * anc + r.qte * r.cout) / (av + r.qte);
        dernier = r.cout;
      }
      qte += r.qte;
    }
    run('UPDATE articles SET cmp = ?, dernier_prix_achat = ? WHERE id = ?', arrondi4(cmp), arrondi4(dernier), articleId);
    recalculerPrix(article(articleId));
  }
  ext.recalculerCMP = recalculerCMP;

  /** Mouvements de stock d'un document validé (et mise à jour du CMP pour les achats). */
  ext.appliquerStock = (doc) => {
    run('DELETE FROM stock_mouvements WHERE document_id = ?', doc.id);
    const effet = EFFET_STOCK[doc.type];
    if (!effet || doc.statut !== 'valide') return;
    const achat = ['BR', 'FF'].includes(doc.type);
    for (const l of doc.lignes) {
      const a = article(l.article_id);
      const coutNet = num(l.prix_ht) * (1 - num(l.remise_pct) / 100);
      let cout = achat ? coutNet : coutDe(a);
      if (achat && doc.import_douane) cout *= 1 + (num(a.taux_dd) + num(a.taux_daps) + num(a.taux_tsc) + num(a.taux_tee)) / 100;
      if (achat && doc.frais_approche > 0) {
        const totalHT = doc.lignes.reduce((s, x) => s + x.qte * x.prix_ht * (1 - x.remise_pct / 100), 0);
        if (totalHT > 0) cout += (doc.frais_approche * (coutNet * l.qte / totalHT)) / l.qte;
      }
      run('UPDATE lignes SET cout = ? WHERE id = ?', cout, l.id);
      if (!a.suivi_stock && !a.est_kit) continue; // un kit n'a pas de stock propre mais sort ses composants
      if (achat) majCMP(a, num(l.qte), cout); // avant d'enregistrer l'entrée : le stock « avant » ne doit pas la contenir
      for (const m of ext.mouvementsLigne(doc, l, a, effet)) {
        run('INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, document_id, note, cout, lot_id) VALUES (?,?,?,?,?,?,?,?,?)',
          doc.date, m.article_id, doc.depot_id, m.qte, 'doc', doc.id, doc.ref, m.cout ?? cout, m.lot_id ?? null);
      }
    }
  };
  /** Point d'extension (lot 3 : kits, lots) : par défaut un mouvement simple. */
  ext.mouvementsLigne = (doc, l, a, effet) => [{ article_id: a.id, qte: effet * num(l.qte) }];
  ext.hooks.apresDevalidation.push((doc) => { for (const id of new Set(doc.lignes.map((l) => l.article_id))) recalculerCMP(id); });

  // ---------- Fiche article ----------
  const tablesSimples = { marques: { module: 'articles', champs: ['nom'], requis: ['nom'] }, groupes_tiers: { module: 'tiers', champs: ['nom'], requis: ['nom'] }, specialites_tiers: { module: 'tiers', champs: ['nom'], requis: ['nom'] } };
  const methodes = {
    marques_liste: (_a, user) => { autoriser(user, 'articles'); return q('SELECT * FROM marques ORDER BY nom'); },
    marques_enregistrer: (d, user) => { autoriser(user, 'articles', true); return simple('marques', d); },
    groupes_liste: (_a, user) => { autoriser(user, 'tiers'); return q('SELECT * FROM groupes_tiers ORDER BY nom'); },
    groupes_enregistrer: (d, user) => { autoriser(user, 'tiers', true); return simple('groupes_tiers', d); },
    specialites_liste: (_a, user) => { autoriser(user, 'tiers'); return q('SELECT * FROM specialites_tiers ORDER BY nom'); },
    specialites_enregistrer: (d, user) => { autoriser(user, 'tiers', true); return simple('specialites_tiers', d); },

    /** Codes-barres multiples, colisages (cartons) et fournisseurs d'un article. */
    article_details({ id }, user) {
      autoriser(user, 'articles');
      return {
        codes_barres: q('SELECT id, code, qte, libelle FROM codes_barres WHERE article_id = ? ORDER BY id', id),
        colisages: q('SELECT id, nom, qte FROM colisages WHERE article_id = ? ORDER BY qte', id),
        fournisseurs: q('SELECT af.id, af.tiers_id, af.reference, af.prix_achat, af.principal, t.nom_fr AS nom FROM article_fournisseurs af JOIN tiers t ON t.id = af.tiers_id WHERE af.article_id = ? ORDER BY af.principal DESC, af.id', id),
      };
    },
    article_details_enregistrer({ id, codes_barres = [], colisages = [], fournisseurs = [] }, user) {
      autoriser(user, 'articles', true);
      if (!un('SELECT 1 AS x FROM articles WHERE id = ?', id)) erreur('Article introuvable');
      transaction(db, () => {
        run('DELETE FROM codes_barres WHERE article_id = ?', id);
        for (const c of codes_barres) {
          const code = String(c.code || '').trim();
          if (!code) continue;
          const pris = un('SELECT article_id FROM codes_barres WHERE code = ?', code) || un('SELECT id AS article_id FROM articles WHERE code_barre = ? AND id <> ?', code, id);
          if (pris) erreur(`Le code-barres ${code} est déjà utilisé`);
          run('INSERT INTO codes_barres (article_id, code, qte, libelle) VALUES (?,?,?,?)', id, code, num(c.qte, 1) > 0 ? num(c.qte, 1) : 1, c.libelle || null);
        }
        run('DELETE FROM colisages WHERE article_id = ?', id);
        for (const c of colisages) {
          if (!String(c.nom || '').trim()) continue;
          if (!(num(c.qte) > 0)) erreur('Quantité de colisage invalide');
          run('INSERT INTO colisages (article_id, nom, qte) VALUES (?,?,?)', id, c.nom, num(c.qte));
        }
        run('DELETE FROM article_fournisseurs WHERE article_id = ?', id);
        let principal = false;
        for (const f of fournisseurs) {
          if (!f.tiers_id) continue;
          const p = f.principal && !principal ? 1 : 0; principal ||= !!p;
          run('INSERT INTO article_fournisseurs (article_id, tiers_id, reference, prix_achat, principal) VALUES (?,?,?,?,?)', id, f.tiers_id, f.reference || null, num(f.prix_achat), p);
        }
      });
      return methodes.article_details({ id }, user);
    },

    /** Prix proposé pour un article, un tiers et une quantité (ventes : niveau du client ; achats : fournisseur). */
    tarif({ article_id, tiers_id, qte = 1, domaine = 'V' }, user) {
      autoriser(user, domaine === 'A' ? 'achats' : 'ventes');
      const a = article(article_id);
      if (!a) erreur('Article introuvable');
      const t = tiers_id ? un('SELECT * FROM tiers WHERE id = ?', tiers_id) : null;
      if (domaine === 'A') {
        const f = t ? un('SELECT prix_achat FROM article_fournisseurs WHERE article_id = ? AND tiers_id = ?', article_id, t.id) : null;
        return { prix_ht: f?.prix_achat > 0 ? f.prix_achat : (a.dernier_prix_achat > 0 ? a.dernier_prix_achat : a.prix_achat), tva_taux: num(a.tva_taux), remise_pct: num(t?.remise_achat), niveau: 'A' };
      }
      return { prix_ht: prixPour(a, t, num(qte, 1)), tva_taux: num(a.tva_taux), remise_pct: remiseAuto(a, t), niveau: niveau(a, t, num(qte, 1)) };
    },
    /** Recalcule les prix de vente depuis le coût et les marges par défaut (articles « prix automatiques », ou tous si forcer). */
    prix_recalculer({ article_ids, forcer = false } = {}, user) {
      autoriser(user, 'articles', true);
      const ids = article_ids?.length ? article_ids : q('SELECT id FROM articles').map((r) => r.id);
      let n = 0;
      transaction(db, () => { for (const id of ids) { const a = article(id); if ((a.prix_auto || forcer) && coutDe(a) > 0) { recalculerPrix(a, true); n++; } } });
      return { recalcules: n };
    },

    /** Résolution d'un code saisi ou scanné : code-barres, code-barres équivalent (carton), code, référence, ou balance (poids / prix). */
    articles_scanner({ code, tiers_id }, user) {
      autoriser(user, 'accueil');
      const c = String(code || '').trim();
      if (!c) return null;
      const t = tiers_id ? un('SELECT * FROM tiers WHERE id = ?', tiers_id) : null;
      const direct = un('SELECT id, 1 AS qte FROM articles WHERE (code_barre = ? OR code = ? OR reference = ? OR reference2 = ? OR reference3 = ? OR reference4 = ?) AND actif = 1', c, c, c, c, c, c)
        || un('SELECT article_id AS id, qte FROM codes_barres WHERE code = ?', c);
      if (direct) return { article_id: direct.id, qte: direct.qte };
      const p = params();
      if (p.balance_prefixe && /^\d{13}$/.test(c) && c.startsWith(p.balance_prefixe)) {
        const plu = c.slice(1, 6); const val = Number(c.slice(7, 12));
        const a = un('SELECT * FROM articles WHERE plu = ? OR plu = ?', plu, String(Number(plu)));
        if (!a) return null;
        if (p.balance_mode === 'prix') {
          const unit = prixPour(a, t, 1) * (1 + num(article(a.id).tva_taux) / 100);
          return { article_id: a.id, qte: unit > 0 ? arrondi3(val / 100 / unit) : 0, balance: true };
        }
        return { article_id: a.id, qte: arrondi3(val / 1000), balance: true };
      }
      return null;
    },

    // ---------- Réapprovisionnement ----------
    reappro_liste(_a, user) {
      autoriser(user, 'stock');
      const rows = q(`SELECT a.id, a.code, a.designation_fr, a.seuil_alerte, a.stock_critique, a.stock_max, a.prix_achat, a.cmp, a.dernier_prix_achat, a.unite,
          COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) AS qte,
          COALESCE((SELECT SUM(l.qte) FROM lignes l JOIN documents d ON d.id = l.document_id
            WHERE l.article_id = a.id AND d.type = 'CA' AND d.statut <> 'annule'
              AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide')),0) AS commandee
        FROM articles a WHERE a.actif = 1 AND a.suivi_stock = 1 AND (a.seuil_alerte > 0 OR a.stock_critique > 0)`);
      return rows.filter((r) => r.qte <= Math.max(r.seuil_alerte, r.stock_critique)).map((r) => {
        const cible = r.stock_max > 0 ? r.stock_max : Math.max(r.seuil_alerte, r.stock_critique) * 2;
        const f = un('SELECT af.tiers_id, af.prix_achat, t.nom_fr AS nom FROM article_fournisseurs af JOIN tiers t ON t.id = af.tiers_id WHERE af.article_id = ? ORDER BY af.principal DESC, af.id LIMIT 1', r.id);
        return {
          ...r, critique: r.stock_critique > 0 && r.qte <= r.stock_critique, a_commander: Math.max(0, arrondi3(cible - r.qte - r.commandee)),
          fournisseur_id: f?.tiers_id ?? null, fournisseur: f?.nom ?? null, prix: f?.prix_achat > 0 ? f.prix_achat : coutDe(r),
        };
      }).filter((r) => r.a_commander > 0);
    },
    /** Crée un brouillon de commande fournisseur par fournisseur à partir des quantités proposées. */
    reappro_generer({ lignes, depot_id = 1 }, user) {
      autoriser(user, 'achats', true);
      const parF = new Map();
      for (const l of lignes || []) {
        if (!(num(l.qte) > 0)) continue;
        if (!l.fournisseur_id) erreur('Choisissez un fournisseur pour chaque article à commander');
        if (!parF.has(l.fournisseur_id)) parF.set(l.fournisseur_id, []);
        parF.get(l.fournisseur_id).push(l);
      }
      if (!parF.size) erreur('Rien à commander');
      return transaction(db, () => [...parF].map(([tiers_id, ls]) => api.documents_enregistrer({
        domaine: 'A', type: 'CA', tiers_id, depot_id,
        lignes: ls.map((l) => { const a = article(l.article_id); return { article_id: a.id, designation: a.designation_fr, qte: num(l.qte), prix_ht: num(l.prix, coutDe(a)), tva_taux: num(a.tva_taux) }; }),
      }, user)));
    },

    // ---------- Marges ----------
    rapport_marges({ du, au, par = 'article' } = {}, user) {
      autoriser(user, 'ventes');
      if (!ext.droit(user, 'marges')) erreur('Accès refusé : consultation des marges');
      const grp = par === 'famille' ? 'COALESCE(f.id, 0)' : 'a.id';
      const rows = q(`SELECT ${grp} AS cle, ${par === 'famille' ? "COALESCE(f.nom_fr, '—')" : 'a.designation_fr'} AS libelle, ${par === 'famille' ? "''" : 'a.code'} AS code,
          SUM(CASE d.type WHEN 'AV' THEN -l.qte ELSE l.qte END) AS qte,
          SUM(CASE d.type WHEN 'AV' THEN -1 ELSE 1 END * l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - d.remise_pct / 100)) AS ca_ht,
          SUM(CASE d.type WHEN 'AV' THEN -1 ELSE 1 END * l.qte * COALESCE(l.cout, 0)) AS cout
        FROM lignes l JOIN documents d ON d.id = l.document_id JOIN articles a ON a.id = l.article_id LEFT JOIN familles f ON f.id = a.famille_id
        WHERE d.domaine = 'V' AND d.statut = 'valide' AND d.type IN ('TK','BL','FA','AV')
          AND (? IS NULL OR d.date >= ?) AND (? IS NULL OR d.date <= ?)
          AND NOT EXISTS (SELECT 1 FROM documents f2 WHERE f2.origine_id = d.id AND f2.statut = 'valide' AND f2.type = 'FA')
        GROUP BY ${grp} ORDER BY ca_ht DESC`, du || null, du || null, au || null, au || null);
      return rows.map((r) => ({ ...r, ca_ht: arrondi(r.ca_ht), cout: arrondi(r.cout), marge: arrondi(r.ca_ht - r.cout), taux_marge: r.ca_ht ? arrondi(((r.ca_ht - r.cout) / r.ca_ht) * 100) : 0 }));
    },
  };

  function simple(table, d) {
    const nom = String(d.nom || '').trim();
    if (!nom) erreur('Nom obligatoire');
    if (d.id) { run(`UPDATE ${table} SET nom = ? WHERE id = ?`, nom, d.id); return un(`SELECT * FROM ${table} WHERE id = ?`, d.id); }
    const ex = un(`SELECT * FROM ${table} WHERE nom = ?`, nom);
    return ex || un(`SELECT * FROM ${table} WHERE id = ?`, run(`INSERT INTO ${table} (nom) VALUES (?)`, nom).lastInsertRowid);
  }
  void tablesSimples; void enregistrer;

  // Les prix se recalculent à l'enregistrement d'un article « prix automatiques » ; champs supplémentaires des documents.
  const articlesEnregistrer = api.articles_enregistrer;
  methodes.articles_enregistrer = (d, user) => { const a = articlesEnregistrer(d, user); return a.prix_auto ? recalculerPrix(article(a.id)) : a; };
  const docsEnregistrer = api.documents_enregistrer;
  methodes.documents_enregistrer = (data, user) => {
    const doc = docsEnregistrer(data, user);
    const extra = ['representant_id', 'frais_approche', 'import_douane'].filter((c) => data[c] !== undefined);
    if (extra.length) {
      run(`UPDATE documents SET ${extra.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...extra.map((c) => data[c] ?? null), doc.id);
      return o.chargerDoc(doc.id);
    }
    return doc;
  };
  return methodes;
}
