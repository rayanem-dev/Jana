# Verrou de licence : « pas de licence, pas d'accès » (conception)

Statut : **codé et testé (28/11/2026)**. Voir `docs/REGLES-LICENCE.md` section « Fait (28/11) » pour le détail des fichiers modifiés. Contrôle sur Windows réel encore à faire par le propriétaire.

## Intention
Personne n'utilise Jana sans avoir soit une licence activée, soit ouvert la démonstration de 20 minutes. Raison supposée (à confirmer) : éviter l'usage gratuit prolongé.

## Règle (décidée par le propriétaire, 27/11/2026)
- **Jamais activé** (aucun jeton de licence) : **aucun accès** au logiciel. Deux portes seulement : activer la licence avec le compte créé sur le site, ou la démonstration de 20 minutes.
- **Déjà activé puis expirée, révoquée, liée à un autre PC, horloge reculée ou non vérifiée depuis plus de 7 jours** : **lecture seule** (comportement actuel : consultation, exports, impressions ; ni vente, ni document, ni mouvement de stock). Raison : le client doit toujours pouvoir récupérer ses données.
- Activation : **compte + mot de passe seul** (plus de code d'activation).
- Vérification en ligne **une fois par jour** ; tolérance hors ligne **7 jours**.
- Fin des 30 jours d'évaluation.

## Buts / non-buts / à éviter
- Buts : règle impossible à contourner par un poste de caisse ou le mode navigateur ; message clair pour le client ; un seul chemin d'activation.
- Non-buts : changer le service en ligne (`service/`), les offres, la sauvegarde Internet.
- À éviter : verrou qui ne tient qu'à l'écran ; bloquer un client dont l'abonnement a expiré au point qu'il ne puisse plus exporter ses données.

## Approches considérées
1. Verrou à l'écran seulement : simple, mais contournable (postes, mode navigateur).
2. **Verrou dans le noyau + écran de verrouillage : choisie par le propriétaire.**
3. Fenêtre de verrouillage séparée au lancement : double l'écran d'activation existant.

## Conception retenue (approche 2)
- **Noyau (`core/licence.js`)** : sans jeton, `etatLicence` retourne un état `verrouillee` (`bloquee: true`, `verrouillee: true`, message clair) au lieu de l'évaluation de 30 jours. La démonstration (jeton `demo`, 20 min) reste l'état `demo`, non verrouillé.
- **Noyau (`core/api.js`)** : en plus de la lecture seule actuelle (écritures refusées), quand l'état est `verrouillee` **toute** méthode est refusée, sauf une courte liste blanche (état de la licence, activation, démo, quitter la démo). Les postes de caisse et le mode navigateur passent par le même noyau : ils sont donc verrouillés quand le principal l'est.
- **Application de bureau (`electron/`)** : l'information « verrouillée » fait partie de ce que renvoie le démarrage (`window.gc.demarrage()`), pour que l'interface choisisse son écran sans appeler l'API métier.
- **Interface (`src/App.tsx`)** : nouvelle phase `verrou`, **avant** l'assistant et la connexion : écran avec deux actions : « Activer ma licence » (identifiant + mot de passe du compte) et « Essayer la démonstration (20 min) ». Après activation : assistant de premier lancement (création du magasin), puis connexion. Le champ « code d'activation » est retiré de l'assistant et de Paramètres → Licence. Textes FR et AR dans `src/i18n2.ts`.
- **Postes du magasin** : ils ne portent pas la licence. Si le principal est verrouillé, le poste affiche « Le PC principal n'est pas activé » au lieu de la connexion.
- **Messages** : mises à jour et sauvegarde Internet sans vraie licence : « Activez votre licence pour recevoir les mises à jour (Paramètres → Licence) » à la place de « Licence inconnue ».
- **Builds sans clé de licence** (développement) : restent non protégés, sans verrou. À vérifier : le build publié contient bien `core/cle-publique.js` renseigné.

## Tests à écrire
- `core/licence` : sans jeton → `verrouillee` ; avec jeton démo → `demo` ; expirée / révoquée / non vérifiée → lecture seule (inchangé).
- `core/api` : en état `verrouillee`, une méthode de lecture (ex. `articles_liste`) est refusée ; la liste blanche passe ; en lecture seule, la consultation reste possible.
- Contrôle sur **Windows réel** par le propriétaire (premier lancement, activation, démo, révocation, hors ligne).

## Laissé au réalisateur (à trancher en codant, sans changer le résultat)
- Forme exacte de la liste blanche des méthodes autorisées en état verrouillé.
- Comment le bouton « Essayer la démonstration » déclenche la session démo (aujourd'hui : `demo` / `demo` via `licence_compte`, relancement de l'application).

## Décisions complémentaires du propriétaire (27/11/2026, soir)
- **Aucune évaluation, pour personne** : les installations existantes sont verrouillées dès la mise à jour qui contient le verrou. La licence est la seule autorité sur la validité de Jana.
- **Deux formes de licence**, toutes gérées depuis la page d'administration : **achat direct** (par poste) ou **abonnement** d'une durée (1 mois, 1 an, etc.) selon l'offre commerciale (**pas encore décidée**). Le client n'a qu'un seul logiciel ; l'administration l'active ou le désactive.
- **Conséquence technique (à traiter plus tard, quand l'offre sera décidée)** : le noyau sait déjà gérer une licence sans date de fin (`expire` facultatif dans `core/licence.js`), mais le service exige aujourd'hui une date de fin (colonne `licences.expire` obligatoire, offres avec `duree_jours` toujours renseigné). Un « achat direct » demande donc une petite évolution du service (`service/`, qui se **déploie seul** à chaque modification de ce dossier). Hors périmètre de ce verrou : en attendant, un achat direct se représente par une date de fin très lointaine.
