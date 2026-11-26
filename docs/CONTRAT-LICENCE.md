# Contrat du service de licences (JawlaDev)

À écrire côté jawladev.com (PHP + MySQL). Jana ne parle qu'à ce service pour la licence ; **aucune donnée commerciale** n'est transmise.

Le service est **écrit et testé** dans `service/` (voir `docs/SERVICE.md`). Adresse de base des licences : `https://jana.jawladev.com/api/licence` (`URL_LICENCE` dans `electron/licence.js`) ; routes `…/activer` et `…/verifier`. Mises à jour : `…/api/maj`. Sauvegardes : `…/api/sauvegarde/*`.

## Clés
- `node outils/licence-cles.mjs` fabrique le couple Ed25519 **une seule fois**.
- **Publique** : à coller dans `core/cle-publique.js` (tant qu'elle vaut `null`, l'application n'est pas protégée).
- **Secrète** : reste sur le serveur de licences (hors dépôt). En PHP : `sodium_crypto_sign_detached` (libsodium, Ed25519).

## Jeton de licence
`base64url(JSON) + "." + base64url(signature Ed25519 sur la première partie, telle quelle)`

Charge JSON :
| champ | sens |
|---|---|
| `v` | 1 |
| `id` | identifiant de licence (ex. `L-2026-0042`) |
| `client` | nom du client |
| `places` | nombre de postes (le PC principal compte) |
| `expire` | `AAAA-MM-JJ` (fin d'abonnement) |
| `machine` | empreinte du PC principal (fournie à l'activation) |
| `tolerance_j` | jours sans vérification en ligne avant lecture seule (défaut 7) |

## `POST /licence/activer` (connexion par compte)
Corps : `{ "identifiant": "nour", "mdp": "…", "machine": "<empreinte>", "nom_pc": "...", "version": "0.5.0" }`
- Le client saisit **l'identifiant et le mot de passe de son compte** (créé par vous dans l'administration). La licence (durée, nombre de postes, espace de sauvegarde) est celle de son offre. Elle se lie au **premier PC** ; une réactivation sur un autre PC se fait par « Libérer le PC » dans l'administration.
- **`demo` / `demo`** : renvoie un jeton de **démonstration** (`demo: true`, `duree_demo_min`, par défaut 20, réglable dans l'administration). Jana ouvre alors la base fictive remise à zéro à chaque échéance, sans sauvegarde, export ni partage.
- Succès : `{ "jeton": "...", "client": "…", "places": 5, "expire": "2027-11-26" }` · Échec : `{ "erreur": "…" }` (401 identifiants, 403 sans licence / expirée, 409 autre PC, 429 trop d'essais).

## `POST /verifier` (une fois par jour, par le PC principal)
Corps : `{ "id": "L-2026-0042", "machine": "<empreinte>", "version": "0.4.0", "postes": 3 }`
- Normal : `{ "jeton": "<jeton renouvelé>" }` (nouvelle `expire`, nouveau nombre de `places`, etc.).
- Licence désactivée (impayé, fraude) : `{ "revoquee": true }` → Jana passe en lecture seule.
- Erreur : `{ "erreur": "..." }`.
- **Surveillance** : le service peut détecter la même licence venant de plusieurs `machine` ou de plusieurs villes (adresse IP) et la désactiver.

## Comportement de Jana
| État | Effet |
|---|---|
| Sans clé publique dans le build | aucune protection (développement) |
| Pas de licence | 30 jours d'évaluation (3 postes), puis lecture seule |
| Licence valide, vérifiée il y a moins de 1,5 jour | normal |
| Vérification en retard mais dans la tolérance | normal + bandeau |
| Au-delà de la tolérance, expirée, révoquée, autre PC, horloge reculée | **lecture seule** : consultation, exports et impressions restent possibles ; plus de ventes, documents ni mouvements |

## Version d'essai
Installateur séparé (`npm run dist:essai`, ou workflow « Installateur d'essai ») : pas de licence, base en mémoire remise à zéro toutes les 20 minutes, sans sauvegarde, export ni partage, « ESSAI » sur les impressions.

## Parcours client (décision du propriétaire, novembre 2026)
Le client récupère sa licence **depuis Internet** : il saisit le code d'activation remis à l'achat (ou se connecte à son espace sur `jana.jawladev.com`) ; le service renvoie le jeton signé, qui porte **le nombre de postes** de son réseau (`places`). Jana affiche ce nombre dans Paramètres → Licence. Le service tient, pour chaque client : licence, nombre de postes, date d'expiration, PC principal activé, historique des vérifications.

## Sauvegarde Internet (espace client sur `jana.jawladev.com`)
Le client coche **une seule case** (« Sauvegarder sur Internet ») : il ne voit ni serveur, ni port, ni phrase de chiffrement. Jana envoie chaque nuit (heure réglable, 00:01 par défaut) la copie de sa base, **chiffrée automatiquement** avec une clé propre à sa licence.

- **Une seule copie en ligne par client** : l'envoi de la nuit remplace la précédente (espace limité). Le service supprime les autres copies au dépôt.
- **Clé de chiffrement** : générée par le service pour chaque licence (`GET /sauvegarde/cle`), distribuée à l'application sur HTTPS (jeton de licence + machine). Le client n'a rien à saisir ni à retenir, et la retrouve en se reconnectant à son compte après une panne. Conséquence : le service peut techniquement déchiffrer les copies ; à mentionner dans les conditions d'utilisation.
- **Restauration** : au premier lancement, après la connexion au compte, l'assistant propose « Restaurer mes données » si une copie existe. Depuis Paramètres → Sauvegarde, le client peut aussi la restaurer ou la **télécharger** (déchiffrée, en base `.db`).
- **Administration** (`/admin` → Licences) : date de la dernière copie, **Télécharger** (copie chiffrée) et **Clé** pour l'assistance (`node outils/dechiffrer-sauvegarde.mjs copie.jbk CLE sortie.db`). La clé n'apparaît jamais dans les listes.

| Route (jeton de licence) | Rôle | Réponse |
|---|---|---|
| `GET /sauvegarde/cle` | Clé de chiffrement de la licence (créée au premier appel) | `{ "cle": "…43 caractères…" }` |
| `GET /sauvegarde/etat` | Ce que permet l'offre du client | `{ "quota_mo": 500, "utilise_mo": 38, "copies_max": 1, "taille_max_mo": 50 }` |
| `GET /sauvegarde/liste` | Sa copie | `[ { "nom": "jana-sauvegarde.jbk", "taille": 4182312, "quand": "…" } ]` |
| `POST /sauvegarde/depot?nom=jana-sauvegarde.jbk` | Dépose la copie (corps binaire) ; remplace la précédente | `{ "ok": true }` ou `{ "erreur": "…" }` |
| `GET /sauvegarde/telecharger?nom=…` | Récupère la copie | octets |
| `DELETE /sauvegarde/supprimer?nom=…` | Supprime la copie | `{ "ok": true }` |

Une licence expirée ne peut plus déposer (402) mais ses copies restent téléchargeables. Le FTP/FTPS reste disponible comme réglage avancé du noyau (non proposé dans l'interface).

## Mises à jour automatiques (`GET /maj`)
`GET https://jana.jawladev.com/api/maj?version=0.4.0&canal=stable` (en-têtes `Authorization: Bearer <jeton>` et `X-Machine`).
- Pas de nouvelle version : `{}`.
- Nouvelle version : `{ "version": "0.5.0", "notes": "Texte court pour l'administrateur", "url": "https://…/Jana-Setup-0.5.0.exe", "sha256": "<empreinte hex>", "taille": 105000000, "signature": "<base64url>" }`.
- `signature` : signature **Ed25519 de la chaîne `jana-maj|<version>|<sha256>`** avec la même clé secrète que les licences. Jana vérifie l'empreinte **et** la signature avant de proposer l'installateur aux postes : un fichier ou une version modifiés sont refusés.
- `canal` : `stable` (par défaut) ou `pilote` (les magasins pilotes reçoivent la version d'avance).
- Le téléchargement (`url`) accepte le même jeton. Une licence expirée peut toujours recevoir les corrections de sécurité (à décider côté service).

Côté Jana : le PC principal vérifie toutes les 6 h, télécharge une fois, puis sert l'installateur aux postes du magasin (réseau local, HTTPS épinglé). Installation planifiée à l'heure choisie (00:00 par défaut) ou immédiate ; sauvegarde automatique avant ; installation silencieuse puis relance.
