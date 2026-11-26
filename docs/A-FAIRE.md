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
