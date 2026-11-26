// Postes (places) : chaque PC est identifié, garde sa place ; un absent depuis trop longtemps peut être remplacé.
import { transaction } from './db.js';

const H = 3600e3;
const iso = (t = Date.now()) => new Date(t).toISOString();

export function creerPostes(db, api, o) {
  const { autoriser, params, q, un, run, erreur } = o;
  const delaiH = () => Math.min(72, Math.max(1, Number(params().postes_delai_h) || 2));
  const journal = (type, poste, detail = '') => run('INSERT INTO postes_journal (date, type, poste, detail) VALUES (?,?,?,?)', iso(), type, poste, detail);
  const actifs = () => un("SELECT COUNT(*) AS n FROM postes WHERE statut = 'actif'").n;

  return {
    /** Le PC principal occupe toujours une place réservée. */
    _poste_principal({ id = 'principal', nom }) {
      const now = iso();
      if (un('SELECT 1 AS x FROM postes WHERE id = ?', id)) run("UPDATE postes SET nom = ?, derniere = ?, statut = 'actif', reserve = 1, principal = 1 WHERE id = ?", nom, now, id);
      else run('INSERT INTO postes (id, nom, statut, reserve, principal, premiere, derniere) VALUES (?,?,?,?,?,?,?)', id, nom, 'actif', 1, 1, now, now);
    },

    /** Appelé à chaque connexion d'un poste : attribue, retrouve ou remplace une place, ou refuse avec un message clair. */
    _poste_connexion({ id, nom, ip, version = null }) {
      id = String(id || '').slice(0, 64); nom = String(nom || 'Poste').slice(0, 60);
      if (!id) erreur('Poste non identifié');
      const places = api._lic.places;
      // Les refus sont notés au journal : l'erreur est donc levée après la validation de la transaction.
      const r = transaction(db, () => {
        const now = Date.now();
        const ex = un('SELECT * FROM postes WHERE id = ?', id);
        if (ex?.statut === 'actif') {
          run('UPDATE postes SET derniere = ?, ip = ?, nom = ?, version = ? WHERE id = ?', iso(now), ip || null, nom, version, id);
          return un('SELECT * FROM postes WHERE id = ?', id);
        }
        if (ex?.statut === 'attente') return { refus: 'Ce poste attend l\'approbation de l\'administrateur (Paramètres → Réseau).' };
        // Même nom d'ordinateur (réinstallation, nouveau disque) : le PC reprend sa propre place.
        const meme = un("SELECT * FROM postes WHERE nom = ? AND id <> ? AND statut = 'actif' AND principal = 0", nom, id);
        if (meme && !ex) {
          run('UPDATE postes SET id = ?, ip = ?, derniere = ?, version = ? WHERE id = ?', id, ip || null, iso(now), version, meme.id);
          journal('retour', nom, 'Ce PC reprend sa place (même nom d\'ordinateur)');
          return un('SELECT * FROM postes WHERE id = ?', id);
        }
        const auto = String(params().postes_auto) !== '0';
        let remplace = null;
        if (actifs() >= places) {
          remplace = un("SELECT * FROM postes WHERE statut = 'actif' AND reserve = 0 AND principal = 0 AND derniere < ? ORDER BY derniere ASC LIMIT 1", iso(now - delaiH() * H));
          if (!remplace) {
            journal('refus', nom, `Aucune place libre (${actifs()}/${places})`);
            return { refus: `Toutes les places sont prises (${actifs()}/${places}). Un poste absent depuis plus de ${delaiH()} h est remplacé automatiquement ; l'administrateur peut aussi libérer une place (Paramètres → Réseau).` };
          }
        }
        const statut = auto ? 'actif' : 'attente';
        if (ex) run('UPDATE postes SET statut = ?, nom = ?, ip = ?, derniere = ?, version = ?, remplace_par = NULL WHERE id = ?', statut, nom, ip || null, iso(now), version, id);
        else run('INSERT INTO postes (id, nom, ip, statut, premiere, derniere, version) VALUES (?,?,?,?,?,?,?)', id, nom, ip || null, statut, iso(now), iso(now), version);
        if (remplace) {
          run("UPDATE postes SET statut = 'remplace', remplace_par = ? WHERE id = ?", nom, remplace.id);
          journal('remplacement', nom, `Remplace ${remplace.nom} (absent depuis le ${remplace.derniere.slice(0, 16).replace('T', ' ')})`);
        } else journal(ex ? 'retour' : 'arrivee', nom, statut === 'attente' ? 'en attente d\'approbation' : '');
        if (!auto) return { refus: 'Ce poste attend l\'approbation de l\'administrateur (Paramètres → Réseau).' };
        return un('SELECT * FROM postes WHERE id = ?', id);
      });
      if (r.refus) erreur(r.refus);
      return r;
    },

    /** Contrôle à chaque appel : un poste remplacé est refusé avec un message clair. */
    _poste_verifier(id) {
      const p = un('SELECT * FROM postes WHERE id = ?', id);
      if (!p) return;                                   // poste inconnu (ancienne session) : sans effet
      if (p.statut === 'remplace') erreur(`Ce poste a été remplacé${p.remplace_par ? ` par ${p.remplace_par}` : ''}. Reconnectez-vous : une place sera attribuée si elle est libre.`);
      if (p.statut !== 'actif') erreur('Ce poste n\'est pas autorisé');
      if (Date.now() - new Date(p.derniere).getTime() > 30e3) run('UPDATE postes SET derniere = ? WHERE id = ?', iso(), id);
    },

    postes_liste(_a, user) {
      autoriser(user, 'parametres');
      const now = Date.now();
      const postes = q('SELECT * FROM postes ORDER BY principal DESC, premiere').map((p) => ({ ...p, connecte: p.statut === 'actif' && now - new Date(p.derniere).getTime() < 3 * 60e3, absent_h: Math.round((now - new Date(p.derniere).getTime()) / H * 10) / 10 }));
      return { places: api._lic.places, utilises: actifs(), delai_h: delaiH(), auto: String(params().postes_auto) !== '0', navigateur: String(params().acces_navigateur) !== '0', verificateur: String(params().verificateur_prix) !== '0', postes };
    },
    postes_journal({ limite = 100 }, user) { autoriser(user, 'parametres'); return q('SELECT * FROM postes_journal ORDER BY id DESC LIMIT ?', Math.min(500, Number(limite) || 100)); },
    postes_reglages({ delai_h, auto, navigateur, verificateur }, user) {
      autoriser(user, 'parametres', true);
      const ecrire = (k, v) => run('INSERT INTO parametres (cle, valeur) VALUES (?,?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', k, String(v));
      if (delai_h !== undefined) { const d = Number(delai_h); if (!(d >= 1 && d <= 72)) erreur('Délai : entre 1 et 72 heures'); ecrire('postes_delai_h', d); }
      if (auto !== undefined) ecrire('postes_auto', auto ? 1 : 0);
      if (navigateur !== undefined) ecrire('acces_navigateur', navigateur ? 1 : 0);
      if (verificateur !== undefined) ecrire('verificateur_prix', verificateur ? 1 : 0);
      return api.postes_liste({}, user);
    },
    poste_liberer({ id }, user) {
      autoriser(user, 'parametres', true);
      const p = un('SELECT * FROM postes WHERE id = ?', id);
      if (!p) erreur('Poste introuvable');
      if (p.principal) erreur('La place du PC principal ne peut pas être libérée');
      run("UPDATE postes SET statut = 'remplace', remplace_par = ?, reserve = 0 WHERE id = ?", `l'administrateur (${user.login})`, id);
      journal('liberation', p.nom, `Place libérée par ${user.login}`);
      return api.postes_liste({}, user);
    },
    poste_reserver({ id, reserve }, user) {
      autoriser(user, 'parametres', true);
      const p = un('SELECT * FROM postes WHERE id = ?', id);
      if (!p) erreur('Poste introuvable');
      if (p.principal) erreur('La place du PC principal est toujours réservée');
      run('UPDATE postes SET reserve = ? WHERE id = ?', reserve ? 1 : 0, id);
      journal('reservation', p.nom, reserve ? 'Place réservée' : 'Réservation retirée');
      return api.postes_liste({}, user);
    },
    poste_approuver({ id }, user) {
      autoriser(user, 'parametres', true);
      const p = un('SELECT * FROM postes WHERE id = ?', id);
      if (!p || p.statut !== 'attente') erreur('Aucun poste en attente avec cet identifiant');
      if (actifs() >= api._lic.places) erreur('Aucune place libre : libérez-en une d\'abord');
      run("UPDATE postes SET statut = 'actif', derniere = ? WHERE id = ?", iso(), id);
      journal('approbation', p.nom, `Approuvé par ${user.login}`);
      return api.postes_liste({}, user);
    },
  };
}
