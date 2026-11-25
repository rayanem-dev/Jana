// Matériel du poste : impression directe (ESC/POS), tiroir-caisse, afficheur client, balance.
// Windows : impression « brute » via l'API du spouleur (winspool) et ports COM ; aucun module natif.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const win = process.platform === 'win32';

// Script PowerShell : envoie les octets d'un fichier tels quels à une imprimante Windows (spouleur, type RAW).
export const SCRIPT_RAW = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class JanaRaw {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", EntryPoint="OpenPrinterW", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint="StartDocPrinterW", SetLastError=true, CharSet=CharSet.Unicode)] static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static string Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "Imprimante introuvable : " + printer;
    try {
      DOCINFO di = new DOCINFO(); di.pDocName = "Jana"; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) return "Impossible de démarrer l'impression";
      StartPagePrinter(h); int w;
      bool ok = WritePrinter(h, data, data.Length, out w);
      EndPagePrinter(h); EndDocPrinter(h);
      return ok ? "" : "Échec d'écriture vers l'imprimante";
    } finally { ClosePrinter(h); }
  }
}
"@
$r = [JanaRaw]::Send($env:JANA_IMPRIMANTE, [IO.File]::ReadAllBytes($env:JANA_FICHIER))
if ($r -ne '') { [Console]::Error.WriteLine($r); exit 2 }
`;

/** Envoie des octets bruts (ESC/POS) à l'imprimante. Variable JANA_IMPRESSION_FICHIER : écrit dans un fichier (essais). */
export function imprimerBrut(imprimante, octets) {
  return new Promise((ok, ko) => {
    if (process.env.JANA_IMPRESSION_FICHIER) { fs.appendFileSync(process.env.JANA_IMPRESSION_FICHIER, octets); return ok(); }
    const f = path.join(os.tmpdir(), `jana-${randomUUID()}.bin`);
    fs.writeFileSync(f, octets);
    const fin = (e) => { fs.rmSync(f, { force: true }); e ? ko(e) : ok(); };
    if (win) {
      const enc = Buffer.from(SCRIPT_RAW, 'utf16le').toString('base64');
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { env: { ...process.env, JANA_IMPRIMANTE: imprimante, JANA_FICHIER: f }, windowsHide: true, timeout: 20000 }, (e, _o, err) => fin(e ? new Error(String(err || e.message).trim()) : null));
    } else {
      const p = spawn('lp', ['-d', imprimante, '-o', 'raw', f]);
      p.on('error', (e) => fin(e)); p.on('exit', (c) => fin(c ? new Error('Impression refusée') : null));
    }
  });
}

// ----- Ports série (afficheur client, balance) -----
const chemin = (port) => (win ? `\\\\.\\${port}` : port);
export function configurerPort(port, baud = 9600) {
  return new Promise((ok) => {
    const [cmd, args] = win ? ['mode', [port, `BAUD=${baud}`, 'PARITY=n', 'DATA=8', 'STOP=1']] : ['stty', ['-F', port, String(baud), 'cs8', '-cstopb', '-parenb', 'raw', '-echo']];
    execFile(cmd, args, { windowsHide: true, timeout: 5000, shell: win }, () => ok());
  });
}
export async function ecrirePort(port, baud, octets) {
  if (process.env.JANA_SERIE_FICHIER) { fs.appendFileSync(process.env.JANA_SERIE_FICHIER, octets); return; }
  await configurerPort(port, baud);
  fs.writeFileSync(chemin(port), octets);
}
/** Lit le port pendant `ms` millisecondes et renvoie le texte reçu (la balance émet en continu ou sur demande). */
export async function lirePort(port, baud, ms = 1200, requete = null) {
  if (process.env.JANA_SERIE_LECTURE) return fs.readFileSync(process.env.JANA_SERIE_LECTURE, 'utf8');
  await configurerPort(port, baud);
  return new Promise((ok, ko) => {
    let texte = '';
    const flux = fs.createReadStream(chemin(port), { encoding: 'latin1' });
    flux.on('data', (d) => { texte += d; });
    flux.on('error', (e) => ko(new Error(`Port ${port} inaccessible : ${e.message}`)));
    if (requete) { try { fs.writeFileSync(chemin(port), Buffer.from(requete, 'latin1')); } catch { /* balance continue */ } }
    setTimeout(() => { flux.destroy(); ok(texte); }, ms);
  });
}

/** Rend du HTML (ticket) dans une fenêtre invisible et renvoie l'image BGRA. */
export async function rendreHtml(BrowserWindow, { html, css = '', largeur = 512 }) {
  const w = new BrowserWindow({ show: false, width: largeur, height: 400, useContentSize: true, webPreferences: { sandbox: true, javascript: true, offscreen: false } });
  try {
    const page = `<!doctype html><meta charset="utf-8"><style>${css}
html,body{margin:0;background:#fff;color:#000}
body{width:${largeur}px}
.impression{display:block!important;width:${largeur}px!important;box-sizing:border-box;padding:4px;font-size:15px!important}
.impression h1{font-size:20px!important}</style><body>${html}</body>`;
    await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
    const hauteur = await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)');
    w.setContentSize(largeur, Math.max(40, Math.min(hauteur, 6000)));
    await new Promise((r) => setTimeout(r, 120));
    const img = await w.webContents.capturePage();
    // Écran à mise à l'échelle (125 %, 150 %) : on ramène l'image à la largeur exacte de l'imprimante.
    const n = img.getSize().width !== largeur ? img.resize({ width: largeur, quality: 'best' }) : img;
    const { width, height } = n.getSize();
    return { largeur: width, hauteur: height, bgra: n.toBitmap() };
  } finally { w.destroy(); }
}
