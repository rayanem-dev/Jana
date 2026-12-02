// Vente hors ligne : instantané du magasin pour un poste dont le serveur est injoignable, et rejeu des ventes au retour.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { transaction } from './db.js';
import { SCEAU_HL } from './caisse.js';

// Données qui ne quittent jamais le serveur : historique, comptes, coûts, fournisseurs.
const A_VIDER = ['cheque_historique', 'reglement_docs', 'reglements', 'lignes', 'documents', 'sessions_caisse', 'ventes_attente', 'bons_achat', 'clotures', 'numeros_serie', 'lots', 'article_fournisseurs', 'postes', 'postes_journal', 'compteurs', 'hors_ligne_recus', 'users'];

export function creerHorsLigne(db, api, o) {
  const { autoriser, params, un, run } = o;
  return {
    /** Instantané allégé de la base (catalogue, prix, clients, promotions, stock) pour la caisse hors ligne : base SQLite en base64. */
    snapshot_hors_ligne(_a, user) {
      autoriser(user, 'caisse');
      const tmp = path.join(os.tmpdir(), `jana-snap-${randomUUID()}.db`);
      try {
        db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
        const s = new DatabaseSync(tmp);
        try {
          s.exec('PRAGMA foreign_keys = OFF');
          // Le stock affiché reste juste : un mouvement initial par article et dépôt.
          s.exec(`CREATE TEMP TABLE stk AS SELECT article_id, depot_id, SUM(qte) AS q FROM stock_mouvements GROUP BY article_id, depot_id;
                  DELETE FROM stock_mouvements;
                  INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note) SELECT date('now'), article_id, depot_id, q, 'initial', 'instantané hors ligne' FROM stk;`);
          for (const t of A_VIDER) s.exec(`DELETE FROM ${t}`);
          s.exec(`DELETE FROM tiers WHERE type = 'F';
                  UPDATE articles SET prix_achat = 0, cmp = 0;
                  DELETE FROM parametres WHERE cle IN ('premier_usage', 'horloge_max', 'installation');
                  INSERT INTO parametres (cle, valeur) VALUES ('stock_negatif', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1';
                  VACUUM;`);
        } finally { s.close(); }
        return { base64: fs.readFileSync(tmp).toString('base64'), date: new Date().toISOString() };
      } finally { fs.rmSync(tmp, { force: true }); }
    },

    /**
     * Rejoue des ventes faites hors ligne : chaque vente garde son prix, sa date et son identifiant unique (jamais deux fois).
     * Le stock peut devenir négatif (la marchandise est déjà partie) ; une vente refusée est renvoyée avec sa raison.
     */
    pos_rejouer_hors_ligne({ tickets = [], poste = '' }, user) {
      autoriser(user, 'caisse', true);
      const avant = params().stock_negatif;
      const regler = (v) => run("INSERT INTO parametres (cle, valeur) VALUES ('stock_negatif', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", v);
      regler('1');
      const resultats = [];
      try {
        for (const t of tickets) {
          const deja = un('SELECT h.document_id, d.ref FROM hors_ligne_recus h LEFT JOIN documents d ON d.id = h.document_id WHERE h.uid = ?', String(t.uid));
          if (deja) { resultats.push({ uid: t.uid, ref_locale: t.ref_locale, ok: true, ref: deja.ref, deja: true }); continue; }
          try {
            const r = transaction(db, () => {
              const v = api.pos_valider_ticket({ lignes: t.lignes, tiers_id: t.tiers_id, remise_pct: t.remise_pct || 0, paiements: t.paiements || [], hors_ligne: { [SCEAU_HL]: true, date: String(t.date || '').slice(0, 10) } }, user);
              run('INSERT INTO hors_ligne_recus (uid, ref_locale, document_id, poste) VALUES (?,?,?,?)', String(t.uid), t.ref_locale || null, v.document.id, String(poste).slice(0, 60));
              return v;
            });
            resultats.push({ uid: t.uid, ref_locale: t.ref_locale, ok: true, ref: r.document.ref, net_a_payer: r.document.net_a_payer });
          } catch (e) { resultats.push({ uid: t.uid, ref_locale: t.ref_locale, ok: false, erreur: e.message, net_a_payer: t.net_a_payer }); }
        }
      } finally { regler(avant ?? '0'); }
      return resultats;
    },
  };
}
