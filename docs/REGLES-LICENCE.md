# Règles de connexion et d'activation (licence) : décisions du propriétaire, 27/11/2026

Ces règles **remplacent** le tableau « Comportement de Jana » de `docs/CONTRAT-LICENCE.md` pour ce qui les contredit.
**État du code : NON appliqué** (voir « À faire »). Le code actuel suit encore l'ancien comportement.

## Décisions
1. **Sans licence activée : lecture seule dès le début.** Plus de période d'évaluation de 30 jours. Aucune vente, aucun document, aucun mouvement de stock tant que la licence n'est pas activée. Consultation, exports et impressions restent possibles. Pour essayer Jana : la **démonstration** (20 minutes, base fictive) ou la version d'essai.
2. **Un seul chemin d'activation : le compte (identifiant + mot de passe)** créé par le propriétaire dans l'administration. Le code d'activation disparaît de l'interface.
3. **Vérification en ligne : une fois par jour** (inchangé). Révocation, prolongation ou changement d'offre sont connus du PC au plus tard à la vérification suivante (jusqu'à 24 h).
4. **Tolérance hors ligne : 7 jours** (inchangé) avant la lecture seule.

## Règles qui restent valables
- La licence se lie au **premier PC** qui l'active ; changement d'ordinateur par « Libérer le PC » dans l'administration.
- Lecture seule aussi pour : licence expirée, révoquée, liée à un autre PC, horloge reculée, vérification trop ancienne.
- Seul le **PC principal** porte la licence ; les postes la suivent (nombre de postes porté par le jeton).
- Les mises à jour et la sauvegarde Internet exigent une **vraie licence** (pas la démonstration, pas l'absence de licence) : l'écran doit le dire clairement au lieu d'afficher « Licence inconnue ».

## Points encore ouverts (à décider avant de coder)
- **Premier lancement** : l'assistant (création du magasin, du premier utilisateur) doit rester utilisable avant l'activation, sinon impossible de s'activer ni de configurer. À préciser : l'assistant demande l'activation en premier, ou la lecture seule n'empêche que les opérations commerciales ?
- **Démonstration** : aujourd'hui `demo` / `demo` est traité en local (sans le service) dans l'application de bureau. À unifier : la démo passe-t-elle toujours par le service ?
- **Clients déjà installés** en période d'évaluation : basculent-ils tout de suite en lecture seule, ou gardent-ils leur reste de 30 jours ?
- **Build sans clé publique** (développement) : reste « non protégé » ; s'assurer que le build publié contient bien la clé.
- **Même PC sur plusieurs comptes** : l'administration montre le même PC sur deux licences (L-1 et L-2) ; décider si un PC ne peut porter qu'une licence à la fois.
- **Mot de passe du compte** : il sert de clé d'activation ; prévoir qu'un changement de mot de passe n'affecte pas un PC déjà activé, et que « Nouveau mot de passe » reste réservé à l'administration.

## À faire une fois les points ouverts tranchés
1. `core/licence.js` : sans jeton → lecture seule immédiate (état `non_activee`), message clair ; supprimer l'évaluation de 30 jours (garder la constante seulement si des clients existants en ont besoin).
2. Interface d'activation (`src/Assistant.tsx`, `src/App.tsx`, Paramètres → Licence) : retirer le champ « code », ne garder que identifiant + mot de passe ; message explicite quand il n'y a pas de licence.
3. Message des mises à jour / sauvegarde Internet sans vraie licence : « Activez votre licence pour recevoir les mises à jour (Paramètres → Licence) ».
4. Tests de `core/licence` mis à jour (cas sans jeton) ; service : aucun changement nécessaire pour les décisions 1 et 2 ; mettre à jour `docs/CONTRAT-LICENCE.md`.
5. Contrôle sur Windows réel (activation, lecture seule, révocation, hors ligne) par le propriétaire.
