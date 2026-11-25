// Sauvegardes de la base : copie cohérente (VACUUM INTO) une fois par jour, 30 copies conservées par défaut.
import fs from 'node:fs';
import path from 'node:path';

const MOTIF = /^jana-(\d{4}-\d{2}-\d{2})(?:-(\d{6}))?\.db$/;
const pad = (n) => String(n).padStart(2, '0');
const jour = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Liste les sauvegardes d'un dossier, de la plus récente à la plus ancienne. */
export function listerSauvegardes(dossier) {
  if (!fs.existsSync(dossier)) return [];
  return fs.readdirSync(dossier).filter((f) => MOTIF.test(f)).map((f) => {
    const st = fs.statSync(path.join(dossier, f));
    return { fichier: f, date: MOTIF.exec(f)[1], taille: st.size, modifie: st.mtime.toISOString() };
  }).sort((a, b) => b.fichier.localeCompare(a.fichier));
}

/**
 * Sauvegarde la base ouverte dans `dossier`. Automatique : un fichier par jour (écrasé s'il existe) ;
 * manuelle (`manuelle: true`) : un fichier de plus, horodaté. Retourne le chemin créé.
 */
export function sauvegarder(db, dossier, { garder = 30, maintenant = new Date(), manuelle = false } = {}) {
  fs.mkdirSync(dossier, { recursive: true });
  const h = `${pad(maintenant.getHours())}${pad(maintenant.getMinutes())}${pad(maintenant.getSeconds())}`;
  const nom = manuelle ? `jana-${jour(maintenant)}-${h}.db` : `jana-${jour(maintenant)}.db`;
  const cible = path.join(dossier, nom);
  const tmp = `${cible}.tmp`;
  fs.rmSync(tmp, { force: true });
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  fs.rmSync(cible, { force: true });
  fs.renameSync(tmp, cible);
  for (const s of listerSauvegardes(dossier).slice(Math.max(1, garder))) fs.rmSync(path.join(dossier, s.fichier), { force: true });
  return cible;
}

/** Vrai si aucune sauvegarde n'existe encore pour le jour donné. */
export const sauvegardeDuJourManquante = (dossier, maintenant = new Date()) => !listerSauvegardes(dossier).some((s) => s.date === jour(maintenant));
