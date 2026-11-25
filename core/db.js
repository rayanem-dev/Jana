import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { MIGRATIONS } from './schema.js';

export function hashMdp(mdp) {
  const sel = randomBytes(16).toString('hex');
  return `${sel}:${scryptSync(String(mdp), sel, 32).toString('hex')}`;
}

export function verifMdp(mdp, stocke) {
  const [sel, h] = String(stocke).split(':');
  if (!sel || !h) return false;
  const a = Buffer.from(h, 'hex');
  const b = scryptSync(String(mdp), sel, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}

let compteurPoints = 0;

/** Exécute fn dans une transaction (imbriquable : un point de sauvegarde sert si une transaction est déjà ouverte). */
export function transaction(db, fn) {
  const imbrique = db.isTransaction;
  const nom = `sp${++compteurPoints}`;
  db.exec(imbrique ? `SAVEPOINT ${nom}` : 'BEGIN');
  try {
    const r = fn();
    db.exec(imbrique ? `RELEASE ${nom}` : 'COMMIT');
    return r;
  } catch (e) {
    db.exec(imbrique ? `ROLLBACK TO ${nom}; RELEASE ${nom}` : 'ROLLBACK');
    throw e;
  }
}

/**
 * Ouvre (et migre) la base. Avec `premierDemarrage`, une base toute neuve ne contient aucun compte :
 * l'assistant d'installation crée l'administrateur (plus de compte admin/admin par défaut).
 */
export function ouvrirBase(chemin = ':memory:', { premierDemarrage = false } = {}) {
  const db = new DatabaseSync(chemin);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const neuve = db.prepare('PRAGMA user_version').get().user_version === 0;
  migrer(db);
  if (neuve && premierDemarrage) {
    db.exec("DELETE FROM users; INSERT INTO parametres (cle, valeur) VALUES ('installation', 'attente') ON CONFLICT(cle) DO UPDATE SET valeur = 'attente'");
  }
  return db;
}

function migrer(db) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]);
      if (v === 0) amorcer(db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Données de départ : un compte administrateur, la TVA algérienne, un dépôt, une caisse. */
function amorcer(db) {
  db.prepare('INSERT INTO users (login, mdp, nom, role) VALUES (?,?,?,?)')
    .run('admin', hashMdp('admin'), 'Administrateur', 'admin');
  for (const [l, t] of [['Exonéré', 0], ['TVA 9 %', 9], ['TVA 19 %', 19]]) {
    db.prepare('INSERT INTO tva (libelle, taux) VALUES (?,?)').run(l, t);
  }
  db.prepare('INSERT INTO depots (nom_fr, nom_ar) VALUES (?,?)').run('Dépôt principal', 'المخزن الرئيسي');
  db.prepare('INSERT INTO comptes (nom_fr, nom_ar, type) VALUES (?,?,?)').run('Caisse', 'الصندوق', 'C');
  const p = db.prepare('INSERT INTO parametres (cle, valeur) VALUES (?,?)');
  for (const [k, v] of [
    ['societe_nom', 'Ma société'], ['societe_adresse', ''], ['societe_tel', ''],
    ['societe_mf', ''], ['societe_rc', ''], ['societe_ai', ''], ['societe_nis', ''],
    ['devise', 'DA'], ['timbre_taux', '1'], ['timbre_min', '5'], ['timbre_max', '2500'],
    ['langue', 'fr'], ['theme', 'clair'],
  ]) p.run(k, v);
}
