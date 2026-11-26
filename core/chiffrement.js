// Chiffrement des sauvegardes envoyées hors du PC (FTP, Internet) : AES-256-GCM, clé dérivée d'une phrase secrète (scrypt),
// données compressées avant chiffrement. Sans la phrase, une copie est illisible, même pour l'hébergeur.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const MAGIE = Buffer.from('JANAENC1');

/** buffer clair → MAGIE | sel(16) | iv(12) | étiquette(16) | données chiffrées (gzip). */
export function chiffrer(buffer, phrase) {
  if (!phrase || String(phrase).length < 8) throw new Error('Phrase de chiffrement : 8 caractères au moins');
  const sel = randomBytes(16); const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', scryptSync(String(phrase), sel, 32), iv);
  const donnees = Buffer.concat([c.update(gzipSync(buffer)), c.final()]);
  return Buffer.concat([MAGIE, sel, iv, c.getAuthTag(), donnees]);
}

/** Inverse de `chiffrer` ; lève une erreur claire si la phrase est fausse ou si le fichier a été altéré. */
export function dechiffrer(buffer, phrase) {
  if (buffer.length < 52 || !buffer.subarray(0, 8).equals(MAGIE)) throw new Error('Ce fichier n\'est pas une sauvegarde Jana chiffrée');
  const sel = buffer.subarray(8, 24); const iv = buffer.subarray(24, 36); const tag = buffer.subarray(36, 52);
  const d = createDecipheriv('aes-256-gcm', scryptSync(String(phrase || ''), sel, 32), iv);
  d.setAuthTag(tag);
  try { return gunzipSync(Buffer.concat([d.update(buffer.subarray(52)), d.final()])); }
  catch { throw new Error('Phrase de chiffrement incorrecte, ou fichier altéré'); }
}
