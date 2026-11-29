import { app, BrowserWindow, ipcMain, dialog, Menu, shell, safeStorage } from 'electron';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { demarrerServeur } from '../server/serveur.js';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { repondreDecouverte, chercherServeurs } from '../server/decouverte.js';
import { sauvegarder as faireSauvegarde, listerSauvegardes } from '../core/sauvegarde.js';
import { chiffrer, dechiffrer } from '../core/chiffrement.js';
import { sauvegardeDue, prochaineSauvegarde, heureValide } from '../core/planification.js';
import { envoyerFtp, listerFtp, telechargerFtp, purgerFtp, testerFtp, etatInternet, envoyerInternet, listerInternet, telechargerInternet, purgerInternet, cleInternet } from './sauvegarde-distante.js';
import { verifierIntegrite } from '../core/integrite.js';
import { CLE_PUBLIQUE } from '../core/cle-publique.js';
import { empreinteMachine, verifierLicence } from '../core/licence.js';
import { amorcerDemo } from '../core/demo.js';
import { creerGestionnaire } from './licence.js';
import { creerHorsLigne } from './horsligne.js';
import { creerMaj, heureProchaine } from './maj.js';
import { spawn } from 'node:child_process';
import { genererCertificat } from '../server/certificat.js';
import { requeteEpinglee } from '../server/epingle.js';
import { imprimerBrut, ecrirePort, lirePort, rendreHtml } from './materiel.js';
import { trameDepuisBGRA, ticketEscpos, impulsionTiroir } from '../core/escpos.js';
import { commandeAfficheur, ligneAfficheur } from '../core/afficheur.js';
import { analyserPoids } from '../core/balance.js';

const dossier = path.dirname(fileURLToPath(import.meta.url));
let db; let api; let utilisateur = null; let fenetre; let reseau = null; let decouverte = null;
let config = null;       // { role: 'principal' | 'poste', serveur?, port?, partage? }
let jeton = '';          // session auprès du serveur (rôle poste)
const fichierConfig = () => path.join(app.getPath('userData'), 'config.json');
const fichierBase = () => path.join(app.getPath('userData'), 'gestion.db');
const ecrireConfig = () => fs.writeFileSync(fichierConfig(), JSON.stringify(config, null, 2));
const estPrincipal = () => config?.role === 'principal';
const estAdmin = () => estPrincipal() && utilisateur?.role === 'admin';
const URL_SERVEUR = /^https:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?$/;
const fichierCertificat = () => path.join(app.getPath('userData'), 'certificat.json');
const dossierMaj = () => path.join(app.getPath('userData'), 'mises-a-jour');
// Identifiant stable de ce PC (indépendant du rôle) : sert à lui garder sa place.
let _idPoste = null;
function idPoste() {
  if (_idPoste) return _idPoste;
  const f = path.join(app.getPath('userData'), 'identite.json');
  try { _idPoste = JSON.parse(fs.readFileSync(f, 'utf8')).idPoste; } catch { /* à créer */ }
  if (!_idPoste) { _idPoste = randomUUID(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ idPoste: _idPoste })); }
  return _idPoste;
}
const INTROUVABLE = 'Serveur introuvable : vérifiez que le PC principal est allumé et que Jana y est ouvert. / تعذّر الوصول إلى الخادم: تأكد من تشغيل الجهاز الرئيسي وفتح جنى عليه.';

// Version d'essai : installateur à part (electron/mode.json), base en mémoire remise à zéro toutes les 20 minutes.
const lireMode = () => { try { return JSON.parse(fs.readFileSync(path.join(dossier, 'mode.json'), 'utf8')).mode; } catch { return 'normal'; } };
let essai = lireMode() === 'essai';
let licenceDemo = false;              // démonstration décidée par la licence (identifiant demo) : un seul installateur pour tout
let DUREE_ESSAI = (!app.isPackaged && Number(process.env.JANA_ESSAI_MS)) || 20 * 60e3;   // la variable n'agit qu'en développement
const fichierLicence = () => path.join(app.getPath('userData'), 'licence.json');
/** La licence enregistrée sur ce PC est-elle une démonstration ? (durée tirée du jeton signé ; en test sans clé : marqueur local) */
function demoParLicence() {
  try {
    const d = JSON.parse(fs.readFileSync(fichierLicence(), 'utf8'));
    if (!CLE_PUBLIQUE) return d.demo_local ? { duree: 20 } : null;
    if (!d.jeton) return null;
    const c = verifierLicence(d.jeton, CLE_PUBLIQUE);
    return c.demo && c.machine === empreinteMachine(idMachine()) ? { duree: Number(c.duree_demo_min) || 20 } : null;
  } catch { return null; }
}
let essaiFin = 0;
let gestionnaireLicence = null;

function idMachine() {
  try {
    if (process.platform === 'win32') return /MachineGuid\s+REG_SZ\s+(\S+)/.exec(execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true }))[1];
    return fs.readFileSync('/etc/machine-id', 'utf8').trim();
  } catch { return os.hostname(); }
}

function demarrerBase() {
  if (essai) {
    db = ouvrirBase(':memory:'); api = creerApi(db);
    amorcerDemo(api, db);
    Object.assign(api._lic, { essai: true, places: 1, etat: 'essai', bloquee: false });
    essaiFin = Date.now() + DUREE_ESSAI;
  } else {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    db = ouvrirBase(fichierBase(), { premierDemarrage: true });
    api = creerApi(db);
  }
}

async function lancerPrincipal() {
  demarrerBase();
  api._poste_principal({ id: 'principal', nom: os.hostname() });
  if (essai) return;
  gestionnaireLicence = creerGestionnaire({ dossier: app.getPath('userData'), api, cle: CLE_PUBLIQUE, machine: empreinteMachine(idMachine()), nomPc: os.hostname(), version: app.getVersion() });
  await gestionnaireLicence.tictac();
  maj = creerMaj({ dossier: dossierMaj(), version: app.getVersion(), cle: CLE_PUBLIQUE, jeton: () => gestionnaireLicence?.jeton() || '', machine: empreinteMachine(idMachine()), canal: () => cfgMaj().canal });
  if (config.partage) { try { await demarrerReseau(config.port || 5174); } catch { /* l'onglet Réseau affiche l'état */ } }
}

function certificat() {
  try { return JSON.parse(fs.readFileSync(fichierCertificat(), 'utf8')); } catch { /* à générer */ }
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const c = genererCertificat({ nom: 'Jana ' + os.hostname(), ips, noms: ['jana.local', os.hostname()] });
  fs.writeFileSync(fichierCertificat(), JSON.stringify(c), { mode: 0o600 });
  return c;
}
/** Installateur de la nouvelle version, mis à disposition des postes (publié par l'administrateur). */
function installateurPublie() {
  try { const m = JSON.parse(fs.readFileSync(path.join(dossierMaj(), 'meta.json'), 'utf8')); return { ...m, chemin: path.join(dossierMaj(), m.fichier) }; } catch { return null; }
}
const identiteServeur = () => {
  const i = installateurPublie();
  return { nom: api.installation_etat().magasin, version: app.getVersion(), empreinte: certificat().empreinte, installateur: i ? { version: i.version, sha256: i.sha256, taille: i.taille } : null, maj_planifiee: maj?.etat().planifiee || null };
};

async function demarrerReseau(port) {
  const c = certificat();
  reseau = await demarrerServeur({
    api, port: Number(port) || 5174, host: '0.0.0.0', racine: path.join(dossier, '..', 'dist'),
    tls: c, version: app.getVersion(), identite: identiteServeur, installateur: installateurPublie,
  });
  decouverte = await repondreDecouverte({ infos: () => ({ nom: api.installation_etat().magasin, port: reseau.port, version: app.getVersion(), empreinte: c.empreinte }) });
}
async function arreterReseau() {
  if (decouverte) { await decouverte.fermer(); decouverte = null; }
  if (reseau) { await reseau.fermer(); reseau = null; }
}

const EMPREINTE_CHANGEE = 'Le certificat du serveur a changé : ce n\'est peut-être plus le bon PC principal. Rechoisissez le serveur (Changer de serveur) si vous êtes sûr. / تغيّرت شهادة الخادم.';
const entetesPoste = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}`, 'X-Poste': os.hostname(), 'X-Poste-Id': idPoste(), 'X-Version': app.getVersion() });
function messageReseau(e) { return e.code === 'EMPREINTE' ? EMPREINTE_CHANGEE : INTROUVABLE; }

let horsLigne = null;
const sonderServeur = async () => { try { await requeteEpinglee({ url: `${config.serveur}/api/identite`, methode: 'GET', empreinte: config.empreinte, delai: 1500 }); return true; } catch { return false; } };
const modulePoste = () => (horsLigne ||= creerHorsLigne({ dossier: path.join(app.getPath('userData'), 'hors-ligne'), transport: appelDistant, sonder: sonderServeur, ouvrirBase, creerApi, poste: os.hostname() }));

// Poste : les appels de l'interface sont transmis au serveur du magasin (HTTPS, empreinte épinglée).
async function appelDistant(methode, args) {
  try {
    const r = await requeteEpinglee({ url: `${config.serveur}/api/${methode}`, entetes: entetesPoste(), corps: JSON.stringify(args || {}), empreinte: config.empreinte });
    const d = JSON.parse(r.corps || '{}');
    if (d.token) jeton = d.token;
    if (methode === 'logout') { jeton = ''; utilisateur = null; }
    if (methode === 'login' && d.ok) utilisateur = d.ok;
    if (r.statut === 401) { jeton = ''; utilisateur = null; }
    return d;
  } catch (e) { return e.code === 'EMPREINTE' ? { erreur: messageReseau(e) } : { erreur: messageReseau(e), reseau: true }; }
}

/** État du serveur vu par ce poste : joignable ? même version ? mise à jour disponible sur le serveur ? */
async function etatServeur() {
  try {
    const r = await requeteEpinglee({ url: `${config.serveur}/api/identite`, methode: 'GET', empreinte: config.empreinte, delai: 4000 });
    const d = JSON.parse(r.corps);
    return { joignable: true, nom: d.nom || '', versionServeur: d.version || '', versionLocale: app.getVersion(), versionDifferente: !!d.version && d.version !== app.getVersion(), installateur: d.installateur || null, planifiee: d.maj_planifiee || null };
  } catch (e) { return { joignable: false, versionLocale: app.getVersion(), erreur: messageReseau(e) }; }
}

ipcMain.handle('hors_ligne_etat', async () => {
  if (config?.role !== 'poste') return { hors: false, retour: false, en_attente: 0, conflits: [] };
  const m = modulePoste(); await m.verifierRetour(); return m.etat();
});
ipcMain.handle('hors_ligne_acquitter', () => (config?.role === 'poste' ? modulePoste().acquitter() : false));
ipcMain.handle('essai_etat', () => ({ essai, fin: essaiFin, duree: DUREE_ESSAI, licence_demo: licenceDemo }));
const apiVide = () => ({ _param: () => undefined, _param_ecrire() {}, _lic: {}, postes_liste: () => ({ utilises: 1 }) });
const relancer = () => setTimeout(() => { app.relaunch(); app.exit(0); }, 500);
/** Connexion avec un compte Jana, avant toute configuration : active la licence, ou relance Jana en mode démonstration. */
ipcMain.handle('licence_compte', async (_e, { identifiant, mdp }) => {
  if (essai && !licenceDemo) return { erreur: 'Indisponible dans cette version d\'essai' };
  if (!CLE_PUBLIQUE) {   // version de test, sans protection : la démonstration est locale, tout autre compte est accepté sans vérification
    if (String(identifiant).toLowerCase() === 'demo' && mdp === 'demo') { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(fichierLicence(), JSON.stringify({ demo_local: true })); relancer(); return { ok: true, demo: true }; }
    return { ok: true, test: true };
  }
  const g = gestionnaireLicence || creerGestionnaire({ dossier: app.getPath('userData'), api: apiVide(), cle: CLE_PUBLIQUE, machine: empreinteMachine(idMachine()), nomPc: os.hostname(), version: app.getVersion() });
  try { const r = await g.activerCompte({ identifiant, mdp }); if (r.demo) { relancer(); return { ok: true, demo: true }; } return { ok: true, etat: r.etat, places: r.places, expire: r.expire, client: r.client }; } catch (x) { return { erreur: x.message }; }
});
ipcMain.handle('demo_quitter', () => {
  if (!licenceDemo) return { erreur: 'Pas en démonstration' };
  try { const d = JSON.parse(fs.readFileSync(fichierLicence(), 'utf8')); delete d.jeton; delete d.demo_local; fs.writeFileSync(fichierLicence(), JSON.stringify(d)); } catch { /* aucun fichier */ }
  relancer(); return { ok: true };
});
ipcMain.handle('licence_activer', async (_e, code) => {
  if (!estAdmin() || !gestionnaireLicence) return { erreur: 'À faire sur le PC principal, par un administrateur' };
  try { return { ok: await gestionnaireLicence.activer(code) }; } catch (e) { return { erreur: e.message }; }
});
ipcMain.handle('licence_verifier', async () => {
  if (!estAdmin() || !gestionnaireLicence) return { erreur: 'À faire sur le PC principal, par un administrateur' };
  try { return { ok: await gestionnaireLicence.verifier() }; } catch (e) { return { erreur: `Vérification impossible : ${e.message}` }; }
});
ipcMain.handle('licence_etat_ouverte', () => ({ etat: api?._lic?.etat || 'non_protegee', protegee: !!CLE_PUBLIQUE }));   // sans connexion : l'écran de connexion en a besoin
ipcMain.handle('licence_machine', () => ({ machine: empreinteMachine(idMachine()), protegee: !!CLE_PUBLIQUE }));

ipcMain.handle('api', (_e, methode, args) => {
  if (String(methode).startsWith('_')) return { erreur: 'Méthode inconnue' };
  if (config?.role === 'poste') {
    return modulePoste().appeler(methode, args).then((r) => {
      if (methode === 'login' && r.ok) utilisateur = r.ok; else if (methode === 'logout' || r.code === 'POSTE') utilisateur = null; else if (methode === 'session') utilisateur = r.ok || null;
      return r;
    });
  }
  if (!estPrincipal()) return { erreur: 'Jana n\'est pas encore configuré' };
  try {
    if (methode === 'login') { utilisateur = api.login(args); return { ok: utilisateur }; }
    if (methode === 'logout') { utilisateur = null; return { ok: true }; }
    if (methode === 'session') return { ok: utilisateur };
    if (typeof api[methode] !== 'function') return { erreur: `Méthode inconnue : ${methode}` };
    return { ok: api._exposer(methode, args || {}, utilisateur) };
  } catch (e) {
    return { erreur: e.message };
  }
});

// ----- Rôle de ce PC : principal (garde la base) ou poste (se connecte au principal) -----
ipcMain.handle('demarrage', async () => ({
  role: config?.role || null, serveur: config?.serveur || '', ordinateur: os.hostname(), version: app.getVersion(),
  etat: config?.role === 'poste' ? await etatServeur() : null,
}));
ipcMain.handle('configurer', async (_e, { role, serveur, partage, empreinte }) => {
  // Idempotent : refaire « principal » sur un PC déjà principal (nouvel essai après une erreur de saisie) n'est pas une erreur.
  if (config) return config.role === role && role === 'principal' ? { ok: true } : { erreur: 'Ce PC est déjà configuré' };
  if (role === 'principal') {
    config = { role, port: 5174, partage: partage !== false };
    ecrireConfig();
    await lancerPrincipal();
    demarrerTaches();
    return { ok: true };
  }
  if (role === 'poste') {
    if (!URL_SERVEUR.test(String(serveur || ''))) return { erreur: 'Adresse du serveur invalide' };
    if (!empreinte) return { erreur: 'Empreinte du serveur manquante' };
    config = { role, serveur, empreinte };
    ecrireConfig();
    return { ok: true };
  }
  return { erreur: 'Rôle inconnu' };
});
ipcMain.handle('changer_serveur', () => {
  if (config?.role !== 'poste') return { erreur: 'Réservé aux postes' };
  config = null; jeton = ''; utilisateur = null;
  try { fs.unlinkSync(fichierConfig()); } catch { /* déjà absent */ }
  return { ok: true };
});
ipcMain.handle('chercher_serveurs', () => chercherServeurs());
ipcMain.handle('tester_serveur', async (_e, url) => {
  if (!URL_SERVEUR.test(String(url || ''))) return { erreur: 'Adresse du serveur invalide' };
  try {
    const r = await requeteEpinglee({ url: `${url}/api/identite`, methode: 'GET', delai: 4000 });
    const d = JSON.parse(r.corps);
    if (d.app !== 'jana') return { erreur: 'Ce n\'est pas un serveur Jana' };
    return { ok: { nom: d.nom || '', version: d.version || '', empreinte: r.empreinte } };
  } catch { return { erreur: INTROUVABLE }; }
});

// Mise à jour d'un poste : téléchargement depuis le serveur (pas d'Internet nécessaire), contrôle SHA-256, lancement.
// ----- Mises à jour : le principal télécharge une fois ; les postes récupèrent depuis le principal (réseau local) -----
let maj = null;
const cfgMaj = () => ({ auto_verif: true, auto_telecharger: true, heure: '00:00', canal: 'stable', ...(config?.maj || {}) });
const dossierMajPoste = () => path.join(app.getPath('userData'), 'mises-a-jour-poste');
const fichierMajPoste = () => path.join(dossierMajPoste(), 'maj-poste.json');
const lireMajPoste = () => { try { return JSON.parse(fs.readFileSync(fichierMajPoste(), 'utf8')); } catch { return {}; } };
const ecrireMajPoste = (e) => { fs.mkdirSync(dossierMajPoste(), { recursive: true }); fs.writeFileSync(fichierMajPoste(), JSON.stringify(e)); };

/** Lance l'installateur en silence puis quitte (NSIS relance Jana à la fin). En développement : simulation. */
function lancerInstallateur(fichier) {
  if (process.env.JANA_MAJ_SIMULER || !app.isPackaged) { console.log(`[mise à jour simulée] ${fichier}`); return { simule: true }; }
  if (process.platform === 'win32') { spawn(fichier, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 600); } else { void shell.openPath(fichier); setTimeout(() => app.quit(), 800); }
  return { ok: true };
}
/** Principal : sauvegarde de sécurité, journal, puis installation. Les postes connectés sont prévenus par la planification partagée. */
async function appliquerMajPrincipal() {
  const f = maj?.fichier();
  if (!maj || !f || !maj.etat().prete) return { erreur: 'Aucune mise à jour prête : téléchargez-la d\'abord' };
  await executerSauvegarde({ manuelle: true });
  try { api._journal(utilisateur || { login: 'système' }, 'mise_a_jour', { detail: { de: app.getVersion(), vers: maj.etat().version } }); } catch { /* ignoré */ }
  maj.planifier(null);
  return lancerInstallateur(f);
}
const etatMaj = () => {
  const e = maj ? maj.etat() : { version_actuelle: app.getVersion(), disponible: false, prete: false, version: null, notes: '', planifiee: null, verifie_le: null, erreur: '', taille: 0 };
  return { ...e, config: cfgMaj(), role: config?.role, postes: estPrincipal() && api ? api.postes_liste({}, { role: 'admin' }).postes.map((p) => ({ nom: p.nom, version: p.version, statut: p.statut, principal: p.principal })) : [] };
};
ipcMain.handle('maj_etat', () => etatMaj());
ipcMain.handle('maj_verifier', async () => {
  if (!estAdmin() || !maj) return { erreur: 'Accès refusé' };
  try { await maj.verifier(); if (maj.etat().disponible && cfgMaj().auto_telecharger && !maj.etat().prete) await maj.telecharger(); } catch (x) { return { erreur: x.message }; }
  return etatMaj();
});
ipcMain.handle('maj_telecharger', async () => { if (!estAdmin() || !maj) return { erreur: 'Accès refusé' }; try { await maj.telecharger(); } catch (x) { return { erreur: x.message }; } return etatMaj(); });
ipcMain.handle('maj_planifier', (_e, { heure, annuler } = {}) => {
  if (!estAdmin() || !maj) return { erreur: 'Accès refusé' };
  try { maj.planifier(annuler ? null : heureProchaine(heure || cfgMaj().heure)); } catch (x) { return { erreur: x.message }; }
  return etatMaj();
});
ipcMain.handle('maj_appliquer', async () => { if (!estAdmin()) return { erreur: 'Accès refusé' }; const r = await appliquerMajPrincipal(); return r.erreur ? r : { ...etatMaj(), ...r }; });
ipcMain.handle('maj_config', (_e, c) => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
  const n = { ...cfgMaj(), ...c };
  try { heureProchaine(n.heure); } catch (x) { return { erreur: x.message }; }
  if (!['stable', 'pilote'].includes(n.canal)) return { erreur: 'Canal inconnu' };
  config.maj = n; ecrireConfig(); return etatMaj();
});
/** Tâche du principal (chaque minute) : vérification régulière (toutes les 6 h), téléchargement automatique, installation à l'heure planifiée. */
async function tictacMaj() {
  if (!maj || essai) return;
  const c = cfgMaj(); const e = maj.etat();
  if (c.auto_verif && (!e.verifie_le || Date.now() - Date.parse(e.verifie_le) > 6 * 3600e3)) {
    try { await maj.verifier(); if (cfgMaj().auto_telecharger && maj.etat().disponible && !maj.etat().prete) await maj.telecharger(); } catch { /* hors ligne : on réessaiera */ }
  }
  if (maj.due()) await appliquerMajPrincipal();
}

// Poste : télécharge à l'avance la mise à jour depuis le principal, puis l'installe à l'heure planifiée (ou quand l'utilisateur le demande).
async function telechargerMajDepuisServeur(e) {
  const nom = `Jana-Setup-${e.installateur.version}.exe`; const f = path.join(dossierMajPoste(), nom);
  const deja = lireMajPoste();
  if (deja.fichier === nom && fs.existsSync(f) && deja.sha256 === e.installateur.sha256) return f;
  fs.mkdirSync(dossierMajPoste(), { recursive: true });
  const r = await requeteEpinglee({ url: `${config.serveur}/api/installateur`, methode: 'GET', empreinte: config.empreinte, fichier: f, delai: 15 * 60e3 });
  if (r.statut !== 200 || r.sha256 !== e.installateur.sha256) { fs.rmSync(f, { force: true }); throw new Error('Fichier de mise à jour corrompu : réessayez.'); }
  ecrireMajPoste({ ...lireMajPoste(), fichier: nom, sha256: r.sha256, version: e.installateur.version });
  return f;
}
async function surveillerPoste() {
  if (config?.role !== 'poste') return;
  const m = lireMajPoste();
  const e = await etatServeur();
  if (e.joignable) {
    if (e.versionDifferente && e.installateur) { try { await telechargerMajDepuisServeur(e); } catch { /* prochain essai */ } }
    ecrireMajPoste({ ...lireMajPoste(), planifiee: e.planifiee || null });
  }
  const p = lireMajPoste();
  // L'heure planifiée est passée (le serveur a pu s'arrêter pour se mettre à jour) : on installe ce qu'on a déjà téléchargé, si aucune vente n'est en attente d'envoi.
  if (p.planifiee && Date.now() >= Date.parse(p.planifiee) && p.fichier && fs.existsSync(path.join(dossierMajPoste(), p.fichier)) && (!horsLigne || horsLigne.etat().en_attente === 0)) {
    ecrireMajPoste({ ...p, planifiee: null });
    lancerInstallateur(path.join(dossierMajPoste(), p.fichier));
  }
  void m;
}
ipcMain.handle('installer_mise_a_jour', async () => {
  if (config?.role !== 'poste') return { erreur: 'Réservé aux postes' };
  const e = await etatServeur();
  if (!e.joignable) return { erreur: e.erreur };
  if (!e.installateur) return { erreur: 'Le serveur n\'a pas encore reçu la nouvelle version : demandez à l\'administrateur de la télécharger (Paramètres → Mises à jour).' };
  try { const f = await telechargerMajDepuisServeur(e); const r = lancerInstallateur(f); return { ok: true, ...r }; } catch (x) { return { erreur: x.message.includes('corrompu') ? x.message : messageReseau(x) }; }
});
// Principal : met l'installateur de la nouvelle version à disposition des postes.
ipcMain.handle('installateur_publier', async () => {
  if (!estAdmin() || essai) return { erreur: 'Accès refusé' };
  const r = await dialog.showOpenDialog(fenetre, { filters: [{ name: 'Installateur Jana', extensions: ['exe'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const m = /(\d+\.\d+\.\d+)/.exec(path.basename(r.filePaths[0]));
  if (!m) return { erreur: 'Le nom du fichier doit contenir la version (ex. Jana-Setup-0.4.0.exe)' };
  fs.mkdirSync(dossierMaj(), { recursive: true });
  for (const x of fs.readdirSync(dossierMaj())) if (/^Jana-Setup-.*\.exe$/.test(x)) fs.rmSync(path.join(dossierMaj(), x), { force: true });
  const fichier = `Jana-Setup-${m[1]}.exe`;
  fs.copyFileSync(r.filePaths[0], path.join(dossierMaj(), fichier));
  const buf = fs.readFileSync(path.join(dossierMaj(), fichier));
  fs.writeFileSync(path.join(dossierMaj(), 'meta.json'), JSON.stringify({ version: m[1], fichier, sha256: createHash('sha256').update(buf).digest('hex'), taille: buf.length }));
  return { ok: { version: m[1] } };
});
ipcMain.handle('installateur_etat', () => { const i = installateurPublie(); return i ? { version: i.version, taille: i.taille } : null; });

// ----- Sauvegardes : heure planifiée (ex. 00:01), copie locale, second dossier, FTP / FTPS et Internet (chiffrés) -----
const dossierSauv = () => path.join(app.getPath('userData'), 'sauvegardes');
const dossierExtra = () => config?.sauvegarde?.dossier || '';
const fichierEtatSauv = () => path.join(app.getPath('userData'), 'sauvegarde-etat.json');
const lireEtatSauv = () => { try { return JSON.parse(fs.readFileSync(fichierEtatSauv(), 'utf8')); } catch { return {}; } };
const ecrireEtatSauv = (e) => fs.writeFileSync(fichierEtatSauv(), JSON.stringify(e, null, 1));
const paramSauv = () => ({ heure: '00:01', garder: 30, ...(config?.sauvegarde || {}) });
// Les secrets (mot de passe FTP, phrase de chiffrement) sont protégés par le système (Windows : DPAPI) quand il le permet.
const protegerSecret = (x) => (safeStorage.isEncryptionAvailable() ? `enc:${safeStorage.encryptString(String(x)).toString('base64')}` : `clair:${x}`);
const lireSecret = (x) => { if (!x) return ''; if (x.startsWith('enc:')) { try { return safeStorage.decryptString(Buffer.from(x.slice(4), 'base64')); } catch { return ''; } } return x.replace(/^clair:/, ''); };
const cfgFtp = () => { const f = paramSauv().ftp || {}; return { ...f, mdp: lireSecret(f.mdp) }; };
const cfgInternet = () => ({ jeton: gestionnaireLicence?.jeton() || '', machine: empreinteMachine(idMachine()) });
const pad2 = (n) => String(n).padStart(2, '0');
let sauvegardeEnCours = false;
const NOM_INTERNET = 'jana-sauvegarde.jbk';        // une seule copie en ligne par client : elle remplace la précédente

/** Fait toutes les sauvegardes prévues. Locale d'abord, puis (chiffrées) FTP et Internet si activées. Chaque destination est indépendante. */
async function executerSauvegarde({ manuelle = false } = {}) {
  if (!estPrincipal() || !db || essai || sauvegardeEnCours) return etatSauvegarde();
  sauvegardeEnCours = true;
  const p = paramSauv(); const maint = new Date(); const e = lireEtatSauv();
  const res = {};
  const essayer = async (cle, f) => { try { await f(); res[cle] = { ok: true, quand: new Date().toISOString() }; } catch (x) { res[cle] = { ok: false, quand: new Date().toISOString(), erreur: String(x.message || x).slice(0, 300) }; } };
  let copie = null;
  await essayer('local', async () => { copie = faireSauvegarde(db, dossierSauv(), { garder: p.garder, manuelle }); });
  if (dossierExtra()) await essayer('dossier', async () => { faireSauvegarde(db, dossierExtra(), { garder: p.garder, manuelle }); });
  const phrase = lireSecret(p.phrase);
  const nom = `jana-${maint.getFullYear()}-${pad2(maint.getMonth() + 1)}-${pad2(maint.getDate())}${manuelle ? `-${pad2(maint.getHours())}${pad2(maint.getMinutes())}${pad2(maint.getSeconds())}` : ''}.jbk`;
  // FTP (réglage avancé, non proposé dans l'interface) : copie chiffrée par une phrase de passe.
  if (copie && p.ftp?.actif) {
    const enc = path.join(os.tmpdir(), nom);
    try {
      if (!phrase) throw new Error('Phrase de chiffrement non définie');
      fs.writeFileSync(enc, chiffrer(fs.readFileSync(copie), phrase));
      await essayer('ftp', async () => { await envoyerFtp(cfgFtp(), enc, nom); await purgerFtp(cfgFtp(), p.garder); });
    } catch (x) { if (!res.ftp) res.ftp = { ok: false, quand: new Date().toISOString(), erreur: x.message }; }
    finally { fs.rmSync(enc, { force: true }); }
  }
  // Internet : espace du client chez Jana. Chiffrement automatique (clé de la licence fournie par le service) ; une seule copie, la nouvelle remplace l'ancienne.
  if (copie && p.internet?.actif) {
    await essayer('internet', async () => {
      const cfg = cfgInternet();
      if (!CLE_PUBLIQUE || !cfg.jeton) throw new Error('La sauvegarde Internet demande une licence activée');
      const cle = await cleInternet(cfg);
      const enc = path.join(os.tmpdir(), NOM_INTERNET);
      try { fs.writeFileSync(enc, chiffrer(fs.readFileSync(copie), cle)); await envoyerInternet(cfg, enc, NOM_INTERNET); await purgerInternet(cfg, 1); } finally { fs.rmSync(enc, { force: true }); }
    });
  }
  const echec = Object.entries(res).filter(([, v]) => !v.ok);
  ecrireEtatSauv({ ...e, ...res, derniere_ok: res.local?.ok ? new Date().toISOString() : e.derniere_ok });
  try { api._journal({ login: 'système' }, echec.length ? 'sauvegarde_echec' : 'sauvegarde', { detail: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.ok ? 'ok' : v.erreur])) }); } catch { /* base fermée */ }
  sauvegardeEnCours = false;
  return etatSauvegarde();
}
/** Appelée toutes les 30 s : déclenche la sauvegarde quand l'heure prévue est passée (rattrapage si le PC était éteint). */
function verifierSauvegarde() {
  if (!estPrincipal() || !db || essai) return;
  const p = paramSauv();
  if (heureValide(p.heure) && sauvegardeDue({ heure: p.heure, derniere: lireEtatSauv().derniere_ok })) void executerSauvegarde();
}
// Tâches périodiques du PC principal : sauvegarde planifiée (toutes les 30 s on vérifie l'heure), licence (toutes les heures).
let tachesDemarrees = false;
function demarrerTaches() {
  if (tachesDemarrees) return; tachesDemarrees = true;
  verifierSauvegarde();
  setInterval(verifierSauvegarde, 30e3).unref();
  setInterval(() => { void gestionnaireLicence?.tictac(); }, 3600e3).unref();
  setTimeout(() => void tictacMaj(), 20e3).unref();
  setInterval(() => void tictacMaj(), 60e3).unref();
}
const etatSauvegarde = () => {
  const p = paramSauv(); const e = lireEtatSauv();
  return {
    dossier: dossierSauv(), extra: dossierExtra(), liste: listerSauvegardes(dossierSauv()), listeExtra: dossierExtra() ? listerSauvegardes(dossierExtra()) : [],
    erreur: Object.values(e).filter((v) => v && v.ok === false).map((v) => v.erreur).join(' · '), enCours: sauvegardeEnCours,
    plan: { heure: p.heure, garder: p.garder, prochaine: heureValide(p.heure) ? prochaineSauvegarde({ heure: p.heure, derniere: e.derniere_ok }).toISOString() : null, derniere: e.derniere_ok || null },
    ftp: { actif: !!p.ftp?.actif, protocole: p.ftp?.protocole || 'ftp', hote: p.ftp?.hote || '', port: p.ftp?.port || '', utilisateur: p.ftp?.utilisateur || '', dossier: p.ftp?.dossier || '', certificat_auto_signe: !!p.ftp?.certificat_auto_signe, a_mdp: !!p.ftp?.mdp },
    internet: { actif: !!p.internet?.actif, licence: !!CLE_PUBLIQUE },
    phrase_definie: !!p.phrase, secrets_proteges: safeStorage.isEncryptionAvailable(),
    resultats: { local: e.local || null, dossier: e.dossier || null, ftp: e.ftp || null, internet: e.internet || null },
  };
};
const accesAdmin = () => estAdmin() && !essai;
ipcMain.handle('sauvegarde_etat', () => (accesAdmin() ? etatSauvegarde() : { erreur: 'Accès refusé' }));
ipcMain.handle('sauvegarde_maintenant', async () => (accesAdmin() ? executerSauvegarde({ manuelle: true }) : { erreur: 'Accès refusé' }));
ipcMain.handle('sauvegarde_config_ecrire', (_e, c) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  const p = paramSauv();
  if (c.heure !== undefined) { if (!heureValide(c.heure)) return { erreur: 'Heure invalide (HH:MM)' }; p.heure = c.heure; }
  if (c.garder !== undefined) { const g = Number(c.garder); if (!(g >= 1 && g <= 365)) return { erreur: 'Nombre de copies : entre 1 et 365' }; p.garder = g; }
  if (c.ftp) { const f = { ...(p.ftp || {}), ...c.ftp }; if (c.ftp.mdp) f.mdp = protegerSecret(c.ftp.mdp); else if (c.ftp.mdp === undefined || c.ftp.mdp === '') f.mdp = p.ftp?.mdp; p.ftp = f; }
  if (c.internet) p.internet = { ...(p.internet || {}), ...c.internet };
  if (c.phrase) { if (String(c.phrase).length < 8) return { erreur: 'Phrase de chiffrement : 8 caractères au moins' }; p.phrase = protegerSecret(c.phrase); }
  if (p.ftp?.actif && !p.phrase) return { erreur: 'Choisissez une phrase de chiffrement avant d\'activer une sauvegarde FTP' };
  config.sauvegarde = p; ecrireConfig();
  return etatSauvegarde();
});
ipcMain.handle('sauvegarde_tester_ftp', async (_e, c) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  try { await testerFtp({ ...cfgFtp(), ...c, mdp: c?.mdp || cfgFtp().mdp }); return { ok: true }; } catch (x) { return { erreur: `Connexion impossible : ${x.message}` }; }
});
ipcMain.handle('sauvegarde_internet_etat', async () => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  try { return { ok: await etatInternet(cfgInternet()) }; } catch (x) { return { erreur: x.message }; }
});
ipcMain.handle('sauvegarde_dossier', async (_e, effacer) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  if (effacer) { const p = paramSauv(); delete p.dossier; config.sauvegarde = p; ecrireConfig(); return etatSauvegarde(); }
  const r = await dialog.showOpenDialog(fenetre, { properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return etatSauvegarde();
  config.sauvegarde = { ...paramSauv(), dossier: r.filePaths[0] }; ecrireConfig();
  return executerSauvegarde();
});

/** Remplace la base par un fichier de sauvegarde (copie de sécurité d'abord), puis relance Jana. */
async function appliquerRestauration(src) {
  faireSauvegarde(db, dossierSauv(), { garder: paramSauv().garder, manuelle: true });      // filet de sécurité avant de remplacer
  try { api._journal(utilisateur, 'restauration', { detail: { source: path.basename(src) } }); } catch { /* ignoré */ }
  await arreterReseau();
  db.close();
  for (const suf of ['', '-wal', '-shm']) fs.rmSync(fichierBase() + suf, { force: true });
  fs.copyFileSync(src, fichierBase());
  app.relaunch(); app.exit(0);
}
ipcMain.handle('sauvegarde_restaurer', async (_e, { fichier, extra }) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  const d = extra ? dossierExtra() : dossierSauv();
  const src = path.join(d, path.basename(String(fichier || '')));
  if (!d || !listerSauvegardes(d).some((x) => x.fichier === path.basename(src))) return { erreur: 'Sauvegarde introuvable' };
  await appliquerRestauration(src);
  return { ok: true };
});
// Restauration depuis le serveur FTP ou Internet (copies chiffrées) : liste, puis téléchargement, déchiffrement, contrôle, remplacement.
ipcMain.handle('sauvegarde_distante_liste', async (_e, source) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  try { return { ok: source === 'internet' ? await listerInternet(cfgInternet()) : await listerFtp(cfgFtp()) }; } catch (x) { return { erreur: x.message }; }
});
ipcMain.handle('sauvegarde_distante_restaurer', async (_e, { source, nom, phrase }) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  const dl = path.join(os.tmpdir(), `jana-restaure-${Date.now()}`);
  try {
    if (source === 'internet') await telechargerInternet(cfgInternet(), nom, dl); else await telechargerFtp(cfgFtp(), nom, dl);
    const clair = dechiffrer(fs.readFileSync(dl), source === 'internet' ? await cleInternet(cfgInternet()) : (phrase || lireSecret(paramSauv().phrase)));
    fs.writeFileSync(`${dl}.db`, clair);
    const test = new DatabaseSync(`${dl}.db`);
    try {
      if (test.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('La sauvegarde est corrompue');
      test.prepare('SELECT COUNT(*) FROM users').get();
    } finally { test.close(); }
    await appliquerRestauration(`${dl}.db`);
    return { ok: true };
  } catch (x) { return { erreur: x.message }; } finally { fs.rmSync(dl, { force: true }); }
});

// Suppression d'une copie locale (dossier principal ou second dossier), avec contrôle strict du nom de fichier.
ipcMain.handle('sauvegarde_supprimer', (_e, { fichier, extra }) => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  const d = extra ? dossierExtra() : dossierSauv();
  const nom = path.basename(String(fichier || ''));
  if (!d || !listerSauvegardes(d).some((x) => x.fichier === nom)) return { erreur: 'Sauvegarde introuvable' };
  fs.rmSync(path.join(d, nom), { force: true });
  return etatSauvegarde();
});
// Télécharger la copie Internet : déchiffrée avec la clé de la licence, enregistrée sous forme de base Jana ordinaire.
ipcMain.handle('sauvegarde_internet_telecharger', async () => {
  if (!accesAdmin()) return { erreur: 'Accès refusé' };
  const dl = path.join(os.tmpdir(), `jana-dl-${Date.now()}`);
  try {
    const cfg = cfgInternet(); const l = await listerInternet(cfg);
    if (!l.length) return { erreur: 'Aucune sauvegarde en ligne pour le moment' };
    const r = await dialog.showSaveDialog(fenetre, { defaultPath: `sauvegarde-jana-${String(l[0].quand || '').slice(0, 10) || 'internet'}.db`, filters: [{ name: 'Base Jana', extensions: ['db'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    await telechargerInternet(cfg, l[0].nom, dl);
    fs.writeFileSync(r.filePath, dechiffrer(fs.readFileSync(dl), await cleInternet(cfg)));
    return { ok: true, fichier: r.filePath };
  } catch (x) { return { erreur: x.message }; } finally { fs.rmSync(dl, { force: true }); }
});
// Après une panne : au premier lancement, une fois le compte connecté, on propose de retrouver sa copie en ligne.
const cfgInternetDepart = () => { try { return { jeton: JSON.parse(fs.readFileSync(fichierLicence(), 'utf8')).jeton || '', machine: empreinteMachine(idMachine()) }; } catch { return { jeton: '', machine: empreinteMachine(idMachine()) }; } };
ipcMain.handle('sauvegarde_internet_depart', async () => {
  if (config || !CLE_PUBLIQUE) return { ok: null };
  const cfg = cfgInternetDepart(); if (!cfg.jeton) return { ok: null };
  try { const l = await listerInternet(cfg); return { ok: l[0] ? { quand: l[0].quand, taille: l[0].taille } : null }; } catch { return { ok: null }; }
});
ipcMain.handle('sauvegarde_restaurer_depart', async () => {
  if (config) return { erreur: 'Ce PC est déjà configuré' };
  const dl = path.join(os.tmpdir(), `jana-restaure-${Date.now()}`);
  try {
    const cfg = cfgInternetDepart(); const l = await listerInternet(cfg);
    if (!l.length) return { erreur: 'Aucune sauvegarde en ligne' };
    await telechargerInternet(cfg, l[0].nom, dl);
    fs.writeFileSync(`${dl}.db`, dechiffrer(fs.readFileSync(dl), await cleInternet(cfg)));
    const test = new DatabaseSync(`${dl}.db`);
    try { if (test.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('La sauvegarde est corrompue'); test.prepare('SELECT COUNT(*) FROM users').get(); } finally { test.close(); }
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    for (const suf of ['', '-wal', '-shm']) fs.rmSync(fichierBase() + suf, { force: true });
    fs.copyFileSync(`${dl}.db`, fichierBase());
    config = { role: 'principal', port: 5174, partage: true }; ecrireConfig();
    relancer();
    return { ok: true };
  } catch (x) { return { erreur: x.message }; } finally { fs.rmSync(dl, { force: true }); fs.rmSync(`${dl}.db`, { force: true }); }
});

ipcMain.handle('sauvegarder', async () => {
  if (!estAdmin() || essai) return { erreur: essai ? 'Indisponible dans la version d\'essai' : 'Accès refusé' };
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(fenetre, { defaultPath: `sauvegarde-jana-${stamp}.db`, filters: [{ name: 'Base Jana', extensions: ['db'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(fichierBase(), r.filePath);
  return { ok: true, fichier: r.filePath };
});

const adressesLocales = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
const etatReseau = () => (reseau ? { actif: true, port: reseau.port, urls: adressesLocales().map((a) => `https://${a}:${reseau.port}`), empreinte: certificat().empreinte } : { actif: false, port: 0, urls: [] });
ipcMain.handle('reseau_etat', () => etatReseau());
ipcMain.handle('reseau_postes', () => (estAdmin() && reseau ? reseau.postes() : []));

// Afficheur de prix plein écran (demande du 27/11, point c) : ouvre dans une fenêtre à part la page déjà servie par le
// serveur du magasin (public/prix.html, route /prix-api), pour qu'un client puisse scanner un code-barres et voir le prix.
// Échap referme la fenêtre. Le certificat du serveur (auto-signé) n'est accepté que s'il correspond exactement à
// l'empreinte déjà épinglée par ce poste (ou, sur le PC principal, à son propre certificat) : même garantie que les
// échanges api/, sans avertissement de sécurité ni autorité externe.
let fenetrePrix = null;
app.on('certificate-error', (event, contenuWeb, url, _erreur, certificat_, callback) => {
  try {
    const attendue = config?.role === 'poste' ? config.empreinte : certificat().empreinte;
    const vue = new X509Certificate(certificat_.data).fingerprint256;
    if (attendue && vue === attendue && contenuWeb === fenetrePrix?.webContents) { event.preventDefault(); callback(true); return; }
  } catch { /* refusé ci-dessous */ }
  callback(false);
});
// Accessible sans connexion (icône sur l'écran de démarrage) : un client peut vérifier un prix seul, sans caissier.
ipcMain.handle('prix_plein_ecran', () => {
  const url = config?.role === 'poste' ? config.serveur : reseau ? `https://localhost:${reseau.port}` : null;
  if (!url) return { erreur: 'Activez le partage réseau (Réseau) pour utiliser l\'afficheur de prix.' };
  if (fenetrePrix) { fenetrePrix.focus(); return { ok: true }; }
  fenetrePrix = new BrowserWindow({
    fullscreen: true, autoHideMenuBar: true, title: 'Prix',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  fenetrePrix.setMenuBarVisibility(false);
  fenetrePrix.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  fenetrePrix.webContents.on('will-navigate', (e) => e.preventDefault());
  fenetrePrix.webContents.on('before-input-event', (e, input) => { if (input.key === 'Escape') { e.preventDefault(); fenetrePrix?.close(); } });
  fenetrePrix.on('closed', () => { fenetrePrix = null; });
  fenetrePrix.loadURL(`${url}/prix.html`);
  return { ok: true };
});
ipcMain.handle('reseau_demarrer', async (_e, port) => {
  if (!estAdmin() || essai) return { erreur: essai ? 'Indisponible dans la version d\'essai' : 'Accès refusé' };
  if (reseau) return etatReseau();
  try {
    await demarrerReseau(port);
    config.partage = true; config.port = reseau.port; ecrireConfig();
    return etatReseau();
  } catch (e) { return { erreur: e.code === 'EADDRINUSE' ? 'Ce port est déjà utilisé' : e.message }; }
});
ipcMain.handle('reseau_arreter', async () => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
  await arreterReseau();
  config.partage = false; ecrireConfig();
  return etatReseau();
});

// ----- Matériel de ce PC (imprimantes par type de document, tiroir, afficheur client, balance) -----
const MAT = { imprimante_ticket: '', imprimante_a4: '', imprimante_etiquettes: '', largeur_ticket: 512, tiroir_auto: true, ticket_auto: false,
  afficheur: { actif: false, port: 'COM2', baud: 9600, protocole: 'cd5220', largeur: 20 }, balance: { actif: false, port: 'COM3', baud: 9600, requete: '' } };
const materiel = () => ({ ...MAT, ...(config?.materiel || {}), afficheur: { ...MAT.afficheur, ...(config?.materiel?.afficheur || {}) }, balance: { ...MAT.balance, ...(config?.materiel?.balance || {}) } });
const CSS_TEST = '.impression{font-family:"Segoe UI",Arial,sans-serif}.impression h1{text-align:center;margin:4px 0}.impression .lg{display:flex;justify-content:space-between}';
const HTML_TEST = () => `<div class="impression ticket"><h1>Jana · جنى</h1><div class="lg"><span>Test d'impression</span><span>اختبار الطباعة</span></div><div class="lg"><span>${new Date().toLocaleString('fr-FR')}</span><span>${os.hostname()}</span></div><hr><div class="lg"><span>Café crème</span><span>120,00</span></div><div class="lg"><strong>TOTAL</strong><strong>120,00 DA</strong></div><p style="text-align:center">0123456789 ÉÈÀÇ ✓</p></div>`;

async function imprimerTicketHtml({ html, css }, { tiroir = false } = {}) {
  const m = materiel();
  if (!m.imprimante_ticket) return { ok: false, raison: 'non_configure' };
  const rendu = await rendreHtml(BrowserWindow, { html, css, largeur: Number(m.largeur_ticket) || 512 });
  await imprimerBrut(m.imprimante_ticket, ticketEscpos({ trame: trameDepuisBGRA(rendu.largeur, rendu.hauteur, rendu.bgra), tiroir }));
  return { ok: true };
}
const exiger = (f) => async (...a) => { try { return await f(...a); } catch (e) { return { erreur: e.message }; } };
ipcMain.handle('materiel_lire', () => materiel());
ipcMain.handle('materiel_ecrire', (_e, m) => {
  if (utilisateur?.role !== 'admin' || !config) return { erreur: 'Accès refusé' };
  config.materiel = { ...materiel(), ...m }; ecrireConfig(); return materiel();
});
ipcMain.handle('imprimantes_liste', async () => (await fenetre.webContents.getPrintersAsync()).map((p) => ({ nom: p.name, affiche: p.displayName || p.name, defaut: !!p.isDefault })));
ipcMain.handle('ticket_imprimer', exiger(async (_e, { html, css, tiroir }) => imprimerTicketHtml({ html, css }, { tiroir: !!tiroir && materiel().tiroir_auto })));
ipcMain.handle('tiroir_ouvrir', exiger(async () => {
  const m = materiel();
  if (!m.imprimante_ticket) return { erreur: 'Aucune imprimante ticket configurée (Paramètres → Matériel)' };
  await imprimerBrut(m.imprimante_ticket, impulsionTiroir()); return { ok: true };
}));
let dernierAffichage = '';
ipcMain.handle('afficheur_ecrire', exiger(async (_e, { g1 = '', d1 = '', g2 = '', d2 = '' }) => {
  const a = materiel().afficheur;
  if (!a.actif) return { ok: false };
  const L = Number(a.largeur) || 20;
  const ligne1 = ligneAfficheur(g1, d1, L); const ligne2 = ligneAfficheur(g2, d2, L);
  const cle = `${ligne1}|${ligne2}`; if (cle === dernierAffichage) return { ok: true };
  dernierAffichage = cle;
  await ecrirePort(a.port, a.baud, commandeAfficheur({ ligne1, ligne2 }, a.protocole, L)); return { ok: true };
}));
ipcMain.handle('balance_lire', exiger(async () => {
  const b = materiel().balance;
  if (!b.actif) return { erreur: 'Balance non activée (Paramètres → Matériel)' };
  const r = analyserPoids(await lirePort(b.port, b.baud, 1200, b.requete || null));
  return r ? { ok: r } : { erreur: 'Aucun poids reçu : vérifiez le port et le câble' };
}));
ipcMain.handle('materiel_test', exiger(async (_e, type) => {
  const m = materiel();
  if (type === 'ticket') return imprimerTicketHtml({ html: HTML_TEST(), css: CSS_TEST }, { tiroir: false });
  if (type === 'tiroir') return { ...(await (async () => { if (!m.imprimante_ticket) throw new Error('Aucune imprimante ticket configurée'); await imprimerBrut(m.imprimante_ticket, impulsionTiroir()); return { ok: true }; })()) };
  if (type === 'afficheur') { dernierAffichage = ''; await ecrirePort(m.afficheur.port, m.afficheur.baud, commandeAfficheur({ ligne1: 'JANA - TEST', ligne2: 'AFFICHEUR CLIENT OK' }, m.afficheur.protocole, Number(m.afficheur.largeur) || 20)); return { ok: true }; }
  if (type === 'a4' || type === 'etiquettes') {
    const nom = type === 'a4' ? m.imprimante_a4 : m.imprimante_etiquettes;
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<meta charset="utf-8"><body style="font-family:Segoe UI,Arial;margin:30px"><h1>Jana · جنى</h1><p>Test d'impression ${type === 'a4' ? 'A4' : 'étiquettes'} — ${new Date().toLocaleString('fr-FR')} — ${os.hostname()}</p><p dir="rtl">اختبار الطباعة</p><div style="border:2px solid #000;width:90mm;height:30mm;padding:4mm">Cadre 90 × 30 mm</div></body>`)}`);
      return await new Promise((ok) => w.webContents.print({ silent: !!nom, deviceName: nom || undefined, printBackground: true }, (reussi, raison) => ok(reussi ? { ok: true } : { erreur: raison || 'Impression annulée' })));
    } finally { w.destroy(); }
  }
  return { erreur: 'Test inconnu' };
}));

// Impression d'une page de l'interface sur l'imprimante du type voulu (a4, etiquettes, ticket) ; boîte de dialogue si aucune n'est réglée.
ipcMain.handle('imprimer', (_e, type = 'a4') => new Promise((ok) => {
  const m = materiel();
  const nom = type === 'etiquettes' ? m.imprimante_etiquettes : type === 'ticket' ? m.imprimante_ticket : m.imprimante_a4;
  fenetre?.webContents.print({ silent: !!nom, deviceName: nom || undefined, printBackground: true }, (reussi) => ok(!!reussi));
}));

ipcMain.handle('pdf', async (_e, nom) => {
  const r = await dialog.showSaveDialog(fenetre, { defaultPath: `${String(nom || 'document').replace(/[\\/:*?"<>|]/g, '-')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, await fenetre.webContents.printToPDF({ printBackground: true, pageSize: 'A4' }));
  return { ok: true, fichier: r.filePath };
});

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1000, minHeight: 640, show: false, title: 'Jana',
    webPreferences: { preload: path.join(dossier, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  fenetre.once('ready-to-show', () => fenetre.show());
  fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  fenetre.webContents.on('will-navigate', (e) => e.preventDefault());
  Menu.setApplicationMenu(null);
  fenetre.loadFile(path.join(dossier, '..', 'dist', 'index.html'));
}

// Dates jj/mm/aaaa dans les champs de date, quel que soit le réglage régional de Windows (retour 26/11)
app.commandLine.appendSwitch('lang', 'fr-FR');
app.whenReady().then(async () => {
  // Intégrité : l'installateur embarque les empreintes de tous ses fichiers ; une modification est refusée.
  if (app.isPackaged) {
    let ecarts = ['empreintes absentes'];
    try { ecarts = verifierIntegrite(path.join(dossier, '..'), JSON.parse(fs.readFileSync(path.join(dossier, 'integrite.json'), 'utf8'))); } catch { /* ecarts garde la valeur d'erreur */ }
    if (ecarts.length) { dialog.showErrorBox('Jana', 'Les fichiers de l\'application ont été modifiés ou sont incomplets. Réinstallez Jana.'); app.exit(1); return; }
  }
  if (!essai) { const dm = demoParLicence(); if (dm) { essai = true; licenceDemo = true; DUREE_ESSAI = (!app.isPackaged && Number(process.env.JANA_ESSAI_MS)) || dm.duree * 60e3; } }
  if (essai) {
    config = { role: 'principal', partage: false };
    await lancerPrincipal();
    setInterval(() => {
      if (Date.now() < essaiFin) return;
      utilisateur = null; demarrerBase(); api._poste_principal({ id: 'principal', nom: os.hostname() });
      fenetre?.webContents.reload();
    }, 1000).unref();
    creerFenetre();
    return;
  }
  try { config = JSON.parse(fs.readFileSync(fichierConfig(), 'utf8')); } catch { config = null; }
  // Installation d'une ancienne version : la base existe déjà, ce PC est le principal.
  if (!config && fs.existsSync(fichierBase())) { config = { role: 'principal', port: 5174, partage: false }; ecrireConfig(); }
  if (config?.role === 'principal') { await lancerPrincipal(); demarrerTaches(); }
  if (config?.role === 'poste') { setInterval(() => void surveillerPoste(), 60e3).unref(); setTimeout(() => void surveillerPoste(), 15e3).unref(); }
  creerFenetre();
});
app.on('window-all-closed', () => { arreterReseau(); app.quit(); });
