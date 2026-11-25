// Émet un jeton de licence de TEST à partir d'une clé secrète (fichier PEM).
// Usage : node outils/licence-emettre.mjs cle-secrete.pem "Supérette Nour" 5 2027-12-31 <empreinte-machine>
import fs from 'node:fs';
import { signerLicence } from '../core/licence.js';
const [fichier, client, places, expire, machine] = process.argv.slice(2);
if (!fichier || !client) { console.error('Usage : node outils/licence-emettre.mjs cle-secrete.pem "Client" places AAAA-MM-JJ [empreinte-machine]'); process.exit(1); }
console.log(signerLicence({ id: `L-${Date.now()}`, client, places: Number(places) || 3, expire, machine: machine || undefined, emis: new Date().toISOString() }, fs.readFileSync(fichier, 'utf8')));
