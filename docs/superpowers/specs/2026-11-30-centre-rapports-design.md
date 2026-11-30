# Centre de rapports + export Excel/PDF — lot 1 (conception)

## Intention et pourquoi
Demande du propriétaire (27/11, confirmée le 30/11) : « tout état, toute liste et tout rapport de Jana propose Exporter (Excel) et Exporter (PDF) », avec un moteur générique de rapports et une page Rapports qui devient un vrai centre de rapports (recherche, catégories, favoris). Le catalogue proposé dans `docs/A-FAIRE.md` liste près de 80 rapports répartis sur 8 domaines (ventes, achats, stock, crédit/tiers, finances, caisse, contrôle, comptabilité) : trop pour un seul lot. Ce document couvre uniquement le **lot 1** : poser le moteur et l'export, et migrer dessus les rapports qui existent déjà, pour obtenir tout de suite un vrai `.xlsx` et un PDF propre sur du réel. Les lots suivants ajouteront le reste du catalogue domaine par domaine.

## État des lieux (déjà en place)
- `core/analyse.js` : 5 rapports (ventes, achats, stock valorisé, TVA, créances/dettes par ancienneté), groupables selon le type.
- `core/gestion.js` : `rapport_marges`. `core/avance.js` : `export_compta`.
- `src/pages/Analyses.tsx` + `src/pages/Rapports.tsx` (onglets) : affichent ces rapports, avec `exporterCsv` (CSV + BOM, « Excel » au sens large).
- Impression PDF déjà câblée (`window.gc.pdf` → `printToPDF` côté Electron ; `window.print()` en secours navigateur), avec une famille de gabarits CSS `.impression.modele*` (en-tête société, tableau, totaux) utilisée aujourd'hui document par document (facture, Z de caisse, étiquettes) — pas encore de gabarit générique « rapport ».
- Droits déjà en place dans `core/profils.js` (`voir_ca`, `marges`, `voir_prix_achat`, etc.), déjà vérifiés par les rapports existants.

## Objectifs (lot 1)
1. Un moteur de rapports générique côté noyau : chaque rapport est une **définition déclarative** (titre, catégorie, droit requis, filtres, requête, colonnes avec type et total éventuel, graphique éventuel), exécutée par une méthode générique.
2. Un composant d'export commun (**BarreExport**) : bouton Excel (vrai `.xlsx`, avec totaux), bouton PDF, bouton Imprimer — réutilisable partout.
3. Un gabarit d'impression générique pour les rapports (en-tête société, titre, période, utilisateur, date d'édition, tableau, totaux, pied de page), dans la même famille que les gabarits existants.
4. La page Rapports devient un **centre de rapports** : recherche, catégories, favoris, derniers rapports ouverts.
5. Migration d'un premier rapport existant (**marges**, le plus simple) vers ce système, comme preuve de bout en bout. Les 4 autres rapports d'Analyses (ventes, achats, stock, créances), le rapport TVA et l'export comptable restent sur leurs pages actuelles pour ce lot (voir « Relecture » plus bas), simplement accessibles depuis le nouveau centre de rapports.

## Non-objectifs (reportés)
- Le reste du catalogue (~70 rapports restants des domaines achats, stock, crédit/tiers, finances, caisse, contrôle, comptabilité, listes) : lots séparés, domaine par domaine, dans l'ordre du catalogue.
- Export Excel/PDF sur les listes simples hors centre de rapports (articles, tiers, documents...) : lot séparé, pourra réutiliser `BarreExport` tel quel.
- Étiquettes et impressions de documents individuels (facture, ticket, Z, transfert) : inchangés, ce ne sont pas des « rapports » au sens tableau de données.

## Anti-objectifs
- Ne pas casser les impressions actuelles (ticket, facture, Z, étiquettes).
- Ne pas dupliquer la logique métier des rapports existants : le registre les référence, ne recopie pas leurs requêtes.
- Ne pas inventer une nouvelle notion de droits : réutiliser `core/profils.js`.

## Contraintes
- Règle du projet : aucune règle de calcul dans l'interface qui ne soit aussi dans le noyau → le moteur de requêtes (définitions, exécution, totaux) vit dans `core/`, testé sans Electron.
- La génération du fichier `.xlsx` et le déclenchement de l'impression/PDF restent côté renderer (comme le CSV aujourd'hui), pour marcher aussi bien dans l'app Electron que dans `npm run serveur` (navigateur, pas de `window.gc`).
- Textes d'interface en français et en arabe (`src/i18n.ts`/`i18n2.ts`).
- Tests Node sur toute nouvelle logique du noyau ; `npm test`, `npx tsc --noEmit`, `npm run build` avant de pousser.

## Approches envisagées
- **Bibliothèque Excel** : `exceljs` (gère styles, largeurs de colonnes, totaux en gras, feuille par rapport, maintenue) retenue plutôt que `xlsx`/SheetJS (historique de failles de sécurité non corrigées sur d'anciennes versions). Génération côté renderer, téléchargement en `Blob` — même mécanique que le CSV actuel.
- **Emplacement du moteur** : un nouveau fichier `core/rapports.js` avec un registre de définitions, plutôt que de transformer chaque fichier existant (`analyse.js`, `gestion.js`, `avance.js`) — ces fichiers gardent leurs fonctions telles quelles, `rapports.js` les référence. Évite une réécriture risquée de logique qui marche déjà et qui est testée.
- **Favoris / derniers rapports ouverts** : stockés en `localStorage` (propre à l'appareil), pas de nouvelle table en base — c'est une préférence d'affichage, pas une donnée métier à synchroniser entre postes.

## Décisions techniques (mes choix, pas à valider par le propriétaire)
- `core/rapports.js` expose deux méthodes : `rapports_definitions(user)` (liste filtrée par droits : id, titre, catégorie, filtres attendus — pour construire le centre de rapports) et `rapports_executer({ id, filtres }, user)` (vérifie le droit de la définition, appelle sa fonction de requête, retourne `{ titre, colonnes, lignes, totaux, graphe? }`).
- Le rapport « marges » migré est déclaré comme une définition qui appelle directement `rapport_marges` (déjà testée) — aucune requête SQL dupliquée. Les futures migrations (lot 2) suivront le même principe.
- Renderer : `src/BarreExport.tsx` (nouveau) avec les 3 boutons ; `src/pages/Rapports.tsx` réécrite en centre de rapports (recherche + catégories + favoris) qui ouvre un composant générique `Rapport.tsx` (filtres selon la définition, tableau via le `Table` existant, totaux, graphique si présent, `BarreExport`).
- CSS : nouveau gabarit `.impression.rapport` ajouté à la famille existante dans `styles.css`.

## Relecture (revue par un second agent) : scope du lot 1 resserré
Une relecture technique a comparé cette fiche au code réel et remonté un point important : les 7 « rapports existants » ne sont pas 7 variantes d'une même forme. `rapport_tva` renvoie deux tableaux côte à côte (collecte/déductible), `export_compta` est un format comptable réglementaire déjà figé (CSV précis, droit à part, bloqué en essai), et surtout `Analyses.tsx` n'est pas 5 rapports statiques mais **une page dynamique** : colonnes qui changent selon le regroupement choisi et selon que l'utilisateur voit les marges, cartes de synthèse (`resume`) sur 3 des 5 types, graphique ou courbe temporelle selon le regroupement. Forcer tout ça dans un contrat générique `{titre, colonnes, lignes, totaux, graphe}` dès le lot 1 obligerait soit à appauvrir ces pages, soit à sur-complexifier le moteur avant d'avoir un seul cas réel qui tourne.

**Décision : le lot 1 migre un seul rapport existant (`rapport_marges`, le plus simple — un tableau plat déjà muni de totaux calculés côté interface) pour prouver le moteur de bout en bout, et laisse `Analyses.tsx` (5 rapports dynamiques), `rapport_tva` et `export_compta` sur leurs pages actuelles, inchangées, simplement accessibles depuis le nouveau centre de rapports comme des pages « spéciales » (lien, pas fiche générique).** Elles rejoindront le moteur générique dans un lot 2, une fois le contrat éprouvé sur un cas réel et élargi avec ce qu'on aura appris (colonnes conditionnelles, cartes de synthèse, tableaux multiples). Ça évite de perdre du comportement ou de deviner un contrat trop tôt.

Autres précisions suite à la relecture (choix techniques, tranchés) :
- **Droits** : `rapports_executer` est une méthode exposée normale, passe par `_exposer` (masquage des coûts déjà automatique par nom de champ). Le « droit requis » déclaré dans une définition sert uniquement à filtrer le centre de rapports (menu/recherche) ; le contrôle de sécurité réel reste dans la fonction existante (`autoriser`, `ext.droit`), appelée telle quelle — pas de duplication, pas de nouvelle surface de risque.
- **Totaux** : calculés par la définition elle-même (une colonne déclare `total: 'somme'` ou rien), jamais par une somme automatique naïve — évite de sommer une colonne de pourcentage par erreur.
- **`exceljs`** vs alternative : retenu pour lot 1 (maintenu, gère styles/totaux) ; comme toute dépendance ajoutée au code applicatif déclenche un build Windows, elle est ajoutée seulement au moment de coder le lot 1, pas avant.
- **PDF hors Electron** : le composant générique lit l'en-tête société via la même source que `Documents.tsx` (`parametres_publics`/`params()`), utilisateur courant via le contexte déjà disponible dans l'app — rien de nouveau à inventer.
- **Favoris** : en `localStorage`, revérifiés contre `rapports_definitions(user)` à l'affichage (un favori devenu inaccessible après changement de droits est simplement masqué, pas supprimé de la liste stockée).
- **i18n/catégories** : les catégories du centre de rapports suivent les 8 domaines du catalogue (A-FAIRE.md), même si un seul domaine (gestion/marges) est peuplé au lot 1 — les lots suivants remplissent les catégories vides. RTL du tableau générique : reporté, le composant `Table` actuel n'a pas de logique RTL et ce n'est pas propre au lot 1.

## Ce qui reste à l'implémenteur
- Le détail exact des champs de la définition de rapport (TypeScript côté renderer, validation côté noyau).
- Le mapping précis des filtres actuels de `Analyses.tsx` (période, regroupement) vers le format générique de filtres.
- Les clés i18n nécessaires (fr + ar) pour le centre de rapports, les nouveaux boutons, les catégories.
- Les tests Node du nouveau `core/rapports.js` (vérification des droits, exécution, totaux).
- Décider si `Analyses.tsx` et l'ancien `Rapports.tsx` à onglets sont supprimés une fois la migration faite, ou gardés en redirection — recommandation : supprimer, le centre de rapports les remplace entièrement (évite deux chemins pour la même chose).
