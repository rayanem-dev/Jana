// Import d'articles (CSV / tableau collé depuis Excel) avec correspondance automatique des colonnes,
// aperçu avant import, et catalogue de démarrage livré avec Jana.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transaction } from './db.js';
import { lireCsv } from './csv.js';

const CATALOGUE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'catalogue-demarrage.csv');
const MAX_LIGNES = 20000;

/** Champs importables et les intitulés d'en-tête reconnus (comparés sans accents, espaces ni casse). */
export const CHAMPS_IMPORT = {
  code: ['code', 'codearticle', 'reference', 'ref', 'codeproduit', 'sku'],
  code_barre: ['codebarre', 'codebarres', 'codeabarre', 'codeabarres', 'ean', 'ean13', 'gencod', 'gtin', 'barcode', 'cb'],
  designation_fr: ['designation', 'designationfr', 'libelle', 'nom', 'produit', 'article', 'description', 'intitule', 'designationfrancais'],
  designation_ar: ['designationar', 'nomar', 'arabe', 'libellear', 'التسمية', 'الاسم'],
  famille: ['famille', 'categorie', 'rayon', 'groupe', 'family'],
  unite: ['unite', 'um', 'unit'],
  tva: ['tva', 'tauxtva', 'taxe'],
  prix_achat: ['prixachat', 'pa', 'prixdachat', 'coutachat', 'achat', 'pahT'.toLowerCase(), 'dernierprixachat'],
  prix_vente: ['prixvente', 'pv', 'prixdevente', 'prixvente1', 'prixdetail', 'prixttc', 'prixvenanttc', 'prixventeindicatif', 'tarif'],
  prix_vente_gros: ['prixgros', 'prixvente2', 'prixdegros', 'prixventegros', 'pvgros'],
  seuil_alerte: ['seuil', 'seuilalerte', 'stockmin', 'stockminimum', 'stockminimal'],
};

/** Champs importables pour les tiers (clients / fournisseurs). */
export const CHAMPS_TIERS = {
  code: ['code', 'codeclient', 'codefournisseur', 'codefrs', 'codetiers', 'numero', 'num'],
  nom_fr: ['nom', 'nomfr', 'client', 'fournisseur', 'raisonsociale', 'designation', 'libelle', 'tiers', 'nomprenom', 'nomclient'],
  nom_ar: ['nomar', 'arabe', 'nomarabe', 'raisonsocialear', 'الاسم'],
  adresse: ['adresse', 'adr', 'address', 'العنوان'],
  ville: ['ville', 'wilaya', 'commune', 'city'],
  tel: ['tel', 'telephone', 'tele', 'mobile', 'gsm', 'phone', 'numtel', 'الهاتف'],
  email: ['email', 'mail', 'courriel', 'emailadresse'],
  responsable: ['responsable', 'contact', 'gerant', 'interlocuteur'],
  mf: ['mf', 'nif', 'matriculefiscal', 'identifiantfiscal', 'numif', 'nif'],
  rc: ['rc', 'registrecommerce', 'numrc', 'nrc'],
  ai: ['ai', 'articleimposition', 'numai', 'art', 'numart'],
  nis: ['nis', 'numis', 'identificationstatistique'],
  solde_initial: ['solde', 'soldeinitial', 'soldedepart', 'soldeouverture', 'creance', 'dette', 'ancienssolde'],
  solde_max: ['plafond', 'plafondcredit', 'soldemax', 'creditmax', 'limitecredit', 'creditlimit'],
  remise: ['remise', 'remisepct', 'tauxremise'],
  categorie_prix: ['categorieprix', 'tarif', 'niveauprix', 'modetarif'],
  observation: ['observation', 'notes', 'note', 'remarque', 'commentaire'],
};

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, '');
const nombre = (v) => { const s = String(v ?? '').replace(/\s/g, '').replace(/ /g, '').replace(',', '.'); const n = Number(s); return s === '' || Number.isNaN(n) ? null : n; };

/** Devine la correspondance { champ: indexDeColonne } d'après les en-têtes. */
export function devinerMapping(colonnes, table = CHAMPS_IMPORT) {
  const mapping = {}; const pris = new Set();
  const n = colonnes.map(norm);
  for (const [champ, synonymes] of Object.entries(table)) {
    // « désignation arabe », « nom en arabe », « libellé AR »… : tout en-tête qui parle d'arabe va au champ arabe.
    const i = n.findIndex((c, k) => !pris.has(k) && (synonymes.includes(c) || (champ === 'designation_ar' && /arab|^(designation|nom|libelle)ar$/.test(c))));
    if (i >= 0) { mapping[champ] = i; pris.add(i); }
  }
  return mapping;
}

/** Code-barres abîmé par Excel (6,13E+12) ou terminé par « .0 ». */
function nettoyerCode(v) {
  let s = String(v ?? '').trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  if (/^\d+([.,]\d+)?e\+?\d+$/i.test(s)) throw new Error(`code abîmé par Excel (${s}) : enregistrez la colonne en texte`);
  return s;
}

export function creerImport(db, api, o) {
  const { autoriser, un, run, erreur } = o;

  /** Cœur : importe (ou simule) une liste d'articles déjà sous forme d'objets { champ: valeur }. */
  function importerObjets(rows, opts, user, simulation) {
    const o2 = { maj: 'ignorer', prix_ttc: false, tva_defaut: 19, creer_familles: true, appliquer_prix: true, marge_pct: 0, ...opts };
    const tvaPar = (taux) => un('SELECT id, taux FROM tva WHERE taux = ?', Number(taux));
    const tvaDef = tvaPar(o2.tva_defaut) || un('SELECT id, taux FROM tva ORDER BY taux DESC LIMIT 1');
    const familles = new Map(); // nom en minuscules -> id (ou -1 : à créer en simulation)
    const rapport = { total: rows.length, crees: 0, mis_a_jour: 0, ignores: 0, erreurs: [], familles_creees: 0, exemples: [] };
    const err = (ligne, message) => { if (rapport.erreurs.length < 200) rapport.erreurs.push({ ligne, message }); };
    const idFamille = (nom) => {
      const k = nom.toLowerCase();
      if (familles.has(k)) return familles.get(k);
      let f = un('SELECT id FROM familles WHERE lower(nom_fr) = ?', k);
      if (!f && o2.creer_familles) {
        rapport.familles_creees++;
        f = simulation ? { id: -1 } : { id: api.familles_enregistrer({ nom_fr: nom }, user).id };
      }
      familles.set(k, f ? f.id : null);
      return f ? f.id : null;
    };
    const vus = new Set();
    const faire = () => rows.forEach((r, idx) => {
      const ligne = idx + 2;                                      // numéro de ligne dans le fichier (en-tête = 1)
      try {
        const cb = nettoyerCode(r.code_barre); const code = nettoyerCode(r.code) || cb;
        if (!code) throw new Error('code manquant');
        const des = String(r.designation_fr ?? '').trim() || String(r.designation_ar ?? '').trim();
        if (!des) throw new Error('désignation manquante');
        const tvaTaux = r.tva !== undefined && r.tva !== '' && nombre(r.tva) !== null ? nombre(r.tva) : o2.tva_defaut;
        const tva = tvaPar(tvaTaux) || tvaDef;
        const conv = (v) => { const n = nombre(v); return n === null ? null : (o2.prix_ttc ? n / (1 + tva.taux / 100) : n); };
        let pa = conv(r.prix_achat); let pv = o2.appliquer_prix ? conv(r.prix_vente) : null; const pg = o2.appliquer_prix ? conv(r.prix_vente_gros) : null;
        if (pv === null && pa !== null && Number(o2.marge_pct) > 0) pv = pa * (1 + Number(o2.marge_pct) / 100);
        if ((pa ?? 0) < 0 || (pv ?? 0) < 0) throw new Error('prix négatif');
        const rond = (n) => (n === null ? undefined : Math.round(n * 100) / 100);
        const donnees = {
          code, designation_fr: des, tva_id: tva.id,
          ...(cb ? { code_barre: cb } : {}),
          ...(String(r.designation_ar ?? '').trim() ? { designation_ar: String(r.designation_ar).trim() } : {}),
          ...(String(r.unite ?? '').trim() ? { unite: String(r.unite).trim().toUpperCase().slice(0, 6) } : {}),
          ...(rond(pa) !== undefined ? { prix_achat: rond(pa) } : {}), ...(rond(pv) !== undefined ? { prix_vente: rond(pv) } : {}), ...(rond(pg) !== undefined ? { prix_vente_gros: rond(pg) } : {}),
          ...(nombre(r.seuil_alerte) !== null ? { seuil_alerte: nombre(r.seuil_alerte) } : {}),
        };
        if (String(r.famille ?? '').trim()) { const f = idFamille(String(r.famille).trim()); if (f) donnees.famille_id = f; }
        const ex = un("SELECT id FROM articles WHERE code = ? OR (? <> '' AND code_barre = ?)", code, cb, cb);
        if (!ex && (vus.has(code) || (cb && vus.has(cb)))) { rapport.ignores++; return; }      // même article deux fois dans le fichier
        vus.add(code); if (cb) vus.add(cb);
        if (rapport.exemples.length < 8) rapport.exemples.push({ ligne, ...donnees, existant: !!ex });
        if (ex) {
          if (o2.maj !== 'mettre_a_jour') { rapport.ignores++; return; }
          if (!simulation) transaction(db, () => api.articles_enregistrer({ ...donnees, id: ex.id }, user));
          rapport.mis_a_jour++;
        } else {
          if (!simulation) transaction(db, () => api.articles_enregistrer(donnees, user));
          rapport.crees++;
        }
      } catch (e) { err(ligne, e.message); }
    });
    if (simulation) faire(); else transaction(db, faire);
    return rapport;
  }

  /** Import de clients / fournisseurs (même principe : aperçu, correspondance des colonnes, rapport). */
  function importerTiers(rows, opts, user, simulation) {
    const type = opts.type === 'F' ? 'F' : 'C';
    const o2 = { maj: 'ignorer', ...opts };
    const rapport = { total: rows.length, crees: 0, mis_a_jour: 0, ignores: 0, erreurs: [], exemples: [] };
    const err = (ligne, message) => { if (rapport.erreurs.length < 200) rapport.erreurs.push({ ligne, message }); };
    // Code automatique : un cran au-dessus du plus grand code numérique existant (relu à chaque fois : le fichier peut contenir ses propres codes).
    let dernier = 0;
    const prochain = () => {
      const m = Number(un("SELECT COALESCE(MAX(CAST(SUBSTR(code, 2) AS INTEGER)),0) AS m FROM tiers WHERE SUBSTR(code, 1, 1) = ? AND SUBSTR(code, 2) GLOB '[0-9]*'", type).m) || 0;
      dernier = Math.max(dernier, m) + 1;
      return `${type}${String(dernier).padStart(4, '0')}`;
    };
    const vus = new Set();        // doublons à l'intérieur du fichier lui-même
    const faire = () => rows.forEach((r, idx) => {
      const ligne = idx + 2;
      try {
        const nom = String(r.nom_fr ?? '').trim() || String(r.nom_ar ?? '').trim();
        if (!nom) throw new Error('nom manquant');
        let code = String(r.code ?? '').trim();
        const ex = (code && un('SELECT id FROM tiers WHERE code = ?', code)) || un('SELECT id FROM tiers WHERE lower(nom_fr) = lower(?)', nom);
        const cle = (code || nom).toLowerCase();
        if (!ex && vus.has(cle)) { rapport.ignores++; return; }
        vus.add(cle);
        const num = (v) => { const n = nombre(v); return n; };
        const d = { nom_fr: nom, type };
        for (const k of ['nom_ar', 'adresse', 'ville', 'tel', 'email', 'responsable', 'mf', 'rc', 'ai', 'nis', 'observation']) if (String(r[k] ?? '').trim()) d[k] = String(r[k]).trim();
        for (const k of ['solde_initial', 'solde_max', 'remise']) if (num(r[k]) !== null) d[k] = num(r[k]);
        if (String(r.categorie_prix ?? '').trim()) d.categorie_prix = /^g/i.test(String(r.categorie_prix).trim()) ? 'G' : 'D';
        if (d.remise !== undefined && (d.remise < 0 || d.remise > 100)) throw new Error('remise invalide');
        if (rapport.exemples.length < 8) rapport.exemples.push({ ligne, code: code || '(auto)', ...d, existant: !!ex });
        if (ex) {
          if (o2.maj !== 'mettre_a_jour') { rapport.ignores++; return; }
          if (!simulation) transaction(db, () => api.tiers_enregistrer({ ...d, id: ex.id }, user));
          rapport.mis_a_jour++;
        } else {
          if (!code) code = prochain();
          if (!simulation) transaction(db, () => api.tiers_enregistrer({ ...d, code }, user));
          rapport.crees++;
        }
      } catch (e) { err(ligne, e.message); }
    });
    if (simulation) faire(); else transaction(db, faire);
    return rapport;
  }

  return {
    /** Importe des clients ou des fournisseurs (`options.type` : 'C' ou 'F') depuis un CSV / tableau collé depuis Excel. */
    tiers_importer({ texte, mapping = null, options = {}, simulation = false }, user) {
      autoriser(user, 'tiers', true);
      if (!['admin', 'ventes', 'achats'].includes(user.role)) erreur('Accès refusé : import réservé au back-office');      // un import en masse n'est pas un acte de caisse
      const { colonnes, lignes, separateur } = lireCsv(texte);
      if (!colonnes.length || !lignes.length) erreur('Le fichier est vide');
      if (lignes.length > MAX_LIGNES) erreur(`Trop de lignes (${lignes.length}) : ${MAX_LIGNES} au maximum par import`);
      const m = mapping && Object.keys(mapping).length ? mapping : devinerMapping(colonnes, CHAMPS_TIERS);
      if (m.nom_fr === undefined && m.nom_ar === undefined) erreur('Aucune colonne « nom » reconnue : choisissez-la dans la correspondance');
      const rows = lignes.map((l) => Object.fromEntries(Object.entries(m).filter(([, i]) => i !== null && i !== '' && i !== undefined).map(([champ, i]) => [champ, l[Number(i)] ?? ''])));
      return { colonnes, separateur, mapping: m, ...importerTiers(rows, options, user, simulation) };
    },

    /**
     * Importe des articles depuis un texte CSV / TSV (ou collé d'Excel). `simulation: true` : aperçu sans rien écrire.
     * `mapping` : { champ: indexDeColonne } (deviné d'après les en-têtes si absent). Options : maj ('ignorer' | 'mettre_a_jour'),
     * prix_ttc, tva_defaut, creer_familles, appliquer_prix, marge_pct.
     */
    articles_importer({ texte, mapping = null, options = {}, simulation = false }, user) {
      autoriser(user, 'articles', true);
      const { colonnes, lignes, separateur } = lireCsv(texte);
      if (!colonnes.length || !lignes.length) erreur('Le fichier est vide');
      if (lignes.length > MAX_LIGNES) erreur(`Trop de lignes (${lignes.length}) : ${MAX_LIGNES} au maximum par import`);
      const m = mapping && Object.keys(mapping).length ? mapping : devinerMapping(colonnes);
      if (m.code === undefined && m.code_barre === undefined) erreur('Aucune colonne « code » ou « code-barres » reconnue : choisissez-la dans la correspondance');
      if (m.designation_fr === undefined && m.designation_ar === undefined) erreur('Aucune colonne « désignation » reconnue : choisissez-la dans la correspondance');
      const rows = lignes.map((l) => Object.fromEntries(Object.entries(m).filter(([, i]) => i !== null && i !== '' && i !== undefined).map(([champ, i]) => [champ, l[Number(i)] ?? ''])));
      return { colonnes, separateur, mapping: m, ...importerObjets(rows, options, user, simulation) };
    },

    catalogue_demarrage_info(_a, user) {
      autoriser(user, 'accueil');
      if (!fs.existsSync(CATALOGUE)) return { disponible: false, produits: 0 };
      return { disponible: true, produits: lireCsv(fs.readFileSync(CATALOGUE, 'utf8')).lignes.length, deja: un('SELECT COUNT(*) AS n FROM articles WHERE code <> ?', 'DIVERS').n };
    },

    /** Catalogue de démarrage : produits courants avec codes-barres ; prix de vente indicatifs (TTC) facultatifs, à vérifier. */
    catalogue_demarrage_importer({ appliquer_prix = true, simulation = false } = {}, user) {
      autoriser(user, 'articles', true);
      if (!fs.existsSync(CATALOGUE)) erreur('Catalogue de démarrage introuvable');
      const { colonnes, lignes } = lireCsv(fs.readFileSync(CATALOGUE, 'utf8'));
      const ix = (n) => colonnes.indexOf(n);
      const rows = lignes.map((l) => {
        const cb = l[ix('code_barre')]; const interne = l[ix('type_code')] === 'code interne';
        return { code: interne ? `P${cb}` : cb, code_barre: interne ? '' : cb, designation_ar: l[ix('designation_ar')], prix_vente: l[ix('prix_vente_indicatif')] };
      });
      return importerObjets(rows, { appliquer_prix, prix_ttc: true, tva_defaut: 19, maj: 'ignorer' }, user, simulation);
    },
  };
}
