import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { demarrerServeur } from '../server/serveur.js';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

const dossier = path.dirname(fileURLToPath(import.meta.url));
let db; let api; let utilisateur = null; let fenetre; let reseau = null;

function demarrerBase() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  db = ouvrirBase(path.join(dir, 'gestion.db'));
  api = creerApi(db);
}

ipcMain.handle('api', (_e, methode, args) => {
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

ipcMain.handle('sauvegarder', async () => {
  if (!utilisateur || utilisateur.role !== 'admin') return { erreur: 'Accès refusé' };
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(fenetre, { defaultPath: `sauvegarde-jana-${stamp}.db`, filters: [{ name: 'Base Jana', extensions: ['db'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(app.getPath('userData'), 'gestion.db'), r.filePath);
  return { ok: true, fichier: r.filePath };
});

const adressesLocales = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
const etatReseau = () => (reseau ? { actif: true, port: reseau.port, urls: adressesLocales().map((a) => `http://${a}:${reseau.port}`) } : { actif: false, port: 0, urls: [] });
ipcMain.handle('reseau_etat', () => etatReseau());
ipcMain.handle('reseau_postes', () => (utilisateur?.role === 'admin' && reseau ? reseau.postes() : []));
ipcMain.handle('reseau_demarrer', async (_e, port) => {
  if (!utilisateur || utilisateur.role !== 'admin') return { erreur: 'Accès refusé' };
  if (reseau) return etatReseau();
  try {
    reseau = await demarrerServeur({ api, port: Number(port) || 5174, host: '0.0.0.0', racine: path.join(dossier, '..', 'dist') });
    return etatReseau();
  } catch (e) { return { erreur: e.code === 'EADDRINUSE' ? 'Ce port est déjà utilisé' : e.message }; }
});
ipcMain.handle('reseau_arreter', async () => {
  if (!utilisateur || utilisateur.role !== 'admin') return { erreur: 'Accès refusé' };
  if (reseau) { await reseau.fermer(); reseau = null; }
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

app.whenReady().then(() => { demarrerBase(); creerFenetre(); });
app.on('window-all-closed', () => { reseau?.fermer(); app.quit(); });
