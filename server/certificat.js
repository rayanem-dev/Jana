// Certificat auto-signé (ECDSA P-256) fabriqué sans dépendance : le serveur du magasin chiffre ses échanges,
// les postes épinglent l'empreinte du certificat (aucun avertissement, pas d'autorité externe).
import { generateKeyPairSync, sign, createHash, X509Certificate, randomBytes } from 'node:crypto';
import net from 'node:net';

const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const der = (tag, ...parts) => { const c = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(c.length), c]); };
const seq = (...p) => der(0x30, ...p);
const oid = (s) => {
  const a = s.split('.').map(Number); const o = [a[0] * 40 + a[1]];
  for (const n of a.slice(2)) { const b = [n & 127]; let x = n >> 7; while (x) { b.unshift((x & 127) | 128); x >>= 7; } o.push(...b); }
  return der(0x06, Buffer.from(o));
};
const entier = (buf) => der(0x02, buf[0] & 128 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const utf8 = (s) => der(0x0c, Buffer.from(s, 'utf8'));
const temps = (d) => der(0x17, Buffer.from(`${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}Z`));
const pem = (type, buf) => `-----BEGIN ${type}-----\n${buf.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${type}-----\n`;
const ECDSA_SHA256 = '1.2.840.10045.4.3.2';

/** Génère { cle, cert, empreinte } ; `ips` et `noms` alimentent les noms alternatifs (facultatif : l'empreinte fait foi). */
export function genererCertificat({ nom = 'Jana', ips = [], noms = ['jana.local'], jours = 3650 } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const cn = seq(der(0x31, seq(oid('2.5.4.3'), utf8(nom))));
  const debut = new Date(Date.now() - 86400e3); const fin = new Date(Date.now() + jours * 86400e3);
  const san = seq(...noms.map((n) => der(0x82, Buffer.from(n))), ...ips.filter((i) => net.isIPv4(i)).map((i) => der(0x87, Buffer.from(i.split('.').map(Number)))));
  const ext = (id, v, critique = false) => seq(oid(id), ...(critique ? [der(0x01, Buffer.from([255]))] : []), der(0x04, v));
  const extensions = der(0xa3, seq(
    ext('2.5.29.19', seq(), true),                                   // basicConstraints : pas une autorité
    ext('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))),                 // serverAuth
    ext('2.5.29.17', san),                                           // noms alternatifs
  ));
  const tbs = seq(der(0xa0, entier(Buffer.from([2]))), entier(randomBytes(16).map((b, i) => (i === 0 ? b & 0x7f : b))), seq(oid(ECDSA_SHA256)), cn, seq(temps(debut), temps(fin)), cn, spki, extensions);
  const signature = sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' });
  const cert = seq(tbs, seq(oid(ECDSA_SHA256)), der(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const certPem = pem('CERTIFICATE', cert);
  return { cle: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: certPem, empreinte: empreinteDe(certPem) };
}

/** Empreinte SHA-256 « AA:BB:… » d'un certificat PEM. */
export const empreinteDe = (certPem) => new X509Certificate(certPem).fingerprint256;
export const empreinteCourte = (e) => String(e || '').split(':').slice(0, 8).join(':');
export const _tests = { createHash };
