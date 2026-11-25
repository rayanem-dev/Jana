// Écrit electron/integrite.json (empreintes des fichiers) : à lancer après `npm run build`, avant electron-builder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculerEmpreintes } from '../core/integrite.js';
const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const e = calculerEmpreintes(racine);
fs.writeFileSync(path.join(racine, 'electron', 'integrite.json'), JSON.stringify(e, null, 1));
console.log(`Intégrité : ${Object.keys(e).length} fichiers`);
