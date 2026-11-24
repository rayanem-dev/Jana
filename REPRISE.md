# REPRISE : état du projet

Langue : français (réponses et messages de commit).

## Où on en est (v0.1.0)

Noyau métier, interface, serveur HTTP, application Electron et workflow de compilation Windows en place. 12 tests du noyau, parcours navigateur et test Electron validés (voir README).

## Reste à faire, par priorité

1. **Installateur** : vérifier l'exécution du workflow `Installateur Windows`, installer le `.exe` sur un poste Windows et le dérouler.
2. **Données réelles** : l'archive `AMIRA 01052021 15h00.sapz` est chiffrée (mot de passe du propriétaire nécessaire). Une fois ouverte : écrire un script d'import Firebird → SQLite (articles, tiers, documents) pour migrer les anciennes données.
3. **Modules de l'ancien logiciel non repris** : point de vente, états personnalisés, lots et numéros de série, charges, fidélité, import CSV.
4. **Version en ligne** : `server/http.js` expose déjà l'API ; reste l'hébergement, HTTPS, base serveur, sauvegardes, comptes. Le contrat vitrine jawladev.com (`version.json`, `icon-512.png`, `.htaccess`) est à ajouter le moment venu.
5. Traductions : français et arabe faits ; relecture de l'arabe par une personne arabophone à prévoir.

## Méthode

- Schéma d'origine : `docs/analyse/schema-original-firebird.sql` (extrait avec `isql -x` de Firebird 2.5 sur une copie de `GCVIDE.FDB`, déclencheurs de connexion désactivés pour la lecture).
- Ne jamais modifier les `.rar` ni le `.sapz` : ce sont les sources de référence du propriétaire.
- Toute règle métier nouvelle va dans `core/api.js` avec un test dans `test/core.test.js`, jamais seulement dans l'interface.
