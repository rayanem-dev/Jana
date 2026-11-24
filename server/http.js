// Serveur HTTP : expose la même API que l'application de bureau.
// Sert à tester l'interface dans un navigateur et de base à une version en ligne.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5174);
const DB = process.env.GC_DB || path.join(racine, 'donnees', 'gestion.db');
if (DB !== ':memory:') fs.mkdirSync(path.dirname(DB), { recursive: true });
const api = creerApi(ouvrirBase(DB));
const sessions = new Map();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const lireCorps = (req) => new Promise((ok, ko) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 5e6) { req.destroy(); ko(new Error('Corps trop gros')); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { ko(new Error('JSON invalide')); } });
});

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    const methode = url.pathname.slice(5);
    const envoyer = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    try {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      const args = await lireCorps(req);
      if (methode === 'login') {
        const u = api.login(args); const t = randomBytes(24).toString('hex'); sessions.set(t, u);
        return envoyer(200, { ok: u, token: t });
      }
      if (methode === 'logout') { sessions.delete(token); return envoyer(200, { ok: true }); }
      if (methode === 'session') return envoyer(200, { ok: sessions.get(token) || null });
      if (!sessions.has(token) && methode !== 'types_documents') return envoyer(401, { erreur: 'Non connecté' });
      if (typeof api[methode] !== 'function') return envoyer(404, { erreur: 'Méthode inconnue' });
      return envoyer(200, { ok: api[methode](args, sessions.get(token)) });
    } catch (e) { return envoyer(400, { erreur: e.message }); }
  }
  // Fichiers statiques de l'interface construite
  let f = path.normalize(path.join(racine, 'dist', url.pathname === '/' ? 'index.html' : url.pathname));
  if (!f.startsWith(path.join(racine, 'dist')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(racine, 'dist', 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('Lancez « npm run build » d\'abord.'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`GestionCommerciale : http://localhost:${PORT}`));
