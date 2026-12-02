// Profils et privilèges : accès par menu, droits fins, plafonds chiffrés, dépôts autorisés, visibilité des prix d'achat.
// Les six profils de base ont des valeurs par défaut ; l'administrateur peut en créer d'autres (profils personnalisés) et
// ajuster chaque utilisateur (cases cochées d'office selon le profil, modifiables à la création).
import { DROITS } from './controle.js';

/** Menus dont l'accès se règle utilisateur par utilisateur. `lecture` : consultation seule possible. */
export const MODULES_ACCES = [
  { cle: 'caisse', lecture: false }, { cle: 'ventes', lecture: false }, { cle: 'achats', lecture: true }, { cle: 'tiers', lecture: true }, { cle: 'autres_tiers', lecture: false },
  { cle: 'articles', lecture: true }, { cle: 'stock', lecture: true }, { cle: 'tresorerie', lecture: true }, { cle: 'tableau', lecture: false }, { cle: 'rapports', lecture: false },
];
export const PLAFONDS = ['remise_max', 'annulation_max', 'ecart_max'];
const COUTS = new Set(['prix_achat', 'cmp', 'cout', 'dernier_prix_achat']);

export function creerProfils(db, api, o) {
  const { autoriser, q, un, run, erreur, ext, ROLES_MODULES, DROITS_ROLE } = o;
  const json = (s, defaut) => { try { return s ? JSON.parse(s) : defaut; } catch { return defaut; } };
  const rolesBase = Object.keys(ROLES_MODULES);

  // ---------- Lecture de l'accès d'un utilisateur (utilisée par autoriser et ext.droit) ----------
  const ligneUser = (u) => (u?.id ? un('SELECT modules, plafonds, depots FROM users WHERE id = ?', u.id) : null);
  ext.modulesDe = (u) => {
    if (u?.role === 'admin') return ['*'];
    const l = ligneUser(u);
    const m = l?.modules ? json(l.modules, null) : null;
    return Array.isArray(m) ? m : ROLES_MODULES[u?.role] || [];
  };
  ext.plafond = (u, cle) => {
    if (u?.role === 'admin') return null;
    const v = json(ligneUser(u)?.plafonds, {})[cle];
    return v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v);
  };
  ext.depotsDe = (u) => {
    if (u?.role === 'admin') return null;
    const d = json(ligneUser(u)?.depots, null);
    return Array.isArray(d) && d.length ? d.map(Number) : null;
  };
  ext.depotPos = (u) => ext.depotsDe(u)?.[0] ?? 1;

  const droitsEffectifs = (u) => Object.fromEntries(DROITS.map((d) => [d, !!ext.droit(u, d)]));
  const modulesVersMap = (liste) => {
    const out = {};
    for (const m of MODULES_ACCES) out[m.cle] = liste.includes('*') || liste.includes(m.cle) ? 'complet' : liste.includes(`${m.cle}:lecture`) ? 'lecture' : 'aucun';
    return out;
  };
  const mapVersModules = (map) => {
    const liste = [];
    for (const m of MODULES_ACCES) {
      const v = map?.[m.cle];
      if (v === 'complet') liste.push(m.cle); else if (v === 'lecture' && m.lecture) liste.push(`${m.cle}:lecture`);
    }
    return liste;
  };
  const droitsParDefaut = (role) => Object.fromEntries(DROITS.map((d) => [d, role === 'admin' || (DROITS_ROLE[role] || []).includes(d)]));
  const nettoyerPlafonds = (p) => {
    const out = {};
    for (const k of PLAFONDS) { const v = p?.[k]; if (v !== undefined && v !== null && v !== '') { const n = Number(v); if (!(n >= 0)) erreur(`Plafond invalide : ${k}`); out[k] = n; } }
    return out;
  };
  const nettoyerDroits = (d) => { const out = {}; for (const [k, v] of Object.entries(d || {})) if (DROITS.includes(k) && v !== null && v !== undefined) out[k] = !!v; return out; };

  const methodes = {
    /** Profils de base (valeurs par défaut) et profils personnalisés : de quoi cocher d'office les cases d'un nouvel utilisateur. */
    profils_liste(_a, user) {
      autoriser(user, 'parametres');
      const systeme = rolesBase.filter((r) => r !== 'admin').map((r) => ({ id: `role:${r}`, nom: r, systeme: true, base_role: r, modules: modulesVersMap(ROLES_MODULES[r]), droits: droitsParDefaut(r), plafonds: {} }));
      const perso = q('SELECT * FROM profils ORDER BY nom').map((p) => ({ id: p.id, nom: p.nom, nom_ar: p.nom_ar, systeme: false, base_role: p.base_role, modules: modulesVersMap(json(p.modules, null) || ROLES_MODULES[p.base_role] || []), droits: { ...droitsParDefaut(p.base_role), ...json(p.droits, {}) }, plafonds: json(p.plafonds, {}) }));
      return { modules: MODULES_ACCES, droits: DROITS, plafonds: PLAFONDS, roles: rolesBase.filter((r) => r !== 'admin'), profils: [...systeme, ...perso] };
    },
    profils_enregistrer({ id, nom, nom_ar, base_role = 'ventes', modules, droits, plafonds }, user) {
      autoriser(user, 'parametres', true);
      nom = String(nom || '').trim();
      if (!nom) erreur('Nom du profil obligatoire');
      if (rolesBase.includes(nom.toLowerCase())) erreur('Ce nom est celui d\'un profil de base');
      if (!rolesBase.includes(base_role) || base_role === 'admin') erreur('Profil de base inconnu');
      const m = JSON.stringify(mapVersModules(modules)); const d = JSON.stringify(nettoyerDroits(droits)); const p = JSON.stringify(nettoyerPlafonds(plafonds));
      try {
        if (id) { run('UPDATE profils SET nom = ?, nom_ar = ?, base_role = ?, modules = ?, droits = ?, plafonds = ? WHERE id = ?', nom, nom_ar ?? null, base_role, m, d, p, id); return id; }
        return Number(run('INSERT INTO profils (nom, nom_ar, base_role, modules, droits, plafonds) VALUES (?,?,?,?,?,?)', nom, nom_ar ?? null, base_role, m, d, p).lastInsertRowid);
      } catch (e) { if (/UNIQUE/i.test(e.message)) erreur('Un profil porte déjà ce nom'); throw e; }
    },
    profils_supprimer({ id }, user) {
      autoriser(user, 'parametres', true);
      run('UPDATE users SET profil_id = NULL WHERE profil_id = ?', id);     // les utilisateurs gardent leurs réglages
      run('DELETE FROM profils WHERE id = ?', id);
      return true;
    },
    /** Accès réel d'un utilisateur (menus, droits, plafonds, dépôts), pour l'écran d'édition. */
    acces_utilisateur({ id }, user) {
      autoriser(user, 'parametres');
      const u = un('SELECT id, login, role, profil_id FROM users WHERE id = ?', id);
      if (!u) erreur('Utilisateur introuvable');
      return { role: u.role, profil_id: u.profil_id, modules: modulesVersMap(ext.modulesDe(u)), droits: droitsEffectifs(u), plafonds: json(ligneUser(u)?.plafonds, {}), depots: ext.depotsDe({ id: u.id, role: u.role }) };
    },
    acces_ecrire({ id, profil_id = null, modules, droits, plafonds, depots }, user) {
      autoriser(user, 'parametres', true);
      const u = un('SELECT id, role FROM users WHERE id = ?', id);
      if (!u) erreur('Utilisateur introuvable');
      if (u.role === 'admin') return methodes.acces_utilisateur({ id }, user);       // l'administrateur a tous les accès
      if (profil_id && typeof profil_id === 'number' && !un('SELECT 1 AS x FROM profils WHERE id = ?', profil_id)) erreur('Profil inconnu');
      const dep = Array.isArray(depots) && depots.length ? JSON.stringify(depots.map(Number).filter((x) => Number.isInteger(x))) : null;
      run('UPDATE users SET profil_id = ?, modules = ?, droits = ?, plafonds = ?, depots = ? WHERE id = ?',
        typeof profil_id === 'number' ? profil_id : null, JSON.stringify(mapVersModules(modules)), JSON.stringify(nettoyerDroits(droits)), JSON.stringify(nettoyerPlafonds(plafonds)), dep, id);
      return methodes.acces_utilisateur({ id }, user);
    },
    /** Mon propre accès : l'interface s'en sert pour n'afficher que les menus et boutons permis. */
    mon_acces(_a, user) {
      autoriser(user, 'accueil');
      return { role: user.role, admin: user.role === 'admin', modules: modulesVersMap(ext.modulesDe(user)), droits: droitsEffectifs(user), plafonds: Object.fromEntries(PLAFONDS.map((k) => [k, ext.plafond(user, k)])), depots: ext.depotsDe(user) };
    },
  };

  // ---------- Limites par dépôt ----------
  const docEnr = api.documents_enregistrer;
  methodes.documents_enregistrer = (d, user) => {
    const dep = ext.depotsDe(user);
    if (dep && d?.depot_id && !dep.includes(Number(d.depot_id))) erreur('Dépôt non autorisé pour votre compte');
    return docEnr(d, user);
  };
  const depotsListe = api.depots_liste;
  methodes.depots_liste = (a, user) => { const dep = ext.depotsDe(user); const r = depotsListe(a, user); return dep ? r.filter((x) => dep.includes(x.id)) : r; };
  const stockEtat = api.stock_etat;
  methodes.stock_etat = (a = {}, user) => {
    const dep = ext.depotsDe(user);
    if (!dep) return stockEtat(a, user);
    if (a.depot_id && !dep.includes(Number(a.depot_id))) erreur('Dépôt non autorisé pour votre compte');
    return stockEtat({ ...a, depot_id: a.depot_id || dep[0] }, user);
  };

  // ---------- Frontière : prix d'achat masqués pour les profils non autorisés ----------
  const sansCouts = (v) => {
    if (Array.isArray(v)) return v.map(sansCouts);
    if (v && typeof v === 'object') { const o2 = {}; for (const [k, x] of Object.entries(v)) o2[k] = COUTS.has(k) ? null : sansCouts(x); return o2; }
    return v;
  };
  const sansEntrees = (v) => {
    if (Array.isArray(v)) return v.map(sansEntrees);
    if (v && typeof v === 'object') { const o2 = {}; for (const [k, x] of Object.entries(v)) if (!COUTS.has(k)) o2[k] = sansEntrees(x); return o2; }
    return v;
  };
  /** Point d'entrée des appels venant de l'interface ou du réseau : entrées et sorties filtrées selon les droits de visibilité. */
  const dernierRefus = new Map();
  methodes._exposer = (methode, args, user) => {
    const voit = !user || ext.droit(user, 'voir_prix_achat');
    let r;
    try { r = api[methode](voit ? args : sansEntrees(args), user); }
    catch (e) {
      // Accès refusé par le profil : tracé (une fois par utilisateur, méthode et 10 minutes) pour repérer les tentatives hors périmètre.
      if (user?.id && /^Accès refusé/.test(String(e?.message))) {
        const cle = `${user.id}|${methode}`; const maint = Date.now();
        if (maint - (dernierRefus.get(cle) || 0) > 600e3) { dernierRefus.set(cle, maint); try { api._journal?.(user, 'acces_refuse', { entite: 'methode', ref: methode, detail: { message: e.message } }); } catch { /* ignoré */ } }
      }
      throw e;
    }
    return voit ? r : sansCouts(r);
  };
  return methodes;
}
