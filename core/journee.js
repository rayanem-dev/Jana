// Journée de caisse : charges (dépenses), pertes de marchandise, coffre, et état Z complet (ventes, encaissements, achats,
// charges, pertes, coffre, ouverture, fermeture prévue, écart).
import { transaction } from './db.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const TYPES_CHARGE = ['loyer', 'electricite', 'salaire', 'transport', 'achat_divers', 'autre'];
export const TYPES_PERTE = ['casse', 'perime', 'vol', 'autre'];

export function creerJournee(db, api, o) {
  const { autoriser, q, un, run, num, erreur, aujourdhui } = o;
  const sessionDe = (user) => un('SELECT * FROM sessions_caisse WHERE user_id = ? AND clos_le IS NULL', user.id);
  const somme = (sql, ...p) => r2(un(sql, ...p).m);

  return {
    // ---------- Charges ----------
    /** Dépense payée avec l'argent du tiroir (session ouverte) ou par un compte au choix. */
    charge_ajouter({ designation, montant, type = 'autre', compte_id = null, note = null, date = null }, user) {
      autoriser(user, 'caisse', true);
      if (!String(designation || '').trim()) erreur('Désignation obligatoire');
      if (!(num(montant) > 0)) erreur('Montant invalide');
      if (!TYPES_CHARGE.includes(type)) erreur('Type de charge inconnu');
      const s = sessionDe(user);
      const compte = compte_id || s?.compte_id || un("SELECT id FROM comptes WHERE type = 'C' AND bloque = 0 ORDER BY id LIMIT 1")?.id;
      if (!compte) erreur('Aucun compte de paiement');
      const id = Number(run('INSERT INTO charges (date, designation, montant, type, compte_id, session_id, user_id, note) VALUES (?,?,?,?,?,?,?,?)',
        date || aujourdhui(), String(designation).trim(), r2(montant), type, compte, compte === s?.compte_id ? s.id : null, user.id, note).lastInsertRowid);
      return un('SELECT * FROM charges WHERE id = ?', id);
    },
    charges_liste({ du, au, type } = {}, user) {
      autoriser(user, 'ventes');
      const w = []; const p = [];
      if (du) { w.push('c.date >= ?'); p.push(du); } if (au) { w.push('c.date <= ?'); p.push(au); } if (type) { w.push('c.type = ?'); p.push(type); }
      return q(`SELECT c.*, u.login AS auteur, co.nom_fr AS compte FROM charges c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN comptes co ON co.id = c.compte_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.date DESC, c.id DESC LIMIT 1000`, ...p);
    },
    /** Suppression d'une charge : administrateur, motif obligatoire, tracée. */
    charge_supprimer({ id, motif }, user) {
      autoriser(user, 'parametres', true);
      if (String(motif || '').trim().length < 5) erreur('Motif obligatoire (5 caractères au moins)');
      const c = un('SELECT * FROM charges WHERE id = ?', id);
      if (!c) erreur('Charge introuvable');
      run('DELETE FROM charges WHERE id = ?', id);
      api._journal(user, 'charge_supprimee', { entite: 'charge', entite_id: id, detail: { designation: c.designation, montant: c.montant, motif } });
      return true;
    },

    // ---------- Pertes ----------
    /** Déclare une perte (casse, péremption, vol) : le stock baisse, la valeur au coût est comptée. */
    perte_declarer({ article_id, qte, type = 'casse', note = null, depot_id = 1, date = null }, user) {
      autoriser(user, 'stock', true);
      if (!TYPES_PERTE.includes(type)) erreur('Type de perte inconnu');
      if (!(num(qte) > 0)) erreur('Quantité invalide');
      const a = un('SELECT id, designation_fr, cmp, prix_achat, dernier_prix_achat FROM articles WHERE id = ?', article_id);
      if (!a) erreur('Article introuvable');
      const cout = a.cmp > 0 ? a.cmp : a.dernier_prix_achat > 0 ? a.dernier_prix_achat : a.prix_achat;
      return transaction(db, () => {
        const d = date || aujourdhui();
        const s = sessionDe(user);
        const id = Number(run('INSERT INTO pertes (date, article_id, qte, cout, type, note, user_id, session_id) VALUES (?,?,?,?,?,?,?,?)', d, a.id, num(qte), cout, type, note, user.id, s?.id ?? null).lastInsertRowid);
        run("INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note, cout) VALUES (?,?,?,?, 'perte', ?, ?)", d, a.id, depot_id, -num(qte), `Perte (${type})${note ? ` : ${note}` : ''}`, cout);
        return { id, article: a.designation_fr, valeur: r2(num(qte) * cout) };
      });
    },
    pertes_liste({ du, au, type } = {}, user) {
      autoriser(user, 'stock');
      const w = []; const p = [];
      if (du) { w.push('p.date >= ?'); p.push(du); } if (au) { w.push('p.date <= ?'); p.push(au); } if (type) { w.push('p.type = ?'); p.push(type); }
      return q(`SELECT p.*, a.code, a.designation_fr, a.designation_ar, ROUND(p.qte * p.cout, 2) AS valeur, u.login AS auteur FROM pertes p JOIN articles a ON a.id = p.article_id LEFT JOIN users u ON u.id = p.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.date DESC, p.id DESC LIMIT 1000`, ...p);
    },

    // ---------- Coffre ----------
    /** Entrée ou sortie du coffre. `contrepartie: 'caisse'` : l'argent vient du tiroir (ou y retourne), ce qui ajuste les espèces attendues. */
    coffre_mouvement({ sens, montant, contrepartie = 'autre', note = null, date = null }, user) {
      autoriser(user, 'caisse', true);
      if (!['E', 'S'].includes(sens)) erreur('Sens invalide');
      if (!(num(montant) > 0)) erreur('Montant invalide');
      if (!['caisse', 'autre'].includes(contrepartie)) erreur('Contrepartie inconnue');
      const s = sessionDe(user);
      if (contrepartie === 'caisse' && !s) erreur('Ouvrez la caisse pour un mouvement avec le tiroir');
      if (sens === 'S' && r2(api.coffre_solde({}, user).solde) < r2(montant) - 0.005) erreur('Solde du coffre insuffisant');
      const id = Number(run('INSERT INTO coffre (date, sens, montant, contrepartie, note, user_id, session_id) VALUES (?,?,?,?,?,?,?)', date || aujourdhui(), sens, r2(montant), contrepartie, note, user.id, contrepartie === 'caisse' ? s.id : (s?.id ?? null)).lastInsertRowid);
      api._journal(user, 'coffre', { entite: 'coffre', entite_id: id, detail: { sens, montant: r2(montant), contrepartie, note } });
      return un('SELECT * FROM coffre WHERE id = ?', id);
    },
    coffre_solde(_a, user) {
      autoriser(user, 'caisse');
      const e = somme("SELECT COALESCE(SUM(montant),0) AS m FROM coffre WHERE sens = 'E'"); const s = somme("SELECT COALESCE(SUM(montant),0) AS m FROM coffre WHERE sens = 'S'");
      return { entrees: e, sorties: s, solde: r2(e - s) };
    },
    coffre_liste({ du, au } = {}, user) {
      autoriser(user, 'ventes');
      const w = []; const p = [];
      if (du) { w.push('c.date >= ?'); p.push(du); } if (au) { w.push('c.date <= ?'); p.push(au); }
      return q(`SELECT c.*, u.login AS auteur FROM coffre c LEFT JOIN users u ON u.id = c.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.date DESC, c.id DESC LIMIT 1000`, ...p);
    },

    // ---------- État Z ----------
    /** État Z d'une journée (toutes les sessions de la date) ou d'une session. */
    etat_z({ date = null, session_id = null } = {}, user) {
      autoriser(user, 'caisse');
      const sess = session_id ? q('SELECT * FROM sessions_caisse WHERE id = ?', session_id) : q("SELECT * FROM sessions_caisse WHERE date(ouvert_le) = ? ORDER BY id", date || aujourdhui());
      if (session_id && !sess.length) erreur('Session introuvable');
      if (user.role === 'caissier' && sess.some((x) => x.user_id !== user.id)) erreur('Accès refusé');
      const jour = session_id ? sess[0].ouvert_le.slice(0, 10) : (date || aujourdhui());
      const ids = sess.map((x) => x.id); const in_ = ids.length ? ids.join(',') : '0';
      const bilans = sess.map((x) => api.pos_bilan({ id: x.id }, user.role === 'caissier' ? user : { ...user, role: 'admin' }));
      const comptoir = un("SELECT id FROM tiers WHERE code = 'COMPTOIR'")?.id;
      const tk = (cond = '') => somme(`SELECT COALESCE(SUM(net_a_payer),0) AS m FROM documents WHERE session_id IN (${in_}) AND type = 'TK' AND statut = 'valide' ${cond}`);
      const ventesAnonymes = tk(`AND tiers_id = ${Number(comptoir) || 0}`); const ventesClients = r2(tk() - ventesAnonymes);
      const avoirs = somme(`SELECT COALESCE(SUM(net_a_payer),0) AS m FROM documents WHERE session_id IN (${in_}) AND type = 'AV' AND statut = 'valide'`);
      const remises = somme(`SELECT COALESCE(SUM(total_remise),0) AS m FROM documents WHERE session_id IN (${in_}) AND type = 'TK' AND statut = 'valide'`);
      const parMode = Object.fromEntries(q(`SELECT mode, sens, SUM(montant) AS m FROM reglements WHERE session_id IN (${in_}) GROUP BY mode, sens`).reduce((acc, x) => { acc.set(x.mode, r2((acc.get(x.mode) || 0) + (x.sens === 'E' ? x.m : -x.m))); return acc; }, new Map()));
      const tva = q(`SELECT l.tva_taux AS taux, ROUND(SUM(CASE d.type WHEN 'AV' THEN -1 ELSE 1 END * l.qte * l.prix_ht * (1 - l.remise_pct/100) * (1 - d.remise_pct/100)), 2) AS base
                     FROM lignes l JOIN documents d ON d.id = l.document_id WHERE d.session_id IN (${in_}) AND d.type IN ('TK','AV') AND d.statut = 'valide' GROUP BY l.tva_taux ORDER BY l.tva_taux`)
        .map((x) => ({ taux: x.taux, base_ht: x.base, tva: r2(x.base * x.taux / 100) }));
      const achats = somme("SELECT COALESCE(SUM(d.net_a_payer),0) AS m FROM documents d WHERE d.domaine = 'A' AND d.statut = 'valide' AND d.date = ? AND d.type IN ('BR','FF') AND NOT (d.type = 'BR' AND EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.type = 'FF' AND f.statut = 'valide'))", jour);
      const reglFourn = somme("SELECT COALESCE(SUM(montant),0) AS m FROM reglements WHERE sens = 'S' AND date = ? AND mode NOT IN ('P','F','A')", jour);
      const encaisseClients = somme("SELECT COALESCE(SUM(montant),0) AS m FROM reglements WHERE sens = 'E' AND date = ? AND session_id IS NULL AND mode NOT IN ('P','F','A')", jour);
      const charges = somme('SELECT COALESCE(SUM(montant),0) AS m FROM charges WHERE date = ?', jour);
      const pertes = somme('SELECT COALESCE(SUM(qte * cout),0) AS m FROM pertes WHERE date = ?', jour);
      const cof = Object.fromEntries(q('SELECT sens, COALESCE(SUM(montant),0) AS m FROM coffre WHERE date = ? GROUP BY sens', jour).map((x) => [x.sens, r2(x.m)]));
      const ouverture = r2(bilans.reduce((s, b) => s + b.fond, 0));
      const prevue = r2(bilans.reduce((s, b) => s + b.especes_attendues, 0));
      const comptee = bilans.every((b) => b.especes_comptees != null) && bilans.length ? r2(bilans.reduce((s, b) => s + b.especes_comptees, 0)) : null;
      // Vendu à crédit : tickets non réglés (reste dû par les clients).
      const credit = somme(`SELECT COALESCE(SUM(d.net_a_payer - COALESCE((SELECT SUM(montant) FROM reglement_docs rd WHERE rd.document_id = d.id),0)),0) AS m FROM documents d WHERE d.session_id IN (${in_}) AND d.type = 'TK' AND d.statut = 'valide'`);
      return {
        date: jour, session_id: session_id || null, sessions: bilans.map((b) => ({ id: b.id, caissier: b.caissier, ouvert_le: b.ouvert_le, clos_le: b.clos_le, fond: b.fond, tickets: b.tickets, ca_ttc: b.ca_ttc })),
        tickets: bilans.reduce((s, b) => s + b.tickets, 0), annulations: bilans.reduce((s, b) => s + b.annulations, 0),
        ventes_clients: ventesClients, ventes_anonymes: ventesAnonymes, ventes_total: r2(tk()), avoirs, ca_net: r2(tk() - avoirs), remises,
        par_mode: parMode, bons_vendus: parMode.F || 0, credit_clients: credit, tva,
        achats, reglements_fournisseurs: reglFourn, encaissements_clients: encaisseClients, charges, pertes,
        coffre_entrees: cof.E || 0, coffre_sorties: cof.S || 0, coffre_solde: r2(un("SELECT COALESCE(SUM(CASE sens WHEN 'E' THEN montant ELSE -montant END),0) AS m FROM coffre").m),
        ouverture, fermeture_prevue: prevue, fermeture_comptee: comptee, ecart: comptee == null ? null : r2(comptee - prevue),
      };
    },
  };
}
