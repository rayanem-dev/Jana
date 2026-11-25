import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { demarrerServeur } from '../server/serveur.js';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { repondreDecouverte, chercherServeurs } from '../server/decouverte.js';
import { sauvegarder as faireSauvegarde, listerSauvegardes, sauvegardeDuJourManquante } from '../core/sauvegarde.js';
import { verifierIntegrite } from '../core/integrite.js';
import { CLE_PUBLIQUE } from '../core/cle-publique.js';
import { empreinteMachine } from '../core/licence.js';
import { amorcerDemo } from '../core/demo.js';
import { creerGestionnaire } from './licence.js';
import { creerHorsLigne } from './horsligne.js';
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
const essai = lireMode() === 'essai';
const DUREE_ESSAI = (!app.isPackaged && Number(process.env.JANA_ESSAI_MS)) || 20 * 60e3;   // la variable n'agit qu'en développement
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
  return { nom: api.installation_etat().magasin, version: app.getVersion(), empreinte: certificat().empreinte, installateur: i ? { version: i.version, sha256: i.sha256, taille: i.taille } : null };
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
    return { joignable: true, nom: d.nom || '', versionServeur: d.version || '', versionLocale: app.getVersion(), versionDifferente: !!d.version && d.version !== app.getVersion(), installateur: d.installateur || null };
  } catch (e) { return { joignable: false, versionLocale: app.getVersion(), erreur: messageReseau(e) }; }
}

ipcMain.handle('hors_ligne_etat', async () => {
  if (config?.role !== 'poste') return { hors: false, retour: false, en_attente: 0, conflits: [] };
  const m = modulePoste(); await m.verifierRetour(); return m.etat();
});
ipcMain.handle('hors_ligne_acquitter', () => (config?.role === 'poste' ? modulePoste().acquitter() : false));
ipcMain.handle('essai_etat', () => ({ essai, fin: essaiFin, duree: DUREE_ESSAI }));
ipcMain.handle('licence_activer', async (_e, code) => {
  if (!estAdmin() || !gestionnaireLicence) return { erreur: 'À faire sur le PC principal, par un administrateur' };
  try { return { ok: await gestionnaireLicence.activer(code) }; } catch (e) { return { erreur: e.message }; }
});
ipcMain.handle('licence_verifier', async () => {
  if (!estAdmin() || !gestionnaireLicence) return { erreur: 'À faire sur le PC principal, par un administrateur' };
  try { return { ok: await gestionnaireLicence.verifier() }; } catch (e) { return { erreur: `Vérification impossible : ${e.message}` }; }
});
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
    return { ok: api[methode](args || {}, utilisateur) };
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
ipcMain.handle('installer_mise_a_jour', async () => {
  if (config?.role !== 'poste') return { erreur: 'Réservé aux postes' };
  const e = await etatServeur();
  if (!e.joignable) return { erreur: e.erreur };
  if (!e.installateur) return { erreur: 'Le serveur n\'a pas encore reçu la nouvelle version : demandez à l\'administrateur de la mettre à disposition (Paramètres → Réseau).' };
  const f = path.join(os.tmpdir(), `Jana-Setup-${e.installateur.version}.exe`);
  try {
    const r = await requeteEpinglee({ url: `${config.serveur}/api/installateur`, methode: 'GET', empreinte: config.empreinte, fichier: f, delai: 15 * 60e3 });
    if (r.statut !== 200 || r.sha256 !== e.installateur.sha256) { fs.rmSync(f, { force: true }); return { erreur: 'Fichier de mise à jour corrompu : réessayez.' }; }
  } catch (x) { return { erreur: messageReseau(x) }; }
  await shell.openPath(f);
  setTimeout(() => app.quit(), 800);
  return { ok: true };
});
// Principal : met l'installateur de la nouvelle version à disposition des postes.
ipcMain.handle('installateur_publier', async () => {
  if (!estAdmin() || essai) return { erreur: 'Accès refusé' };
  const r = await dialog.showOpenDialog(fenetre, { filters: [{ name: 'Installateur Jana', extensions: ['exe'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const m = /(\d+\.\d+\.\d+)/.exec(path.basename(r.filePaths[0]));
  if (!m) return { erreur: 'Le nom du fichier doit contenir la version (ex. Jana-Setup-0.4.0.exe)' };
  fs.rmSync(dossierMaj(), { recursive: true, force: true }); fs.mkdirSync(dossierMaj(), { recursive: true });
  const fichier = `Jana-Setup-${m[1]}.exe`;
  fs.copyFileSync(r.filePaths[0], path.join(dossierMaj(), fichier));
  const buf = fs.readFileSync(path.join(dossierMaj(), fichier));
  fs.writeFileSync(path.join(dossierMaj(), 'meta.json'), JSON.stringify({ version: m[1], fichier, sha256: createHash('sha256').update(buf).digest('hex'), taille: buf.length }));
  return { ok: { version: m[1] } };
});
ipcMain.handle('installateur_etat', () => { const i = installateurPublie(); return i ? { version: i.version, taille: i.taille } : null; });

// ----- Sauvegarde automatique quotidienne (30 copies) + copie dans un second dossier (autre disque, clé USB) -----
const dossierSauv = () => path.join(app.getPath('userData'), 'sauvegardes');
const dossierExtra = () => config?.sauvegarde?.dossier || '';
let erreurSauvegarde = '';
function sauvegardeAuto(force = false) {
  if (!estPrincipal() || !db || essai) return;
  erreurSauvegarde = '';
  for (const d of [dossierSauv(), dossierExtra()].filter(Boolean)) {
    try { if (force || sauvegardeDuJourManquante(d)) faireSauvegarde(db, d, { garder: 30 }); } catch (e) { erreurSauvegarde = `${d} : ${e.message}`; }
  }
}
// Tâches périodiques du PC principal : sauvegarde du jour, vérification de la licence (toutes les heures).
let tachesDemarrees = false;
function demarrerTaches() {
  if (tachesDemarrees) return; tachesDemarrees = true;
  sauvegardeAuto();
  setInterval(() => { sauvegardeAuto(); void gestionnaireLicence?.tictac(); }, 3600e3).unref();
}
const etatSauvegarde = () => ({ dossier: dossierSauv(), extra: dossierExtra(), liste: listerSauvegardes(dossierSauv()), listeExtra: dossierExtra() ? listerSauvegardes(dossierExtra()) : [], erreur: erreurSauvegarde });
ipcMain.handle('sauvegarde_etat', () => (estAdmin() && !essai ? etatSauvegarde() : { erreur: 'Accès refusé' }));
ipcMain.handle('sauvegarde_maintenant', () => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
  erreurSauvegarde = '';
  for (const d of [dossierSauv(), dossierExtra()].filter(Boolean)) {
    try { faireSauvegarde(db, d, { garder: 30, manuelle: true }); } catch (e) { erreurSauvegarde = `${d} : ${e.message}`; }
  }
  return etatSauvegarde();
});
ipcMain.handle('sauvegarde_dossier', async (_e, effacer) => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
  if (effacer) { delete config.sauvegarde; ecrireConfig(); return etatSauvegarde(); }
  const r = await dialog.showOpenDialog(fenetre, { properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return etatSauvegarde();
  config.sauvegarde = { dossier: r.filePaths[0] }; ecrireConfig();
  sauvegardeAuto(true);
  return etatSauvegarde();
});
ipcMain.handle('sauvegarde_restaurer', async (_e, { fichier, extra }) => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
  const d = extra ? dossierExtra() : dossierSauv();
  const src = path.join(d, path.basename(String(fichier || '')));
  if (!d || !listerSauvegardes(d).some((x) => x.fichier === path.basename(src))) return { erreur: 'Sauvegarde introuvable' };
  faireSauvegarde(db, dossierSauv(), { garder: 30, manuelle: true });      // filet de sécurité avant de remplacer
  await arreterReseau();
  db.close();
  for (const suf of ['', '-wal', '-shm']) fs.rmSync(fichierBase() + suf, { force: true });
  fs.copyFileSync(src, fichierBase());
  app.relaunch(); app.exit(0);
  return { ok: true };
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

app.whenReady().then(async () => {
  // Intégrité : l'installateur embarque les empreintes de tous ses fichiers ; une modification est refusée.
  if (app.isPackaged) {
    let ecarts = ['empreintes absentes'];
    try { ecarts = verifierIntegrite(path.join(dossier, '..'), JSON.parse(fs.readFileSync(path.join(dossier, 'integrite.json'), 'utf8'))); } catch { /* ecarts garde la valeur d'erreur */ }
    if (ecarts.length) { dialog.showErrorBox('Jana', 'Les fichiers de l\'application ont été modifiés ou sont incomplets. Réinstallez Jana.'); app.exit(1); return; }
  }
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
  creerFenetre();
});
app.on('window-all-closed', () => { arreterReseau(); app.quit(); });
