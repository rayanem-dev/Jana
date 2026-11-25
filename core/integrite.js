// Intégrité des fichiers de l'application : empreintes SHA-256 calculées à la fabrication de l'installateur,
// revérifiées à chaque démarrage. Dissuade la modification du code (contournement de licence, etc.).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const DOSSIERS = ['core', 'server', 'electron', 'dist'];
const EXCLUS = new Set(['integrite.json']);

function lister(racine, rel = '') {
  const abs = path.join(racine, rel);
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    const r = path.posix.join(rel.replace(/\\/g, '/'), e.name);
    return e.isDirectory() ? lister(racine, r) : EXCLUS.has(e.name) ? [] : [r];
  });
}
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** { fichier: empreinte } pour tous les fichiers de l'application. */
export function calculerEmpreintes(racine) {
  const o = {};
  for (const d of DOSSIERS) if (fs.existsSync(path.join(racine, d))) for (const f of lister(racine, d)) o[f] = sha(path.join(racine, f));
  return o;
}
/** Compare aux empreintes attendues ; renvoie la liste des fichiers modifiés, ajoutés ou manquants. */
export function verifierIntegrite(racine, attendues) {
  const reel = calculerEmpreintes(racine);
  const ecarts = [];
  for (const [f, h] of Object.entries(attendues)) if (reel[f] !== h) ecarts.push(reel[f] ? `modifié : ${f}` : `manquant : ${f}`);
  for (const f of Object.keys(reel)) if (!(f in attendues)) ecarts.push(`ajouté : ${f}`);
  return ecarts;
}
