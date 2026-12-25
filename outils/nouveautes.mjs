// Génère service/public/nouveautes.json (page « nouveautés » de la vitrine jawladev.com) depuis docs/CHANGELOG.md.
// Seules les lignes « **Vitrine (fr)** : … », « (en) » et « (ar) » de chaque version sont publiées : une phrase simple, sans détail technique.
// Écrit aussi service/public/version.json ({"version":"…"}, égal à package.json). Lancé automatiquement au déploiement du service.
// Usage : node outils/nouveautes.mjs            écrit le fichier
//         node outils/nouveautes.mjs --verifier  échoue si le fichier publié n'est pas à jour (utilisé par npm test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHANGELOG = path.join(racine, 'docs', 'CHANGELOG.md');
const SORTIE = path.join(racine, 'service', 'public', 'nouveautes.json');
const SORTIE_VERSION = path.join(racine, 'service', 'public', 'version.json');
const MAX_VERSIONS = 20;
const LANGUES = ['fr', 'en', 'ar'];

/** Lit le journal des versions et renvoie { versions: [{ version, date, fr: [...], en: [...], ar: [...] }] }, la plus récente d'abord. */
export function construire(texte) {
  const versions = [];
  for (const bloc of texte.split(/^## /m).slice(1)) {
    const tete = /^(\d+\.\d+\.\d+) — (\d{2})\/(\d{2})\/(\d{4})/.exec(bloc);
    if (!tete) continue;                                              // « Avant le … » et autres titres
    const v = { version: tete[1], date: `${tete[4]}-${tete[3]}-${tete[2]}` };
    for (const l of LANGUES) v[l] = [...bloc.matchAll(new RegExp(`^- \\*\\*Vitrine \\(${l}\\)\\*\\* : (.+)$`, 'gm'))].map((m) => m[1].trim());
    if (LANGUES.every((l) => v[l].length)) versions.push(v);          // une version sans ses trois langues n'est pas publiée
  }
  const num = (v) => v.split('.').map(Number);
  versions.sort((a, b) => { const x = num(a.version); const y = num(b.version); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]); });
  return { versions: versions.slice(0, MAX_VERSIONS) };
}
/** version.json : la version courante (celle de package.json). */
export const versionCourante = (pkgTexte) => ({ version: JSON.parse(pkgTexte).version });
export const serialiser = (o) => `${JSON.stringify(o, null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const attendu = serialiser(construire(fs.readFileSync(CHANGELOG, 'utf8').replace(/\r\n/g, '\n')));
  const attenduV = serialiser(versionCourante(fs.readFileSync(path.join(racine, 'package.json'), 'utf8')));
  if (process.argv.includes('--verifier')) {
    const lu = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '');
    const actuel = lu(SORTIE);
    const actuelV = lu(SORTIE_VERSION);
    if (actuel !== attendu || actuelV !== attenduV) { console.error('service/public/nouveautes.json ou version.json n\'est pas à jour : lancez « node outils/nouveautes.mjs ».'); process.exit(1); }
    console.log('nouveautes.json et version.json à jour');
  } else {
    fs.mkdirSync(path.dirname(SORTIE), { recursive: true }); fs.writeFileSync(SORTIE, attendu); fs.writeFileSync(SORTIE_VERSION, attenduV);
    console.log(`${SORTIE} : ${JSON.parse(attendu).versions.length} version(s)`);
  }
}
