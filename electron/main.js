import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { demarrerServeur } from '../server/serveur.js';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { repondreDecouverte, chercherServeurs } from '../server/decouverte.js';

const dossier = path.dirname(fileURLToPath(import.meta.url));
let db; let api; let utilisateur = null; let fenetre; let reseau = null; let decouverte = null;
let config = null;       // { role: 'principal' | 'poste', serveur?, port?, partage? }
let jeton = '';          // session auprès du serveur (rôle poste)
const fichierConfig = () => path.join(app.getPath('userData'), 'config.json');
const fichierBase = () => path.join(app.getPath('userData'), 'gestion.db');
const ecrireConfig = () => fs.writeFileSync(fichierConfig(), JSON.stringify(config, null, 2));
const estPrincipal = () => config?.role === 'principal';
const estAdmin = () => estPrincipal() && utilisateur?.role === 'admin';
const URL_SERVEUR = /^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?$/;
const INTROUVABLE = 'Serveur introuvable : vérifiez que le PC principal est allumé et que Jana y est ouvert. / تعذّر الوصول إلى الخادم: تأكد من تشغيل الجهاز الرئيسي وفتح جنى عليه.';

function demarrerBase() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  db = ouvrirBase(fichierBase(), { premierDemarrage: true });
  api = creerApi(db);
}

async function lancerPrincipal() {
  demarrerBase();
  if (config.partage) { try { await demarrerReseau(config.port || 5174); } catch { /* l'onglet Réseau affiche l'état */ } }
}

async function demarrerReseau(port) {
  reseau = await demarrerServeur({
    api, port: Number(port) || 5174, host: '0.0.0.0', racine: path.join(dossier, '..', 'dist'),
    identite: () => ({ nom: api.installation_etat().magasin, version: app.getVersion() }),
  });
  decouverte = await repondreDecouverte({ infos: () => ({ nom: api.installation_etat().magasin, port: reseau.port, version: app.getVersion() }) });
}
async function arreterReseau() {
  if (decouverte) { await decouverte.fermer(); decouverte = null; }
  if (reseau) { await reseau.fermer(); reseau = null; }
}

// Poste : les appels de l'interface sont transmis au serveur du magasin.
async function appelDistant(methode, args) {
  try {
    const r = await fetch(`${config.serveur}/api/${methode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}`, 'X-Poste': os.hostname() },
      body: JSON.stringify(args || {}),
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json();
    if (d.token) jeton = d.token;
    if (methode === 'logout') { jeton = ''; utilisateur = null; }
    if (methode === 'login' && d.ok) utilisateur = d.ok;
    if (r.status === 401) { jeton = ''; utilisateur = null; }
    return d;
  } catch { return { erreur: INTROUVABLE }; }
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
ipcMain.handle('demarrage', () => ({ role: config?.role || null, serveur: config?.serveur || '', ordinateur: os.hostname() }));
ipcMain.handle('configurer', async (_e, { role, serveur, partage }) => {
  if (config) return { erreur: 'Ce PC est déjà configuré' };
  if (role === 'principal') {
    config = { role, port: 5174, partage: partage !== false };
    ecrireConfig();
    await lancerPrincipal();
    return { ok: true };
  }
  if (role === 'poste') {
    if (!URL_SERVEUR.test(String(serveur || ''))) return { erreur: 'Adresse du serveur invalide' };
    config = { role, serveur };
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
    const d = await (await fetch(`${url}/api/identite`, { signal: AbortSignal.timeout(3000) })).json();
    if (d.app !== 'jana') return { erreur: 'Ce n\'est pas un serveur Jana' };
    return { ok: { nom: d.nom || '', version: d.version || '' } };
  } catch { return { erreur: INTROUVABLE }; }
});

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
const etatReseau = () => (reseau ? { actif: true, port: reseau.port, urls: adressesLocales().map((a) => `http://${a}:${reseau.port}`) } : { actif: false, port: 0, urls: [] });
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
