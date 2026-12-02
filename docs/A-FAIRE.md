# PASSATION : où on en est et quoi faire ensuite

> À lire en premier par toute nouvelle session (autre compte Claude ou GitHub). Ce fichier est la mémoire du projet : l'état, les consignes du propriétaire et le reste à faire, par priorité. Le mettre à jour à chaque fin de session.

## Le projet
**Jana / جنى** : logiciel de gestion commerciale (caisse, ventes, achats, stock, trésorerie, rapports), reconstruction de l'ancien « Logicom » du propriétaire. Application de bureau Windows : Electron + React/TypeScript + SQLite (`node:sqlite`), français et arabe (de droite à gauche). Dépôt GitHub `rayanem-dev/Jana`, **une seule branche : `main`**. Version actuelle : **0.9.3**.
- `core/` : noyau métier testé (aucune règle de calcul seulement dans l'interface). `src/` : interface. `electron/` : application de bureau, réseau multi-postes, licence, sauvegardes, mises à jour. `server/` : API réseau. `service/` : **service en ligne** `https://jana.jawladev.com` (PHP + MySQL : licences, démonstration, mises à jour, sauvegardes Internet, administration `/admin`).
- Lire aussi : `REPRISE.md` (état général), `docs/SERVICE.md` (service en ligne), `docs/CONTRAT-LICENCE.md` (licences, mises à jour, sauvegarde Internet), `docs/FEUILLE-DE-ROUTE.md`, `docs/CHANGELOG.md` (**journal des versions, en langage clair — à tenir à jour à chaque incrément de version, servira de base à une page « nouveautés » publique**).

## Consignes du propriétaire (à respecter)
- **Répondre et écrire les commits en français.** Messages de commit terminés par les lignes d'attribution demandées par l'environnement.
- **Une seule branche (`main`), un seul build à la fin.** Pendant une phase « on note les bugs », **ne rien pousser** tant que le propriétaire ne l'a pas dit ; il valide en disant « go / nouvelle version / pousse ». Le build Windows part à chaque modification du code de l'application (pas pour `service/`, `docs/`, `*.md`), l'artefact s'appelle `Jana-Setup_<version>` ; le service se déploie tout seul à chaque modification de `service/`.
- **Aucun secret dans le dépôt ni dans la conversation** (mots de passe, clés). Les secrets sont dans GitHub → Settings → Secrets (noms : `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_DIR`, `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `LICENCE_CLE_SECRETE`, `ADMIN_HASH`). La clé publique de licence est dans `core/cle-publique.js` (non secrète).
- Ne pas committer de données clients réelles ; ne pas modifier ni casser les archives d'origine (`*.rar`, `*.zip`, `*.sapz`) ; ne pas chercher à contourner le chiffrement de l'archive AMIRA ; pas de signature de code pour l'instant.
- Le propriétaire teste sur **Windows réel** et envoie des captures : ce qui n'est pas vérifiable ici (impression, tiroir-caisse, scanner, pare-feu, installation, mises à jour silencieuses) doit être dit honnêtement, jamais déclaré « fait ».
- Les crédits du propriétaire sont limités : proposer des petits lots sûrs, tester avant de pousser, expliquer simplement (pas de jargon).

## Méthode de travail
- Tests : `npm test` (≈125 tests du noyau), `npx tsc --noEmit`, `npm run build` ; service : `LICENCE_CLE_SECRETE=<clé de test> php service/tests/run.php` (53 contrôles). Parcours réel : application Electron sous `xvfb-run` pilotée par Playwright (`connectOverCDP`), mode d'essai via `electron/mode.json` (`{"mode":"essai"}` ; **remettre `{"mode":"normal"}` après**).
- Textes : tout texte visible existe en français **et** en arabe (`src/i18n.ts`, `src/i18n2.ts`) ; vérifier qu'aucune clé ne manque.
- Droits : `core/profils.js` (accès par menu, droits, plafonds, dépôts), les appels de l'interface passent par `api._exposer` qui masque les prix d'achat selon le droit `voir_prix_achat`.
- Les méthodes dont le nom commence par `_` ne sont jamais exposées par le réseau ni par l'interface.

## Reste à faire, par priorité (le détail et les décisions sont plus bas)
1. **Export Excel et PDF partout** + **centre de rapports** (catalogue complet : ventes, achats, stock, crédit, finances, caisse, contrôle, comptabilité) : voir « Principe d'export et centre de rapports ».
2. **Stock** : export (inclus dans le point 1), **Réapprovisionnement** à refondre en un écran « À commander » dans Achats (sélecteur de fournisseur par ligne) : voir « Demandes du 27/11 ». *(Le transfert entre dépôts à multisélection est fait : voir « Fait le 27/11 » plus bas.)*
3. Défauts de petits écrans et **version mobile** (gérant : tableau de bord ; inventaire par caméra) : plus tard.
4. Double validation des grosses opérations (optionnelle).
4bis. **Règles de connexion et d'activation** (décidées le 27/11) : **FAIT (28/11)** — aucun accès sans licence (ni même en lecture), un seul chemin d'activation (compte + mot de passe), vérification 1 fois/jour, tolérance 7 jours. Voir `docs/REGLES-LICENCE.md`. Reste : contrôle sur Windows réel par le propriétaire.
4ter. **Demandes du 27/11 (soir), à traiter dans cet ordre** :
   - **a. Verrou de licence** : **FAIT (28/11)** — voir `docs/superpowers/specs/2026-11-27-verrou-licence-design.md` et `docs/REGLES-LICENCE.md`. Sans licence activée, plus aucun accès (lecture comprise) ; activation par compte ou démo de 20 min ; nouvel écran de verrouillage au démarrage sur un PC principal non activé. 126 tests Node passent.
   - **b. Version et mise à jour sur la page de démarrage** : **FAIT (28/11)** — affiche désormais « ⬆ Nouvelle version disponible : vX » sous le numéro de version, sur l'écran de connexion, dès qu'une mise à jour est connue du service (même donnée que Paramètres → Mises à jour, `window.gc.maj.etat()`). Programmer ou appliquer la mise à jour reste dans Paramètres → Mises à jour.
   - **b2. FAIT** : l'atelier « Installateur Windows » (`.github/workflows/build-windows.yml`) dépose maintenant tout seul, à chaque build réussi, l'installateur dans l'administration — **canal pilote uniquement**, le service l'impose lui-même (`service/src/Admin.php` → `publierCi`, jeton dédié `PUBLICATION_JETON`, jamais le mot de passe admin). Passer une version en **stable** (ce que reçoivent les vrais clients) reste une action manuelle du propriétaire dans l'administration, après son propre test sur un Windows réel. 58 contrôles du service passent, dont 5 nouveaux pour cette route.
   - **b4. FAIT (28/11, correctif)** : le panneau admin n'avait en fait **aucun moyen** de télécharger un installateur déposé automatiquement ni de le faire passer en stable — oubli du point b2, repéré par le propriétaire. Ajouté : `POST /admin/versions/canal` (change `stable`/`pilote`, protégé par la session admin) et `GET /admin/versions/telecharger` (téléchargement direct de l'installateur depuis l'admin, même protection), avec les deux boutons correspondants dans l'onglet Versions. 63 contrôles du service passent (5 nouveaux). Aussi corrigé : le champ mot de passe de connexion admin bloquait la saisie dans plusieurs navigateurs (autofocus + autocomplétion du navigateur en conflit) — retiré l'autofocus natif, `autocomplete="off"`.
   - **b3. FAIT (correctif important, trouvé le 27-28/11)** : le dépôt automatique échouait en vrai (erreur 413). Diagnostic (atelier jetable `test-publication.yml`) : l'hébergement bloque tout **envoi de fichier en corps brut** au-delà d'1 Mo environ (pare-feu/ModSecurity, indépendant des réglages PHP). **Le même défaut touchait la sauvegarde Internet** (`electron/sauvegarde-distante.js` envoyait le `.jbk` en corps brut : toute sauvegarde réelle de plus d'1 Mo était donc probablement rejetée en silence jusqu'ici). Corrigé partout en formulaire (multipart, champ `fichier`) : `service/public/api/index.php` (lit `$_FILES` quand il y en a), `electron/sauvegarde-distante.js`, le panneau admin (`televerser`), et l'atelier de build. Voir `docs/SERVICE.md` § « Envoi de fichiers ». 126 tests Node + 58 tests PHP passent. **Reste à faire par le propriétaire avant que tout fonctionne de bout en bout** :
     1. Créer le secret GitHub `PUBLICATION_JETON` si pas encore fait (valeur à part, hors de ce dépôt) ;
     2. **Corriger le chemin d'hébergement** : la racine web de `jana.jawladev.com` est actuellement réglée sur `/www/jana` alors que le code sert depuis `public/` — à corriger en `/www/jana/public` dans le panneau d'hébergement, et le secret `FTP_DIR` en `/www/jana` (pas `/www/jana/public`) pour que `src/` (secrets compris, une fois déployé) se retrouve hors de portée du web ;
     3. Relancer « Déployer le service Jana » (Actions → Run workflow) pour que `config.php` reprenne le bon chemin et le jeton ;
     4. Supprimer dans l'administration (onglet Versions) les entrées de test jetables `0.0.<n>` (canal pilote, notes « diagnostic-… ») créées pendant le diagnostic.
   - **c. Afficheur de prix sur les postes** : **FAIT (28/11, déplacé le 29/11)** — icône « 🏷️ Afficheur de prix » directement sur l'écran de connexion (démarrage du logiciel), **accessible sans se connecter** : un client peut vérifier un prix seul, sans caissier. Ouvre `public/prix.html` en plein écran dans une fenêtre dédiée, pointée sur le serveur du magasin (le PC principal lui-même, ou le serveur distant pour un poste) avec le certificat déjà épinglé (pas d'avertissement de sécurité). **Décision prise faute de consigne du propriétaire** : la touche **Échap** referme la fenêtre (pas de code ni de compte à saisir) — à ajuster si un poste de caisse en libre accès pose problème. **Prévision (29/11, non codée)** : zone réservée dans `public/prix.html` (`#promos`, cachée) pour un futur bandeau de promotions en cours, affiché au repos — reste à construire une route de service qui liste les promotions actives.
   - **d. Offres commerciales** (achat direct par poste, abonnements 1 mois / 1 an…) : pas encore décidées ; tout se gère dans l'administration. Le service devra accepter une licence **sans date de fin** (aujourd'hui `expire` obligatoire).
5. **Validation sur Windows réel** par le propriétaire (scanner, désinstallation avec question « supprimer mes données ? », sauvegarde Internet, impression, mises à jour automatiques) et corrections qui en découlent.
6. Migration depuis Intellix / Cirta / TechPOS / Logicom : attend des échantillons de bases du propriétaire.

---

# Liste à regrouper (bugs et demandes) : on code tout ensemble, puis un seul push

## Fait dans la version 0.6.0 (26/11/2026)
Tout ce qui suit est codé, testé (noyau, service PHP, interface) et poussé sur `main` :
- Scanner : écoute globale, touches physiques, AZERTY/arabe, fin par Entrée ou Tab (caisse et vérificateur de prix).
- Dates en jj/mm/aaaa ; tuiles de la caisse à hauteur fixe ; cases à cocher alignées ; ascenseurs sombres ; bandeau d'essai bidirectionnel ; familles et comptes en arabe.
- Connexion unique ; désinstallation avec question « supprimer aussi mes données ? » (jamais en mode silencieux).
- Fournisseurs : bouton « Nouvelle commande », plafond de solde visible.
- Tableau de bord intelligent et rapports (ventes, achats, stock valorisé, TVA, créances/dettes âgées, export Excel, impression/PDF), graphiques SVG.
- Profils personnalisables, droits par défaut cochés d'office, visibilité (prix d'achat, CA, finances), plafonds (remise, annulation, écart de caisse), dépôts autorisés. Pas d'horaires ni de déconnexion automatique (refusés).
- Sauvegarde Internet automatique (une case, clé de licence, une copie, téléchargement, restauration à l'installation), corbeille sur les copies locales.

**Reste pour une version ultérieure** : version téléphone/tablette (gérant : tableau de bord ; inventaire par caméra), défauts de petits écrans (priorité basse), double validation des grosses opérations, test sur Windows réel.

---
(Notes d'origine, conservées pour mémoire)

Règle du propriétaire (26/11/2026) : ne rien pousser tant qu'il ne l'a pas dit.

## Demandes
1. **Désinstallation** : case à cocher « Supprimer aussi mes données (base, configuration, sauvegardes locales) » (NSIS : page personnalisée ou `deleteAppDataOnUninstall` + question), décochée par défaut.

2. **Fournisseurs / commandes plus visibles** : bouton « Nouvelle commande » depuis la liste et la fiche fournisseur ; solde, plafond, échéances et relevé bien visibles dans la fiche.
3. **Tableau de bord intelligent** (aujourd'hui : 8 chiffres + barres sur 12 mois) : ventes jour/semaine/mois avec comparaison à la période précédente et tendances, meilleurs et pires produits/familles/clients/caissiers, marge brute, panier moyen, tickets, ventes par heure, produits dormants, ruptures et stocks à risque, péremptions, créances et dettes en retard (le plus urgent d'abord), alertes (commandes en retard, écarts de caisse, stock négatif), filtre période et dépôt.
4. **Rapports** (aujourd'hui : marges, export comptable, étiquettes, état Z, charges/pertes/coffre) : ventes par article/famille/client/caissier/période, achats par fournisseur, stock valorisé et rotation, créances/dettes âgées, TVA collectée et déductible, export Excel et PDF de chacun.

   - Ajouts demandés (26/11) : **produits les plus rentables** (marge totale, pas seulement le chiffre d'affaires), **caissiers les plus performants** (ventes, tickets, panier moyen, marge, écarts de caisse, annulations/remises), et tout en **graphiques modernes** : courbes de tendance, barres comparées, camemberts/anneaux par famille, histogramme des ventes par heure, jauges d'objectif, cartes de chiffres avec flèche de variation, tableaux triables ; adaptés au clair/sombre, au français et à l'arabe de droite à gauche, et imprimables.

5. **Utilisateurs et privilèges** (aujourd'hui : 6 profils fixes, 12 droits fins par utilisateur, mot de passe de responsable, journal d'audit). Décisions du propriétaire (26/11) :
   - **Droits par défaut selon le profil** : en choisissant le profil à la création de l'utilisateur, les cases de menus et de droits se **cochent/décochent automatiquement** selon ce dont ce poste a normalement besoin (ex. caissier : caisse, ventes ; sans prix d'achat, marges ni rapports). L'administrateur peut ensuite **ajouter ou retirer** au cas par cas avant d'enregistrer.
   - **Profils personnalisables** : créer un profil (ex. chef de rayon, gérant adjoint), cocher ses menus et droits ; il sert de modèle de départ pour les nouveaux utilisateurs.
   - **Droits de visibilité** : prix d'achat, marges, chiffre d'affaires, tableau de bord, rapports (cachés par défaut aux profils qui n'en ont pas besoin).
   - **Plafonds par utilisateur** : remise maximale, montant d'annulation, écart de caisse toléré.
   - **Droits par dépôt / caisse** : au choix de l'équipe (proposition : un utilisateur peut être limité à certains dépôts ou à sa caisse ; utile dès qu'il y a plusieurs dépôts ou postes).
   - **Double validation** des grosses opérations (optionnelle).
   - **REFUSÉ** : horaires de connexion et déconnexion automatique après inactivité (bloquent le travail pour rien). Garder seulement le blocage après plusieurs mots de passe faux, si on veut une protection.

6. **Sauvegarde sur Internet entièrement automatique** (demande du 26/11) :
   - Écran client : une seule case « Sauvegarder sur Internet » (visible si l'offre inclut le service) ; **plus** de serveur FTP, port, dossier distant, certificat ni phrase de chiffrement dans l'interface (FTP éventuel en section avancée cachée).
   - **Une seule copie en ligne par client** : chaque envoi remplace la précédente (quota et copies_max = 1) ; affichage de la date et de la taille, bouton **Télécharger** (client, et administrateur depuis le panneau).
   - **Chiffrement automatique** : le service génère une clé secrète par licence, l'application la reçoit à l'activation (HTTPS) ; plus de phrase à saisir. Retirer le message « illisible même pour nous » ; le mentionner dans les conditions d'utilisation. Variante (clé détenue par le client seul) refusée car il faudrait garder une phrase de passe.
   - **Restauration après panne** : après connexion au compte dans l'assistant, proposer « Restaurer ma sauvegarde Internet ».
   - **Copies locales** (dossier principal et second dossier) : icône corbeille avec confirmation.

7. **Version mobile (plus tard, pas dans la prochaine version)** — décision du 26/11 : Jana reste sur PC pour l'instant. Une version téléphone/tablette viendra dans une version ultérieure, pour deux usages : **le gérant** (tableau de bord et rapports à distance) et **l'inventaire** (comptage avec la caméra ou le scanner). La caisse tactile sur téléphone n'est pas demandée. En attendant, les défauts de petits écrans relevés par la simulation passent en **priorité basse**.

## Bugs observés
- **Caisse, tuiles produit** : sur les noms longs ou qui passent à la ligne (« Bananes 1 kg », « Carottes 1 kg », « Café moulu 250 g »), le nom est coupé en haut de la tuile et le prix chevauche ; les lignes « Stock … · Famille » passent sur deux lignes et les tuiles n'ont pas la même hauteur. À faire : hauteur fixe, nom sur 2 lignes maximum avec points de suspension, mise en page identique pour toutes les tuiles (capture du 26/11).
- **Connexion unique** : sur l'écran de connexion, seuls les comptes locaux et `demo`/`demo` marchent ; un compte client Jana (ex. `essai-complet`) donne « Identifiant ou mot de passe incorrect » alors que la licence s'active seulement dans l'assistant (étape Compte) ou Paramètres → Licence. À faire : sur un PC non activé, essayer le compte local puis le compte Jana (activation de la licence si valide), message clair selon le cas.
- **Scanner de code-barres** (retour du 26/11, capture de la page « Scannez le code-barres du produit ») : le scanner ne lit rien. Non reproductible ici (sans matériel) ; causes probables à corriger : (1) la page `prix.html` et la caisse dépendent du focus d'un champ (champ hors écran) → écouter les touches sur toute la page, sans focus ; (2) disposition du clavier : scanner en QWERTY et Windows en AZERTY (chiffres reçus comme `&é"'(-`) ou clavier arabe actif → lire la touche physique (`event.code` Digit/Numpad) et convertir les chiffres arabes-indiens ; (3) scanner qui termine par Tab au lieu d'Entrée, ou avec préfixe/suffixe → accepter Entrée/Tab et ignorer préfixes ; (4) saisie trop rapide perdue à cause du rendu → tampon + délai entre touches (distinguer scanner et frappe humaine) ; (5) mode scanner « port série / HID-POS » non géré. À demander : modèle du scanner, ce qui s'affiche quand on scanne (rien, caractères bizarres, chiffres sans Entrée), page concernée (caisse ou vérificateur de prix).

## Simulation complète du 26/11 (255 écrans/onglets : FR/AR, clair/sombre, bureau/mobile)
Automatique : **0 erreur JavaScript, 0 appel refusé, 0 clé de traduction manquante, 0 débordement horizontal de page.** Constats à l'œil sur captures :
- **Dates en format américain** (`mm/dd/yyyy`) dans tous les champs date (Ventes, Rapports, Documents…), même en français et en arabe → régler la langue de Chromium (`--lang`) ou afficher `jj/mm/aaaa`.
- **Paramètres et documents** : cases à cocher (« Thème sombre », « Droit de timbre ») décalées sous leur libellé ; alignement à revoir.
- **Arabe** : noms de données restés en français (familles « Boulangerie », « Fruits et légumes », compte « Caisse », intitulé « Caisse — ») → traductions arabes des familles, comptes, dépôts par défaut et de la démo ; libellé « المجموع ح.ر » ambigu (HT).
- **Arabe, bandeau d'essai** : ordre bidirectionnel brouillé (« ESSAI · إعادة التهيئة بعد 24:27 » s'affiche à l'envers).
- **Caisse sur mobile/tablette (arabe)** : la page est rognée (boutons « استبدال / إرجاع » et titre coupés à gauche), panier et total se chevauchent → mise en page de la caisse non adaptée aux petits écrans.
- **Mobile** : barre de menu horizontale avec ascenseur visible et dernier élément coupé ; ascenseurs blancs en thème sombre (fenêtres et pages).
- **Fournisseurs** : colonnes Téléphone / Ville / Statut vides dans la démo ; pas de bouton « Nouvelle commande » (déjà noté).
- **Tableau de bord** : graphique à deux barres très espacées quand il y a peu de mois (déjà noté dans la refonte).
- Tuiles de la caisse : non reproduit sous Linux (polices différentes) ; le défaut vu sur Windows reste noté plus haut.
- Limites de la simulation : pas de matériel (scanner, imprimante, afficheur), pas de réseau multi-postes, pas de Windows réel.

- (en attente des autres retours de la 0.5.1)

---
## Demandes du 27/11/2026 (version suivante, rien n'est poussé)
1. **Export PDF et Excel dans chaque état du Stock** (et plus largement dans chaque liste et rapport) : bouton « Exporter (Excel) » et « Imprimer / PDF » sur Stock (état, réapprovisionnement, alertes, inventaire, numéros de série), mouvements d'un article, et les autres listes (articles, tiers, documents, trésorerie). Réutiliser `exporterCsv` et l'impression de `src/pages/Analyses.tsx` (à sortir dans un composant commun `BarreExport`).
2. **Réapprovisionnement** (Stock → Réapprovisionnement) : écran peu clair. L'erreur « Choisissez un fournisseur pour chaque article à commander » vient de la colonne Fournisseur, en lecture seule (« — » quand l'article n'a pas de fournisseur principal) : impossible de la corriger sur place. À faire : un **sélecteur de fournisseur par ligne** (rempli d'office avec le fournisseur du dernier achat ou le principal), message d'erreur qui nomme l'article concerné, et **regrouper avec Achats** : ces commandes passent déjà par Achats (elles créent des commandes fournisseur), donc fusionner Stock → Réapprovisionnement, Stock → Alertes de stock et la bannière d'Achats en un seul écran « À commander » dans Achats, avec bouton « Créer les commandes » (une par fournisseur, à valider dans Achats).
3. ~~**Transfert entre dépôts**~~ **FAIT le 27/11 (non poussé, voir « Fait le 27/11 »)**. Demande d'origine (fiche article → Transfert) : (a) **multisélection** : transférer plusieurs articles d'un coup (écran « Transfert de stock » : dépôt source, dépôt destination, liste d'articles cochés avec quantités) ; (b) **quantité préremplie avec le stock disponible** du dépôt source (aujourd'hui 0 par défaut, d'où l'erreur « Quantité invalide ») ; (c) bouton Valider désactivé tant que la quantité n'est pas valide, message clair (« Stock insuffisant : 16 disponibles ») ; (d) un seul bon de transfert imprimable/exportable pour l'ensemble.

---
## Fait le 27/11/2026 (poussé sur `main` sur ordre du propriétaire, build Windows lancé)
**Version sur l'écran de démarrage** : le numéro (`package.json`, 0.6.0) s'affiche sous le bouton Connexion, FR/AR (clé `version`). Application de bureau : `app.getVersion()` ; navigateur : valeur injectée à la compilation (`__APP_VERSION__`, `vite.config.ts`, déclarée dans `src/globals.d.ts`). La version n'a **pas** été augmentée : à faire dans `package.json` avant de publier une version destinée aux mises à jour.

**Transfert entre dépôts** (demande 3 du 27/11) :
- **Noyau** (`core/api.js`) : nouvelle méthode `stock_transferer_lot({ depot_source, depot_dest, lignes: [{ article_id, qte }] })`. Tout ou rien (une ligne refusée n'écrit aucun mouvement) ; une même fiche saisie deux fois est contrôlée sur le total ; retourne les données du **bon de transfert** (dépôts, date, lignes). Messages clairs : « Stock insuffisant pour « X » : 16 disponibles », « Quantité invalide pour « X » », « Aucun article à transférer », « Dépôts identiques ». `stock_transferer` (un article) passe par la même fonction interne `transfererLot`. Audit : `stock_transferer_lot` écrit `stock_transfere` (entité `transfert`, avec les lignes).
- **Interface** : nouvel onglet **Stock → Transfert entre dépôts** (`src/pages/Transfert.tsx`) : dépôt source, dépôt destination, recherche, cases à cocher (tout cocher / décocher), **quantité préremplie avec le stock disponible** du dépôt source, message sous la ligne en erreur, bouton « Valider le transfert » grisé tant que le transfert n'est pas valide, puis **un seul bon** affiché avec « Exporter (Excel/CSV) » et « Imprimer / PDF » (signatures expéditeur / réceptionnaire). La fiche article (Stock → clic sur une ligne → Transfert) a aussi la quantité préremplie et le bouton grisé avec le message « Stock insuffisant : N disponibles ».
- **Textes** FR et AR : clés `tr_*` dans `src/i18n2.ts`.
- **Tests** : `npm test` = 126 tests réussis (dont « transfert de plusieurs articles en un seul bon »), `npx tsc --noEmit` et `npm run build` sans erreur.
- **Pas vérifié** : l'écran n'a pas été rejoué dans un navigateur (pas d'outil de pilotage installé dans cette session) ni sur Windows ; l'impression du bon et la mise en page arabe (droite à gauche) sont à contrôler à l'œil. Le filtre « dépôts autorisés » du profil s'applique à la liste des dépôts de l'écran, mais le noyau ne revérifie pas les dépôts dans `stock_transferer_lot` (comme pour `stock_transferer` avant) : à durcir si on veut une garantie côté serveur.
- **Reste dans la demande 3** : rien. Prochain lot logique : demande 2 (écran « À commander » dans Achats).

---
## Fait le 28/11/2026 (version 0.8.0)
Lot « verrou de licence + indicateur de mise à jour + afficheur de prix » (demandes 4ter.a/b/c du 27/11, détail plus haut), plus le correctif du 413/multipart (b3) et la gestion des versions dans l'admin (b2/b4). Tout est testé (126 tests Node, build et `tsc --noEmit` sans erreur) et poussé sur `main`. **Reste à faire par le propriétaire** : contrôle sur Windows réel (verrou, afficheur de prix, indicateur de mise à jour), et les points listés en 4ter.b3 (secret `PUBLICATION_JETON`, chemin d'hébergement, nettoyage des versions de test). Prochain lot logique : demandes 1 et 2 de la liste du 27/11 (export partout, écran « À commander »).

---
## Fait le 29/11/2026 : bug réel en production, « Licence inconnue » sur les mises à jour
Repéré par le propriétaire (capture d'écran, « Mises à jour » → Licence inconnue, alors que l'onglet Licence affichait « Licence active » et la licence `L-3` était bien activée côté administration). Cause : sur cet hébergement, PHP ne rapporte pas toujours l'en-tête `Authorization` via `getallheaders()` (comportement serveur connu, pas un bug applicatif) — toute route protégée par un jeton (mises à jour, sauvegarde Internet) refusait donc tout le monde. Corrigé en deux temps (`Service::entetesCompletes()` côté PHP, puis une règle `.htaccess` côté Apache — le premier correctif seul ne suffisait pas, confirmé toujours en échec par le propriétaire après le premier déploiement), 5 nouveaux tests PHP (68/68 au vert), détail dans `docs/SERVICE.md`. **Reste à faire par le propriétaire** : vérifier sur le PC réel que « Vérifier maintenant » (Mises à jour) et la sauvegarde Internet fonctionnent bien après ce second déploiement.

## Fait le 29/11/2026 (suite) : clarté de l'interface (demande du propriétaire)
- **Triangle d'avertissement pour une mise à jour disponible** : le texte sous le numéro de version, sur l'écran de connexion, utilise maintenant ⚠️ au lieu de ⬆.
- **Premier démarrage (création du magasin), champs renommés** pour ne plus se confondre avec ceux de la licence (écran séparé, qui disait déjà « Identifiant du compte ») : « Votre nom » → **« Nom de l'administrateur »**, « Identifiant » → **« Identifiant de l'administrateur »** (pré-rempli avec `admin`, modifiable), « Mot de passe » → **« Mot de passe de l'administrateur »**.
- **Afficheur de prix** : déplacé de la barre latérale vers une icône bien visible sur l'écran de connexion lui-même, utilisable sans se connecter (voir point c ci-dessus) ; zone réservée pour un futur bandeau de promotions.
- Testé (126 tests Node, build et `tsc --noEmit` sans erreur). **Confirmé par le propriétaire (29/11)** : l'afficheur de prix en libre-service (sans connexion) convient. Idée notée pour plus tard, pas pour maintenant : des offres par paliers (ex. 2 postes + 2 afficheurs, 5+5, 10+10).

## Fait le 30/11/2026 (version 0.8.2) : classement des articles les plus vendus dans la caisse
Demande du propriétaire : à la caisse, toujours proposer en premier les produits les plus sollicités, en continu. `pos_rechercher` (seule fonction utilisée par l'écran Caisse) calcule maintenant, pour chaque article, la quantité nette vendue sur les **90 derniers jours glissants** (ventes validées, avoirs soustraits) et trie dessus en priorité (ordre alphabétique conservé en repli / égalité). S'applique à la grille complète (« Tous » / par famille) et à la recherche texte. 2 nouveaux tests (classement par popularité, exclusion des ventes hors fenêtre des 90 jours) ; 128/128 tests au vert, build et `tsc --noEmit` sans erreur.

---
## Principe d'export et centre de rapports (demande du 27/11/2026)
**Règle générale : tout état, toute liste et tout rapport de Jana propose « Exporter (Excel) » et « Exporter (PDF) ».** Un seul composant commun (`BarreExport`) et un moteur de rapports générique (définition = titre, filtres, colonnes, requête du noyau, totaux, graphique éventuel) pour ne pas recoder chaque état. PDF réel produit par Electron (`printToPDF`) avec en-tête société, période, utilisateur, date et pied de page ; Excel (.xlsx natif, en plus du CSV) avec totaux. Chaque rapport : filtres période / dépôt / utilisateur, tri, totaux, droits de visibilité (marges, prix d'achat, CA) respectés. Page **Rapports = centre de rapports** : recherche, catégories, favoris, derniers rapports ouverts.

### Catalogue à réaliser (proposition, à valider)
**Ventes** : journal des ventes ; par jour / semaine / mois / année ; par article, famille, marque, client, représentant, vendeur-caissier, dépôt, mode de paiement, heure ; comparaison de deux périodes ; palmarès (meilleurs et pires) ; marge par article, famille, client, vendeur ; remises accordées ; retours et avoirs ; annulations ; ventes à crédit non encaissées ; promotions utilisées ; panier moyen ; ventes jamais facturées.
**Achats** : par fournisseur, article, famille, période ; commandes en cours et en retard ; réceptions et écarts (manquants, excédents, hors commande) ; évolution des prix d'achat par article et fournisseur ; achats comparés aux ventes ; factures fournisseurs à payer.
**Stock (entrées / sorties)** : état valorisé par dépôt et famille ; fiche de stock d'un article (carte) ; mouvements d'entrées et de sorties par article, dépôt, période ; transferts entre dépôts ; pertes et casses ; écarts d'inventaire ; rotation et couverture en jours ; produits dormants ; ruptures et stocks sous seuil ; stocks négatifs ; péremptions (DLC) ; numéros de série et garanties ; analyse ABC (Pareto) ; valeur immobilisée.
**Crédit et tiers** : balance clients et fournisseurs ; balance âgée ; relevé de compte d'un tiers ; créances en retard ; échéancier ; clients à relancer ; plafonds de crédit dépassés ; historique des règlements ; fiche client (achats, produits préférés, points de fidélité).
**Finances et trésorerie** : journal de caisse ; **recettes** (encaissements) par mode et par période ; **dépenses** (charges) par type ; coffre ; flux de trésorerie (entrées et sorties) ; solde par compte ; règlements clients et fournisseurs ; chèques à encaisser ; **résultat** simplifié (CA − coût d'achat − charges) par période ; TVA collectée et déductible (déclaration G50) ; droit de timbre.
**Caisse** : état Z ; **par vendeur / caissier** (ventes, tickets, panier moyen, remises, annulations, écarts) ; sessions de caisse ; écarts de caisse ; ventes par mode de paiement ; retours ; ouvertures du tiroir.
**Contrôle** : journal d'audit ; activité par utilisateur ; opérations sensibles (prix modifié, remise élevée, annulation, suppression) ; connexions échouées ; accès par profil.
**Comptabilité** : export comptable (existe) ; journaux des ventes et des achats ; grand livre des tiers ; états annuels.
**Listes à exporter aussi** : articles, familles, tiers, documents (ventes, achats), mouvements, utilisateurs, étiquettes, inventaires.

### Fait le 01/12/2026 (version 0.9.0, lot 1) : moteur d'export + centre de rapports (début)
Fiche de conception : `docs/superpowers/specs/2026-11-30-centre-rapports-design.md` (relue par un agent avant codage, scope resserré sur ce qui existe déjà). Livré :
- `src/rapports.ts` : types communs (`Rapport`, `Cell`), export Excel natif (`exporterXlsx`, bibliothèque `exceljs`, chargée à la demande pour ne pas alourdir le démarrage) avec en-tête en gras, largeurs de colonnes automatiques et ligne de totaux (colonnes de pourcentage jamais totalisées), et export CSV existant conservé (`exporterCsv`).
- `src/BarreExport.tsx` : composant commun « Exporter (Excel) » / « Exporter (PDF) », avec un gabarit d'impression générique (`.impression.rapport` dans `styles.css`) : en-tête société, titre, période, utilisateur connecté, date d'édition, cartes de synthèse éventuelles, tableau, pied de page. PDF via `window.gc.pdf()` (Electron) ou `window.print()` (navigateur), même mécanisme déjà éprouvé que les impressions de documents.
- Branché sur les 5 rapports d'Analyses (ventes, achats, stock valorisé, TVA, créances/dettes), sur le rapport **Marges**, et sur l'**export comptable** (qui garde en plus son bouton « Télécharger » CSV réglementaire exact, inchangé).
- Testé : `npx tsc --noEmit` et `npm run build` sans erreur, 128/128 tests noyau (aucune logique de calcul touchée, uniquement l'interface). Parcours réel rejoué au navigateur (`npm run serveur`, Playwright) : connexion, onglets Analyses/Marges, export Excel téléchargé et relu (fichier `.xlsx` valide, totaux corrects, pourcentage non totalisé), export PDF déclenche bien l'impression — aucune erreur console.
- **Reporté au lot 2**, comme prévu par la fiche : le reste du catalogue ci-dessus (achats détaillés, stock, crédit/tiers, finances, caisse, contrôle, listes) et la vraie page « centre de rapports » (recherche, catégories, favoris) — pour l'instant, la page Rapports garde ses onglets actuels, maintenant tous équipés du nouvel export.

### Fait le 01/12/2026 (version 0.9.1, lot 2 — étape 1) : export Excel/PDF sur les listes principales
Le domaine « Listes à exporter aussi » du catalogue : `BarreExport` branché directement sur les pages qui existaient déjà (pas de nouvelle requête noyau, juste l'habillage export sur les données déjà affichées à l'écran) :
- **Articles** : export respecte le droit `voir_prix_achat` (colonne prix d'achat absente de l'export si l'utilisateur ne la voit pas à l'écran).
- **Clients / Fournisseurs / Autres tiers** (`Tiers.tsx`) : export avec solde / plafond de crédit (ou points de fidélité pour les cartes).
- **Ventes / Achats** (`Documents.tsx`) : export du journal de la liste affichée (type de document actif, période filtrée si renseignée).
- Testé comme le lot 1 : `tsc`, build, 128/128 tests, parcours navigateur réel (Playwright) sur les 5 pages — Excel téléchargé et relu sur Articles/Clients (fichiers valides), bouton correctement désactivé sans donnée (Fournisseurs/Ventes/Achats vides dans ce test), aucune erreur console.

**Reste à faire pour le lot 2** (pas commencé) :
- Nouveaux rapports du catalogue qui n'existent encore nulle part (pas une simple exposition d'une liste déjà affichée) : balance âgée combinée clients+fournisseurs présentée comme un vrai rapport (aujourd'hui seulement par `rapport_anciennete`, un sens à la fois), relevé de compte d'un tiers (`tiers_releve` existe côté noyau mais pas encore de bouton export dans la fiche tiers), rapports de stock (mouvements, rotation/couverture déjà dans Analyses mais pas fiche de stock par article, ruptures, péremptions), rapports caisse par vendeur/caissier, rapports de contrôle/audit (`Journal.tsx` n'a pas encore `BarreExport`), finances/trésorerie (journal de caisse, recettes/dépenses par période).
- La vraie page « centre de rapports » (recherche, catégories, favoris) à la place des onglets actuels de `Rapports.tsx` — toujours pas commencée, reste utile seulement quand il y aura beaucoup plus de rapports qu'aujourd'hui.
- `Journal.tsx` (journal d'audit) et `Stock.tsx` n'ont pas encore `BarreExport` — candidats évidents pour la suite immédiate.

### Fait le 01/12/2026 (version 0.9.2, lot 2 — étape 2) : export sur Stock et Journal d'audit
- **Stock** (onglet « état », `Etat()` dans `Stock.tsx`) : export de l'état valorisé par dépôt/recherche, avec la valeur totale en carte de synthèse ; colonne coût moyen pondéré + valeur masquée si `voir_prix_achat` absent, comme à l'écran.
- **Journal d'audit** (`Journal.tsx`, Paramètres → Journal d'audit) : export de la liste filtrée (période, action, utilisateur, recherche).
- Testé comme les étapes précédentes : `tsc`, build, 128/128 tests, parcours navigateur réel (Playwright) sur Stock, Rapports/Analyses et Journal — Excel téléchargé et relu, aucune erreur console. Captures gardées, mise en page cohérente avec le reste.

**État du lot 2 à ce stade** : toutes les listes/pages existantes qui affichent un tableau de données ont maintenant Excel/PDF (Analyses×5, Marges, Export comptable, Articles, Clients/Fournisseurs/Autres tiers, Ventes/Achats, Stock, Journal d'audit). Il ne reste **que des rapports qui n'existent nulle part encore** (pas une page à équiper, une vraie requête à écrire) :
- Balance âgée combinée clients+fournisseurs en un seul rapport (aujourd'hui `rapport_anciennete` ne fait qu'un sens à la fois, C ou F).
- Relevé de compte d'un tiers exportable (le calcul `tiers_releve` existe côté noyau — utilisé où ? à vérifier — mais pas de bouton export dans la fiche tiers).
- Rapports stock plus poussés : fiche de stock d'un article (carte), ruptures/ stocks sous seuil en tant que rapport (existe en alerte dans `AlertesStock`, pas en export), péremptions (DLC), numéros de série/garanties (`Series` dans `Stock.tsx` n'a pas encore d'export), analyse ABC.
- Caisse par vendeur/caissier (ventes, panier moyen, remises, écarts) — l'État Z existe par session, pas encore agrégé par caissier sur une période.
- Finances/trésorerie : recettes/dépenses par période et par mode, flux de trésorerie, chèques à encaisser — `Tresorerie.tsx` pas encore regardé.
- Contrôle au-delà du journal brut : opérations sensibles mises en avant, connexions échouées, accès par profil (nécessite d'ajouter ces événements au journal s'ils n'y sont pas déjà, puis des filtres dédiés).
- La vraie page « centre de rapports » (recherche, catégories, favoris) à la place des onglets actuels de `Rapports.tsx` — toujours pas commencée, deviendra utile une fois ces nouveaux rapports ajoutés.

### Fait le 02/12/2026 (version 0.9.3, lot 2 — étape 3) : relevé de compte tiers + alertes de stock exportables
- **Relevé de compte** (fiche Client/Fournisseur/Autre tiers → bouton « Relevé ») : export Excel/PDF ajouté dans la modale (utilise `releve_tiers`, déjà existant côté noyau — fonction trouvée, elle s'appelait `releve_tiers` et non `tiers_releve` comme supposé dans la note précédente).
- **Alertes de stock** (Stock → onglet Alertes, ou le bandeau équivalent côté Achats) : export de la liste filtrée (tout / à commander / sans fournisseur / en commande / reporté / désactivé).
- Testé : `tsc`, build, 128/128 tests, parcours navigateur réel (Playwright, avec un client et une facture de test créés pour avoir des données) — les deux exports téléchargent un `.xlsx` valide, aucune erreur console. (Un faux positif de test est survenu en cours de route : deux modales empilées avaient chacune leur propre bouton « Exporter » et le sélecteur de test ciblait le mauvais au premier essai — corrigé côté script de test uniquement, pas de bug dans l'app.)

**Reste à faire pour le lot 2** (mis à jour) :
- Balance âgée combinée clients+fournisseurs en un seul rapport/export (aujourd'hui `rapport_anciennete` ne fait qu'un sens à la fois, le bouton Analyses permet déjà de choisir C ou F séparément — pas un blocage, juste moins pratique qu'un rapport unique).
- Fiche de stock par article (carte dédiée), péremptions (DLC), numéros de série/garanties (`Series` dans `Stock.tsx` n'a pas encore d'export), analyse ABC — aucun n'a été regardé en détail.
- Caisse par vendeur/caissier agrégé sur une période (l'État Z existe par session, pas encore agrégé par caissier).
- Finances/trésorerie (`Tresorerie.tsx` pas encore regardé).
- Contrôle au-delà du journal brut (événements à ajouter avant de pouvoir les exporter).
- La vraie page « centre de rapports » (recherche, catégories, favoris) — toujours pas commencée.

### Fait le 02/12/2026 (version 0.9.4, lot 2 — étape 4) : trésorerie (reprise de la pause)
La pause du propriétaire est levée : il continuait **dans cette session** (« l'ailleurs » de la note précédente). Reprise à la version 0.9.3.
- **Quatre nouveaux rapports** dans Rapports → Analyses, avec export Excel/PDF (`BarreExport`) et graphiques : **Recettes (encaissements)** par mode, jour, mois, compte ou client ; **Dépenses** (charges de la caisse + règlements sortants fournisseurs/autres) par catégorie, jour, mois ou compte ; **Flux de trésorerie** (entrées, sorties, net, solde cumulé, solde d'ouverture et de clôture) ; **Chèques** reçus et émis. Noyau : `rapport_recettes`, `rapport_depenses`, `rapport_flux`, `rapport_cheques` dans `core/analyse.js`. Réservés au droit `voir_finances` (et module trésorerie). Les règlements « points / fidélité / avoirs » (modes P, F, A) ne comptent pas comme argent encaissé.
- Le solde de clôture du flux est vérifié égal au solde du compte (`compte_solde`) par un test.
- **Limite honnête** : Jana n'enregistre pas la remise en banque d'un chèque ; le rapport liste donc les règlements par chèque, il ne peut pas dire « à encaisser ». Pour un vrai suivi : ajouter un statut (reçu / remis en banque / encaissé / impayé) sur les règlements par chèque.
- Correctif : les accents disparaissaient des noms de fichiers exportés (`Flux_de_tr_sorerie.xlsx`) ; ils sont maintenant retirés proprement (`Flux_de_tresorerie.xlsx`).
- Testé : `tsc`, build, tests (dont 1 nouveau pour la trésorerie), parcours réel sous Electron : 4 rapports, Excel téléchargé, aucune erreur console. Sous Linux seulement.
- **Reste du lot 2** : caisse par vendeur/caissier sur une période ; rapports de stock plus poussés (fiche article, ruptures, péremptions, séries, ABC) ; contrôle (opérations sensibles, connexions échouées) ; page « centre de rapports » (recherche, catégories, favoris) ; statut des chèques ; refonte du réapprovisionnement (écran « À commander » dans Achats). Piste d'amélioration : la courbe du solde démarre à zéro (axe), elle paraît plate sur une courte période.

### Fait le 02/12/2026 (version 0.9.5) : suivi des chèques (demande du propriétaire)
Le propriétaire a demandé d'intégrer le suivi des chèques (limite signalée en 0.9.4). C'est fait :
- **Statuts** : reçu → remis en banque → encaissé (pour un chèque émis : émis → débité), ou **impayé**. Pas de retour en arrière. **Échéance** (chèque postdaté) et **banque** saisies avec le règlement (mode Chèque) ; la remise en banque exige la banque ; historique de chaque changement (utilisateur, date, note).
- **Impayé = annulation de l'effet** : le règlement perd ses affectations (les factures redeviennent à payer) et une **contre-écriture** (règlement inverse, statut `contre`, liée à l'original) retire l'argent du compte et redonne la dette au client, **sans toucher aux calculs de solde existants**. Test : soldes du client et du compte vérifiés avant/après.
- Un chèque déjà remis/encaissé/impayé **ne se supprime plus** (le statut garde la trace). Migration 14 : colonnes sur `reglements`, table `cheque_historique`, déclencheur qui met « reçu » à tout chèque créé, chèques existants passés à « reçu ». Noyau : `core/cheques.js` (`cheques_liste`, `cheques_resume`, `cheque_statut`, `cheque_modifier`, `cheque_historique`).
- **Interface** : Trésorerie → onglet **Chèques** (cartes : à encaisser, échus, remis en banque, impayés, émis non débités ; filtres ; actions par ligne ; historique au clic ; export Excel/PDF), champs échéance/banque dans le formulaire de règlement, rapport « Chèques » enrichi (statut, échéance, banque, totaux), **alerte au tableau de bord** (chèques échus et impayés).
- Testé : `tsc`, build, 130 tests (dont 1 nouveau, long, sur tout le cycle), parcours réel sous Electron (remise avec saisie de la banque, encaissement, impayé, formulaire) sans erreur console. Linux seulement.
- **Incident CI (0.9.4)** : le build Windows de `b0c7950` a produit l'artefact `Jana-Setup_0.9.4` (tests verts) mais l'étape « Déposer l'installateur dans l'administration (canal pilote) » a échoué : `curl: (56) Recv failure: Connection was reset` (coupure réseau vers l'hébergeur pendant l'envoi de ~100 Mo). Pas de lien avec le code. Si l'installateur doit figurer dans l'administration du service, relancer le job ou le déposer à la main.
- **Reste** (inchangé) : caisse par vendeur/caissier sur une période ; rapports de stock plus poussés ; contrôle (opérations sensibles, connexions échouées) ; centre de rapports ; réapprovisionnement refondu dans Achats.

### Fait le 02/12/2026 (version 0.9.6) : caisse par vendeur / caissier sur une période
- **Rapport « Caisse par vendeur »** (Rapports → Analyses, export Excel/PDF, graphique) : par vendeur, par jour ou par jour et vendeur ; tickets, ventes HT/TTC, **panier moyen**, **remises** (globales + lignes, et % de remise), **annulations** (nombre et montant des avoirs issus d'un ticket, attribués à celui qui annule), **encaissements par mode** (espèces, chèques, carte/virement, autres, nets des remboursements), **sessions** et **écart de caisse** cumulé (nombre de sessions avec écart), marge si le droit « marges » est accordé. Noyau : `rapport_caisse` dans `core/analyse.js` (filtre `user_id` disponible côté noyau, pas encore dans l'écran : `users_liste` exige l'accès Paramètres).
- Réservé au droit `voir_ca` : il dévoile le travail des autres ; sans `marges`, pas de colonne marge. Test du noyau avec deux caissières, une remise, une annulation avec superviseur et un écart de clôture (chiffres vérifiés à la main).
- Testé : `tsc`, build, 131 tests, parcours réel sous Electron (3 regroupements, Excel téléchargé, aucune erreur console). Linux seulement. Le tableau est large (13 colonnes) : il défile horizontalement à l'écran, l'export contient tout.
- **Reste** : rapports de stock plus poussés (fiche article, ruptures, péremptions, séries, ABC) ; contrôle (opérations sensibles, connexions échouées) ; centre de rapports ; réapprovisionnement refondu dans Achats ; filtre par vendeur dans l'écran.

### Fait le 02/12/2026 : suppression des versions dépassées depuis l'administration (service uniquement, pas de nouvelle version de l'application)
Demande du propriétaire : pouvoir supprimer les anciennes versions depuis `https://jana.jawladev.com/admin` → Versions. Routes `versions/supprimer` et `versions/nettoyer` (`service/src/Admin.php`), boutons « Supprimer » et « Supprimer les anciennes versions… » (`service/public/admin/index.html`). Garde-fous testés (service/tests/run.php, 76 contrôles) : la version la plus récente et la dernière stable active ne se suppriment jamais (409), session administrateur obligatoire, l'installateur stocké est effacé du serveur. Se déploie seul (modification de `service/`).

**Pause demandée par le propriétaire le 02/12/2026 (03h55)** : il continue ailleurs. Tout ce qui précède (jusqu'à la version 0.9.3) est testé, commité et poussé sur `main` — rien en attente. Prochaine étape prévue à la reprise : Trésorerie (`Tresorerie.tsx`, pas encore regardé), puis le reste du « Reste à faire » ci-dessus, sauf autre priorité donnée par le propriétaire.
