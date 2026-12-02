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

  // --- v0.3 (lot 1) : prix multi-niveaux, coût moyen pondéré, fiche article et tiers enrichies, fidélité par bons ---
  `
  CREATE TABLE marques (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE);
  CREATE TABLE groupes_tiers (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE);
  CREATE TABLE specialites_tiers (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE);

  ALTER TABLE familles ADD COLUMN parent_id INTEGER REFERENCES familles(id);
  ALTER TABLE familles ADD COLUMN commission REAL NOT NULL DEFAULT 0;

  ALTER TABLE articles ADD COLUMN reference2 TEXT;
  ALTER TABLE articles ADD COLUMN reference3 TEXT;
  ALTER TABLE articles ADD COLUMN reference4 TEXT;
  ALTER TABLE articles ADD COLUMN marque_id INTEGER REFERENCES marques(id);
  ALTER TABLE articles ADD COLUMN poids REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN volume REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN plu TEXT;
  ALTER TABLE articles ADD COLUMN vente_vrac INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN cartons_seulement INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN prix_p3 REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN prix_p4 REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN prix_negociable INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN prix_variables INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN seuil_p3 REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN seuil_detail REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN seuil_gros REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN prix_auto INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN cmp REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN dernier_prix_achat REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN stock_critique REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN stock_max REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN suivi_stock INTEGER NOT NULL DEFAULT 1;

  ALTER TABLE tiers ADD COLUMN groupe_id INTEGER REFERENCES groupes_tiers(id);
  ALTER TABLE tiers ADD COLUMN specialite_id INTEGER REFERENCES specialites_tiers(id);
  ALTER TABLE tiers ADD COLUMN objectif_ca REAL NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN delai_paiement INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN bloquer_apres_jours INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN appeler_avant_jours INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN majoration_marge REAL NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN remise_mode TEXT NOT NULL DEFAULT 'N';
  ALTER TABLE tiers ADD COLUMN remise_achat REAL NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN inspection TEXT;
  ALTER TABLE tiers ADD COLUMN resilie INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tiers ADD COLUMN modele_facture INTEGER;

  ALTER TABLE stock_mouvements ADD COLUMN cout REAL;
  ALTER TABLE lignes ADD COLUMN cout REAL;
  ALTER TABLE documents ADD COLUMN representant_id INTEGER REFERENCES tiers(id);
  ALTER TABLE documents ADD COLUMN frais_approche REAL NOT NULL DEFAULT 0;
  ALTER TABLE documents ADD COLUMN import_douane INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE stock_mouvements ADD COLUMN lot_id INTEGER;

  CREATE TABLE codes_barres (
    id INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    qte REAL NOT NULL DEFAULT 1,
    libelle TEXT
  );
  CREATE TABLE colisages (
    id INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    nom TEXT NOT NULL,
    qte REAL NOT NULL
  );
  CREATE TABLE article_fournisseurs (
    id INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    tiers_id INTEGER NOT NULL REFERENCES tiers(id),
    reference TEXT,
    prix_achat REAL NOT NULL DEFAULT 0,
    principal INTEGER NOT NULL DEFAULT 0
  );

  -- fidélité : 1 point par « fidelite_val_point » dinars ; à « fidelite_seuil » points, un bon d'achat
  CREATE TABLE bons_achat (
    id INTEGER PRIMARY KEY,
    tiers_id INTEGER NOT NULL REFERENCES tiers(id),
    date TEXT NOT NULL,
    date_fin TEXT,
    points INTEGER NOT NULL,
    montant REAL NOT NULL,
    consomme INTEGER NOT NULL DEFAULT 0,
    document_id INTEGER REFERENCES documents(id)
  );
  ALTER TABLE reglements ADD COLUMN bon_id INTEGER REFERENCES bons_achat(id);

  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES
    ('timbre_tranche1', '1'), ('timbre_autres', '1'), ('timbre_plafond', '2500'),
    ('marge_gros', '15'), ('marge_detail', '25'), ('marge_p3', '12'), ('marge_p4', '20'), ('marge_min', '4'),
    ('controle_marge_min', '0'),
    ('fidelite_val_point', '50'), ('fidelite_seuil', '20'), ('fidelite_pct', '2'), ('fidelite_validite', '0'),
    ('balance_prefixe', '2'), ('balance_mode', 'poids'), ('pos_manuel', '1');
  UPDATE parametres SET valeur = '0' WHERE cle = 'fidelite_dinars_par_point';

  INSERT INTO articles (code, designation_fr, designation_ar, prix_vente, suivi_stock, actif, unite)
    VALUES ('DIVERS', 'Article divers', 'منتج متنوع', 0, 0, 1, 'U');
  `,

  // --- v0.4 (lots 2 et 3) : clôtures, droits fins, lots et péremption, numéros de série, kits, douane ---
  `
  CREATE TABLE clotures (
    annee INTEGER NOT NULL,
    mois INTEGER NOT NULL,
    domaine TEXT NOT NULL,                   -- V ventes, A achats
    ferme INTEGER NOT NULL DEFAULT 1,
    par INTEGER REFERENCES users(id),
    le TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (annee, mois, domaine)
  );
  ALTER TABLE users ADD COLUMN droits TEXT;

  ALTER TABLE articles ADD COLUMN multi_lots INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN suivi_serie INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN garantie_mois INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN est_kit INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN taux_dd REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN taux_daps REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN taux_tsc REAL NOT NULL DEFAULT 0;
  ALTER TABLE articles ADD COLUMN taux_tee REAL NOT NULL DEFAULT 0;

  CREATE TABLE lots (
    id INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    numero TEXT NOT NULL,
    dlc TEXT,
    cree_le TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (article_id, numero)
  );
  ALTER TABLE lignes ADD COLUMN lot_numero TEXT;
  ALTER TABLE lignes ADD COLUMN lot_dlc TEXT;
  ALTER TABLE lignes ADD COLUMN lot_id INTEGER;
  ALTER TABLE lignes ADD COLUMN series TEXT;

  CREATE TABLE numeros_serie (
    id INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    serie TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'stock',    -- stock | vendu
    doc_entree_id INTEGER REFERENCES documents(id),
    doc_sortie_id INTEGER REFERENCES documents(id),
    tiers_id INTEGER REFERENCES tiers(id),   -- client à qui il a été vendu
    date_entree TEXT,
    date_sortie TEXT,
    garantie_fin TEXT,
    UNIQUE (article_id, serie)
  );

  CREATE TABLE kits (
    id INTEGER PRIMARY KEY,
    kit_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    composant_id INTEGER NOT NULL REFERENCES articles(id),
    qte REAL NOT NULL
  );

  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES
    ('periode1', '30'), ('periode2', '60'), ('periode3', '90'),
    ('modules', '*'), ('modele_facture', '1'), ('pos_remise_max', '100'),
    ('bloquer_perimes', '1'),
    ('compte_achat_ht', '380'), ('compte_achat_tva', '4451'), ('compte_achat_timbre', '4452'), ('compte_achat_ttc', '401'),
    ('compte_vente_ht', '70001'), ('compte_vente_tva', '4454'), ('compte_vente_timbre', '4458'), ('compte_vente_ttc', '411'),
    ('compte_caisse', '530'), ('compte_banque', '512');
  `,
  // 6 : postes (places), journal des postes, réglages réseau, licence, sauvegardes
  `
  CREATE TABLE postes (
    id TEXT PRIMARY KEY,                       -- identifiant stable du poste (généré à l'installation)
    nom TEXT NOT NULL,                         -- nom de l'ordinateur
    ip TEXT,
    statut TEXT NOT NULL DEFAULT 'actif',      -- actif | remplace | attente
    reserve INTEGER NOT NULL DEFAULT 0,        -- place réservée : jamais remplacée
    principal INTEGER NOT NULL DEFAULT 0,
    premiere TEXT NOT NULL,
    derniere TEXT NOT NULL,
    remplace_par TEXT
  );
  CREATE TABLE postes_journal (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    type TEXT NOT NULL,                        -- arrivee | retour | remplacement | liberation | refus | reservation | approbation
    poste TEXT,
    detail TEXT
  );
  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES
    ('postes_delai_h', '2'), ('postes_auto', '1'), ('acces_navigateur', '1');
  `,
  // 7 : ventes faites hors ligne (poste séparé du serveur) rejouées sans doublon
  `
  CREATE TABLE hors_ligne_recus (
    uid TEXT PRIMARY KEY,                      -- identifiant unique de la vente, fixé par le poste
    ref_locale TEXT,
    document_id INTEGER REFERENCES documents(id),
    poste TEXT,
    recu_le TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 8 : alertes de stock persistantes (report, désactivation), produits provisoires créés en caisse
  `
  ALTER TABLE articles ADD COLUMN provisoire INTEGER NOT NULL DEFAULT 0;      -- créé en caisse (produit inconnu), à compléter par l'acheteur
  ALTER TABLE articles ADD COLUMN provisoire_le TEXT;
  ALTER TABLE articles ADD COLUMN provisoire_par TEXT;
  CREATE TABLE alertes_stock (
    article_id INTEGER PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
    statut TEXT NOT NULL DEFAULT 'reporte',    -- reporte | desactive
    jusqua TEXT,                               -- fin du report (AAAA-MM-JJ)
    note TEXT,
    maj TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES ('pos_produit_inconnu', '1');
  `,
  // 9 : journal d'audit (qui a fait quoi) ; réceptions liées aux commandes (commandé / reçu / écart, motifs, reliquat soldé)
  `
  CREATE TABLE journal (
    id INTEGER PRIMARY KEY,
    quand TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    user_id INTEGER,
    login TEXT,
    action TEXT NOT NULL,
    entite TEXT,                               -- document, article, ticket, reglement, utilisateur…
    entite_id INTEGER,
    ref TEXT,                                  -- numéro lisible (FA26/00012, code article…)
    detail TEXT                                -- JSON : avant / après, montants, motif
  );
  CREATE INDEX idx_journal_quand ON journal(quand);
  CREATE INDEX idx_journal_action ON journal(action);

  ALTER TABLE lignes ADD COLUMN origine_ligne_id INTEGER;   -- ligne de commande dont provient la ligne de réception
  ALTER TABLE lignes ADD COLUMN qte_commandee REAL;         -- quantité commandée au moment de la réception
  ALTER TABLE lignes ADD COLUMN ecart_motif TEXT;           -- non_recu | errone | abime | autre
  ALTER TABLE documents ADD COLUMN solde INTEGER NOT NULL DEFAULT 0;   -- commande soldée (reliquat abandonné)
  ALTER TABLE documents ADD COLUMN solde_motif TEXT;
  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES
    ('reception_aveugle', '0'), ('reception_separation', '0'), ('reception_tolerance_pct', '0'),
    ('achat_ecart_prix_pct', '10'), ('antidatage_jours', '0');
  `,
  // 10 : version logicielle de chaque poste (suivi des mises à jour)
  `
  ALTER TABLE postes ADD COLUMN version TEXT;
  `,
  // 11 : charges (dépenses), pertes (casse, péremption, vol), coffre
  `
  CREATE TABLE charges (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    heure TEXT NOT NULL DEFAULT (time('now','localtime')),
    designation TEXT NOT NULL,
    montant REAL NOT NULL,
    type TEXT NOT NULL DEFAULT 'autre',        -- loyer | electricite | salaire | transport | achat_divers | autre
    compte_id INTEGER REFERENCES comptes(id),  -- compte qui paie (caisse, banque)
    session_id INTEGER REFERENCES sessions_caisse(id),
    user_id INTEGER REFERENCES users(id),
    note TEXT
  );
  CREATE INDEX idx_charges_date ON charges(date);
  CREATE TABLE pertes (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    qte REAL NOT NULL,
    cout REAL NOT NULL DEFAULT 0,              -- coût unitaire au moment de la perte
    type TEXT NOT NULL DEFAULT 'casse',        -- casse | perime | vol | autre
    note TEXT,
    user_id INTEGER REFERENCES users(id),
    session_id INTEGER REFERENCES sessions_caisse(id)
  );
  CREATE INDEX idx_pertes_date ON pertes(date);
  CREATE TABLE coffre (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    heure TEXT NOT NULL DEFAULT (time('now','localtime')),
    sens TEXT NOT NULL,                        -- E : entre au coffre, S : sort du coffre
    montant REAL NOT NULL,
    contrepartie TEXT NOT NULL DEFAULT 'autre',-- caisse : l'argent vient de / va vers le tiroir de la session ; autre : propriétaire, banque…
    note TEXT,
    user_id INTEGER REFERENCES users(id),
    session_id INTEGER REFERENCES sessions_caisse(id)
  );
  CREATE INDEX idx_coffre_date ON coffre(date);
  `,
  // 12 : ticket en cours (reprise après coupure), carte de fidélité à code-barres, inventaires par sessions
  `
  CREATE TABLE ticket_en_cours (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    contenu TEXT NOT NULL,                      -- JSON : lignes, client, remise
    maj TEXT NOT NULL DEFAULT (datetime('now'))
  );
  ALTER TABLE tiers ADD COLUMN carte TEXT;      -- carte de fidélité (code-barres)
  CREATE UNIQUE INDEX idx_tiers_carte ON tiers(carte) WHERE carte IS NOT NULL AND carte <> '';

  CREATE TABLE inventaires (
    id INTEGER PRIMARY KEY,
    ref TEXT NOT NULL,
    date TEXT NOT NULL,
    depot_id INTEGER REFERENCES depots(id),
    statut TEXT NOT NULL DEFAULT 'ouvert',      -- ouvert | clos
    note TEXT,
    user_id INTEGER REFERENCES users(id),
    clos_le TEXT,
    resume TEXT                                 -- JSON : écarts à la clôture
  );
  CREATE TABLE inventaire_lignes (
    id INTEGER PRIMARY KEY,
    inventaire_id INTEGER NOT NULL REFERENCES inventaires(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    qte_comptee REAL NOT NULL DEFAULT 0,
    qte_theorique REAL NOT NULL DEFAULT 0,      -- stock au moment du dernier comptage
    maj TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (inventaire_id, article_id)
  );
  INSERT OR IGNORE INTO parametres (cle, valeur) VALUES ('verificateur_prix', '1');
  `,
  // 13 : profils personnalisables, accès par utilisateur (menus, plafonds, dépôts)
  `
  CREATE TABLE profils (
    id INTEGER PRIMARY KEY,
    nom TEXT NOT NULL UNIQUE,
    nom_ar TEXT,
    base_role TEXT NOT NULL DEFAULT 'ventes',   -- profil de base (comportements propres au poste : caisse, stock…)
    modules TEXT,                               -- JSON : accès par menu ; absent = ceux du profil de base
    droits TEXT,                                -- JSON : droits fins (true/false)
    plafonds TEXT,                              -- JSON : remise_max, annulation_max, ecart_max
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );
  ALTER TABLE users ADD COLUMN modules TEXT;
  ALTER TABLE users ADD COLUMN plafonds TEXT;
  ALTER TABLE users ADD COLUMN depots TEXT;      -- JSON : dépôts autorisés ; absent = tous
  ALTER TABLE users ADD COLUMN profil_id INTEGER REFERENCES profils(id);
  `,
  // 14 : suivi des chèques (reçu → remis en banque → encaissé, ou impayé), échéance, banque, historique
  `
  ALTER TABLE reglements ADD COLUMN cheque_statut TEXT;      -- recu | remis | encaisse | impaye ; contre = écriture d'annulation d'un chèque impayé
  ALTER TABLE reglements ADD COLUMN cheque_echeance TEXT;    -- date à laquelle le chèque peut être encaissé (chèque postdaté)
  ALTER TABLE reglements ADD COLUMN cheque_banque TEXT;
  ALTER TABLE reglements ADD COLUMN cheque_origine_id INTEGER REFERENCES reglements(id);
  CREATE TABLE cheque_historique (
    id INTEGER PRIMARY KEY,
    reglement_id INTEGER NOT NULL REFERENCES reglements(id) ON DELETE CASCADE,
    statut TEXT NOT NULL,
    date TEXT NOT NULL,
    note TEXT,
    user_id INTEGER REFERENCES users(id),
    cree_le TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_cheque_hist ON cheque_historique(reglement_id);
  UPDATE reglements SET cheque_statut = 'recu' WHERE mode = 'C' AND cheque_statut IS NULL;
  CREATE TRIGGER reglement_cheque_init AFTER INSERT ON reglements WHEN NEW.mode = 'C' AND NEW.cheque_statut IS NULL
  BEGIN
    UPDATE reglements SET cheque_statut = 'recu' WHERE id = NEW.id;
    INSERT INTO cheque_historique (reglement_id, statut, date, note, user_id) VALUES (NEW.id, 'recu', NEW.date, NULL, NEW.user_id);
  END;
  `,
];
