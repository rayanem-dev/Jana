// Mises à jour : le PC principal interroge le service Jana, télécharge UNE fois l'installateur (SHA-256 + signature vérifiés),
// puis le met à disposition des postes du magasin, qui le récupèrent sur le réseau local (pas besoin d'Internet sur les postes).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { plusRecente } from '../core/version.js';
import { verifierSignatureMiseAJour } from '../core/licence.js';

export const URL_SERVICE = 'https://jana.jawladev.com/api';

/** Prochaine occurrence de HH:MM (ISO) : « cette nuit à 00:00 ». */
export function heureProchaine(heure = '00:00', maintenant = Date.now()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(heure)); if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Heure invalide (HH:MM)');
  const d = new Date(maintenant); d.setHours(+m[1], +m[2], 0, 0);
  if (d.getTime() <= maintenant) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export function creerMaj({ dossier, version, cle = null, fetchImpl = fetch, maintenant = () => Date.now(), url = URL_SERVICE, jeton = () => '', machine = '', canal = () => 'stable' }) {
  fs.mkdirSync(dossier, { recursive: true });
  const fEtat = path.join(dossier, 'maj.json');
  const lire = () => { try { return JSON.parse(fs.readFileSync(fEtat, 'utf8')); } catch { return {}; } };
  const ecrire = (e) => fs.writeFileSync(fEtat, JSON.stringify(e, null, 1));
  const entetes = () => ({ ...(jeton() ? { Authorization: `Bearer ${jeton()}` } : {}), 'X-Machine': machine });

  const api = {
    etat() {
      const e = lire();
      const fichier = e.fichier && fs.existsSync(path.join(dossier, e.fichier)) ? e.fichier : null;
      return { version_actuelle: version, version: e.version || null, notes: e.notes || '', disponible: !!e.version && plusRecente(e.version, version), prete: !!fichier && !!e.telechargee, planifiee: e.planifiee || null, verifie_le: e.verifie_le || null, erreur: e.erreur || '', taille: e.taille || 0 };
    },
    /** Interroge le service : une version plus récente est-elle disponible pour ce client (et son canal) ? */
    async verifier() {
      const e = lire();
      try {
        const r = await fetchImpl(`${url}/maj?version=${encodeURIComponent(version)}&canal=${encodeURIComponent(canal())}`, { headers: entetes(), signal: AbortSignal.timeout(15000) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.erreur || `Service Jana : erreur ${r.status}`);
        if (d.version && plusRecente(d.version, version)) {
          if (e.version !== d.version) ecrire({ ...e, version: d.version, notes: d.notes || '', url: d.url, sha256: d.sha256, taille: d.taille || 0, signature: d.signature || '', fichier: null, telechargee: false, planifiee: null, verifie_le: new Date(maintenant()).toISOString(), erreur: '' });
          else ecrire({ ...e, verifie_le: new Date(maintenant()).toISOString(), erreur: '' });
        } else ecrire({ verifie_le: new Date(maintenant()).toISOString(), erreur: '' });
      } catch (x) { ecrire({ ...e, verifie_le: new Date(maintenant()).toISOString(), erreur: x.message }); throw x; }
      return api.etat();
    },
    /** Télécharge l'installateur, vérifie l'empreinte et la signature ; l'écrit avec son `meta.json` (lu par le serveur local pour les postes). */
    async telecharger() {
      const e = lire();
      if (!e.version || !e.url || !plusRecente(e.version, version)) throw new Error('Aucune mise à jour à télécharger');
      const nom = `Jana-Setup-${e.version}.exe`; const tmp = path.join(dossier, `${nom}.part`);
      const r = await fetchImpl(e.url, { headers: entetes(), signal: AbortSignal.timeout(30 * 60e3) });
      if (!r.ok || !r.body) throw new Error(`Téléchargement impossible (erreur ${r.status})`);
      const h = createHash('sha256');
      try {
        await pipeline(Readable.fromWeb(r.body), async function* (src) { for await (const c of src) { h.update(c); yield c; } }, fs.createWriteStream(tmp));
        const sha = h.digest('hex');
        if (sha !== String(e.sha256).toLowerCase()) throw new Error('Fichier de mise à jour corrompu (empreinte différente) : réessayez');
        if (cle && !verifierSignatureMiseAJour({ version: e.version, sha256: sha, signature: e.signature }, cle)) throw new Error('Signature de la mise à jour invalide : installateur refusé');
        for (const f of fs.readdirSync(dossier)) if (/^Jana-Setup-.*\.exe$/.test(f) && f !== nom) fs.rmSync(path.join(dossier, f), { force: true });
        fs.renameSync(tmp, path.join(dossier, nom));
        fs.writeFileSync(path.join(dossier, 'meta.json'), JSON.stringify({ version: e.version, fichier: nom, sha256: sha, taille: fs.statSync(path.join(dossier, nom)).size }));
        ecrire({ ...lire(), fichier: nom, telechargee: true, erreur: '' });
      } catch (x) { fs.rmSync(tmp, { force: true }); ecrire({ ...lire(), erreur: x.message }); throw x; }
      return api.etat();
    },
    /** Planifie l'installation (ISO) ou l'annule (null). */
    planifier(quand) { const e = lire(); if (quand && !e.version) throw new Error('Aucune mise à jour à planifier'); ecrire({ ...e, planifiee: quand || null }); return api.etat(); },
    /** Vrai quand l'heure planifiée est passée et que l'installateur est prêt. */
    due() { const s = api.etat(); return !!s.planifiee && s.prete && s.disponible && maintenant() >= Date.parse(s.planifiee); },
    fichier() { const e = lire(); return e.fichier ? path.join(dossier, e.fichier) : null; },
  };
  return api;
}
