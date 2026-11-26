// Assistance : déchiffre une copie Internet (.jbk) avec la clé de la licence (administration → Licences → « Clé »).
// Usage : node outils/dechiffrer-sauvegarde.mjs copie.jbk CLE sortie.db
import fs from 'node:fs';
import { dechiffrer } from '../core/chiffrement.js';

const [entree, cle, sortie] = process.argv.slice(2);
if (!entree || !cle || !sortie) { console.error('Usage : node outils/dechiffrer-sauvegarde.mjs copie.jbk CLE sortie.db'); process.exit(2); }
try { fs.writeFileSync(sortie, dechiffrer(fs.readFileSync(entree), cle)); console.log(`Copie déchiffrée : ${sortie}`); } catch (e) { console.error(`Échec : ${e.message}`); process.exit(1); }
