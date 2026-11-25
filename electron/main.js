import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { demarrerServeur } from '../server/serveur.js';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { repondreDecouverte, chercherServeurs } from '../server/decouverte.js';
import { genererCertificat } from '../server/certificat.js';
import { requeteEpinglee } from '../server/epingle.js';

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

function demarrerBase() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  db = ouvrirBase(fichierBase(), { premierDemarrage: true });
  api = creerApi(db);
}

async function lancerPrincipal() {
  demarrerBase();
  api._poste_principal({ id: 'principal', nom: os.hostname() });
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
  } catch (e) { return { erreur: messageReseau(e) }; }
}

/** État du serveur vu par ce poste : joignable ? même version ? mise à jour disponible sur le serveur ? */
async function etatServeur() {
  try {
    const r = await requeteEpinglee({ url: `${config.serveur}/api/identite`, methode: 'GET', empreinte: config.empreinte, delai: 4000 });
    const d = JSON.parse(r.corps);
    return { joignable: true, nom: d.nom || '', versionServeur: d.version || '', versionLocale: app.getVersion(), versionDifferente: !!d.version && d.version !== app.getVersion(), installateur: d.installateur || null };
  } catch (e) { return { joignable: false, versionLocale: app.getVersion(), erreur: messageReseau(e) }; }
}

ipcMain.handle('api', (_e, methode, args) => {
  if (config?.role === 'poste') return appelDistant(methode, args);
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
  if (config) return { erreur: 'Ce PC est déjà configuré' };
  if (role === 'principal') {
    config = { role, port: 5174, partage: partage !== false };
    ecrireConfig();
    await lancerPrincipal();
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
  if (!estAdmin()) return { erreur: 'Accès refusé' };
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

ipcMain.handle('sauvegarder', async () => {
  if (!estAdmin()) return { erreur: 'Accès refusé' };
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
  if (!estAdmin()) return { erreur: 'Accès refusé' };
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

ipcMain.handle('imprimer', () => { fenetre?.webContents.print({ silent: false, printBackground: true }); return true; });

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
  try { config = JSON.parse(fs.readFileSync(fichierConfig(), 'utf8')); } catch { config = null; }
  // Installation d'une ancienne version : la base existe déjà, ce PC est le principal.
  if (!config && fs.existsSync(fichierBase())) { config = { role: 'principal', port: 5174, partage: false }; ecrireConfig(); }
  if (config?.role === 'principal') await lancerPrincipal();
  creerFenetre();
});
app.on('window-all-closed', () => { arreterReseau(); app.quit(); });
