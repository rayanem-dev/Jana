# Contrat du service de licences (JawlaDev)

À écrire côté jawladev.com (PHP + MySQL). Jana ne parle qu'à ce service pour la licence ; **aucune donnée commerciale** n'est transmise.

Adresse de base : `https://jana.jawladev.com/api/licence` (constante `URL_LICENCE` dans `electron/licence.js`) ; les routes sont `…/activer` et `…/verifier`.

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

## `POST /activer`
Corps : `{ "code": "XXXX-XXXX-XXXX", "machine": "<empreinte>", "nom_pc": "...", "version": "0.4.0" }`
- Le `code` est remis au client à l'achat (usage unique par licence ; une réactivation sur un autre PC est autorisée depuis le panneau d'administration JawlaDev, ce qui invalide l'ancienne `machine`).
- Succès : `{ "jeton": "..." }` · Échec : `{ "erreur": "Code inconnu" }` (HTTP 4xx).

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
