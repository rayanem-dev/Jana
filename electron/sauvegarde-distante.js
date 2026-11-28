import { Readable } from 'node:stream';
// Envoi des sauvegardes chiffrées vers un serveur FTP / FTPS, ou vers l'espace du client sur le serveur Jana (Internet).
import fs from 'node:fs';
import { Client } from 'basic-ftp';

export const URL_SERVICE = 'https://jana.jawladev.com/api';
const EXT = '.jbk';
const nomValide = (n) => /^jana-[\w.-]+\.jbk$/.test(n);

// ------------------------------------------------------------- FTP / FTPS
async function ftp(cfg, f) {
  const c = new Client(30000);
  try {
    await c.access({ host: cfg.hote, port: Number(cfg.port) || 21, user: cfg.utilisateur || 'anonymous', password: cfg.mdp || '', secure: cfg.protocole === 'ftps', secureOptions: { rejectUnauthorized: !cfg.certificat_auto_signe } });
    if (cfg.dossier) { await c.ensureDir(cfg.dossier); }
    return await f(c);
  } finally { c.close(); }
}
export const envoyerFtp = async (cfg, fichier, nom) => {
  if (!nomValide(nom)) throw new Error('Nom de fichier invalide');
  return ftp(cfg, async (c) => { await c.uploadFrom(fichier, `${nom}.part`); await c.rename(`${nom}.part`, nom); });
};
export const listerFtp = (cfg) => ftp(cfg, async (c) => (await c.list()).filter((x) => x.isFile && nomValide(x.name)).map((x) => ({ nom: x.name, taille: x.size, date: x.modifiedAt?.toISOString?.() ?? null })).sort((a, b) => b.nom.localeCompare(a.nom)));
export const telechargerFtp = async (cfg, nom, destination) => { if (!nomValide(nom)) throw new Error('Nom de fichier invalide'); return ftp(cfg, (c) => c.downloadTo(destination, nom)); };
/** Garde les `garder` copies les plus récentes, supprime les autres. */
export const purgerFtp = (cfg, garder) => ftp(cfg, async (c) => {
  const l = (await c.list()).filter((x) => x.isFile && nomValide(x.name)).map((x) => x.name).sort().reverse();
  for (const n of l.slice(Math.max(1, garder))) await c.remove(n);
  return l.length - Math.min(l.length, Math.max(1, garder));
});
/** Vérifie la connexion, le dossier et le droit d'écriture (fichier d'essai créé puis supprimé). */
export const testerFtp = (cfg) => ftp(cfg, async (c) => { const t = `essai-jana-${Date.now()}.txt`; await c.uploadFrom(Readable.from([Buffer.from('ok')]), t); await c.remove(t); return true; });

// ------------------------------------------------------------- Internet (espace client sur le serveur Jana)
// Le client est reconnu par sa licence signée : le serveur dit quel espace et combien de copies il peut garder.
async function web(cfg, chemin, opts = {}) {
  const r = await fetch(`${cfg.url || URL_SERVICE}/sauvegarde/${chemin}`, { ...opts, headers: { Authorization: `Bearer ${cfg.jeton}`, 'X-Machine': cfg.machine || '', ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.delai || 60000) });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.erreur || `Service Jana : erreur ${r.status}`); }
  return r;
}
/** { quota_mo, utilise_mo, copies_max, taille_max_mo } — ce que le pack du client permet de sauvegarder. */
export const etatInternet = async (cfg) => (await web(cfg, 'etat')).json();
export const listerInternet = async (cfg) => (await web(cfg, 'liste')).json();
/** Clé de chiffrement de la licence, fournie par le service : le client n'a aucune phrase à saisir ni à retenir. */
export async function cleInternet(cfg) {
  const d = await (await web(cfg, 'cle')).json();
  if (!d.cle) throw new Error('Clé de sauvegarde indisponible');
  return d.cle;
}
export async function envoyerInternet(cfg, fichier, nom) {
  if (!nomValide(nom)) throw new Error('Nom de fichier invalide');
  const etat = await etatInternet(cfg);
  const taille = fs.statSync(fichier).size;
  if (etat.taille_max_mo && taille > etat.taille_max_mo * 1048576) throw new Error(`Cette sauvegarde (${(taille / 1048576).toFixed(1)} Mo) dépasse l'espace de votre offre (${etat.taille_max_mo} Mo par copie)`);
  // Envoi en formulaire (multipart), pas en corps brut : au-delà d'environ 1 Mo, un corps brut est bloqué par le
  // pare-feu de l'hébergeur (indépendamment du quota de l'offre, vérifié ci-dessus). Content-Type laissé à fetch,
  // qui pose lui-même la frontière multipart.
  const forme = new FormData();
  forme.append('fichier', new Blob([fs.readFileSync(fichier)]), nom);
  await web(cfg, `depot?nom=${encodeURIComponent(nom)}`, { method: 'POST', body: forme, delai: 15 * 60e3 });
  return etat;
}
export async function telechargerInternet(cfg, nom, destination) { fs.writeFileSync(destination, Buffer.from(await (await web(cfg, `telecharger?nom=${encodeURIComponent(nom)}`, { delai: 15 * 60e3 })).arrayBuffer())); }
export async function purgerInternet(cfg, garder) {
  const etat = await etatInternet(cfg).catch(() => ({}));
  const max = Math.min(garder, etat.copies_max || garder);
  const l = (await listerInternet(cfg)).map((x) => x.nom).sort().reverse();
  for (const n of l.slice(Math.max(1, max))) await web(cfg, `supprimer?nom=${encodeURIComponent(n)}`, { method: 'DELETE' });
  return Math.max(0, l.length - Math.max(1, max));
}
export { EXT, nomValide };
