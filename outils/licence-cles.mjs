// Fabrique le couple de clés de licence. À lancer UNE fois, chez JawlaDev.
//  - la clé PUBLIQUE se colle dans core/cle-publique.js (elle peut être publiée) ;
//  - la clé SECRÈTE reste sur le serveur de licences (jamais dans ce dépôt) : voir docs/CONTRAT-LICENCE.md.
import { genererCles } from '../core/licence.js';
const k = genererCles();
console.log('=== CLÉ PUBLIQUE (à coller dans core/cle-publique.js) ===\n' + k.publique);
console.log('=== CLÉ SECRÈTE (à garder chez JawlaDev, jamais dans le dépôt) ===\n' + k.secrete);
