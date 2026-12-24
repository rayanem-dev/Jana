// Serveur HTTP de GestionCommerciale : même API que l'application de bureau, avec sessions.
// Sert à plusieurs caisses sur un même réseau local (un PC garde la base), aux tests dans un navigateur et à une version en ligne.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };
// Méthodes accessibles depuis l'application web (module « appweb ») : liste blanche, les droits de chaque profil s'appliquent en plus.
const METHODES_APPWEB = new Set(['mon_acces', 'pos_session', 'analyse_tableau', 'rapport_stock_ruptures', 'rapport_peremptions', 'reappro_instance', 'articles_liste', 'depots_liste', 'inventaires_liste', 'inventaire_ouvrir', 'inventaire_compter', 'inventaire_lire', 'inventaire_cloturer']);
const SECURITE = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

export function demarrerServeur({ api, identite = null, tls = null, version = null, installateur = null, port = 5174, host = '127.0.0.1', racine, dureeSession = 12 * 3600e3, essaisMax = 8, fenetreEssais = 5 * 60e3 }) {
  const sessions = new Map();   // jeton -> { user, poste, ip, debut, derniere }
  const echecs = new Map();     // ip -> [horodatages]
  const sessionsWeb = new Map(); // application web : jeton -> { user, ip, derniere } (ne prend pas de place de poste)
  const prixAcces = new Map();  // ip -> [horodatages] (vérificateur de prix)
  const dist = racine ? path.resolve(racine) : null;

  const lireCorps = (req) => new Promise((ok, ko) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 5e6) { req.destroy(); ko(new Error('Corps trop gros')); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { ko(new Error('JSON invalide')); } });
  });
  const listePostes = (moi = null) => [...sessions].map(([id, x]) => ({ id: id.slice(0, 8), login: x.user.login, nom: x.user.nom, role: x.user.role, poste: x.poste, ip: x.ip, debut: new Date(x.debut).toISOString(), derniere: new Date(x.derniere).toISOString(), moi: x === moi }));
  const nettoyer = () => { const t = Date.now(); for (const [k, s] of sessions) if (t - s.derniere > dureeSession) sessions.delete(k); };
  const bloque = (ip) => { const t = Date.now(); const l = (echecs.get(ip) || []).filter((x) => t - x < fenetreEssais); echecs.set(ip, l); return l.length >= essaisMax; };

  const gestionnaire = async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress || '';
    const envoyer = (code, o, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...SECURITE, ...extra }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const methode = url.pathname.slice(5);
      try {
        nettoyer();
        if (methode.startsWith('_')) return envoyer(404, { erreur: 'Méthode inconnue' });
        const vPoste = req.headers['x-version'];
        if (version && vPoste && vPoste !== version) return envoyer(426, { code: 'VERSION', version, erreur: `Version différente : le serveur est en ${version}, ce poste en ${vPoste}. Mettez ce poste à jour.` });
        const jeton = (req.headers.authorization || '').replace('Bearer ', '');
        const args = await lireCorps(req);
        if (methode === 'login') {
          if (bloque(ip)) return envoyer(429, { erreur: 'Trop d\'essais : réessayez dans quelques minutes' });
          let u;
          try { u = api.login(args); } catch (e) { echecs.get(ip).push(Date.now()); throw e; }
          const ipPropre = ip.replace(/^::ffff:/, '');
          const posteId = String(req.headers['x-poste-id'] || `nav-${ipPropre}`).slice(0, 64);
          const posteNom = String(req.headers['x-poste'] || args.poste || `Navigateur ${ipPropre}`).slice(0, 60);
          api._poste_connexion({ id: posteId, nom: posteNom, ip: ipPropre, version: String(req.headers['x-version'] || '').slice(0, 20) || null });   // refus clair si plus de place
          const t = randomBytes(24).toString('hex');
          sessions.set(t, { posteId, user: u, poste: String(req.headers['x-poste'] || args.poste || '').slice(0, 40), ip, debut: Date.now(), derniere: Date.now() });
          return envoyer(200, { ok: u, token: t });
        }
        if (methode === 'logout') { sessions.delete(jeton); return envoyer(200, { ok: true }); }
        const s = sessions.get(jeton);
        if (methode === 'session') {
          if (s) { try { api._poste_verifier(s.posteId); s.derniere = Date.now(); } catch (e) { sessions.delete(jeton); return envoyer(200, { ok: null, erreur: e.message }); } }
          return envoyer(200, { ok: s ? s.user : null });
        }
        if (!s) return envoyer(401, { erreur: 'Non connecté' });
        try { api._poste_verifier(s.posteId); } catch (e) { sessions.delete(jeton); return envoyer(401, { erreur: e.message, code: 'POSTE' }); }
        s.derniere = Date.now();
        if (methode === 'postes_connectes') {
          if (s.user.role !== 'admin') return envoyer(400, { erreur: 'Accès refusé' });
          return envoyer(200, { ok: listePostes(s) });
        }
        if (methode === 'deconnecter_poste') {
          if (s.user.role !== 'admin') return envoyer(400, { erreur: 'Accès refusé' });
          for (const [id] of sessions) if (id.startsWith(String(args.id)) && sessions.get(id) !== s) sessions.delete(id);
          return envoyer(200, { ok: true });
        }
        if (typeof api[methode] !== 'function') return envoyer(404, { erreur: 'Méthode inconnue' });
        return envoyer(200, { ok: api._exposer(methode, args, s.user) });
      } catch (e) { return envoyer(400, { erreur: e.message }); }
    }
    // Carte d'identité publique (nom du magasin, version) : sert aux postes pour reconnaître le serveur.
    if (req.method === 'GET' && url.pathname === '/api/identite') return envoyer(200, { app: 'jana', version, ...(identite ? identite() : {}) });
    // Vérificateur de prix : page de libre-service (tablette, borne) ; lecture seule, aucune donnée confidentielle, limitée par adresse.
    if (req.method === 'GET' && (url.pathname === '/prix-api' || url.pathname === '/prix')) {
      if (String(api._param('verificateur_prix')) === '0') { res.writeHead(404, SECURITE); return res.end(); }
      if (url.pathname === '/prix-api') {
        const t = Date.now(); const l = (prixAcces.get(ip) || []).filter((x) => t - x < 60e3); l.push(t); prixAcces.set(ip, l);
        if (l.length > 90) return envoyer(429, { erreur: 'Trop de requêtes' });
        return envoyer(200, api._prix_public(url.searchParams.get('code')));
      }
      const pf = dist && path.join(dist, 'prix.html');
      if (!pf || !fs.existsSync(pf)) { res.writeHead(404, SECURITE); return res.end('Page non construite.'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITE, 'Cache-Control': 'no-store' });
      return fs.createReadStream(pf).pipe(res);
    }
    // Application web (module « appweb », à activer dans Paramètres → Modules) : tableau de bord du gérant, session de l'employé, stock et lecteur de prix sur téléphone.
    if (url.pathname === '/m' || url.pathname === '/m/' || url.pathname.startsWith('/m-api/')) {
      if (!api._module_actif('appweb')) { res.writeHead(404, SECURITE); return res.end(); }
      if (req.method === 'GET' && !url.pathname.startsWith('/m-api/')) {
        const pf = dist && path.join(dist, 'm.html');
        if (!pf || !fs.existsSync(pf)) { res.writeHead(404, SECURITE); return res.end('Page non construite.'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITE, 'Cache-Control': 'no-store' });
        return fs.createReadStream(pf).pipe(res);
      }
      if (req.method !== 'POST') { res.writeHead(405, SECURITE); return res.end(); }
      const methode = url.pathname.slice(7);
      try {
        const t0 = Date.now(); for (const [k, x] of sessionsWeb) if (t0 - x.derniere > dureeSession) sessionsWeb.delete(k);
        const jeton = (req.headers.authorization || '').replace('Bearer ', '');
        const args = await lireCorps(req);
        if (methode === 'login') {
          if (bloque(ip)) return envoyer(429, { erreur: 'Trop d\'essais : réessayez dans quelques minutes' });
          let u;
          try { u = api.login(args); } catch (e) { echecs.get(ip).push(Date.now()); throw e; }
          const t = randomBytes(24).toString('hex');
          sessionsWeb.set(t, { user: u, ip, derniere: Date.now() });
          return envoyer(200, { ok: u, token: t });
        }
        if (methode === 'logout') { sessionsWeb.delete(jeton); return envoyer(200, { ok: true }); }
        const s = sessionsWeb.get(jeton);
        if (methode === 'session') { if (s) s.derniere = Date.now(); return envoyer(200, { ok: s ? s.user : null }); }
        if (!s) return envoyer(401, { erreur: 'Non connecté' });
        s.derniere = Date.now();
        if (methode === 'prix') {   // lecteur de prix pour tout utilisateur connecté (lecture seule, sans stock ni coût)
          const l = (prixAcces.get(ip) || []).filter((x) => t0 - x < 60e3); l.push(t0); prixAcces.set(ip, l);
          if (l.length > 90) return envoyer(429, { erreur: 'Trop de requêtes' });
          return envoyer(200, { ok: api._prix_public(args.code) });
        }
        if (!METHODES_APPWEB.has(methode) || typeof api[methode] !== 'function') return envoyer(404, { erreur: 'Méthode inconnue' });
        return envoyer(200, { ok: api._exposer(methode, args, s.user) });
      } catch (e) { return envoyer(400, { erreur: e.message }); }
    }
    // Installateur de la nouvelle version, téléchargé par les postes depuis le serveur (empreinte vérifiée par le poste).
    if (req.method === 'GET' && url.pathname === '/api/installateur') {
      const inst = installateur ? installateur() : null;
      if (!inst || !fs.existsSync(inst.chemin)) { res.writeHead(404, SECURITE); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(inst.chemin).size, ...SECURITE });
      return fs.createReadStream(inst.chemin).pipe(res);
    }
    if (String(api._param('acces_navigateur')) === '0') { res.writeHead(404, SECURITE); return res.end(); }
    if (!dist) { res.writeHead(404, SECURITE); return res.end(); }
    let f = path.normalize(path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404, SECURITE); return res.end('Interface non construite.'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', ...SECURITE });
    fs.createReadStream(f).pipe(res);
  };
  const serveur = tls ? https.createServer({ key: tls.cle, cert: tls.cert }, gestionnaire) : http.createServer(gestionnaire);

  return new Promise((ok, ko) => {
    serveur.once('error', ko);
    serveur.listen(port, host, () => {
      const p = serveur.address().port;
      ok({ port: p, host, sessions: () => sessions.size, sessionsWeb: () => sessionsWeb.size, postes: () => listePostes(), fermer: () => new Promise((f) => { serveur.closeAllConnections?.(); serveur.close(() => f()); }) });
    });
  });
}
