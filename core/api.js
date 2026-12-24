// Logique métier de GestionCommerciale. Indépendante d'Electron : l'application de bureau
// l'appelle par IPC, et une version en ligne pourra l'exposer telle quelle par HTTP.
import { hashMdp, verifMdp, transaction } from './db.js';
import { creerCaisse } from './caisse.js';
import { creerGestion } from './gestion.js';
import { creerControle } from './controle.js';
import { creerAvance } from './avance.js';
import { creerPostes } from './postes.js';
import { creerHorsLigne } from './horsligne.js';
import { creerImport } from './import.js';
import { creerReappro } from './reappro.js';
import { creerAudit, auditerMethodes } from './audit.js';
import { creerReception } from './reception.js';
import { creerJournee } from './journee.js';
import { creerAnalyse } from './analyse.js';
import { creerProfils } from './profils.js';
import { creerCheques } from './cheques.js';
import { creerSurveillance } from './surveillance.js';
import { creerBoutique } from './boutique.js';

export const TYPES = {
  V: { DV: 'Devis', CV: 'Commande', BL: 'Bon de livraison', FA: 'Facture', AV: 'Avoir', TK: 'Ticket de caisse' },
  A: { DA: 'Demande de prix', CA: 'Commande', BR: 'Bon de réception', FF: 'Facture fournisseur', AF: 'Avoir fournisseur' },
};
// Effet sur le stock : +1 entrée, -1 sortie, 0 aucun.
const EFFET_STOCK = { TK: -1, BL: -1, FA: -1, AV: +1, BR: +1, FF: +1, AF: -1 };
// Types dont le montant s'ajoute à la dette du tiers (avoirs en négatif) ; 0 = sans incidence comptable.
const SIGNE_SOLDE = { TK: 1, FA: 1, BL: 1, AV: -1, FF: 1, BR: 1, AF: -1 };
const PREFIXE = { TK: 'TK', DV: 'DV', CV: 'CV', BL: 'BL', FA: 'FA', AV: 'AV', DA: 'DA', CA: 'CA', BR: 'BR', FF: 'FF', AF: 'AF' };
// Transformations autorisées (document d'origine -> documents qu'on peut en tirer).
const SUITES = { DV: ['CV', 'BL', 'FA'], CV: ['BL', 'FA'], BL: ['FA', 'AV'], FA: ['AV'], TK: ['AV'], DA: ['CA'], CA: ['BR', 'FF'], BR: ['FF', 'AF'], FF: ['AF'] };
// Droits fins par défaut de chaque profil (ajustables par utilisateur : voir core/controle.js).
export const DROITS_ROLE = {
  admin: ['*'],
  ventes: ['marges', 'modif_prix', 'annuler_ticket', 'supprimer_doc', 'remise_haute', 'voir_prix_achat', 'voir_ca', 'voir_finances'],
  caissier: [],
  achats: ['supprimer_doc', 'voir_prix_achat', 'voir_ca', 'voir_finances'],
  tresorerie: ['voir_ca', 'voir_finances'],
  stock: ['voir_prix_achat'],
};
export const ROLES_MODULES = {
  admin: ['*'],
  ventes: ['ventes', 'articles', 'tiers', 'stock:lecture', 'tresorerie', 'caisse', 'tableau', 'autres_tiers', 'rapports'],
  caissier: ['ventes', 'caisse', 'articles:lecture', 'tiers'],
  achats: ['achats', 'articles', 'tiers', 'stock:lecture', 'tableau', 'rapports'],
  tresorerie: ['tresorerie', 'tiers:lecture', 'tableau', 'rapports'],
  stock: ['stock', 'articles', 'achats:lecture', 'rapports'],
};

export const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v, d = 0) => (v === '' || v == null || Number.isNaN(Number(v)) ? d : Number(v));
const erreur = (msg) => { throw new Error(msg); };
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Calcule les totaux d'un document à partir de ses lignes. */
export function calculerTotaux({ lignes, remise_pct = 0, timbre_actif = 0, exonere = false }, params = {}) {
  let ht = 0; let tva = 0;
  for (const l of lignes) {
    const h = num(l.qte) * num(l.prix_ht) * (1 - num(l.remise_pct) / 100);
    ht += h;
    if (!exonere) tva += h * num(l.tva_taux) / 100;
  }
  const k = 1 - num(remise_pct) / 100;
  const total_remise = arrondi(ht * (1 - k));
  const total_ht = arrondi(ht - total_remise);
  const total_tva = arrondi(tva * k);
  const ttc = total_ht + total_tva;
  let timbre = 0;
  if (timbre_actif && ttc > 0) {
    // Droit de timbre par tranche de 100 DA (ou fraction) : 1re tranche, tranches suivantes, minimum et plafond paramétrables.
    const tranches = Math.ceil(ttc / 100);
    const brut = num(params.timbre_tranche1, 1) + Math.max(0, tranches - 1) * num(params.timbre_autres, 1);
    timbre = arrondi(Math.min(Math.max(brut, num(params.timbre_min, 5)), num(params.timbre_plafond, 2500)));
  }
  return { total_ht, total_remise, total_tva, timbre, net_a_payer: arrondi(ttc + timbre) };
}

export function creerApi(db) {
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const un = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const params = () => Object.fromEntries(q('SELECT cle, valeur FROM parametres').map((r) => [r.cle, r.valeur]));
  // Points d'extension remplis par les modules (gestion, contrôle, avancé).
  const hooks = { avantEcriture: [], avantValidation: [], apresValidation: [], apresDevalidation: [] };
  const lancer = (nom) => (...args) => hooks[nom].forEach((f) => f(...args));
  const ext = {
    hooks,
    modulesDe: (u) => ROLES_MODULES[u?.role] || [],   // remplacé par core/profils.js (accès propre à chaque utilisateur)
    droit: (u, d) => !!u && (u.role === 'admin' || (DROITS_ROLE[u.role] || []).includes(d)),
    permis: (u, d) => ext.droit(u, d), // lot 2 : accepte aussi le mot de passe d'un superviseur
    avantEcriture: lancer('avantEcriture'), avantValidation: lancer('avantValidation'),
    apresValidation: lancer('apresValidation'), apresDevalidation: lancer('apresDevalidation'),
    appliquerStock: () => {},
  };

  function autoriser(user, module, ecriture = false) {
    if (!user) erreur('Non connecté');
    if (module === 'accueil') return; // consultations de base ouvertes à tout utilisateur connecté
    const m = ext.modulesDe(user);
    if (m.includes('*') || m.includes(module)) return;
    if (!ecriture && m.includes(`${module}:lecture`)) return;
    erreur('Accès refusé');
  }

  function prochainRef(type, date) {
    const annee = Number(String(date).slice(0, 4));
    run('INSERT OR IGNORE INTO compteurs (type, annee, dernier) VALUES (?,?,0)', type, annee);
    run('UPDATE compteurs SET dernier = dernier + 1 WHERE type = ? AND annee = ?', type, annee);
    const { dernier } = un('SELECT dernier FROM compteurs WHERE type = ? AND annee = ?', type, annee);
    return `${PREFIXE[type]}${String(annee).slice(2)}/${String(dernier).padStart(5, '0')}`;
  }

  function chargerDoc(id) {
    const d = un(`SELECT d.*, t.nom_fr AS tiers_nom, t.code AS tiers_code, t.adresse AS tiers_adresse,
                         t.mf AS tiers_mf, t.rc AS tiers_rc, t.nis AS tiers_nis, t.ai AS tiers_ai, t.nom_ar AS tiers_nom_ar
                  FROM documents d JOIN tiers t ON t.id = d.tiers_id WHERE d.id = ?`, id);
    if (!d) erreur('Document introuvable');
    d.lignes = q(`SELECT l.*, a.code AS article_code, a.designation_fr AS article_designation_fr, a.designation_ar AS article_designation_ar FROM lignes l JOIN articles a ON a.id = l.article_id
                  WHERE l.document_id = ? ORDER BY l.ordre, l.id`, id);
    d.regle = arrondi(un('SELECT COALESCE(SUM(montant),0) AS s FROM reglement_docs WHERE document_id = ?', id).s);
    d.reste = arrondi(d.net_a_payer - d.regle);
    return d;
  }

  const appliquerStock = (doc) => ext.appliquerStock(doc);

  function stockDe(article_id, depot_id) {
    const r = depot_id
      ? un('SELECT COALESCE(SUM(qte),0) AS s FROM stock_mouvements WHERE article_id = ? AND depot_id = ?', article_id, depot_id)
      : un('SELECT COALESCE(SUM(qte),0) AS s FROM stock_mouvements WHERE article_id = ?', article_id);
    return r.s;
  }

  /**
   * Transfert de plusieurs articles d'un dépôt à un autre, en un seul bon.
   * Tout ou rien : si une ligne est refusée (quantité invalide, stock insuffisant), aucun mouvement n'est écrit.
   * Retourne les données du bon de transfert (dépôts, date, lignes) pour l'impression ou l'export.
   */
  function transfererLot(depot_source, depot_dest, lignes) {
    const src = Number(depot_source); const dst = Number(depot_dest);
    if (!src || !dst) erreur('Choisissez le dépôt source et le dépôt destination');
    if (src === dst) erreur('Dépôts identiques');
    // Une même fiche article saisie deux fois est regroupée : le stock est contrôlé sur le total demandé.
    const demande = new Map();
    for (const l of lignes ?? []) demande.set(Number(l.article_id), (demande.get(Number(l.article_id)) ?? 0) + num(l.qte));
    if (!demande.size) erreur('Aucun article à transférer');
    const date = aujourdhui();
    const bon = [];
    for (const [id, qte] of demande) {
      const a = un('SELECT id, code, designation_fr, unite FROM articles WHERE id = ?', id);
      if (!a) erreur('Article introuvable');
      if (!(qte > 0)) erreur(`Quantité invalide pour « ${a.designation_fr} »`);
      const dispo = stockDe(id, src);
      if (dispo < qte) erreur(`Stock insuffisant pour « ${a.designation_fr} » : ${dispo} disponibles`);
      bon.push({ article_id: id, code: a.code, designation_fr: a.designation_fr, unite: a.unite, qte });
    }
    transaction(db, () => {
      for (const l of bon) {
        run('INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note) VALUES (?,?,?,?,?,?)', date, l.article_id, src, -l.qte, 'transfert', 'Transfert sortant');
        run('INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note) VALUES (?,?,?,?,?,?)', date, l.article_id, dst, l.qte, 'transfert', 'Transfert entrant');
      }
    });
    const nom = (id) => un('SELECT nom_fr FROM depots WHERE id = ?', id)?.nom_fr ?? '';
    return { date, depot_source: src, depot_dest: dst, source_nom: nom(src), dest_nom: nom(dst), lignes: bon };
  }

  // ---------- Référentiels génériques ----------
  const TABLES = {
    articles: { module: 'articles', champs: ['code', 'reference', 'code_barre', 'designation_fr', 'designation_ar', 'famille_id', 'tva_id', 'unite', 'prix_achat', 'prix_vente', 'prix_vente_gros', 'seuil_alerte', 'bloque_vente', 'bloque_achat', 'actif', 'description', 'reference2', 'reference3', 'reference4', 'marque_id', 'poids', 'volume', 'plu', 'vente_vrac', 'cartons_seulement', 'prix_p3', 'prix_p4', 'prix_negociable', 'prix_variables', 'seuil_p3', 'seuil_detail', 'seuil_gros', 'prix_auto', 'stock_critique', 'stock_max', 'suivi_stock', 'taux_dd', 'taux_daps', 'taux_tsc', 'taux_tee', 'multi_lots', 'suivi_serie', 'garantie_mois', 'est_kit', 'provisoire', 'provisoire_le', 'provisoire_par'], requis: ['code', 'designation_fr'], uniques: 'code' },
    tiers: { module: 'tiers', champs: ['code', 'type', 'nom_fr', 'nom_ar', 'adresse', 'ville', 'tel', 'email', 'responsable', 'mf', 'rc', 'ai', 'nis', 'categorie_prix', 'remise', 'solde_max', 'solde_initial', 'exonere_tva', 'bloque', 'observation', 'groupe_id', 'specialite_id', 'objectif_ca', 'delai_paiement', 'bloquer_apres_jours', 'appeler_avant_jours', 'majoration_marge', 'remise_mode', 'remise_achat', 'inspection', 'resilie', 'modele_facture', 'carte'], requis: ['code', 'nom_fr'] },
    familles: { module: 'articles', champs: ['nom_fr', 'nom_ar', 'parent_id', 'commission'], requis: ['nom_fr'] },
    depots: { module: 'stock', champs: ['nom_fr', 'nom_ar', 'adresse'], requis: ['nom_fr'] },
    comptes: { module: 'tresorerie', champs: ['nom_fr', 'nom_ar', 'type', 'solde_initial', 'bloque'], requis: ['nom_fr'] },
    tva: { module: 'parametres', champs: ['libelle', 'taux'], requis: ['libelle'] },
  };

  function enregistrer(table, data, user) {
    const t = TABLES[table];
    autoriser(user, t.module, true);
    for (const c of t.requis) if ((!data.id || data[c] !== undefined) && !String(data[c] ?? '').trim()) erreur(`Champ obligatoire : ${c}`);
    const champs = t.champs.filter((c) => data[c] !== undefined);
    const valeurs = champs.map((c) => data[c]);
    if (data.id) {
      if (champs.length) run(`UPDATE ${table} SET ${champs.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...valeurs, data.id);
      return un(`SELECT * FROM ${table} WHERE id = ?`, data.id);
    }
    const r = run(`INSERT INTO ${table} (${champs.join(', ')}) VALUES (${champs.map(() => '?').join(', ')})`, ...valeurs);
    return un(`SELECT * FROM ${table} WHERE id = ?`, r.lastInsertRowid);
  }

  // Les méthodes dont le nom commence par « _ » sont internes (serveur, application de bureau) : jamais appelables à distance.
  const api = {
    _lic: { places: 999, bloquee: false, message: '' },   // renseigné par l'application selon la licence signée
    licence_etat: (_a, user) => { autoriser(user, 'accueil'); const { places, bloquee, message, etat, jours_restants, expire, client, essai } = api._lic; return { places, bloquee, message, etat: etat || 'non_protegee', jours_restants, expire, client, essai: !!essai }; },
    _param: (cle) => params()[cle],
    /** Module activé ? (« appweb » n'est jamais actif d'office : à cocher dans Paramètres → Modules.) */
    _module_actif: (nom) => { const m = params().modules; return m === '*' || !m ? nom !== 'appweb' : m.split(',').map((x) => x.trim()).includes(nom); },
    _param_ecrire: (cle, valeur) => run('INSERT INTO parametres (cle, valeur) VALUES (?,?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', cle, String(valeur)),
    // ---------- Session ----------
    login({ login, mdp }) {
      const u = un('SELECT * FROM users WHERE login = ? AND actif = 1', String(login || ''));
      if (!u || !verifMdp(mdp, u.mdp)) erreur('Identifiant ou mot de passe incorrect');
      return { id: u.id, login: u.login, nom: u.nom, role: u.role };
    },

    // ---------- Installation (premier démarrage du PC principal) ----------
    installation_etat() {
      const p = un("SELECT valeur FROM parametres WHERE cle = 'installation'");
      return { configure: !(p && p.valeur === 'attente'), magasin: params().societe_nom || '' };
    },
    /** Crée le magasin et son administrateur ; refusé une fois l'installation terminée. */
    installation_creer({ magasin, login, nom, mdp }) {
      if (api.installation_etat().configure) erreur('Ce magasin est déjà configuré');
      login = String(login || '').trim();
      if (!String(magasin || '').trim()) erreur('Nom du magasin obligatoire');
      if (login.length < 3) erreur('Identifiant : 3 caractères au moins');
      if (String(mdp || '').length < 6) erreur('Mot de passe : 6 caractères au moins');
      if (String(mdp) === login) erreur('Le mot de passe doit différer de l\'identifiant');
      return transaction(db, () => {
        const id = Number(run('INSERT INTO users (login, mdp, nom, role) VALUES (?,?,?,?)', login, hashMdp(mdp), String(nom || '').trim() || login, 'admin').lastInsertRowid);
        for (const [k, v] of [['societe_nom', String(magasin).trim()], ['installation', 'ok']]) {
          run('INSERT INTO parametres (cle, valeur) VALUES (?,?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', k, v);
        }
        return { id, login, nom: String(nom || '').trim() || login, role: 'admin' };
      });
    },

    // ---------- Paramètres ----------
    /** Paramètres sans danger (en-tête société, timbre) lisibles par tous les profils connectés. */
    parametres_publics: (_a, user) => {
      autoriser(user, 'accueil');
      const p = params();
      return Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('societe_') || k.startsWith('timbre_') || ['devise', 'stock_negatif', 'pos_modif_prix', 'tiers_comptoir_id', 'ticket_pied', 'modele_facture', 'fidelite_val_point', 'fidelite_seuil', 'fidelite_pct', 'pos_manuel', 'pos_produit_inconnu', 'pos_remise_max', 'balance_prefixe', 'balance_mode'].includes(k)));
    },
    parametres_lire: (_a, user) => { autoriser(user, 'parametres'); return params(); },
    parametres_ecrire(data, user) {
      autoriser(user, 'parametres', true);
      transaction(db, () => {
        for (const [k, v] of Object.entries(data)) {
          run('INSERT INTO parametres (cle, valeur) VALUES (?,?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', k, String(v ?? ''));
        }
      });
      return params();
    },

    // ---------- Utilisateurs ----------
    users_liste: (_a, user) => { autoriser(user, 'parametres'); return q('SELECT id, login, nom, role, actif FROM users ORDER BY login'); },
    users_enregistrer({ id, login, nom, role, actif = 1, mdp }, user) {
      autoriser(user, 'parametres', true);
      if (!String(login || '').trim()) erreur('Identifiant obligatoire');
      if (!ROLES_MODULES[role]) erreur('Profil inconnu');
      if (id) {
        run('UPDATE users SET login = ?, nom = ?, role = ?, actif = ? WHERE id = ?', login, nom ?? null, role, actif ? 1 : 0, id);
        if (mdp) run('UPDATE users SET mdp = ? WHERE id = ?', hashMdp(mdp), id);
        return id;
      }
      if (!mdp) erreur('Mot de passe obligatoire');
      return Number(run('INSERT INTO users (login, mdp, nom, role, actif) VALUES (?,?,?,?,?)', login, hashMdp(mdp), nom ?? null, role, actif ? 1 : 0).lastInsertRowid);
    },
    users_changer_mdp({ ancien, nouveau }, user) {
      autoriser(user, 'accueil');
      const u = un('SELECT * FROM users WHERE id = ?', user.id);
      if (!verifMdp(ancien, u.mdp)) erreur('Ancien mot de passe incorrect');
      if (String(nouveau || '').length < 4) erreur('Mot de passe trop court (4 caractères minimum)');
      run('UPDATE users SET mdp = ? WHERE id = ?', hashMdp(nouveau), user.id);
      return true;
    },

    // ---------- Référentiels ----------
    articles_liste({ recherche = '', famille_id } = {}, user) {
      autoriser(user, 'articles');
      const like = `%${recherche}%`;
      const lignes = q(`SELECT a.*, f.nom_fr AS famille, t.taux AS tva_taux FROM articles a
        LEFT JOIN familles f ON f.id = a.famille_id LEFT JOIN tva t ON t.id = a.tva_id
        WHERE (a.code LIKE ? OR a.designation_fr LIKE ? OR a.designation_ar LIKE ? OR a.reference LIKE ? OR a.code_barre LIKE ? OR a.reference2 LIKE ? OR a.reference3 LIKE ? OR a.reference4 LIKE ? OR EXISTS (SELECT 1 FROM codes_barres cb WHERE cb.article_id = a.id AND cb.code LIKE ?))
        ${famille_id ? 'AND a.famille_id = ' + Number(famille_id) : ''} ORDER BY a.designation_fr LIMIT 1000`, like, like, like, like, like, like, like, like, like);
      const stocks = new Map(q('SELECT article_id, SUM(qte) AS s FROM stock_mouvements GROUP BY article_id').map((r) => [r.article_id, r.s]));
      return lignes.map((a) => ({ ...a, stock: stocks.get(a.id) || 0 }));
    },
    articles_enregistrer: (d, user) => enregistrer('articles', d, user),
    articles_supprimer({ id }, user) {
      autoriser(user, 'articles', true);
      if (un('SELECT 1 AS x FROM lignes WHERE article_id = ? LIMIT 1', id)) erreur('Article utilisé dans des documents : désactivez-le plutôt');
      run('DELETE FROM articles WHERE id = ?', id);
      return true;
    },
    tiers_liste({ recherche = '', type } = {}, user) {
      autoriser(user, 'tiers');
      const like = `%${recherche}%`;
      const rows = q(`SELECT * FROM tiers WHERE (code LIKE ? OR nom_fr LIKE ? OR nom_ar LIKE ? OR tel LIKE ?)
        ${type === 'C' ? "AND type IN ('C','CF')" : type === 'F' ? "AND type IN ('F','CF')" : type === 'X' ? "AND type IN ('E','R','K')" : ''} ORDER BY nom_fr LIMIT 1000`, like, like, like, like);
      return rows.map((t) => ({ ...t, solde: api.tiers_solde({ id: t.id }, user).solde }));
    },
    tiers_enregistrer: (d, user) => enregistrer('tiers', d, user),
    tiers_supprimer({ id }, user) {
      autoriser(user, 'tiers', true);
      if (un('SELECT 1 AS x FROM documents WHERE tiers_id = ? LIMIT 1', id) || un('SELECT 1 AS x FROM reglements WHERE tiers_id = ? LIMIT 1', id)) {
        erreur('Ce tiers a des documents ou des règlements : bloquez-le plutôt');
      }
      run('DELETE FROM tiers WHERE id = ?', id);
      return true;
    },
    /** Solde d'un tiers. Client : positif = il nous doit. Fournisseur : positif = nous lui devons. */
    tiers_solde({ id }, user) {
      autoriser(user, 'tiers');
      const t = un('SELECT * FROM tiers WHERE id = ?', id);
      if (!t) erreur('Tiers introuvable');
      let facture = 0;
      // Une facture issue d'un BL ne doit pas doubler le BL : on ne compte que les documents sans suite facturée.
      const docs = q(`SELECT d.type, d.net_a_payer AS m FROM documents d WHERE d.tiers_id = ? AND d.statut = 'valide'
        AND d.type IN ('TK','BL','FA','AV','BR','FF','AF')
        AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type IN ('FA','FF'))`, id);
      for (const d of docs) facture += (SIGNE_SOLDE[d.type] || 0) * d.m;
      const e = un("SELECT COALESCE(SUM(montant),0) AS s FROM reglements WHERE tiers_id = ? AND sens = 'E'", id).s;
      const s = un("SELECT COALESCE(SUM(montant),0) AS s FROM reglements WHERE tiers_id = ? AND sens = 'S'", id).s;
      // Client (type C/CF) : encaissements diminuent ce qu'il nous doit ; fournisseur : décaissements diminuent notre dette.
      const estFournisseur = t.type === 'F';
      const solde = estFournisseur
        ? t.solde_initial + facture - s + e
        : t.solde_initial + facture - e + s;
      return { solde: arrondi(solde), facture: arrondi(facture), encaisse: arrondi(e), decaisse: arrondi(s) };
    },
    familles_liste: (_a, user) => { autoriser(user, 'articles'); return q('SELECT * FROM familles ORDER BY nom_fr'); },
    familles_enregistrer: (d, user) => enregistrer('familles', d, user),
    depots_liste: (_a, user) => { autoriser(user, 'accueil'); return q('SELECT * FROM depots ORDER BY id'); },
    depots_enregistrer: (d, user) => enregistrer('depots', d, user),
    tva_liste: (_a, user) => { autoriser(user, 'accueil'); return q('SELECT * FROM tva ORDER BY taux'); },
    tva_enregistrer: (d, user) => enregistrer('tva', d, user),
    comptes_liste(_a, user) {
      autoriser(user, 'tresorerie');
      return q('SELECT * FROM comptes ORDER BY id').map((c) => ({ ...c, solde: api.compte_solde({ id: c.id }) }));
    },
    comptes_enregistrer: (d, user) => enregistrer('comptes', d, user),
    compte_solde({ id }) {
      const c = un('SELECT solde_initial FROM comptes WHERE id = ?', id);
      const e = un("SELECT COALESCE(SUM(montant),0) AS s FROM reglements WHERE compte_id = ? AND sens = 'E' AND mode NOT IN ('P','F','A')", id).s;
      const s = un("SELECT COALESCE(SUM(montant),0) AS s FROM reglements WHERE compte_id = ? AND sens = 'S' AND mode NOT IN ('P','F','A')", id).s;
      const ch = un('SELECT COALESCE(SUM(montant),0) AS s FROM charges WHERE compte_id = ?', id).s;
      return arrondi(c.solde_initial + e - s - ch);
    },

    // ---------- Documents ----------
    types_documents: () => TYPES,
    documents_liste({ domaine, type, tiers_id, statut, du, au, recherche } = {}, user) {
      autoriser(user, domaine === 'A' ? 'achats' : 'ventes');
      const where = []; const p = [];
      if (domaine) { where.push('d.domaine = ?'); p.push(domaine); }
      if (type) { where.push('d.type = ?'); p.push(type); }
      if (tiers_id) { where.push('d.tiers_id = ?'); p.push(tiers_id); }
      if (statut) { where.push('d.statut = ?'); p.push(statut); }
      if (du) { where.push('d.date >= ?'); p.push(du); }
      if (au) { where.push('d.date <= ?'); p.push(au); }
      if (recherche) { where.push('(d.ref LIKE ? OR t.nom_fr LIKE ?)'); p.push(`%${recherche}%`, `%${recherche}%`); }
      return q(`SELECT d.*, t.nom_fr AS tiers_nom,
                  COALESCE((SELECT SUM(montant) FROM reglement_docs rd WHERE rd.document_id = d.id),0) AS regle
                FROM documents d JOIN tiers t ON t.id = d.tiers_id
                ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.date DESC, d.id DESC LIMIT 2000`, ...p)
        .map((d) => ({ ...d, reste: arrondi(d.net_a_payer - d.regle) }));
    },
    documents_lire: ({ id }, user) => {
      const d = chargerDoc(id);
      autoriser(user, d.domaine === 'A' ? 'achats' : 'ventes');
      return d;
    },
    /** Crée ou met à jour un brouillon. Les prix et la TVA sont ceux saisis (déjà proposés par l'article côté interface). */
    documents_enregistrer(data, user) {
      const domaine = data.domaine || (TYPES.A[data.type] ? 'A' : 'V');
      if (!TYPES[domaine]?.[data.type]) erreur('Type de document inconnu');
      autoriser(user, domaine === 'A' ? 'achats' : 'ventes', true);
      ext.avantEcriture({ ...data, domaine }, user);
      if (!data.tiers_id) erreur('Choisissez un tiers');
      if (!Array.isArray(data.lignes) || !data.lignes.length) erreur('Ajoutez au moins une ligne');
      const tiers = un('SELECT * FROM tiers WHERE id = ?', data.tiers_id);
      if (!tiers) erreur('Tiers introuvable');
      if (tiers.bloque) erreur('Ce tiers est bloqué');
      for (const l of data.lignes) {
        if (!l.article_id) erreur('Une ligne n\'a pas d\'article');
        // Une ligne de réception peut être à zéro (non livrée, refusée, à compter) : c'est ce qui documente l'écart avec la commande.
        if (!(num(l.qte) > 0) && !(data.type === 'BR' && l.origine_ligne_id)) erreur('Quantité invalide');
        if (num(l.prix_ht) < 0) erreur('Prix invalide');
      }
      return transaction(db, () => {
        const date = data.date || aujourdhui();
        const t = calculerTotaux({ lignes: data.lignes, remise_pct: data.remise_pct, timbre_actif: data.timbre_actif, exonere: !!tiers.exonere_tva }, params());
        let id = data.id;
        if (id) {
          const ex = un('SELECT statut FROM documents WHERE id = ?', id);
          if (!ex) erreur('Document introuvable');
          if (ex.statut === 'valide') erreur('Document validé : dévalidez-le pour le modifier');
          run(`UPDATE documents SET date=?, tiers_id=?, depot_id=?, remise_pct=?, timbre_actif=?, total_ht=?, total_remise=?, total_tva=?, timbre=?, net_a_payer=?, num_bon_cmd=?, observation=? WHERE id=?`,
            date, data.tiers_id, data.depot_id || 1, num(data.remise_pct), data.timbre_actif ? 1 : 0, t.total_ht, t.total_remise, t.total_tva, t.timbre, t.net_a_payer, data.num_bon_cmd || null, data.observation || null, id);
          run('DELETE FROM lignes WHERE document_id = ?', id);
        } else {
          const ref = prochainRef(data.type, date);
          id = Number(run(`INSERT INTO documents (domaine, type, ref, date, tiers_id, depot_id, remise_pct, timbre_actif, total_ht, total_remise, total_tva, timbre, net_a_payer, num_bon_cmd, observation, origine_id, user_id)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            domaine, data.type, ref, date, data.tiers_id, data.depot_id || 1, num(data.remise_pct), data.timbre_actif ? 1 : 0, t.total_ht, t.total_remise, t.total_tva, t.timbre, t.net_a_payer, data.num_bon_cmd || null, data.observation || null, data.origine_id || null, user.id).lastInsertRowid);
        }
        data.lignes.forEach((l, i) => run('INSERT INTO lignes (document_id, ordre, article_id, designation, qte, prix_ht, remise_pct, tva_taux) VALUES (?,?,?,?,?,?,?,?)',
          id, i, l.article_id, l.designation || null, num(l.qte), num(l.prix_ht), num(l.remise_pct), num(l.tva_taux)));
        return chargerDoc(id);
      });
    },
    documents_valider({ id }, user) {
      const d = chargerDoc(id);
      autoriser(user, d.domaine === 'A' ? 'achats' : 'ventes', true);
      if (d.statut === 'valide') return d;
      return transaction(db, () => {
        ext.avantValidation(d, user);
        // Contrôles : stock suffisant pour les sorties, plafond de crédit client.
        if (EFFET_STOCK[d.type] === -1) {
          const parArticle = new Map();
          for (const l of d.lignes) parArticle.set(l.article_id, (parArticle.get(l.article_id) || 0) + l.qte);
          for (const [aid, qte] of parArticle) {
            const dispo = stockDe(aid, d.depot_id);
            if (dispo < qte && d.domaine === 'V' && params().stock_negatif !== '1') {
              const a = un('SELECT designation_fr, suivi_stock, provisoire FROM articles WHERE id = ?', aid);
              if (a.suivi_stock && !a.provisoire) erreur(`Stock insuffisant pour « ${a.designation_fr} » (disponible : ${dispo}, demandé : ${qte})`);
            }
          }
        }
        if (d.domaine === 'V' && ['TK', 'BL', 'FA'].includes(d.type)) {
          const t = un('SELECT solde_max FROM tiers WHERE id = ?', d.tiers_id);
          if (t.solde_max > 0) {
            const nouveau = api.tiers_solde({ id: d.tiers_id }, user).solde + d.net_a_payer;
            if (nouveau > t.solde_max) erreur(`Plafond de crédit dépassé (${arrondi(nouveau)} > ${t.solde_max})`);
          }
        }
        run("UPDATE documents SET statut = 'valide' WHERE id = ?", id);
        const doc = chargerDoc(id);
        appliquerStock(doc);
        ext.apresValidation(doc, user);
        return doc;
      });
    },
    documents_devalider({ id }, user) {
      autoriser(user, 'parametres', true); // réservé à l'administrateur
      const d = chargerDoc(id);
      ext.avantEcriture(d, user);
      if (d.regle > 0) erreur('Ce document a des règlements : supprimez-les d\'abord');
      if (un("SELECT 1 AS x FROM documents WHERE origine_id = ? AND statut = 'valide'", id)) erreur('Un document validé en dépend');
      return transaction(db, () => {
        run("UPDATE documents SET statut = 'brouillon' WHERE id = ?", id);
        run('DELETE FROM stock_mouvements WHERE document_id = ?', id);
        ext.apresDevalidation(d);
        return chargerDoc(id);
      });
    },
    documents_supprimer({ id }, user) {
      const d = chargerDoc(id);
      autoriser(user, d.domaine === 'A' ? 'achats' : 'ventes', true);
      if (!ext.permis(user, 'supprimer_doc')) erreur('Suppression de documents non autorisée');
      if (d.statut === 'valide') erreur('Dévalidez le document avant de le supprimer');
      ext.avantEcriture(d, user);
      run('DELETE FROM documents WHERE id = ?', id);
      return true;
    },
    /** Crée un brouillon d'un autre type (devis -> facture, BL -> avoir...) en reprenant les lignes. */
    documents_transformer({ id, type }, user) {
      const d = chargerDoc(id);
      if (!(SUITES[d.type] || []).includes(type)) erreur(`Transformation ${d.type} → ${type} impossible`);
      if (d.statut !== 'valide' && !['DV', 'DA'].includes(d.type)) erreur('Validez d\'abord le document');
      return api.documents_enregistrer({
        domaine: d.domaine, type, tiers_id: d.tiers_id, depot_id: d.depot_id, remise_pct: d.remise_pct,
        timbre_actif: d.timbre_actif, num_bon_cmd: d.num_bon_cmd, origine_id: d.id,
        observation: `Issu de ${d.ref}`, lignes: d.lignes,
      }, user);
    },

    // ---------- Règlements ----------
    reglements_liste({ tiers_id, compte_id, du, au } = {}, user) {
      autoriser(user, 'tresorerie');
      const where = []; const p = [];
      if (tiers_id) { where.push('r.tiers_id = ?'); p.push(tiers_id); }
      if (compte_id) { where.push('r.compte_id = ?'); p.push(compte_id); }
      if (du) { where.push('r.date >= ?'); p.push(du); }
      if (au) { where.push('r.date <= ?'); p.push(au); }
      return q(`SELECT r.*, t.nom_fr AS tiers_nom, c.nom_fr AS compte_nom,
                  COALESCE((SELECT SUM(montant) FROM reglement_docs rd WHERE rd.reglement_id = r.id),0) AS affecte
                FROM reglements r LEFT JOIN tiers t ON t.id = r.tiers_id JOIN comptes c ON c.id = r.compte_id
                ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.date DESC, r.id DESC LIMIT 2000`, ...p);
    },
    reglements_enregistrer(data, user) {
      autoriser(user, 'tresorerie', true);
      const montant = num(data.montant);
      if (!(montant > 0)) erreur('Montant invalide');
      if (!data.compte_id) erreur('Choisissez un compte');
      if (!['E', 'S'].includes(data.sens)) erreur('Sens invalide');
      const docs = data.documents || []; // [{document_id, montant}]
      const somme = docs.reduce((s, d) => s + num(d.montant), 0);
      if (somme > montant + 0.001) erreur('Les affectations dépassent le montant du règlement');
      return transaction(db, () => {
        let id = data.id;
        const date = data.date || aujourdhui();
        if (id) {
          run('UPDATE reglements SET date=?, tiers_id=?, compte_id=?, sens=?, mode=?, montant=?, num_piece=?, libelle=? WHERE id=?',
            date, data.tiers_id || null, data.compte_id, data.sens, data.mode || 'E', montant, data.num_piece || null, data.libelle || null, id);
          run('DELETE FROM reglement_docs WHERE reglement_id = ?', id);
        } else {
          id = Number(run('INSERT INTO reglements (date, tiers_id, compte_id, sens, mode, montant, num_piece, libelle, user_id) VALUES (?,?,?,?,?,?,?,?,?)',
            date, data.tiers_id || null, data.compte_id, data.sens, data.mode || 'E', montant, data.num_piece || null, data.libelle || null, user.id).lastInsertRowid);
        }
        for (const d of docs) {
          if (!(num(d.montant) > 0)) continue;
          const doc = un('SELECT net_a_payer, tiers_id FROM documents WHERE id = ?', d.document_id);
          if (!doc || doc.tiers_id !== data.tiers_id) erreur('Document étranger au tiers du règlement');
          const deja = un('SELECT COALESCE(SUM(montant),0) AS s FROM reglement_docs WHERE document_id = ? AND reglement_id <> ?', d.document_id, id).s;
          if (deja + num(d.montant) > doc.net_a_payer + 0.001) erreur('Le règlement dépasse le reste à payer du document');
          run('INSERT INTO reglement_docs (reglement_id, document_id, montant) VALUES (?,?,?)', id, d.document_id, num(d.montant));
        }
        return un('SELECT * FROM reglements WHERE id = ?', id);
      });
    },
    reglements_supprimer({ id }, user) {
      autoriser(user, 'tresorerie', true);
      run('DELETE FROM reglements WHERE id = ?', id);
      return true;
    },
    /** Documents à régler d'un tiers (pour l'affectation d'un règlement). */
    tiers_impayes({ id }, user) {
      autoriser(user, 'tresorerie');
      return api.documents_liste({ tiers_id: id, statut: 'valide' }, { ...user, role: 'admin' })
        .filter((d) => ['TK', 'FA', 'FF', 'BL', 'BR'].includes(d.type) && d.reste > 0.001);
    },
    releve_tiers({ id }, user) {
      autoriser(user, 'tiers');
      const t = un('SELECT * FROM tiers WHERE id = ?', id);
      const ev = [];
      if (t.solde_initial) ev.push({ date: '0000-00-00', libelle: 'Solde initial', debit: t.solde_initial > 0 ? t.solde_initial : 0, credit: t.solde_initial < 0 ? -t.solde_initial : 0 });
      for (const d of q("SELECT * FROM documents WHERE tiers_id = ? AND statut = 'valide' AND type IN ('TK','BL','FA','AV','BR','FF','AF') ORDER BY date, id", id)) {
        const s = SIGNE_SOLDE[d.type];
        ev.push({ date: d.date, libelle: `${TYPES[d.domaine][d.type]} ${d.ref}`, debit: s > 0 ? d.net_a_payer : 0, credit: s < 0 ? d.net_a_payer : 0 });
      }
      for (const r of q('SELECT * FROM reglements WHERE tiers_id = ? ORDER BY date, id', id)) {
        const diminue = (t.type === 'F') === (r.sens === 'S');
        ev.push({ date: r.date, libelle: `Règlement ${r.num_piece || ''}`.trim(), debit: diminue ? 0 : r.montant, credit: diminue ? r.montant : 0 });
      }
      ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      let cumul = 0;
      return ev.map((e) => { cumul = arrondi(cumul + e.debit - e.credit); return { ...e, solde: cumul }; });
    },

    // ---------- Stock ----------
    stock_etat({ depot_id, recherche = '' } = {}, user) {
      autoriser(user, 'stock');
      const like = `%${recherche}%`;
      return q(`SELECT a.id, a.code, a.designation_fr, a.unite, a.prix_achat, a.cmp, a.prix_vente, a.seuil_alerte,
                  COALESCE(SUM(m.qte),0) AS qte
                FROM articles a LEFT JOIN stock_mouvements m ON m.article_id = a.id ${depot_id ? 'AND m.depot_id = ' + Number(depot_id) : ''}
                WHERE a.actif = 1 AND a.suivi_stock = 1 AND (a.code LIKE ? OR a.designation_fr LIKE ?) GROUP BY a.id ORDER BY a.designation_fr`, like, like)
        .map((a) => ({ ...a, valeur: arrondi(a.qte * (a.cmp > 0 ? a.cmp : a.prix_achat)), alerte: a.seuil_alerte > 0 && a.qte <= a.seuil_alerte }));
    },
    stock_mouvements({ article_id }, user) {
      autoriser(user, 'stock');
      return q(`SELECT m.*, d.nom_fr AS depot FROM stock_mouvements m JOIN depots d ON d.id = m.depot_id
                WHERE m.article_id = ? ORDER BY m.date DESC, m.id DESC LIMIT 500`, article_id);
    },
    /** Inventaire : fixe la quantité réelle d'un article dans un dépôt en créant l'écart. */
    stock_ajuster({ article_id, depot_id, qte_reelle, note }, user) {
      autoriser(user, 'stock', true);
      const ecart = num(qte_reelle) - stockDe(article_id, depot_id);
      if (Math.abs(ecart) < 1e-9) return { ecart: 0 };
      run('INSERT INTO stock_mouvements (date, article_id, depot_id, qte, source, note) VALUES (?,?,?,?,?,?)',
        aujourdhui(), article_id, depot_id, ecart, 'ajustement', note || 'Inventaire');
      return { ecart };
    },
    stock_transferer({ article_id, depot_source, depot_dest, qte }, user) {
      autoriser(user, 'stock', true);
      transfererLot(depot_source, depot_dest, [{ article_id, qte }]);
      return true;
    },
    /** Transfert de plusieurs articles en un seul bon (voir transfererLot). */
    stock_transferer_lot({ depot_source, depot_dest, lignes = [] }, user) {
      autoriser(user, 'stock', true);
      return transfererLot(depot_source, depot_dest, lignes);
    },

    // ---------- Tableau de bord ----------
    tableau_de_bord(_a, user) {
      autoriser(user, 'tableau');
      const mois = aujourdhui().slice(0, 7);
      // Un bon (BL/BR) déjà facturé n'est pas compté deux fois : on ne garde que les documents sans suite facturée validée.
      const somme = (types, domaine) => un(`SELECT COALESCE(SUM(total_ht * CASE WHEN type IN ('AV','AF') THEN -1 ELSE 1 END),0) AS s FROM documents d
        WHERE domaine = ? AND statut = 'valide' AND type IN (${types.map(() => '?').join(',')}) AND date LIKE ?
        AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type IN ('FA','FF'))`, domaine, ...types, `${mois}%`).s;
      const clients = q("SELECT id FROM tiers WHERE type IN ('C','CF')").map((t) => api.tiers_solde({ id: t.id }, { role: 'admin' }).solde);
      const fourn = q("SELECT id FROM tiers WHERE type IN ('F','CF')").map((t) => api.tiers_solde({ id: t.id }, { role: 'admin' }).solde);
      const ventes = q(`SELECT substr(date,1,7) AS mois, SUM(total_ht * CASE WHEN type='AV' THEN -1 ELSE 1 END) AS ca FROM documents d
        WHERE domaine='V' AND statut='valide' AND type IN ('FA','BL','AV')
        AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.origine_id = d.id AND f.statut = 'valide' AND f.type = 'FA')
        GROUP BY mois ORDER BY mois DESC LIMIT 12`).reverse();
      return {
        ca_mois: arrondi(somme(['FA', 'BL', 'AV'], 'V')),
        achats_mois: arrondi(somme(['FF', 'BR', 'AF'], 'A')),
        creances: arrondi(clients.filter((s) => s > 0).reduce((a, b) => a + b, 0)),
        dettes: arrondi(fourn.filter((s) => s > 0).reduce((a, b) => a + b, 0)),
        valeur_stock: arrondi(un('SELECT COALESCE(SUM(s.q * CASE WHEN a.cmp > 0 THEN a.cmp ELSE a.prix_achat END),0) AS v FROM (SELECT article_id, SUM(qte) AS q FROM stock_mouvements GROUP BY article_id) s JOIN articles a ON a.id = s.article_id').v),
        tresorerie: arrondi(q('SELECT id FROM comptes').reduce((s, c) => s + api.compte_solde({ id: c.id }), 0)),
        articles_en_alerte: q('SELECT a.id FROM articles a WHERE a.actif = 1 AND a.seuil_alerte > 0 AND COALESCE((SELECT SUM(qte) FROM stock_mouvements WHERE article_id = a.id),0) <= a.seuil_alerte').length,
        factures_impayees: un("SELECT COUNT(*) AS n FROM documents d WHERE domaine='V' AND type='FA' AND statut='valide' AND net_a_payer - COALESCE((SELECT SUM(montant) FROM reglement_docs WHERE document_id = d.id),0) > 0.001").n,
        ventes_par_mois: ventes,
      };
    },
  };
  Object.assign(api, creerGestion(db, api, { autoriser, params, q, un, run, num, erreur, ext, enregistrer, EFFET_STOCK, chargerDoc }));
  Object.assign(api, creerControle(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, ext, chargerDoc, hashMdp: null }));
  Object.assign(api, creerCaisse(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, calculerTotaux, chargerDoc, ext }));
  Object.assign(api, creerPostes(db, api, { autoriser, params, q, un, run, erreur, ext }));
  Object.assign(api, creerHorsLigne(db, api, { autoriser, params, un, run }));
  Object.assign(api, creerImport(db, api, { autoriser, un, run, erreur }));
  Object.assign(api, creerReappro(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui }));
  Object.assign(api, creerAudit(db, api, { autoriser, q, run, erreur }));
  Object.assign(api, creerAvance(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, ext, chargerDoc }));
  Object.assign(api, creerBoutique(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, ext }));
  Object.assign(api, creerJournee(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, ext }));
  Object.assign(api, creerAnalyse(db, api, { autoriser, q, un, erreur, aujourdhui, ext }));
  Object.assign(api, creerProfils(db, api, { autoriser, q, un, run, erreur, ext, ROLES_MODULES, DROITS_ROLE }));
  Object.assign(api, creerCheques(db, api, { autoriser, q, un, run, erreur, aujourdhui, ext }));
  Object.assign(api, creerSurveillance(db, api, { autoriser, q, erreur, aujourdhui }));
  Object.assign(api, creerReception(db, api, { autoriser, params, q, un, run, num, erreur, aujourdhui, ext, chargerDoc }));

  // Licence expirée ou non vérifiée : mode lecture seule (consultation, exports, impressions restent possibles).
  const AFFAIRES = /^(documents|reglements|commande|reception|charge|perte|coffre|inventaire|articles?|tiers|stock|pos|familles|lots|series|kits|marques|groupes|specialites|depots|comptes|promotions|bons|cloture|exercice|cheque)_/;
  const ECRITURES = /(enregistrer|ouvrir|compter|cloturer|importer|ajouter|declarer|mouvement|solder|depuis_commande|produit_inconnu|completer|fusionner|rejouer|demarrage_importer|valider|devalider|annuler|ouvrir|echange|transformer|ajuster|transferer|generer|supprimer|importer|reprendre|attente|recalculer|statut|modifier)/;
  for (const [nom, f] of Object.entries(api)) {
    if (typeof f === 'function' && /^export_/.test(nom)) api[nom] = (...a) => { if (api._lic.essai) erreur('Export indisponible dans la version d\'essai'); return f(...a); };
    if (typeof f === 'function' && AFFAIRES.test(nom) && ECRITURES.test(nom)) {
      api[nom] = (...a) => { if (api._lic.bloquee) erreur(api._lic.message || 'Licence : mode lecture seule'); return f(...a); };
    }
  }
  // Verrou de licence (jamais activée, ou jeton disparu) : toute méthode est refusée, sans exception — y compris pour
  // un poste de caisse qui interrogerait ce même noyau à distance tant que le PC principal n'est pas activé. L'activation
  // et la démonstration passent par un canal électron séparé (hors noyau), donc rien n'a besoin d'être mis en liste blanche.
  for (const [nom, f] of Object.entries(api)) {
    if (typeof f === 'function' && !nom.startsWith('_')) {
      const original = f;
      api[nom] = (...a) => { if (api._lic.verrouillee) erreur(api._lic.message || 'Application verrouillée : activez votre licence.'); return original(...a); };
    }
  }
  auditerMethodes(db, api, api._journal);     // en dernier : enveloppe de journalisation autour de tout le reste
  return api;
}
