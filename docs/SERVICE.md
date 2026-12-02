# Service Jana (jana.jawladev.com) : licences, mises à jour, sauvegardes

Code dans `service/` (PHP 8 + libsodium, MySQL en production, SQLite pour les tests). Il est **déjà écrit et testé** (68 contrôles) ; **déjà en ligne** sur `jana.jawladev.com`.

## Ce qu'il fait
- **Comptes clients** : identifiant + mot de passe créés par vous ; la **licence** (offre, postes, durée, espace de sauvegarde) y est rattachée.
- **Démonstration** : `demo` / `demo` donne une session limitée (durée réglable, 20 min par défaut) : **un seul installateur** pour tout le monde.
- **Licence liée au 1er PC**, vérifiée une fois par jour ; révocation, prolongation, « Libérer le PC » (changement d'ordinateur).
- **Client fictif « essai complet »** : un compte pour essayer toutes les fonctions (offre la plus grande, canal pilote).
- **Nettoyage des versions** (admin → Versions) : bouton « Supprimer » par version et « Supprimer les anciennes versions… » (garde les N dernières). Jamais supprimées : la version la plus récente (tous canaux) et la dernière stable active (celle des vrais clients). L'installateur stocké sur le serveur est effacé aussi ; « Retirer » masque sans effacer.
- **Mises à jour** : vous publiez l'installateur dans l'administration (ou l'atelier GitHub l'y dépose tout seul, canal pilote uniquement, voir ci-dessous) ; empreinte calculée et **signée** ; les magasins le reçoivent (canaux `stable` / `pilote`). Faire passer une version en **stable**, celle que reçoivent les vrais clients, reste **toujours une action manuelle de votre part** dans l'administration, après l'avoir testée sur un Windows réel.
- **Sauvegarde Internet** : une seule copie par client (la nouvelle remplace l'ancienne), **chiffrée par Jana avant envoi** avec une clé propre à la licence que le service distribue (aucune phrase à saisir). Téléchargement par l'administration (copie chiffrée + clé pour l'assistance).
- **Administration** : `https://jana.jawladev.com/admin` (tableau de bord, clients, licences, offres, versions, démonstration).

## Mise en ligne (ce que vous faites)
1. Créer le sous-domaine `jana.jawladev.com` (HTTPS) et une base MySQL chez l'hébergeur (PHP 8 avec libsodium : `php -m | grep sodium`).
2. Générer les clés, **sur votre PC** : `node outils/licence-cles.mjs`. Garder la clé **secrète** pour le secret GitHub ; la clé **publique** se colle dans `core/cle-publique.js` (ou se relit dans l'administration, onglet Tableau de bord).
3. (Le déploiement est automatique à chaque modification de `service/` sur `main`.) Dans GitHub → Settings → Secrets and variables → Actions, créer : `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_DIR`, `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `LICENCE_CLE_SECRETE`, `ADMIN_HASH` (empreinte du mot de passe admin : `php -r "echo password_hash('votre-mot-de-passe', PASSWORD_DEFAULT);"`). Créer aussi `PUBLICATION_JETON` (une chaîne longue et aléatoire, ex. `openssl rand -hex 32`) : c'est le jeton qui permet à l'atelier « Installateur Windows » (`.github/workflows/build-windows.yml`) de déposer tout seul, à chaque installateur fabriqué et testé, une version dans l'administration — **toujours sur le canal pilote**, jamais directement en stable (voir « Mises à jour » plus bas).
4. Actions → « Déployer le service Jana » → Run workflow. Les tables se créent seules au premier appel.
5. Ouvrir `/admin`, créer vos premiers clients et licences, publier la version.

## Tester en local
```bash
LICENCE_CLE_SECRETE="$(contenu du fichier PEM secret)" php service/tests/run.php
```

## Sécurité
Mots de passe hachés (bcrypt), jetons signés Ed25519, limite d'essais par adresse, dossier `stockage/` et `src/` fermés par `.htaccess`, `config.php` jamais versionné, noms de fichiers de sauvegarde strictement validés.

## Envoi de fichiers : toujours en formulaire (multipart), jamais en corps brut
L'hébergement (pare-feu / ModSecurity) bloque avec une erreur 413 tout envoi de fichier en **corps brut** (`--data-binary`, `body: f` en JavaScript) au-delà d'environ 1 Mo — indépendamment des réglages PHP (`post_max_size` à 200M ici, largement suffisant). Un envoi en **formulaire multipart** (`curl -F`, `FormData` en JavaScript) passe sans problème, quelle que soit la taille.

Trouvé le 27/11/2026 en diagnostiquant l'échec du dépôt automatique des installateurs (atelier GitHub). En creusant, le **même défaut touchait aussi la sauvegarde Internet** (`electron/sauvegarde-distante.js` envoyait le fichier `.jbk` en corps brut) : toute sauvegarde réelle de plus d'1 Mo — donc quasiment toutes en pratique — était rejetée en silence côté hébergement. Corrigé le même jour : `service/public/api/index.php` lit désormais le fichier réellement reçu (`$_FILES['fichier']`) quand l'envoi est en formulaire, et revient au corps brut sinon (JSON, etc.) ; `electron/sauvegarde-distante.js`, le panneau admin (`service/public/admin/index.html`) et l'atelier de build envoient tous désormais en formulaire, champ `fichier`.

**Si un nouvel envoi de fichier est ajouté plus tard** (côté client ou dans l'administration), toujours utiliser un formulaire multipart avec un champ nommé `fichier`, jamais un corps brut.

## En-tête Authorization parfois absente de `getallheaders()`
Sur cet hébergement (PHP-FPM/FastCGI courant en mutualisé), `getallheaders()` ne rapporte pas toujours l'en-tête `Authorization`, même quand le client l'envoie bien — un comportement connu et répandu de cette configuration serveur, indépendant de notre code. Toute route protégée par un jeton (`/maj`, `/sauvegarde/*`) refusait alors **tout le monde** avec « Licence inconnue », y compris avec une licence parfaitement valide et activée (vu en production le 29/11/2026 : mise à jour bloquée alors que l'onglet Licence affichait « Licence active »).

Corrigé le 29/11/2026 par `Service::entetesCompletes()` : si `Authorization` est absente des en-têtes, on la reprend dans `$_SERVER['HTTP_AUTHORIZATION']` ou `$_SERVER['REDIRECT_HTTP_AUTHORIZATION']` (ce dernier utilisé quand une règle de réécriture est en jeu). Appelé depuis `service/public/api/index.php` avant de transmettre les en-têtes à `Service::traiter()`.
