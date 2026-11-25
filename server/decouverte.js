// Découverte du serveur sur le réseau local : le PC principal répond à une question diffusée en UDP,
// les postes la posent et affichent les magasins trouvés (aucun code à saisir).
import dgram from 'node:dgram';
import os from 'node:os';

export const PORT_DECOUVERTE = 41234;
const QUESTION = 'JANA?';

/** Répond aux postes qui cherchent. `infos()` renvoie { nom, port, version }. */
export function repondreDecouverte({ infos, portUdp = PORT_DECOUVERTE, host = '0.0.0.0' }) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('message', (msg, rinfo) => {
    if (msg.toString() !== QUESTION) return;
    sock.send(JSON.stringify({ jana: 1, ...infos() }), rinfo.port, rinfo.address);
  });
  sock.on('error', () => { /* port UDP occupé : la saisie manuelle reste possible */ });
  return new Promise((ok) => {
    sock.once('listening', () => ok({ port: sock.address().port, fermer: () => new Promise((f) => sock.close(() => f())) }));
    sock.once('error', () => ok({ port: 0, fermer: () => Promise.resolve() }));
    sock.bind(portUdp, host);
  });
}

/** Adresses de diffusion de chaque carte réseau (ex. 192.168.1.255). */
export function adressesDiffusion() {
  const r = new Set(['255.255.255.255']);
  for (const i of Object.values(os.networkInterfaces()).flat()) {
    if (!i || i.family !== 'IPv4' || i.internal) continue;
    const a = i.address.split('.').map(Number); const m = i.netmask.split('.').map(Number);
    r.add(a.map((x, k) => (x | (~m[k] & 255))).join('.'));
  }
  return [...r];
}

/** Cherche les serveurs Jana : renvoie [{ nom, version, url }]. */
export function chercherServeurs({ portUdp = PORT_DECOUVERTE, delai = 1500, adresses = adressesDiffusion() } = {}) {
  return new Promise((ok) => {
    const sock = dgram.createSocket('udp4');
    const trouves = new Map();
    sock.on('message', (msg, rinfo) => {
      try {
        const d = JSON.parse(msg.toString());
        if (d.jana !== 1 || !d.port) return;
        const url = `https://${rinfo.address}:${d.port}`;
        trouves.set(url, { nom: String(d.nom || ''), version: String(d.version || ''), empreinte: String(d.empreinte || ''), url });
      } catch { /* réponse étrangère ignorée */ }
    });
    sock.on('error', () => { try { sock.close(); } catch { /* déjà fermé */ } ok([...trouves.values()]); });
    sock.bind(0, () => {
      sock.setBroadcast(true);
      for (const a of adresses) sock.send(QUESTION, portUdp, a, () => undefined);
      setTimeout(() => { try { sock.close(); } catch { /* déjà fermé */ } ok([...trouves.values()]); }, delai);
    });
  });
}
