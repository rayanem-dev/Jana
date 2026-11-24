// Schéma SQLite de GestionCommerciale (reconstruction à partir de l'analyse du logiciel d'origine).
// Chaque entrée de MIGRATIONS est appliquée une seule fois, dans l'ordre.

export const MIGRATIONS = [
  `
  CREATE TABLE parametres (cle TEXT PRIMARY KEY, valeur TEXT);

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    login TEXT NOT NULL UNIQUE,
    mdp TEXT NOT NULL,
    nom TEXT,
    role TEXT NOT NULL DEFAULT 'admin',
    actif INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE tva (
    id INTEGER PRIMARY KEY,
    libelle TEXT NOT NULL,
    taux REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE familles (
    id INTEGER PRIMARY KEY,
    nom_fr TEXT NOT NULL,
    nom_ar TEXT
  );

  CREATE TABLE depots (
    id INTEGER PRIMARY KEY,
    nom_fr TEXT NOT NULL,
    nom_ar TEXT,
    adresse TEXT
  );

  CREATE TABLE articles (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    reference TEXT,
    code_barre TEXT,
    designation_fr TEXT NOT NULL,
    designation_ar TEXT,
    famille_id INTEGER REFERENCES familles(id),
    tva_id INTEGER REFERENCES tva(id),
    unite TEXT DEFAULT 'U',
    prix_achat REAL NOT NULL DEFAULT 0,
    prix_vente REAL NOT NULL DEFAULT 0,
    prix_vente_gros REAL NOT NULL DEFAULT 0,
    seuil_alerte REAL NOT NULL DEFAULT 0,
    bloque_vente INTEGER NOT NULL DEFAULT 0,
    bloque_achat INTEGER NOT NULL DEFAULT 0,
    actif INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_articles_barre ON articles(code_barre);

  CREATE TABLE tiers (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL DEFAULT 'C',          -- C client, F fournisseur, CF les deux
    nom_fr TEXT NOT NULL,
    nom_ar TEXT,
    adresse TEXT,
    ville TEXT,
    tel TEXT,
    email TEXT,
    responsable TEXT,
    mf TEXT, rc TEXT, ai TEXT, nis TEXT,     -- identifiants fiscaux
    categorie_prix TEXT NOT NULL DEFAULT 'D',-- D détail, G gros
    remise REAL NOT NULL DEFAULT 0,
    solde_max REAL NOT NULL DEFAULT 0,
    solde_initial REAL NOT NULL DEFAULT 0,   -- >0 : le tiers nous doit (client) / nous lui devons (fournisseur)
    exonere_tva INTEGER NOT NULL DEFAULT 0,
    bloque INTEGER NOT NULL DEFAULT 0,
    observation TEXT,
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE comptes (
    id INTEGER PRIMARY KEY,
    nom_fr TEXT NOT NULL,
    nom_ar TEXT,
    type TEXT NOT NULL DEFAULT 'C',          -- C caisse, B banque
    solde_initial REAL NOT NULL DEFAULT 0,
    bloque INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    domaine TEXT NOT NULL,                   -- V ventes, A achats
    type TEXT NOT NULL,                      -- DV CV BL FA AV | DA CA BR FF AF
    ref TEXT NOT NULL,
    date TEXT NOT NULL,
    tiers_id INTEGER NOT NULL REFERENCES tiers(id),
    depot_id INTEGER REFERENCES depots(id),
    statut TEXT NOT NULL DEFAULT 'brouillon',-- brouillon | valide
    remise_pct REAL NOT NULL DEFAULT 0,
    timbre_actif INTEGER NOT NULL DEFAULT 0,
    total_ht REAL NOT NULL DEFAULT 0,        -- après remise
    total_remise REAL NOT NULL DEFAULT 0,
    total_tva REAL NOT NULL DEFAULT 0,
    timbre REAL NOT NULL DEFAULT 0,
    net_a_payer REAL NOT NULL DEFAULT 0,
    num_bon_cmd TEXT,
    observation TEXT,
    origine_id INTEGER REFERENCES documents(id),
    user_id INTEGER REFERENCES users(id),
    cree_le TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (type, ref)
  );
  CREATE INDEX idx_documents_tiers ON documents(tiers_id);
  CREATE INDEX idx_documents_date ON documents(date);

  CREATE TABLE lignes (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordre INTEGER NOT NULL DEFAULT 0,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    designation TEXT,
    qte REAL NOT NULL DEFAULT 1,
    prix_ht REAL NOT NULL DEFAULT 0,
    remise_pct REAL NOT NULL DEFAULT 0,
    tva_taux REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_lignes_doc ON lignes(document_id);

  CREATE TABLE stock_mouvements (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    depot_id INTEGER NOT NULL REFERENCES depots(id),
    qte REAL NOT NULL,                       -- signée : + entrée, - sortie
    source TEXT NOT NULL,                    -- doc | ajustement | transfert | initial
    document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
    note TEXT
  );
  CREATE INDEX idx_stock_article ON stock_mouvements(article_id, depot_id);

  CREATE TABLE reglements (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    tiers_id INTEGER REFERENCES tiers(id),
    compte_id INTEGER NOT NULL REFERENCES comptes(id),
    sens TEXT NOT NULL,                      -- E encaissement, S décaissement
    mode TEXT NOT NULL DEFAULT 'E',          -- E espèces, C chèque, V virement, B carte
    montant REAL NOT NULL,
    num_piece TEXT,
    libelle TEXT,
    user_id INTEGER REFERENCES users(id),
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_reglements_tiers ON reglements(tiers_id);

  CREATE TABLE reglement_docs (
    reglement_id INTEGER NOT NULL REFERENCES reglements(id) ON DELETE CASCADE,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    montant REAL NOT NULL,
    PRIMARY KEY (reglement_id, document_id)
  );

  CREATE TABLE compteurs (
    type TEXT NOT NULL,
    annee INTEGER NOT NULL,
    dernier INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (type, annee)
  );
  `,
  // --- v0.2 : point de vente (caisse) ---
  `
  ALTER TABLE tiers ADD COLUMN points INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE documents ADD COLUMN session_id INTEGER;
  ALTER TABLE reglements ADD COLUMN session_id INTEGER;

  CREATE TABLE sessions_caisse (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    compte_id INTEGER NOT NULL REFERENCES comptes(id),
    ouvert_le TEXT NOT NULL DEFAULT (datetime('now')),
    fond REAL NOT NULL DEFAULT 0,
    clos_le TEXT,
    especes_comptees REAL,
    attendu REAL,
    ecart REAL
  );

  CREATE TABLE ventes_attente (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    repere TEXT,
    tiers_id INTEGER REFERENCES tiers(id),
    lignes TEXT NOT NULL,
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE raccourcis (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    texte TEXT NOT NULL,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    indice INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE promotions (
    id INTEGER PRIMARY KEY,
    libelle TEXT,
    debut TEXT NOT NULL,
    fin TEXT NOT NULL,
    categorie TEXT NOT NULL DEFAULT '*',      -- * toutes, D détail, G gros
    article_vendu_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    qte_vendue REAL NOT NULL,
    article_offert_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    qte_offerte REAL NOT NULL
  );

  INSERT INTO tiers (code, type, nom_fr, nom_ar) VALUES ('COMPTOIR', 'C', 'Client comptoir', 'زبون الصندوق');
  INSERT INTO parametres (cle, valeur) VALUES
    ('tiers_comptoir_id', CAST((SELECT id FROM tiers WHERE code = 'COMPTOIR') AS TEXT)),
    ('pos_modif_prix', '0'),
    ('fidelite_dinars_par_point', '0'),
    ('fidelite_valeur_point', '1'),
    ('ticket_pied', 'Merci de votre visite');
  `,
  // --- v0.2.1 : la remise globale suit la vente mise en attente ---
  `
  ALTER TABLE ventes_attente ADD COLUMN remise_pct REAL NOT NULL DEFAULT 0;
  `,
];
