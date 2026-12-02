# Journal des versions

Historique des versions publiées de Jana, en langage clair (pas les messages de commit). Sert de mémoire interne et, plus tard, de matière pour une page « nouveautés » publique (vitrine).

**À tenir à jour** : ajouter une entrée à chaque incrément de version (`package.json`), dans le même commit.

## 0.9.3 — 02/12/2026
- Export Excel et PDF ajoutés au relevé de compte d'un client/fournisseur et aux alertes de stock.

## 0.9.2 — 01/12/2026
- Export Excel et PDF ajoutés à l'état de stock et au journal d'audit.

## 0.9.1 — 01/12/2026
- Export Excel et PDF ajoutés aux listes Articles, Clients, Fournisseurs, Autres tiers, Ventes et Achats.

## 0.9.0 — 01/12/2026
- Nouveau : export Excel (.xlsx) et PDF ajoutés aux rapports de gestion (ventes, achats, stock, TVA, créances, marges) et à l'export comptable, avec totaux et mise en page soignée (en-tête magasin, période, utilisateur, date).
- Première étape d'un centre de rapports plus complet à venir.

## 0.8.2 — 30/11/2026
- Caisse : les produits les plus vendus ces 90 derniers jours s'affichent maintenant en premier dans la grille (recherche et liste complète), pour retrouver plus vite les articles qui partent le plus.

## 0.8.1 — 29/11/2026
- Correction : sur certains hébergements, les mises à jour et la sauvegarde Internet échouaient avec « Licence inconnue » alors que la licence était bien active.
- Écran de connexion : icône ⚠️ quand une nouvelle version est disponible ; icône « Afficheur de prix » dédiée (vérification de prix par scan de code-barres), utilisable en libre-service sans se connecter.
- Premier démarrage (création du magasin) : champs du compte administrateur renommés pour ne plus se confondre avec ceux de la licence (« Nom de l'administrateur », « Identifiant de l'administrateur », « Mot de passe de l'administrateur »).

## 0.8.0 — 29/11/2026
- Verrou de licence : plus aucun accès à l'application sans licence activée (fin de la période d'essai de 30 jours ; reste la démonstration de 20 minutes).
- Écran de connexion : indicateur « nouvelle version disponible ».
- Nouveau : afficheur de prix plein écran (vérification de prix par scan de code-barres).

## 0.7.0 — 28/11/2026
- Correction d'un blocage des envois de fichiers volumineux (sauvegarde Internet, mises à jour) sur certains hébergements.
- Administration : téléchargement d'une version publiée, et passage d'une version en canal stable.
- Administration : correction du champ de mot de passe qui ne recevait plus la saisie.

## Avant le 28/11/2026
Versions antérieures non détaillées dans ce journal.
