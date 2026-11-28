// Licence signée (Ed25519) : jeton = base64url(charge JSON) + '.' + base64url(signature).
// La clé publique est dans l'application, la clé secrète chez JawlaDev : la licence ne peut pas être fabriquée sur place.
import { createHash, createPublicKey, createPrivateKey, sign, verify, generateKeyPairSync } from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const JOUR = 86400e3;

/** Fabrique un couple de clés (outils, tests). */
export function genererCles() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publique: publicKey.export({ type: 'spki', format: 'pem' }), secrete: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** Émet un jeton (côté service de licences ; ici pour les outils et les tests). */
export function signerLicence(charge, cleSecretePem) {
  const corps = b64(JSON.stringify({ v: 1, ...charge }));
  return `${corps}.${b64(sign(null, Buffer.from(corps), createPrivateKey(cleSecretePem)))}`;
}

/** Vérifie la signature et renvoie la charge, ou lève une erreur. */
export function verifierLicence(jeton, clePubliquePem) {
  const [corps, sig] = String(jeton || '').split('.');
  if (!corps || !sig) throw new Error('Licence illisible');
  if (!verify(null, Buffer.from(corps), createPublicKey(clePubliquePem), Buffer.from(sig, 'base64url'))) throw new Error('Signature de licence invalide');
  return JSON.parse(Buffer.from(corps, 'base64url').toString('utf8'));
}

/** Empreinte stable d'un PC : identifiant machine Windows + nom, hachés (jamais envoyés en clair). */
export const empreinteMachine = (idMachine, nom = '') => createHash('sha256').update(`jana|${idMachine}|${nom}`).digest('hex').slice(0, 32);

const jours = (a, b) => (b - a) / JOUR;

/**
 * État de la licence à l'instant `maintenant` (ms).
 * { etat, places, bloquee, verrouillee, message, jours_restants, expire }
 * États : non_protegee | verrouillee | demo | active | tolerance | verification_requise | expiree | revoquee | horloge | autre_machine | invalide
 *
 * Pas d'évaluation gratuite : sans jeton, l'application est immédiatement verrouillée (etat 'verrouillee', verrouillee: true),
 * un état strictement plus restrictif que les autres « bloquee » (ceux-là restent en lecture seule une fois déjà activés).
 * Seule la démonstration (jeton demo, posée par le service) reste accessible sans activation, pour une durée limitée.
 */
export function etatLicence({ cle, jeton, machine, maintenant, derniereVerif = 0, horlogeMax = 0, revoquee = false, toleranceJ = 7 }) {
  if (!cle) return { etat: 'non_protegee', places: 999, bloquee: false, message: '' };
  if (horlogeMax && maintenant < horlogeMax - JOUR) return { etat: 'horloge', places: 1, bloquee: true, message: 'L\'horloge de ce PC semble avoir été reculée. Connectez-vous à Internet pour vérifier la licence.' };
  if (!jeton) {
    return { etat: 'verrouillee', places: 1, bloquee: true, verrouillee: true, message: 'Aucune licence activée : activez votre compte ou essayez la démonstration (20 minutes).' };
  }
  let c;
  try { c = verifierLicence(jeton, cle); } catch (e) { return { etat: 'invalide', places: 1, bloquee: true, message: e.message }; }
  const base = { places: Number(c.places) || 1, expire: c.expire || null, client: c.client || '', licence_id: c.id };
  if (c.machine && c.machine !== machine) return { ...base, etat: 'autre_machine', bloquee: true, message: 'Cette licence est liée à un autre PC : demandez sa réactivation.' };
  // Démonstration : session limitée dans le temps, décidée par le service (identifiant demo / demo) ; la durée est portée par la licence.
  if (c.demo) return { ...base, etat: 'demo', demo: true, duree_demo_min: Number(c.duree_demo_min) || 20, places: 1, bloquee: false, message: '' };
  if (revoquee) return { ...base, etat: 'revoquee', bloquee: true, message: 'Cette licence a été désactivée. Contactez JawlaDev.' };
  if (c.expire && new Date(`${c.expire}T23:59:59`).getTime() < maintenant) return { ...base, etat: 'expiree', bloquee: true, message: `Licence expirée le ${c.expire} : renouvelez l'abonnement.` };
  const tol = Number(c.tolerance_j) || toleranceJ;
  const age = jours(derniereVerif, maintenant);
  if (age > tol) return { ...base, etat: 'verification_requise', bloquee: true, message: `Aucune vérification en ligne depuis ${Math.floor(age)} jours : connectez ce PC à Internet.` };
  if (age > 1.5) return { ...base, etat: 'tolerance', bloquee: false, jours_restants: Math.max(0, Math.ceil(tol - age)), message: `Vérification en ligne en retard : encore ${Math.max(0, Math.ceil(tol - age))} jour(s) de tolérance.` };
  return { ...base, etat: 'active', bloquee: false, message: '' };
}

/** Signature d'une mise à jour : le service signe « jana-maj | version | sha256 » ; Jana refuse tout installateur dont la signature ne correspond pas. */
export function signerMiseAJour({ version, sha256 }, cleSecretePem) {
  return b64(sign(null, Buffer.from(`jana-maj|${version}|${sha256}`), createPrivateKey(cleSecretePem)));
}
export function verifierSignatureMiseAJour({ version, sha256, signature }, clePubliquePem) {
  try { return verify(null, Buffer.from(`jana-maj|${version}|${sha256}`), createPublicKey(clePubliquePem), Buffer.from(String(signature || ''), 'base64url')); } catch { return false; }
}
