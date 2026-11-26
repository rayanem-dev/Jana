# Feuille de route : poste client, licence, matériel (arrêtée avec le propriétaire, novembre 2026)

Statut : **phases A à F codées et testées sous Linux** (reste : validation sur Windows et sur le matériel réel, voir « À valider sur banc » en bas). Le noyau (lots 1 à 3, v0.3) est fait ; ce document décrit la suite.

## Décisions arrêtées

**Produit.** Un seul logiciel, **Jana** (pas d'éditions) ; tous les modules sont actifs par défaut et se désactivent dans Paramètres → Modules.

**Installation et postes.**
- Un installateur pour tous ; n'importe qui peut installer. Les droits s'appliquent à la connexion (identifiant + mot de passe).
- Au premier démarrage : « nouveau magasin (principal) » ou « poste d'un magasin existant ».
- Nouveau magasin : assistant (nom du magasin, compte administrateur avec son propre mot de passe). **Supprimer l'ancien `admin` / `admin` par défaut.**
- Poste : il **cherche seul le serveur** sur le réseau local et s'y connecte, **sans code de poste**. S'il trouve plusieurs serveurs, il affiche les noms de magasin ; sinon saisie manuelle de l'adresse.
- **Places** selon la licence ; le PC principal et un poste bureau ou stock comptent chacun comme un poste.
- Un poste garde sa place. Quand toutes les places sont prises et qu'un nouveau PC arrive, il remplace automatiquement un poste **absent depuis plus de 2 heures** (réglable de 1 à 72 h). Le même nom d'ordinateur reprend d'abord sa propre place. L'administrateur peut **libérer une place tout de suite** et **réserver** des places (jamais remplacées ; le principal l'est toujours).
- Réglage « accepter les nouveaux postes automatiquement » (actif par défaut). **Journal** de chaque arrivée et remplacement. Un poste remplacé voit un message clair.
- Un seul serveur pour le moment. Vendre si le serveur tombe : plus tard (phase F).

**Sécurité.** Échange **chiffré** (HTTPS, certificat du serveur épinglé par les postes, sans avertissement de navigateur). Limite d'essais de connexion conservée. Conseil : Wi-Fi des clients séparé du réseau des caisses. Accès navigateur conservé mais secondaire (désactivable).

**Licence.** Abonnement par nombre de postes (packs), vérification en ligne une fois par jour ; tolérance courte sans Internet (7 jours par défaut, réglable côté service). Licence signée (clé publique dans Jana, clé secrète chez JawlaDev), liée au PC principal, réactivation depuis le panneau d'administration. Le propriétaire écrit lui-même le service de licences (PHP + MySQL, dépôt JawlaDev) ; on lui fournira le contrat d'API. Le service ne reçoit aucune donnée commerciale.

**Mises à jour.** Le serveur reçoit la mise à jour ; chaque poste la **télécharge depuis le serveur** au lancement (pas d'Internet nécessaire aux postes). Un poste de version différente est refusé avec un message clair.

**Signature de l'installateur.** Pas de certificat pour l'instant (avertissement Windows accepté, à acheter quand les ventes le justifieront).

**Protection du logiciel** (retenues) : intégrité des fichiers vérifiée au démarrage et mode développeur interdit (fusibles Electron) ; **installateur d'essai fabriqué à part** (sans sauvegarde, export ni partage) ; détection du retour en arrière de l'horloge ; surveillance côté service (même licence sur deux PC ou deux villes). Options plus tard : brouillage du code de licence, chiffrement de la base par une clé de licence.

**Version d'essai.** Installateur à télécharger, sans clé de licence : base remise à zéro **toutes les 20 minutes** (données de démonstration aux dates du jour), compte à rebours visible, avertissement 2 minutes avant, « ESSAI » sur les impressions. Non utilisable pour travailler. La vitrine propose le téléchargement.

**Matériel** (priorité dans cet ordre) : imprimante ticket thermique 80 mm avec tiroir-caisse relié à l'imprimante (Xprinter, Epson TM-T20) ; imprimante A4 (Canon LBP6000) ; afficheur client ; balance (Rongta RLS 1100 et semblables). Réglage **imprimante par type de document** : ticket, document A4, étiquettes. Boutons de test (impression, tiroir, afficheur) pour valider chaque installation. Le matériel ne peut pas être testé en développement : il faut un banc d'essai ou le technicien. À fournir : modèle d'imprimante à étiquettes (langage TSPL ou ZPL), modèles de lecteurs et de balances.

## Phases

| Phase | Contenu | Dépend de |
|---|---|---|
| **A. Rôles** (✔) | Assistant de premier démarrage, rôle principal / poste, suppression de `admin`/`admin`, recherche du serveur, messages si injoignable | — |
| **B. Postes** (✔) | Places, remplacement des absents, réservation, journal, chiffrement avec certificat épinglé, contrôle de version, mise à jour depuis le serveur | A |
| **C. Matériel** (✔ code ; à valider sur matériel) | Imprimantes par type de document, impression directe du ticket, tiroir, boutons de test ; puis afficheur et balance | modèles réels |
| **D. Fiabilité** (✔) | Sauvegarde automatique quotidienne (30 copies conservées) | — |
| **E. Licence et essai** (✔ code ; service de licences à écrire) | Licence signée, vérification quotidienne, tolérance, fusibles et contrôles anti-contournement, installateur d'essai | service de licences (propriétaire) |
| **F. Hors ligne** (✔ vente hors ligne ; reste : chiffrement de la base, signature) | Continuer à vendre si le serveur tombe, puis resynchroniser ; chiffrement de la base ; signature de l'installateur | — |

## Reste à trancher
- Paliers et prix des packs (affaire commerciale du propriétaire).
- Modèle d'imprimante à étiquettes, de lecteur de codes-barres, de balance.
- Durée de tolérance sans Internet (7 jours proposés).
- Contrat d'API du service de licences (à rédiger avant la phase E).

## Phase A : ce qui existe (novembre 2026)
- `ouvrirBase(chemin, { premierDemarrage: true })` : une base neuve n'a **aucun compte** ; `installation_etat` / `installation_creer` (noyau) créent le magasin et son administrateur (identifiant 3 caractères, mot de passe 6 au moins, différent de l'identifiant). Les tests et `npm run serveur` gardent l'ancien amorçage `admin` / `admin`.
- `electron/main.js` : `config.json` dans le dossier de données (`role` principal ou poste). Une installation existante sans `config.json` devient principal automatiquement. Le poste transmet tous les appels au serveur (en-tête `X-Poste` = nom de l'ordinateur) et ne peut ni sauvegarder ni partager.
- `server/decouverte.js` : le principal répond en UDP (port 41234) ; le poste diffuse « JANA? » et liste les magasins trouvés ; saisie manuelle de l'adresse en secours. `GET /api/identite` donne le nom du magasin et la version.
- `src/Assistant.tsx` : choix du rôle, création du magasin (partage réseau coché par défaut), recherche du serveur ; l'écran de connexion d'un poste affiche le serveur et « Changer de serveur ».
- Vérifié dans deux vrais Electron (Linux) : assistant, création, poste trouvé seul, base partagée, redémarrage, serveur coupé → message clair.
- Reste pour B : chiffrement HTTPS, places, remplacement, journal, contrôle de version.

## Phases B à F : ce qui existe (novembre 2026)
- **B** : `core/postes.js` (places, remplacement après le délai, même nom = même place, réservation, libération, approbation, journal), `server/certificat.js` (certificat auto-signé ECDSA fabriqué sans dépendance), `server/epingle.js` (HTTPS à empreinte épinglée, vérifiée avant tout envoi), version contrôlée (`X-Version`, refus 426), mise à jour : l'administrateur met l'installateur à disposition (Paramètres → Réseau), chaque poste le télécharge depuis le serveur (SHA-256 vérifié). Navigateur désactivable.
- **C** : `core/escpos.js` (ticket imprimé **en image** : français, arabe et logo identiques à l'écran ; coupe ; tiroir), `core/afficheur.js` (CD5220 / texte), `core/balance.js` (trames courantes), `electron/materiel.js` (impression brute Windows par PowerShell/winspool, ports COM). Réglages **par PC** (Paramètres → Matériel) avec boutons de test. Caisse : ticket auto, tiroir sur paiement espèces, afficheur, bouton ⚖.
- **D** : `core/sauvegarde.js` : copie quotidienne (`VACUUM INTO`), 30 conservées, second dossier (autre disque / clé USB), sauvegarde manuelle, restauration avec copie de sécurité.
- **E** : `core/licence.js` (jeton Ed25519, états, tolérance, horloge), `electron/licence.js` (activation, vérification quotidienne, révocation), lecture seule si licence non valide, `core/integrite.js` + `scripts/integrite.mjs` (empreintes des fichiers vérifiées au démarrage), fusibles Electron (`electronFuses`), installateur d'essai (`npm run dist:essai`, workflow manuel « Installateur d'essai »), `docs/CONTRAT-LICENCE.md`. **La protection s'active quand `core/cle-publique.js` reçoit la clé publique** (`node outils/licence-cles.mjs`).
- **F** : `core/horsligne.js` (instantané allégé du magasin, rejeu des ventes sans doublon, sceau interne), `electron/horsligne.js` (bascule automatique, connexion locale des comptes déjà connus, file des ventes, numéros hors ligne `TK…/9xxxx`, conflits signalés).

## À valider sur banc (non testable sans Windows / matériel)
- Impression brute vers l'imprimante thermique (script PowerShell `winspool`), tiroir relié à l'imprimante, largeur 80 / 58 mm.
- Afficheur et balance sur ports COM (`mode COMx`, lecture), protocoles réels (CD5220 ? trame de la balance ?).
- Pare-feu Windows : ports TCP 5174 (HTTPS) et UDP 41234 (découverte).
- Installateur : fusibles, `server/*.js` embarqués, intégrité au démarrage (ne doit pas refuser un installateur sain).
- Imprimante d'étiquettes (TSPL / ZPL) : pas de pilote brut, impression par le pilote Windows ; modèle à communiquer.
- Réactivation / activation en ligne contre le vrai service de licences.

## Demandes de novembre 2026 (propriétaire) : état
| Demande | État |
|---|---|
| Alertes de stock persistantes, commande pré-remplie (fournisseur habituel, dernière quantité), report / désactivation | **Fait** (`core/reappro.js`) |
| Produit inconnu saisi en caisse, récupéré par l'acheteur ; anti-doublon (suggestions, fusion qui corrige le stock) | **Fait** |
| Réception liée à la commande (attendu / reçu / écart, motifs, reliquat, solde), facture, règles anti-fraude | **Fait** (`core/reception.js`) |
| Journal d'audit (qui a fait quoi), dérogations tracées avec le nom du responsable | **Fait** (`core/audit.js`, Paramètres → Journal d'audit) |
| Sauvegarde planifiée (heure réglable, rattrapage), FTP / FTPS, Internet (espace client), copies chiffrées, restauration depuis le serveur | **Fait** ; à valider sur Windows (DPAPI) et contre le vrai serveur Jana |
| Import Excel / CSV : articles, clients, fournisseurs (aperçu, correspondance de colonnes, soldes de reprise) ; catalogue de démarrage | **Fait** |
| Licence récupérée sur `jana.jawladev.com` (compte + mot de passe, `demo`/`demo`), nombre de postes dans la licence, démonstration pilotée par la licence (un seul installateur) | **Fait** : service dans `service/` (testé), côté application fait ; reste la mise en ligne (voir `docs/SERVICE.md`) |
| Mises à jour automatiques (détection, téléchargement signé, redistribution aux postes, installation planifiée à minuit ou immédiate) | **Fait** |
| État Z complet, charges, pertes, coffre ; inventaire ; reprise du ticket ; vérificateur de prix ; carte fidélité ; vente au poids / montant | **Fait** |
| Migration directe depuis TechPOS, Logicom, Intellix, Cirta | **En attente d'échantillons** (base TechPOS remplie, bases Intellix et Cirta) ; en attendant : export Excel/CSV puis import |

### Règles d'achat appliquées par défaut (réglables dans les paramètres)
- Réception supérieure à la commande, produit non commandé, prix d'achat différent de plus de 10 %, facture différente de la réception : **validation d'un responsable** (identifiant + mot de passe), dérogation écrite au journal avec son nom. Un droit peut être accordé à un utilisateur précis (Paramètres → Utilisateurs).
- Après validation : aucune suppression ; la correction d'un document validé est réservée à l'administrateur, **avec motif obligatoire**, et tracée.
- Options : réception « à l'aveugle » (`reception_aveugle`), séparation des tâches (`reception_separation`), tolérance en % (`reception_tolerance_pct`), antidatage limité à N jours (`antidatage_jours`).
