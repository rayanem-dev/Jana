# REPRISE : état du projet

Langue : français (réponses et messages de commit).

## Où on en est (v0.2.0)

v0.1.0 : noyau métier, interface, serveur HTTP, application Electron, workflow Windows.
v0.2.0 : **point de vente tactile** (voir README), migrations de base 2 et 3 (une base v0.1.0 se met à jour toute seule, testé), profil `caissier`, 28 tests du noyau.

Sources d'analyse du point de vente : `Logicom-Version-demo (1).zip` (installateur de la démo) et `tg_versiondemo.rar` (dossier installé : base `VERSION DEMO.FDB`, très peu de données). La démo apporte par rapport à la version 2021 : promotions (`PROMOTION`, `DETAIL_PROMOTION`) et abonnements (`ABONNES`, `ABONNEMENT_ARTICLES`). Le point de vente d'origine travaille sur une base locale séparée (`PTVETMP.FDB`, 39 tables) synchronisée avec la base principale : notre caisse écrit directement dans la base unique, qui est locale de toute façon.

## Reste à faire, par priorité

1. **Installateur** : installer le `.exe` sur un poste Windows et dérouler la caisse avec un vrai lecteur de codes-barres et une imprimante ticket 80 mm (jamais testés ici : seul le navigateur et Electron sous Linux l'ont été).
2. **Données réelles** : l'archive `AMIRA 01052021 15h00.sapz` est chiffrée (mot de passe du propriétaire nécessaire). Une fois ouverte : écrire un script d'import Firebird → SQLite (articles, tiers, documents) pour migrer les anciennes données.
3. **Modules de l'ancien logiciel non repris** : abonnements, états personnalisés, lots et numéros de série, charges, import CSV, afficheur client et tiroir-caisse (ports série), plusieurs postes en réseau.
4. **Version en ligne** : `server/http.js` expose déjà l'API ; reste l'hébergement, HTTPS, base serveur, sauvegardes, comptes. Le contrat vitrine jawladev.com (`version.json`, `icon-512.png`, `.htaccess`) est à ajouter le moment venu.
5. Traductions : français et arabe faits ; relecture de l'arabe par une personne arabophone à prévoir.

## Méthode

- Schéma d'origine : `docs/analyse/schema-original-firebird.sql` (extrait avec `isql -x` de Firebird 2.5 sur une copie de `GCVIDE.FDB`, déclencheurs de connexion désactivés pour la lecture).
- Ne jamais modifier les `.rar` ni le `.sapz` : ce sont les sources de référence du propriétaire.
- Toute règle métier nouvelle va dans `core/api.js` avec un test dans `test/core.test.js`, jamais seulement dans l'interface.
