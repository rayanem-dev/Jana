// Suivi des chèques : reçu → remis en banque → encaissé, ou impayé. Échéance (chèque postdaté), banque, historique.
// Un chèque impayé annule son effet : le règlement perd ses affectations (les factures redeviennent à payer) et une écriture
// inverse (« contre-écriture ») retire l'argent du compte, de sorte que soldes du compte et du client restent justes sans
// toucher aux calculs existants. Les chèques sont les règlements en mode « C » ; leur statut initial est « reçu » (déclencheur SQL).
import { transaction } from './db.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const STATUTS_CHEQUE = ['recu', 'remis', 'encaisse', 'impaye'];
const SUIVANTS = { recu: ['remis', 'encaisse', 'impaye'], remis: ['encaisse', 'impaye'], encaisse: ['impaye'], impaye: [] };
const dateValide = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

export function creerCheques(db, api, o) {
  const { autoriser, q, un, run, erreur, aujourdhui, ext } = o;
  const cheque = (id) => {
    const r = un("SELECT * FROM reglements WHERE id = ? AND mode = 'C' AND cheque_statut IN ('recu','remis','encaisse','impaye')", id);
    if (!r) erreur('Chèque introuvable');
    return r;
  };

  const methodes = {
    /** Chèques (reçus et émis) avec leur statut ; `statut` peut être une liste. `a_traiter` : encore à remettre ou à encaisser. */
    cheques_liste({ statut, sens, du, au, a_traiter, recherche } = {}, user) {
      autoriser(user, 'tresorerie');
      const w = ["r.mode = 'C'", "r.cheque_statut IN ('recu','remis','encaisse','impaye')"]; const p = [];
      const liste = [].concat(statut || []).filter((x) => STATUTS_CHEQUE.includes(x));
      if (liste.length) { w.push(`r.cheque_statut IN (${liste.map(() => '?').join(',')})`); p.push(...liste); }
      if (a_traiter) w.push("r.cheque_statut IN ('recu','remis')");
      if (sens === 'E' || sens === 'S') { w.push('r.sens = ?'); p.push(sens); }
      if (du) { w.push('r.date >= ?'); p.push(du); }
      if (au) { w.push('r.date <= ?'); p.push(au); }
      if (recherche) { w.push("(t.nom_fr LIKE ? OR r.num_piece LIKE ? OR r.cheque_banque LIKE ?)"); p.push(`%${recherche}%`, `%${recherche}%`, `%${recherche}%`); }
      const auj = aujourdhui();
      return q(`SELECT r.id, r.date, r.sens, r.tiers_id, COALESCE(t.nom_fr, '—') AS tiers, t.nom_ar AS tiers_ar, COALESCE(r.num_piece, '') AS num_piece, r.montant, c.nom_fr AS compte,
          r.cheque_statut AS statut, r.cheque_echeance AS echeance, COALESCE(r.cheque_banque, '') AS banque,
          (SELECT MAX(h.date) FROM cheque_historique h WHERE h.reglement_id = r.id AND h.statut = r.cheque_statut) AS date_statut
        FROM reglements r JOIN comptes c ON c.id = r.compte_id LEFT JOIN tiers t ON t.id = r.tiers_id WHERE ${w.join(' AND ')} ORDER BY COALESCE(r.cheque_echeance, r.date), r.id`, ...p)
        .map((x) => ({ ...x, montant: r2(x.montant), a_traiter: x.statut === 'recu' || x.statut === 'remis', echu: (x.statut === 'recu' || x.statut === 'remis') && !!x.echeance && x.echeance <= auj }));
    },

    /** Compteurs et montants par statut, pour la trésorerie et le tableau de bord. */
    cheques_resume(_a, user) {
      autoriser(user, 'tresorerie');
      const auj = aujourdhui();
      const lignes = methodes.cheques_liste({}, user);
      const par = (s, sens) => lignes.filter((l) => l.statut === s && l.sens === sens);
      const somme = (l) => r2(l.reduce((t, x) => t + x.montant, 0));
      const aEncaisser = lignes.filter((l) => l.sens === 'E' && l.a_traiter);
      return {
        a_encaisser: { nb: aEncaisser.length, montant: somme(aEncaisser) },
        echus: { nb: lignes.filter((l) => l.sens === 'E' && l.echu).length, montant: somme(lignes.filter((l) => l.sens === 'E' && l.echu)) },
        a_remettre: { nb: par('recu', 'E').length, montant: somme(par('recu', 'E')) },
        remis: { nb: par('remis', 'E').length, montant: somme(par('remis', 'E')) },
        impayes: { nb: par('impaye', 'E').length, montant: somme(par('impaye', 'E')) },
        emis_en_circulation: { nb: lignes.filter((l) => l.sens === 'S' && l.a_traiter).length, montant: somme(lignes.filter((l) => l.sens === 'S' && l.a_traiter)) },
        aujourdhui: auj,
      };
    },

    /** Fait avancer un chèque : remis en banque, encaissé (crédité / débité), ou impayé (annulation de son effet, voir en tête de fichier). */
    cheque_statut({ id, statut, date, banque, note }, user) {
      autoriser(user, 'tresorerie', true);
      if (!STATUTS_CHEQUE.includes(statut) || statut === 'recu') erreur('Statut inconnu');
      const jour = dateValide(date) ? date : aujourdhui();
      return transaction(db, () => {
        const r = cheque(id);
        if (!SUIVANTS[r.cheque_statut].includes(statut)) erreur(`Un chèque « ${r.cheque_statut} » ne peut pas passer à « ${statut} »`);
        if (statut === 'remis' && !(banque || r.cheque_banque)) erreur('Indiquez la banque de remise');
        if (statut === 'impaye') {
          run('DELETE FROM reglement_docs WHERE reglement_id = ?', id);               // les factures réglées par ce chèque redeviennent à payer
          run(`INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, num_piece, libelle, user_id, cheque_statut, cheque_origine_id)
               VALUES (?,?,?,?,'C',?,?,?,?,'contre',?)`, jour, r.tiers_id, r.compte_id, r.sens === 'E' ? 'S' : 'E', r.montant, r.num_piece, `Chèque impayé${r.num_piece ? ` n° ${r.num_piece}` : ''}`, user.id, id);
        }
        run('UPDATE reglements SET cheque_statut = ?, cheque_banque = COALESCE(?, cheque_banque) WHERE id = ?', statut, banque ? String(banque).slice(0, 80) : null, id);
        run('INSERT INTO cheque_historique (reglement_id, statut, date, note, user_id) VALUES (?,?,?,?,?)', id, statut, jour, note ? String(note).slice(0, 200) : null, user.id);
        return methodes.cheques_liste({}, user).find((x) => x.id === id);
      });
    },

    /** Échéance et banque d'un chèque non encore encaissé. */
    cheque_modifier({ id, echeance, banque }, user) {
      autoriser(user, 'tresorerie', true);
      const r = cheque(id);
      if (!['recu', 'remis'].includes(r.cheque_statut)) erreur('Ce chèque est déjà encaissé ou impayé');
      if (echeance && !dateValide(echeance)) erreur('Date d\'échéance invalide');
      run('UPDATE reglements SET cheque_echeance = ?, cheque_banque = ? WHERE id = ?', echeance || null, banque ? String(banque).slice(0, 80) : null, id);
      return methodes.cheques_liste({}, user).find((x) => x.id === id);
    },

    cheque_historique({ id }, user) {
      autoriser(user, 'tresorerie');
      cheque(id);
      return q('SELECT h.statut, h.date, h.note, u.login AS utilisateur FROM cheque_historique h LEFT JOIN users u ON u.id = h.user_id WHERE h.reglement_id = ? ORDER BY h.id', id);
    },
  };

  // Un chèque déjà remis, encaissé ou impayé ne se supprime plus : son statut garde la trace (la contre-écriture non plus).
  const supprimer = api.reglements_supprimer;
  methodes.reglements_supprimer = (a, user) => {
    const r = un('SELECT mode, cheque_statut FROM reglements WHERE id = ?', a?.id);
    if (r?.mode === 'C' && r.cheque_statut && r.cheque_statut !== 'recu') erreur('Ce chèque a déjà un suivi (remis, encaissé, impayé) : changez son statut au lieu de le supprimer');
    return supprimer(a, user);
  };
  // L'échéance et la banque saisies avec le règlement sont conservées.
  const enregistrer = api.reglements_enregistrer;
  methodes.reglements_enregistrer = (data, user) => {
    if (data?.cheque_echeance && !dateValide(data.cheque_echeance)) erreur('Date d\'échéance invalide');
    const reg = enregistrer(data, user);
    if (reg.mode === 'C' && reg.cheque_statut === 'recu' && !data.id && (data.cheque_echeance || data.cheque_banque)) {
      run('UPDATE reglements SET cheque_echeance = ?, cheque_banque = ? WHERE id = ?', data.cheque_echeance || null, data.cheque_banque ? String(data.cheque_banque).slice(0, 80) : null, reg.id);
      return un('SELECT * FROM reglements WHERE id = ?', reg.id);
    }
    return reg;
  };
  void ext;
  return methodes;
}
