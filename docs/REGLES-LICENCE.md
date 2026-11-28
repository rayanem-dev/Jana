# Règles de connexion et d'activation (licence) : décisions du propriétaire, 27/11/2026

Ces règles **remplacent** le tableau « Comportement de Jana » de `docs/CONTRAT-LICENCE.md` pour ce qui les contredit.
**État du code : appliqué (28/11)**, voir « À faire » ci-dessous pour le détail des points traités et testés.

## Décisions
1. **Sans licence activée : aucun accès au logiciel** (mise à jour de la décision du soir du 27/11). Plus de période d'évaluation, pour personne, installations existantes comprises. Deux portes seulement : licence activée avec le compte créé sur le site, ou **démonstration de 20 minutes**. La lecture seule (consultation, exports, impressions) ne concerne que les licences **déjà activées** puis expirées, révoquées ou non vérifiées depuis plus de 7 jours. Conception : `docs/superpowers/specs/2026-11-27-verrou-licence-design.md`.
2. **Un seul chemin d'activation : le compte (identifiant + mot de passe)** créé par le propriétaire dans l'administration. Le code d'activation disparaît de l'interface.
3. **Vérification en ligne : une fois par jour** (inchangé). Révocation, prolongation ou changement d'offre sont connus du PC au plus tard à la vérification suivante (jusqu'à 24 h).
4. **Tolérance hors ligne : 7 jours** (inchangé) avant la lecture seule.

## Règles qui restent valables
- La licence se lie au **premier PC** qui l'active ; changement d'ordinateur par « Libérer le PC » dans l'administration.
- Lecture seule aussi pour : licence expirée, révoquée, liée à un autre PC, horloge reculée, vérification trop ancienne.
- Seul le **PC principal** porte la licence ; les postes la suivent (nombre de postes porté par le jeton).
- Les mises à jour et la sauvegarde Internet exigent une **vraie licence** (pas la démonstration, pas l'absence de licence) : l'écran doit le dire clairement au lieu d'afficher « Licence inconnue ».

## Fait (28/11)
1. `core/licence.js` : sans jeton → état `verrouillee` (aucun accès, lecture comprise, message clair) ; l'évaluation de 30 jours a disparu. `core/api.js` bloque désormais quasiment toutes les méthodes publiques tant que `api._lic.verrouillee` est vrai (seules les méthodes internes `_`-préfixées passent).
2. Interface d'activation : plus de champ « code » nulle part dans l'interface (`src/pages/Licence.tsx`, `src/Assistant.tsx`) — uniquement identifiant + mot de passe du compte Jana. Nouvel écran **Verrou** (`src/App.tsx`) affiché dès le démarrage sur un PC principal déjà configuré mais non activé (ou dont le jeton a disparu) ; il réutilise le formulaire `Compte` de l'assistant (compte ou démonstration 20 min). Un poste qui tente de se connecter alors que le principal est verrouillé reçoit un message clair (« demandez au responsable de l'activer »), plutôt que l'erreur brute du noyau.
3. `core/api.js` renvoie le message du noyau (« Aucune licence activée : activez votre compte ou essayez la démonstration ») sur toute tentative d'accès ; les écrans de mise à jour / sauvegarde Internet en héritent naturellement.
4. Tests de `core/licence` et `electron/licence` (gestionnaire : activation, vérification, tolérance, révocation, horloge) à jour et verts (`npm test`, 126/126).
5. **Reste à faire** : contrôle sur Windows réel (activation, lecture seule, révocation, hors ligne) par le propriétaire.

## Points encore ouverts (non traités par ce lot)
- **Démonstration** : `demo` / `demo` reste traité en local dans l'application de bureau (pas unifié avec le service).
- **Build sans clé publique** (développement) : reste « non protégé » ; vérifier que le build publié contient bien la clé.
- **Même PC sur plusieurs comptes** : pas tranché.
- **Mot de passe du compte** : pas de garde-fou particulier ajouté ; à surveiller si un changement de mot de passe doit affecter les PC déjà activés.
