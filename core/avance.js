// Fonctions avancées (lot 3) : lots et dates de péremption (premier périmé, premier sorti), numéros de série
// et garanties, kits (articles composés), export comptable, données d'étiquettes.
import { transaction } from './db.js';

const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const plusMois = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const plusJours = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const ENTREES = ['BR', 'FF', 'AV'];
const VENTES = ['TK', 'BL', 'FA'];

export function creerAvance(db, api, o) {
  const { autoriser, params, q, un, run, num, erreur, aujourdhui, ext, chargerDoc } = o;
  const article = (id) => un('SELECT * FROM articles WHERE id = ?', id);
  const stockArt = (id) => un('SELECT COALESCE(SUM(qte),0) AS s FROM stock_mouvements WHERE article_id = ?', id).s;
  const lireSeries = (l) => { try { const s = JSON.parse(l.series || '[]'); return Array.isArray(s) ? s.map(String) : []; } catch { return []; } };
  const nettoyerSeries = (v) => {
    let liste = v;
    if (typeof v === 'string' && v.trim().startsWith('[')) { try { liste = JSON.parse(v); } catch { liste = v; } } // lignes recopiées d'un autre document
    return (Array.isArray(liste) ? liste : String(liste || '').split(/[\n,;]+/)).map((x) => String(x).trim()).filter(Boolean);
  };

  // ---------- Kits ----------
  const composants = (kitId) => q('SELECT composant_id, qte FROM kits WHERE kit_id = ?', kitId);
  function stockKit(kitId, vus = new Set()) {
    if (vus.has(kitId)) return 0;
    vus.add(kitId);
    const c = composants(kitId);
    if (!c.length) return 0;
    return Math.floor(Math.min(...c.map((x) => { const a = article(x.composant_id); return (a.est_kit ? stockKit(a.id, vus) : stockArt(a.id)) / x.qte; })));
  }
  function contientKit(racine, courant, vus = new Set()) {
    if (courant === racine) return true;
    if (vus.has(courant)) return false;
    vus.add(courant);
    return composants(courant).some((c) => contientKit(racine, c.composant_id, vus));
  }

  // ---------- Lots ----------
  const stockLot = (lotId) => un('SELECT COALESCE(SUM(qte),0) AS s FROM stock_mouvements WHERE lot_id = ?', lotId).s;
  function lotPour(articleId, numero, dlc) {
    const ex = un('SELECT * FROM lots WHERE article_id = ? AND numero = ?', articleId, numero);
    if (ex) { if (dlc && !ex.dlc) run('UPDATE lots SET dlc = ? WHERE id = ?', dlc, ex.id); return ex.id; }
    return Number(run('INSERT INTO lots (article_id, numero, dlc) VALUES (?,?,?)', articleId, numero, dlc || null).lastInsertRowid);
  }
  function mouvementsLots(doc, l, a, effet, qte) {
    if (effet > 0) {
      const id = l.lot_id || lotPour(a.id, String(l.lot_numero || (doc.type === 'AV' ? 'RETOUR' : doc.ref)), l.lot_dlc || null);
      return [{ article_id: a.id, qte, lot_id: id }];
    }
    if (l.lot_id) {
      const lot = un('SELECT * FROM lots WHERE id = ? AND article_id = ?', l.lot_id, a.id);
      if (!lot) erreur('Lot inconnu pour cet article');
      if (VENTES.includes(doc.type) && params().bloquer_perimes === '1' && lot.dlc && lot.dlc < doc.date) erreur(`Lot ${lot.numero} périmé depuis le ${lot.dlc}`);
      if (stockLot(lot.id) < qte - 1e-9 && params().stock_negatif !== '1') erreur(`Stock insuffisant dans le lot ${lot.numero}`);
      return [{ article_id: a.id, qte: -qte, lot_id: lot.id }];
    }
    // Premier périmé, premier sorti : les lots à la date la plus proche partent d'abord.
    const bloque = VENTES.includes(doc.type) && params().bloquer_perimes === '1';
    const lots = q(`SELECT lo.id, lo.numero, lo.dlc, COALESCE(SUM(m.qte),0) AS stock FROM lots lo LEFT JOIN stock_mouvements m ON m.lot_id = lo.id
      WHERE lo.article_id = ? GROUP BY lo.id HAVING stock > 0 ORDER BY (lo.dlc IS NULL), lo.dlc, lo.id`, a.id);
    const out = []; let reste = qte; let perimes = 0;
    for (const lo of lots) {
      if (reste <= 1e-9) break;
      if (bloque && lo.dlc && lo.dlc < doc.date) { perimes += lo.stock; continue; }
      const pris = Math.min(reste, lo.stock);
      out.push({ article_id: a.id, qte: -pris, lot_id: lo.id }); reste -= pris;
    }
    if (reste > 1e-9) {
      if (perimes > 0 && stockArt(a.id) - perimes < qte - 1e-9) erreur(`Stock périmé : « ${a.designation_fr} » (${perimes} périmé${perimes > 1 ? 's' : ''})`);
      out.push({ article_id: a.id, qte: -reste, lot_id: null }); // stock sans lot (antérieur à la gestion par lots)
    }
    return out;
  }
  ext.mouvementsLigne = (doc, l, a, effet) => {
    const qte = num(l.qte);
    if (a.est_kit) {
      return composants(a.id).flatMap((c) => {
        const comp = article(c.composant_id);
        return comp.suivi_stock ? ext.mouvementsLigne(doc, { ...l, qte: qte * c.qte, lot_id: null, lot_numero: null }, comp, effet).map((m) => ({ ...m, cout: ext.coutDe(comp) })) : [];
      });
    }
    return a.multi_lots ? mouvementsLots(doc, l, a, effet, qte) : [{ article_id: a.id, qte: effet * qte }];
  };

  // Contrôles avant validation : composants des kits en stock, numéros de série cohérents.
  ext.hooks.avantValidation.push((d) => {
    if (VENTES.includes(d.type) && params().stock_negatif !== '1') {
      for (const l of d.lignes) {
        const a = article(l.article_id);
        if (a?.est_kit) {
          for (const c of composants(a.id)) {
            const comp = article(c.composant_id);
            if (comp.suivi_stock && stockArt(comp.id) < l.qte * c.qte - 1e-9) erreur(`Stock insuffisant pour « ${comp.designation_fr} » (composant du kit « ${a.designation_fr} »)`);
          }
        }
      }
    }
    for (const l of d.lignes) {
      const a = article(l.article_id);
      if (!a?.suivi_serie) continue;
      const s = lireSeries(l);
      if (!Number.isInteger(l.qte) || s.length !== l.qte) erreur(`« ${a.designation_fr} » : saisissez ${Math.round(l.qte)} numéro(s) de série (${s.length} saisi${s.length > 1 ? 's' : ''})`);
      if (new Set(s).size !== s.length) erreur(`« ${a.designation_fr} » : numéro de série en double`);
      for (const n of s) {
        const ex = un('SELECT * FROM numeros_serie WHERE article_id = ? AND serie = ?', a.id, n);
        if (['BR', 'FF'].includes(d.type)) { if (ex && ex.statut === 'stock') erreur(`Numéro de série déjà en stock : ${n}`); }
        else if (d.type === 'AV') { if (!ex || ex.statut !== 'vendu') erreur(`Numéro de série inconnu ou non vendu : ${n}`); }
        else if (!ex || ex.statut !== 'stock') erreur(`Numéro de série ${n} introuvable en stock (« ${a.designation_fr} »)`);
      }
    }
  });
  ext.hooks.apresValidation.push((doc) => {
    for (const l of doc.lignes) {
      const a = article(l.article_id);
      if (!a?.suivi_serie) continue;
      for (const n of lireSeries(l)) {
        if (['BR', 'FF'].includes(doc.type)) {
          const ex = un('SELECT id FROM numeros_serie WHERE article_id = ? AND serie = ?', a.id, n);
          if (ex) run("UPDATE numeros_serie SET statut = 'stock', doc_entree_id = ?, doc_sortie_id = NULL, tiers_id = NULL, date_entree = ?, date_sortie = NULL, garantie_fin = NULL WHERE id = ?", doc.id, doc.date, ex.id);
          else run('INSERT INTO numeros_serie (article_id, serie, statut, doc_entree_id, date_entree) VALUES (?,?,?,?,?)', a.id, n, 'stock', doc.id, doc.date);
        } else if (doc.type === 'AV') {
          run("UPDATE numeros_serie SET statut = 'stock', doc_sortie_id = NULL, tiers_id = NULL, date_sortie = NULL, garantie_fin = NULL WHERE article_id = ? AND serie = ?", a.id, n);
        } else if (doc.type === 'AF') {
          run("UPDATE numeros_serie SET statut = 'retourne', doc_sortie_id = ?, date_sortie = ? WHERE article_id = ? AND serie = ?", doc.id, doc.date, a.id, n);
        } else {
          run("UPDATE numeros_serie SET statut = 'vendu', doc_sortie_id = ?, tiers_id = ?, date_sortie = ?, garantie_fin = ? WHERE article_id = ? AND serie = ?",
            doc.id, doc.tiers_id, doc.date, a.garantie_mois > 0 ? plusMois(doc.date, a.garantie_mois) : null, a.id, n);
        }
      }
    }
  });
  // Dévalider un achat dont un numéro de série a déjà été vendu serait incohérent.
  ext.hooks.avantEcriture.push((d) => {
    if (d.statut === 'valide' && ['BR', 'FF'].includes(d.type) && un("SELECT 1 AS x FROM numeros_serie WHERE doc_entree_id = ? AND statut <> 'stock'", d.id)) erreur('Un numéro de série de ce document a déjà été vendu : annulez d\'abord cette vente');
  });
  ext.hooks.apresDevalidation.push((doc) => {
    if (['BR', 'FF'].includes(doc.type)) run('DELETE FROM numeros_serie WHERE doc_entree_id = ?', doc.id);
    else run("UPDATE numeros_serie SET statut = 'stock', doc_sortie_id = NULL, tiers_id = NULL, date_sortie = NULL, garantie_fin = NULL WHERE doc_sortie_id = ?", doc.id);
  });

  const methodes = {
    // ---------- Kits ----------
    kit_composants({ id }, user) {
      autoriser(user, 'articles');
      return q('SELECT k.composant_id, k.qte, a.code, a.designation_fr FROM kits k JOIN articles a ON a.id = k.composant_id WHERE k.kit_id = ? ORDER BY k.id', id);
    },
    kit_enregistrer({ id, composants: liste = [] }, user) {
      autoriser(user, 'articles', true);
      if (!article(id)) erreur('Article introuvable');
      transaction(db, () => {
        run('DELETE FROM kits WHERE kit_id = ?', id);
        for (const c of liste) {
          if (!c.composant_id || !(num(c.qte) > 0)) continue;
          if (contientKit(id, c.composant_id)) erreur('Un kit ne peut pas se contenir lui-même');
          run('INSERT INTO kits (kit_id, composant_id, qte) VALUES (?,?,?)', id, c.composant_id, num(c.qte));
        }
        const n = un('SELECT COUNT(*) AS n FROM kits WHERE kit_id = ?', id).n;
        run('UPDATE articles SET est_kit = ?, suivi_stock = ? WHERE id = ?', n ? 1 : 0, n ? 0 : 1, id);
      });
      return methodes.kit_composants({ id }, user);
    },

    // ---------- Lots et péremption ----------
    lots_liste({ article_id }, user) {
      autoriser(user, 'stock');
      return q(`SELECT lo.id, lo.numero, lo.dlc, COALESCE(SUM(m.qte),0) AS stock FROM lots lo LEFT JOIN stock_mouvements m ON m.lot_id = lo.id
        WHERE lo.article_id = ? GROUP BY lo.id ORDER BY (lo.dlc IS NULL), lo.dlc, lo.id`, article_id);
    },
    /** Lots périmés ou qui le seront dans les « jours » à venir, avec leur stock et leur valeur. */
    peremptions({ jours = 30 } = {}, user) {
      autoriser(user, 'stock');
      const auj = aujourdhui(); const limite = plusJours(auj, num(jours, 30));
      return q(`SELECT lo.id, lo.numero, lo.dlc, a.id AS article_id, a.code, a.designation_fr, a.cmp, a.prix_achat, COALESCE(SUM(m.qte),0) AS stock
        FROM lots lo JOIN articles a ON a.id = lo.article_id LEFT JOIN stock_mouvements m ON m.lot_id = lo.id
        WHERE lo.dlc IS NOT NULL AND lo.dlc <= ? GROUP BY lo.id HAVING stock > 0.0001 ORDER BY lo.dlc`, limite)
        .map((r) => ({ ...r, perime: r.dlc < auj, valeur: arrondi(r.stock * (r.cmp > 0 ? r.cmp : r.prix_achat)) }));
    },

    // ---------- Numéros de série ----------
    series_liste({ article_id, statut, recherche = '' } = {}, user) {
      autoriser(user, 'stock');
      return q(`SELECT ns.*, a.code, a.designation_fr, t.nom_fr AS client FROM numeros_serie ns JOIN articles a ON a.id = ns.article_id LEFT JOIN tiers t ON t.id = ns.tiers_id
        WHERE (? IS NULL OR ns.article_id = ?) AND (? IS NULL OR ns.statut = ?) AND ns.serie LIKE ? ORDER BY ns.id DESC LIMIT 500`,
      article_id ?? null, article_id ?? null, statut ?? null, statut ?? null, `%${recherche}%`)
        .map((r) => ({ ...r, sous_garantie: !!r.garantie_fin && r.garantie_fin >= aujourdhui() }));
    },

    // ---------- Étiquettes ----------
    etiquettes_donnees({ article_ids = [], tiers_id } = {}, user) {
      autoriser(user, 'articles');
      const t = tiers_id ? un('SELECT * FROM tiers WHERE id = ?', tiers_id) : null;
      return article_ids.map((id) => {
        const a = un('SELECT a.*, tv.taux AS tva_taux FROM articles a LEFT JOIN tva tv ON tv.id = a.tva_id WHERE a.id = ?', id);
        if (!a) return null;
        return { id: a.id, code: a.code, code_barre: a.code_barre || a.code, designation_fr: a.designation_fr, designation_ar: a.designation_ar, unite: a.unite, prix_ttc: arrondi(ext.prixPour(a, t, 1) * (1 + num(a.tva_taux) / 100)) };
      }).filter(Boolean);
    },

    // ---------- Export comptable ----------
    /** Écritures comptables de la période (ventes, achats, encaissements et décaissements) au format CSV, comptes paramétrables. */
    export_compta({ du, au } = {}, user) {
      autoriser(user, 'parametres');
      const p = params();
      const lignes = [];
      const ecrire = (date, journal, piece, compte, libelle, debit, credit) => { if (Math.abs(debit) + Math.abs(credit) > 0.004) lignes.push({ date, journal, piece, compte, libelle, debit: arrondi(debit), credit: arrondi(credit) }); };
      const docs = q(`SELECT d.*, t.nom_fr AS tiers FROM documents d JOIN tiers t ON t.id = d.tiers_id
        WHERE d.statut = 'valide' AND d.type IN ('TK','BL','FA','AV','BR','FF','AF') AND (? IS NULL OR d.date >= ?) AND (? IS NULL OR d.date <= ?)
          AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type IN ('FA','FF'))
        ORDER BY d.date, d.id`, du || null, du || null, au || null, au || null);
      for (const d of docs) {
        const lib = `${d.ref} ${d.tiers}`;
        if (d.domaine === 'V') {
          const s = d.type === 'AV' ? -1 : 1; // l'avoir inverse les sens
          const dr = (m) => (s > 0 ? m : 0); const cr = (m) => (s > 0 ? 0 : m);
          ecrire(d.date, 'VT', d.ref, p.compte_vente_ttc, lib, dr(d.net_a_payer), cr(d.net_a_payer));
          ecrire(d.date, 'VT', d.ref, p.compte_vente_ht, lib, cr(d.total_ht), dr(d.total_ht));
          ecrire(d.date, 'VT', d.ref, p.compte_vente_tva, lib, cr(d.total_tva), dr(d.total_tva));
          ecrire(d.date, 'VT', d.ref, p.compte_vente_timbre, lib, cr(d.timbre), dr(d.timbre));
        } else {
          const s = d.type === 'AF' ? -1 : 1;
          const dr = (m) => (s > 0 ? m : 0); const cr = (m) => (s > 0 ? 0 : m);
          ecrire(d.date, 'AC', d.ref, p.compte_achat_ht, lib, dr(d.total_ht), cr(d.total_ht));
          ecrire(d.date, 'AC', d.ref, p.compte_achat_tva, lib, dr(d.total_tva), cr(d.total_tva));
          ecrire(d.date, 'AC', d.ref, p.compte_achat_timbre, lib, dr(d.timbre), cr(d.timbre));
          ecrire(d.date, 'AC', d.ref, p.compte_achat_ttc, lib, cr(d.net_a_payer), dr(d.net_a_payer));
        }
      }
      const regs = q(`SELECT r.*, c.type AS type_compte, t.nom_fr AS tiers, t.type AS type_tiers FROM reglements r JOIN comptes c ON c.id = r.compte_id LEFT JOIN tiers t ON t.id = r.tiers_id
        WHERE r.mode NOT IN ('P','F','A') AND (? IS NULL OR r.date >= ?) AND (? IS NULL OR r.date <= ?) ORDER BY r.date, r.id`, du || null, du || null, au || null, au || null);
      for (const r of regs) {
        const tresor = r.type_compte === 'B' ? p.compte_banque : p.compte_caisse;
        const journal = r.type_compte === 'B' ? 'BQ' : 'CA';
        const lib = `${r.libelle || 'Règlement'} ${r.tiers || ''}`.trim();
        const fournisseur = r.type_tiers === 'F';
        const tiersCompte = fournisseur ? p.compte_achat_ttc : p.compte_vente_ttc;
        // client : encaissement = débit trésorerie / crédit client ; fournisseur : décaissement = débit fournisseur / crédit trésorerie
        const entree = r.sens === 'E';
        ecrire(r.date, journal, String(r.id), tresor, lib, entree ? r.montant : 0, entree ? 0 : r.montant);
        ecrire(r.date, journal, String(r.id), tiersCompte, lib, entree ? 0 : r.montant, entree ? r.montant : 0);
      }
      const total = lignes.reduce((s, l) => ({ debit: arrondi(s.debit + l.debit), credit: arrondi(s.credit + l.credit) }), { debit: 0, credit: 0 });
      const fmt = (n) => String(n.toFixed(2)).replace('.', ',');
      const csv = ['date;journal;piece;compte;libelle;debit;credit', ...lignes.map((l) => [l.date, l.journal, l.piece, l.compte, `"${l.libelle.replace(/"/g, '""')}"`, fmt(l.debit), fmt(l.credit)].join(';'))].join('\r\n');
      return { lignes, total, equilibre: Math.abs(total.debit - total.credit) < 0.01, csv };
    },
  };

  // ---------- Articles : stock des kits ; champs des lignes (lots, séries) ----------
  const articlesListe = api.articles_liste;
  methodes.articles_liste = (args, user) => articlesListe(args, user).map((a) => (a.est_kit ? { ...a, stock: stockKit(a.id) } : a));
  const docsEnregistrer = api.documents_enregistrer;
  methodes.documents_enregistrer = (data, user) => {
    const doc = docsEnregistrer(data, user);
    const avec = (data.lignes || []).some((l) => l.series !== undefined || l.lot_numero !== undefined || l.lot_dlc !== undefined || l.lot_id !== undefined);
    if (!avec) return doc;
    doc.lignes.forEach((l, i) => {
      const src = data.lignes[i] || {};
      const s = src.series === undefined ? null : JSON.stringify(nettoyerSeries(src.series));
      run('UPDATE lignes SET lot_numero = ?, lot_dlc = ?, lot_id = ?, series = ? WHERE id = ?', src.lot_numero || null, src.lot_dlc || null, src.lot_id || null, s, l.id);
    });
    return chargerDoc(doc.id);
  };
  return methodes;
}
