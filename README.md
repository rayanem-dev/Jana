# GestionCommerciale

Logiciel de gestion commerciale pour Windows : articles, clients et fournisseurs, devis / commandes / bons / factures / avoirs, achats, stock multi-dépôts, trésorerie (caisse et banque), règlements affectés aux factures, **point de vente tactile**, tableau de bord, impression (A4, ticket 80 mm et PDF), interface en français et en arabe (de droite à gauche), thème clair ou sombre.

Reconstruction d'un ancien logiciel Delphi / Firebird (« Logicom ») dont le code source était perdu : le modèle de données a été relevé dans la base fournie (`docs/analyse/schema-original-firebird.sql`, 138 tables), le comportement a été réécrit.

## Installer

Le fichier `GestionCommerciale-Setup-x.y.z.exe` est produit par GitHub Actions (onglet **Actions** → dernière exécution → artefact *GestionCommerciale-Setup*, ou page **Releases** pour une version étiquetée `v…`). Il s'installe sans droits administrateur.

Première connexion : identifiant `admin`, mot de passe `admin` — **à changer tout de suite** (Paramètres → Changer mon mot de passe).

Les données sont dans un seul fichier `gestion.db`, dans `%APPDATA%\GestionCommerciale`. Sauvegarde : Paramètres → *Sauvegarder la base* (administrateur).

## Développement

```bash
npm install
npm test            # tests du noyau métier (node:test)
npm run build       # contrôle des types + interface
npm run serveur     # même application dans un navigateur : http://localhost:5174 (base dans donnees/)
npm run electron    # application de bureau
npm run dist        # installateur Windows (à lancer sous Windows, sinon voir le workflow)
```

## Architecture

| Dossier | Rôle |
|---|---|
| `core/` | Noyau métier, sans dépendance à Electron : schéma SQLite (`schema.js`), base (`db.js`), API (`api.js`). Utilise `node:sqlite` (aucun module natif). |
| `electron/` | Fenêtre, pont IPC sécurisé (`preload.cjs`), sauvegarde, impression PDF. |
| `server/http.js` | Expose la même API par HTTP avec sessions : sert aux tests dans un navigateur et de base à une **version en ligne**. |
| `src/` | Interface React + TypeScript (Vite). Traductions dans `src/i18n.ts`. |
| `test/` | Tests du noyau : totaux, TVA, timbre, stock, numérotation, règlements, droits. |

## Règles métier reprises

- Documents ventes : DV devis, CV commande, BL bon de livraison, FA facture, AV avoir. Achats : DA, CA, BR, FF, AF. Numérotation `FA26/00001` par type et par année.
- Un document ne touche le stock et les soldes qu'une fois **validé**. Les bons (BL/BR) sont comptés dans le solde du tiers tant qu'ils ne sont pas facturés ; la facture tirée d'un bon le remplace.
- TVA 0 / 9 / 19 %, exonération par tiers, remise par ligne et globale, droit de timbre (1 %, min 5, max 2 500, paramétrables).
- Stock négatif refusé à la vente (option dans les paramètres), plafond de crédit par client, inventaire et transferts entre dépôts.
- Profils : `admin`, `ventes`, `achats`, `tresorerie`, `stock` (droits vérifiés dans le noyau, pas seulement dans l'interface).

## Point de vente (v0.2)

Page **Caisse** (profil `caissier`, `ventes` ou `admin`) : ouverture de caisse avec fond, scan de code-barres (Entrée), tuiles d'articles par famille, raccourcis par utilisateur, quantités tactiles, remise, client comptoir ou client identifié, vente mise en attente puis reprise, paiement au pavé numérique (espèces avec rendu, carte, chèque, virement, paiements mixtes, vente à crédit pour un client identifié), promotions « X achetés = Y offerts », points de fidélité gagnés puis utilisés en paiement, ticket 80 mm, annulation de ticket par un responsable (avoir + remboursement), bilan « X » et clôture avec écart.

- Les règles (prix, promotions, points, paiements, droits) sont dans `core/caisse.js`, testées dans `test/caisse.test.js`. Le prix ne peut être modifié en caisse que par un administrateur, ou si le réglage est activé.
- Réglages : Paramètres → fidélité, modification de prix, pied de ticket, promotions.
- Raccourcis clavier : F2 payer, F4 mettre en attente.

## Pas encore repris de l'ancien logiciel

Abonnements, numéros de série, colisage et lots, charges et affaires, états personnalisés (`.frf`), import CSV, multi-postes réseau, transferts avec succursales, afficheur client et tiroir-caisse (ports série). Voir `REPRISE.md`.
