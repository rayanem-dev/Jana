# GestionCommerciale : consignes pour Claude

Répondre et écrire les commits en français. Lire d'abord `REPRISE.md` (état, reste à faire, méthode) puis `README.md` (architecture).

- Noyau métier dans `core/` (testé, sans Electron). L'interface ne contient aucune règle de calcul qui ne soit aussi dans le noyau.
- Après toute modification : `npm test`, `npm run build`, et rejouer un parcours dans un navigateur (`npm run serveur`).
- Textes de l'interface : `src/i18n.ts`, toujours en français **et** en arabe.
- Ne pas modifier les archives d'origine (`*.rar`, `*.sapz`).
- Le dépôt est privé ; ne jamais y mettre de mot de passe ni de donnée client réelle hors des archives d'origine.
