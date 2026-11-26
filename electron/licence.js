// Gestion de la licence sur le PC principal : jeton signé conservé localement, vérification en ligne quotidienne,
// tolérance sans Internet, détection du retour en arrière de l'horloge. Le service de licences ne reçoit
// que : identifiant de licence, empreinte du PC, version, nombre de postes. Aucune donnée commerciale.
import fs from 'node:fs';
import path from 'node:path';
import { etatLicence, verifierLicence } from '../core/licence.js';

export const URL_LICENCE = 'https://jana.jawladev.com/api/licence';
const JOUR = 86400e3;

export function creerGestionnaire({ dossier, api, cle, machine, nomPc = '', version = '', url = URL_LICENCE, fetchImpl = fetch, maintenant = () => Date.now() }) {
  const fichier = path.join(dossier, 'licence.json');
  const lire = () => { try { return JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch { return {}; } };
  const ecrire = (d) => { fs.mkdirSync(dossier, { recursive: true }); fs.writeFileSync(fichier, JSON.stringify(d, null, 2)); };
  let etat = { etat: 'non_protegee', places: 999, bloquee: false, message: '' };

  /** Recalcule l'état et l'applique au noyau (places, lecture seule). */
  function evaluer() {
    const t = maintenant();
    const d = lire();
    // Premier usage et horloge : aussi dans la base, pour que supprimer licence.json ne remette rien à zéro.
    const premier = Math.min(Number(api._param('premier_usage')) || t, d.premierUsage || t);
    if (!api._param('premier_usage')) api._param_ecrire('premier_usage', premier);
    const horlogeMax = Math.max(Number(api._param('horloge_max')) || 0, d.horlogeMax || 0);
    etat = etatLicence({ cle, jeton: d.jeton, machine, maintenant: t, derniereVerif: d.derniereVerif || 0, premierUsage: premier, horlogeMax, revoquee: !!d.revoquee });
    if (etat.etat !== 'horloge' && t > horlogeMax) { api._param_ecrire('horloge_max', t); ecrire({ ...d, horlogeMax: t, premierUsage: premier }); }
    Object.assign(api._lic, { jours_restants: undefined, expire: null, client: '' }, etat);
    return etat;
  }

  const appeler = async (chemin, corps) => {
    const r = await fetchImpl(`${url}/${chemin}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok && !d.erreur) d.erreur = `Service de licences : erreur ${r.status}`;
    return d;
  };
  const accepter = (jeton) => { verifierLicence(jeton, cle); const d = lire(); ecrire({ ...d, jeton, derniereVerif: maintenant(), revoquee: false }); };

  return {
    evaluer, etat: () => etat, fichier,
    /** Jeton de licence signé (sert aussi à identifier le client auprès du serveur Jana pour la sauvegarde Internet). */
    jeton: () => lire().jeton || '',
    /** Connexion avec l'identifiant et le mot de passe du compte Jana : active la licence du client, ou ouvre la démonstration (demo / demo). */
    async activerCompte({ identifiant, mdp }) {
      if (!cle) throw new Error('Version de test sans protection par licence');
      const r = await appeler('activer', { identifiant: String(identifiant || '').trim(), mdp: String(mdp || ''), machine, nom_pc: nomPc, version });
      if (r.erreur) throw new Error(r.erreur);
      accepter(r.jeton);
      return { ...evaluer(), demo: !!r.demo };
    },
    /** Quitte la démonstration : le jeton de démonstration est supprimé. */
    quitterDemo() { const d = lire(); delete d.jeton; delete d.demo_local; ecrire(d); return true; },
    /** Active la licence avec le code remis au client. */
    async activer(code) {
      if (!cle) throw new Error('Cette version n\'est pas protégée par licence');
      const r = await appeler('activer', { code: String(code || '').trim(), machine, nom_pc: nomPc, version });
      if (r.erreur) throw new Error(r.erreur);
      accepter(r.jeton);
      return evaluer();
    },
    /** Vérification en ligne (une fois par jour) : renouvelle le jeton, ou apprend une révocation. */
    async verifier() {
      const d = lire();
      if (!cle || !d.jeton) return evaluer();
      const c = verifierLicence(d.jeton, cle);
      try {
        const r = await appeler('verifier', { id: c.id, machine, version, postes: api.postes_liste({}, { role: 'admin' }).utilises });
        if (r.revoquee) ecrire({ ...lire(), revoquee: true, derniereVerif: maintenant() });
        else if (r.erreur) throw new Error(r.erreur);
        else accepter(r.jeton || d.jeton);
      } catch (e) { evaluer(); throw e; }
      return evaluer();
    },
    /** À appeler au démarrage puis chaque heure : vérifie si la dernière vérification date de plus d'un jour. */
    async tictac() {
      evaluer();
      const d = lire();
      if (cle && d.jeton && maintenant() - (d.derniereVerif || 0) > JOUR) { try { await this.verifier(); } catch { /* hors ligne : la tolérance joue */ } }
      return etat;
    },
  };
}
