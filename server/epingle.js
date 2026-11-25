// Requête HTTPS vers le serveur du magasin avec empreinte de certificat épinglée.
// La connexion TLS est vérifiée AVANT d'envoyer la moindre donnée (mot de passe compris).
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import net from 'node:net';
import { createHash } from 'node:crypto';

/**
 * options : { url, methode, entetes, corps, empreinte, delai, fichier }
 * - empreinte absente : première prise de contact (l'empreinte vue est renvoyée pour être épinglée) ;
 * - fichier : la réponse est écrite dans ce fichier (téléchargement), `sha256` renvoyé.
 * Résultat : { statut, corps, empreinte, sha256 } ; erreur `code === 'EMPREINTE'` si le certificat diffère.
 */
export function requeteEpinglee({ url, methode = 'POST', entetes = {}, corps, empreinte = null, delai = 20000, fichier = null }) {
  const u = new URL(url);
  return new Promise((ok, ko) => {
    const fin = (f, v) => { clearTimeout(minuteur); f(v); };
    const minuteur = setTimeout(() => { sock?.destroy(); ko(Object.assign(new Error('Délai dépassé'), { code: 'DELAI' })); }, delai);
    let sock = null;
    const envoyer = (opts) => {
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request({ host: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method: methode, headers: { ...entetes, ...(corps !== undefined ? { 'Content-Length': Buffer.byteLength(corps) } : {}) }, agent: false, ...opts }, (res) => {
        const h = createHash('sha256');
        if (fichier) {
          const w = fs.createWriteStream(fichier);
          res.on('data', (c) => h.update(c)); res.pipe(w);
          w.on('finish', () => fin(ok, { statut: res.statusCode, corps: '', empreinte: vue, sha256: h.digest('hex') }));
          w.on('error', (e) => fin(ko, e));
        } else {
          const parts = []; res.on('data', (c) => parts.push(c));
          res.on('end', () => fin(ok, { statut: res.statusCode, corps: Buffer.concat(parts).toString('utf8'), empreinte: vue }));
        }
      });
      req.on('error', (e) => fin(ko, e));
      if (corps !== undefined) req.write(corps);
      req.end();
    };
    let vue = null;
    if (u.protocol !== 'https:') return envoyer({});
    sock = tls.connect({ host: u.hostname, port: Number(u.port) || 443, rejectUnauthorized: false, servername: net.isIP(u.hostname) ? undefined : u.hostname });
    sock.once('error', (e) => fin(ko, e));
    sock.once('secureConnect', () => {
      vue = sock.getPeerCertificate().fingerprint256;
      if (empreinte && vue !== empreinte) { sock.destroy(); return fin(ko, Object.assign(new Error('Le certificat du serveur a changé'), { code: 'EMPREINTE', vue })); }
      envoyer({ createConnection: () => sock, rejectUnauthorized: false });   // déjà vérifié par l'empreinte
    });
  });
}
