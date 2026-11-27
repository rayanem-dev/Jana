// Fabrique une copie « obscurcie » du code (core/, electron/, server/*.js) destinée uniquement à l'installateur Windows :
// renommage des variables, chaînes de caractères encodées, flux de contrôle brouillé. Ralentit la lecture du code
// par une personne ou une IA ; ne protège PAS un secret (voir note dans docs/REGLES-LICENCE.md : rien ne le peut
// vraiment pour une application installée chez le client). Le dépôt garde le code source lisible ; seul
// `build-obf/` (ignoré par Git) est obscurci, et c'est lui que l'installateur embarque (voir package.json → build.files).
// Usage : node scripts/obscurcir.mjs (appelé par « npm run dist », après « npm run build »).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import obfuscator from 'javascript-obfuscator';
import { calculerEmpreintes } from '../core/integrite.js';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SORTIE = path.join(racine, 'build-obf');

// Réglages volontairement modérés : on gêne la lecture sans risquer de casser l'application
// (pas d'auto-défense ni de détection de débogueur, qui peuvent mal se comporter dans Electron ;
// les messages de la console restent lisibles pour le dépannage).
const reglages = (sourceType) => ({
  compact: true,
  sourceType,
  target: 'node',
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.3,
  deadCodeInjection: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.6,
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  numbersToExpressions: false,
  simplify: true,
});

function copierDossier(depuis, vers, { obscurcirJs = false, recursif = true } = {}) {
  fs.mkdirSync(vers, { recursive: true });
  for (const e of fs.readdirSync(depuis, { withFileTypes: true })) {
    const src = path.join(depuis, e.name);
    const dst = path.join(vers, e.name);
    if (e.isDirectory()) {
      if (recursif) copierDossier(src, dst, { obscurcirJs, recursif });
      continue;
    }
    if (obscurcirJs && (e.name.endsWith('.js') || e.name.endsWith('.cjs'))) {
      const code = fs.readFileSync(src, 'utf8');
      const sourceType = e.name.endsWith('.cjs') ? 'script' : 'module';
      try {
        const r = obfuscator.obfuscate(code, reglages(sourceType)).getObfuscatedCode();
        fs.writeFileSync(dst, r);
      } catch (x) {
        throw new Error(`Obscurcissement impossible pour ${src} : ${x.message}`);
      }
    } else {
      fs.copyFileSync(src, dst);
    }
  }
}

fs.rmSync(SORTIE, { recursive: true, force: true });
copierDossier(path.join(racine, 'core'), path.join(SORTIE, 'core'), { obscurcirJs: true });
copierDossier(path.join(racine, 'electron'), path.join(SORTIE, 'electron'), { obscurcirJs: true });
// « server/*.js » seulement (pas de sous-dossier) : même périmètre que package.json → build.files.
copierDossier(path.join(racine, 'server'), path.join(SORTIE, 'server'), { obscurcirJs: true, recursif: false });
copierDossier(path.join(racine, 'dist'), path.join(SORTIE, 'dist'));           // déjà minifié par Vite, laissé tel quel
fs.copyFileSync(path.join(racine, 'package.json'), path.join(SORTIE, 'package.json'));

// Empreintes d'intégrité calculées sur le code EXPÉDIÉ (obscurci), pas sur la source : elles doivent correspondre
// à ce que l'installateur embarque réellement, sinon Jana refuserait de démarrer en se croyant modifié.
const empreintes = calculerEmpreintes(SORTIE);
fs.mkdirSync(path.join(SORTIE, 'electron'), { recursive: true });
fs.writeFileSync(path.join(SORTIE, 'electron', 'integrite.json'), JSON.stringify(empreintes, null, 1));

console.log(`Code obscurci : ${Object.keys(empreintes).length} fichiers dans build-obf/`);
