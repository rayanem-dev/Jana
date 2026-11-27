# GestionCommerciale : consignes pour Claude

Répondre et écrire les commits en français. **Lire d'abord `docs/A-FAIRE.md` (passation : consignes du propriétaire, état, reste à faire par priorité)**, puis `REPRISE.md` (état général), `docs/SERVICE.md` et `README.md` (architecture).

- Noyau métier dans `core/` (testé, sans Electron). L'interface ne contient aucune règle de calcul qui ne soit aussi dans le noyau.
- Après toute modification : `npm test`, `npm run build`, et rejouer un parcours dans un navigateur (`npm run serveur`).
- Textes de l'interface : `src/i18n.ts`, toujours en français **et** en arabe.
- Ne pas modifier les archives d'origine (`*.rar`, `*.sapz`).
- Le dépôt est privé ; ne jamais y mettre de mot de passe ni de donnée client réelle hors des archives d'origine.
- Une seule branche : `main`. Ne rien pousser pendant une phase de collecte de bugs tant que le propriétaire ne l'a pas demandé ; le build Windows part à chaque modification du code de l'application (voir `docs/A-FAIRE.md`).
- Le dépôt contient un service en ligne dans `service/` (PHP) : se déploie seul à chaque modification de ce dossier ; ses secrets sont dans GitHub, jamais dans le code.
