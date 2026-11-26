// Planification d'une sauvegarde quotidienne à heure fixe (ex. 00:01), avec rattrapage si le PC était éteint.
const analyser = (heure) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(heure || '')); if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Heure invalide (HH:MM)'); return [+m[1], +m[2]]; };

/** Vrai si l'heure prévue du jour est passée et qu'aucune sauvegarde réussie n'a eu lieu depuis. */
export function sauvegardeDue({ heure = '00:01', maintenant = new Date(), derniere = null }) {
  const [h, m] = analyser(heure);
  const prevue = new Date(maintenant); prevue.setHours(h, m, 0, 0);
  if (maintenant < prevue) return false;
  return !derniere || new Date(derniere) < prevue;
}

/** Prochaine échéance (Date), pour l'affichage. */
export function prochaineSauvegarde({ heure = '00:01', maintenant = new Date(), derniere = null }) {
  const [h, m] = analyser(heure);
  const prevue = new Date(maintenant); prevue.setHours(h, m, 0, 0);
  if (maintenant < prevue || sauvegardeDue({ heure, maintenant, derniere })) return maintenant < prevue ? prevue : maintenant;
  prevue.setDate(prevue.getDate() + 1);
  return prevue;
}
export const heureValide = (heure) => { try { analyser(heure); return true; } catch { return false; } };
