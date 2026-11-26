# Jana / جنى

Logiciel de gestion commerciale pour Windows : articles, clients et fournisseurs, devis / commandes / bons / factures / avoirs, achats, stock multi-dépôts, trésorerie (caisse et banque), règlements affectés aux factures, **point de vente tactile**, tableau de bord, impression (A4, ticket 80 mm et PDF), interface en français et en arabe (de droite à gauche), thème clair ou sombre.

Reconstruction d'un ancien logiciel Delphi / Firebird (« Logicom ») dont le code source était perdu : le modèle de données a été relevé dans la base fournie (`docs/analyse/schema-original-firebird.sql`, 138 tables), le comportement a été réécrit.

## Installer

Le fichier `Jana-Setup-x.y.z.exe` est produit par GitHub Actions (onglet **Actions** → dernière exécution → artefact *Jana-Setup_x.y.z*, ou page **Releases** pour une version étiquetée `v…`). Il s'installe sans droits administrateur.

Première connexion : identifiant `admin`, mot de passe `admin` — **à changer tout de suite** (Paramètres → Changer mon mot de passe).

Les données sont dans un seul fichier `gestion.db`, dans `%APPDATA%\Jana`. Sauvegarde : Paramètres → *Sauvegarder la base* (administrateur).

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

## Fonctions (v0.3)

**Prix et marges.** Quatre niveaux de prix (détail, gros, P3, P4) plus prix de revient et dernier prix d'achat ; catégorie de prix et majoration par client ; prix variables selon la quantité ; remise automatique du client ; coût moyen pondéré recalculé à chaque achat (et à chaque dévalidation) ; prix calculés depuis le coût avec des marges par défaut ; marge brute par article et par famille (coût figé au moment de la vente) ; prix minimum contrôlé.

**Articles et tiers.** Références 2 à 4, marque, familles hiérarchiques avec commission, poids, volume, PLU, codes-barres multiples (cartons), colisages, fournisseurs par article, seuils de stock, réapprovisionnement avec commandes fournisseurs groupées ; groupes, spécialités, employés, représentants et cartes de fidélité ; échéancier par client (délai, blocage après X jours de retard, appel avant échéance).

**Caisse tactile.** Scan et balance (codes-barres poids / prix), cartons, saisie manuelle, échange et retour, fidélité d'origine (1 point par 50 DA, bon d'achat à 20 points), promotions « X achetés = Y offerts », attente et reprise, paiements mixtes, rendu, ticket 80 mm, bilan et clôture avec écart. Une action au-dessus des droits du caissier demande le mot de passe d'un responsable.

**Suivi.** Clients à appeler, ordres de paiement, balance âgée, péremptions, clôture de période et d'exercice, droits fins par utilisateur.

**Avancé.** Lots et dates de péremption (premier périmé, premier sorti, lots périmés bloqués), numéros de série et garanties, kits, droits de douane et frais d'approche à l'import, export comptable CSV équilibré (comptes paramétrables), étiquettes de prix avec code-barres Code 128.

**Modules.** Un seul logiciel, avec toutes les options : chaque module (caisse, achats, lots, séries, kits, fidélité, étiquettes, réseau…) s'active ou se désactive dans Paramètres → Modules, selon l'activité du magasin.

**Plusieurs caisses.** Un PC garde la base et partage sur le réseau local (Paramètres → Plusieurs caisses) ; les autres postes ouvrent l'adresse affichée dans un navigateur. Liste des postes connectés, expiration des sessions, limite d'essais de connexion. Le réseau local n'est pas chiffré : ne pas exposer ce port sur Internet.

- Règles dans `core/` : `api.js` (documents, stock, règlements), `gestion.js` (prix, coût, marges, réapprovisionnement), `caisse.js`, `controle.js` (clôtures, échéancier, droits, modules), `avance.js` (lots, séries, kits, compta). Tests : `test/*.test.js` (61).
- Raccourcis clavier en caisse : F2 payer, F4 mettre en attente.

## Pas encore repris de l'ancien logiciel

Abonnements, charges et affaires, production, états personnalisés (`.frf`), import CSV, cloud et commandes en ligne, transferts avec succursales, afficheur client et tiroir-caisse (ports série), deuxième sous-dossier (volontairement non repris). Voir `REPRISE.md`.
