// Fixe le mode de l'application dans electron/mode.json : « normal » ou « essai » (version d'essai téléchargeable).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const mode = process.argv[2] === 'essai' ? 'essai' : 'normal';
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'electron', 'mode.json'), JSON.stringify({ mode }) + '\n');
console.log(`Mode : ${mode}`);
