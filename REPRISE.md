# REPRISE : état du projet

Langue : français (réponses et messages de commit).

## Où on en est (v0.6.0, branche `main`)

**Une seule branche : `main`.** Le build « Installateur Windows » part à chaque modification du code de l'application (pas pour `service/`, `docs/` ni les `.md`) ; l'artefact s'appelle `Jana-Setup_<version>`. Le service `jana.jawladev.com` (dossier `service/`) se déploie automatiquement à chaque modification de `service/`. Voir `docs/SERVICE.md`.

**Nouveautés 0.6.0** (détails dans `docs/A-FAIRE.md`, section « Fait ») : tableau de bord intelligent et rapports avec graphiques (`core/analyse.js`, `src/graphiques.tsx`) ; profils personnalisables, droits de visibilité (prix d'achat, chiffre d'affaires, finances), plafonds par utilisateur, droits par dépôt (`core/profils.js`, `src/pages/Acces.tsx`) ; sauvegarde Internet automatique à clé de licence, une copie, restauration à l'installation ; scanner tolérant aux claviers AZERTY/arabe ; connexion unique (compte du magasin, démo, compte Jana) ; commande depuis un fournisseur ; désinstallation avec suppression facultative des données (`build/installer.nsh`) ; dates jj/mm/aaaa.

**Ancien état (v0.3.0)**

- v0.1 : noyau, interface, Electron, workflow Windows. v0.2 : point de vente tactile. **v0.3 : lots 1, 2 et 3** (voir README : prix et marges, CMP, fidélité d'origine, échange, échéancier, clôtures, droits fins, modules activables, lots et péremption, séries, kits, douane, export comptable, étiquettes, réseau multi-postes) et habillage **Jana** (nom, logo, icône, installateur `Jana-Setup-x.y.z.exe`).
- 61 tests du noyau et du serveur ; parcours navigateur complet ; application Electron (Linux) vérifiée, réseau multi-postes compris. **Aucun installateur n'a été compilé pour la v0.3** (demande du propriétaire) : les commits des lots portent `[skip ci]`. Pour compiler : pousser un commit sans `[skip ci]`, ou lancer le workflow à la main.
- Le dossier des données Windows est maintenant `%APPDATA%\Jana` (ancien : `GestionCommerciale`). Choix du propriétaire : pas de migration.
- Suite prévue : voir `docs/FEUILLE-DE-ROUTE.md` (poste client, licence, matériel, essai).
- Sources d'analyse : captures du logiciel d'origine (menus, fiches tiers, articles, paramètres, point de vente), bases Firebird 2021 / démo / 2017. La table `DOSSIERS` (2017) liste les modules activables de l'original (lots, séries, kits, balance, fidélité, multi-caisses, échéancier…) : c'est le modèle de nos modules activables. Les données de licence qu'elle contient n'ont pas été reprises.

## Reste à faire, par priorité

1. **Essai sur matériel réel** : compiler l'installateur, l'installer sur Windows et dérouler la caisse avec un vrai lecteur de codes-barres, une balance et une imprimante ticket 80 mm (jamais testés ici : seuls le navigateur et Electron sous Linux l'ont été). Vérifier les codes-barres Code 128 imprimés avec un lecteur.
2. **Données réelles** : l'archive `AMIRA 01052021 15h00.sapz` est chiffrée (mot de passe du propriétaire nécessaire). Une fois ouverte : écrire un script d'import Firebird → SQLite (articles, tiers, documents) pour migrer les anciennes données.
3. **Modules de l'ancien logiciel non repris** : abonnements, charges et affaires, production, états personnalisés (`.frf`), import CSV, cloud et commandes en ligne, afficheur client et tiroir-caisse (ports série), transferts avec succursales. Les « sous-dossiers 1 et 2 » ne sont volontairement pas repris.
4. **Version en ligne** : `server/serveur.js` expose l'API (sessions, expiration, limite d'essais) ; reste l'hébergement, HTTPS, base serveur, sauvegardes, comptes. Une base unique par client (SQLite) ou un moteur serveur sont à trancher. Le contrat vitrine jawladev.com (`version.json`, `icon-512.png`, `.htaccess`) est à ajouter le moment venu.
5. Traductions : français et arabe faits ; relecture de l'arabe par une personne arabophone à prévoir.

## Méthode

- Schéma d'origine : `docs/analyse/schema-original-firebird.sql` (extrait avec `isql -x` de Firebird 2.5 sur une copie de `GCVIDE.FDB`, déclencheurs de connexion désactivés pour la lecture).
- Ne jamais modifier les `.rar` ni le `.sapz` : ce sont les sources de référence du propriétaire.
- Toute règle métier nouvelle va dans `core/api.js` avec un test dans `test/core.test.js`, jamais seulement dans l'interface.


## État v0.4.0 (novembre 2026) : phases A à F codées
Voir `docs/FEUILLE-DE-ROUTE.md` (décisions, ce qui existe, **à valider sur banc**) et `docs/CONTRAT-LICENCE.md`. Règles : ne rien compiler sans accord du propriétaire (commits `[skip ci]`), les workflows « Installateur Windows » (branche) et « Installateur d'essai » (manuel) fabriquent les installateurs. Tests : `npm test` (≈ 85), plus les parcours Electron réels (deux instances, `--user-data-dir`, `--remote-debugging-port`, Playwright `connectOverCDP`).
