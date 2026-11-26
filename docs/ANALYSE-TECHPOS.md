# Analyse de « TechPOS » (archive fournie par le propriétaire, novembre 2026)

Source : réglages (`Config.ini`), historique des mises à jour (`pos.sss`, 2015-2016), structure des tables et modèles d'étiquettes. **Le programme (`serveur.exe`, Delphi) est compressé (ASPack) : il n'a été ni décompressé ni exécuté.** Rien n'est copié : on s'inspire des *fonctions*, pas du code, des modèles ni des DLL (celles-ci sont des kits de fabricants de balances : `SMScaleAPI` = DIGI SM-100, `PBusDrv` = ACLAS). L'archive contient ce qui ressemble à des données réelles (produits, clients) : à ne jamais publier ni verser dans un dépôt.

## Ce que fait TechPOS et que Jana n'a pas encore
| Fonction chez TechPOS | Détail utile | Priorité |
|---|---|---|
| **Journal des opérations** (`ECRITURE_JOURNAL`, niveaux) | Qui a fait quoi : annulations, remises, prix modifiés, suppressions, ouverture du tiroir sans vente | 1 |
| **Inventaire** (`INV1/INV2`) | Sessions, écart valorisé, blocage, « produits non comptés = 0 », saisie par terminal mobile (fichier), transfert vers l'inventaire classique | 1 |
| **Charges, pertes/casse, coffre** | Dépenses du jour (type, source de paiement), pertes (produit, quantité, coût, type), coffre (entrées/sorties/solde) | 1 |
| **État Z complet** (`PV`) | Achats, règlements fournisseurs, ventes clients / anonymes, bons vendus, encaissements, charges, pertes, coffre, ouverture, fermeture prévue, écart | 1 |
| **Import d'achat Excel** (`TC.SSS`) | Correspondance rubrique ↔ colonne (code-barres, désignation, prix d'achat, quantité, prix de vente 1-3), création automatique des nouveaux produits avec marge par tarif | 1 |
| **Vérificateur de prix** (`PCHECK`) | Bornes de consultation : prix, promotions, points de fidélité, codes-barres secondaires | 1 (page web sur le réseau du magasin) |
| **Fidélité plus riche** | Carte à code-barres 13 chiffres, produits exclus de la fidélité, cadeaux contre points (`FID_PRD`), fidélité en réseau | 1 |
| **Promotions de prix** (`PROMO1-4`) | Titre, dates, taux, nombre ; affichage sur le ticket ; en plus du « X achetés = Y offerts » | 1 |
| **Caisse : confort** | Bénéfice de la vente (Ctrl+B, remise déduite) sous droit ; dernier prix du client ; pesée automatique pour les produits au kg ; **vente au montant** (« 200 DA de tomates » → poids) ; impression de l'addition avant paiement ; limite de tickets en attente | 1 |
| **Reprise après coupure de courant** | Son journal `INFO.PVT` compte des dizaines d'« Arrêt choc » (2012-2017) : le ticket en cours doit survivre à une coupure (brouillon enregistré à chaque ajout) | 1 |
| **Droits très fins** | ~57 autorisations numérotées (duplicata du bon, encaissement express, voir le bénéfice, consulter les achats…) | 2 |
| **Balances** (`MIZANE`) | Envoi des PLU (nom, prix, code, durée de conservation, poids fixe, tolérance, message) vers DIGI SM-100, ACLAS, DIBAL ; balance série ; balance virtuelle | 2 (export de fichier par modèle d'abord ; protocole Rongta RLS1100 à documenter) |
| **Étiquettes** | Formats 30×10, 40×20 (Code 128/93), 45×35 EAN13, 60×40, 100×35, 80×18 (bijoutier) ; étiquette « PROMOTION −50 % » ; imprimante Postek | 2 |
| **Terminal mobile** | Inventaire et ventes avec lecteur portable : fichiers échangés | 2 (page web mobile plutôt) |
| **Notes** client / fournisseur, **rappels** (`RDV`, bip, récurrence), **carnet** client / fournisseur | | 2 |
| **Tailles / couleurs / pointures** | Modèle « mode, chaussures, pressing » | 3 (module à part) |
| **Boutique en ligne** (`BOUTIQUE` : URL + jetons) | Synchronisation avec un site marchand | 3 (version en ligne) |
| Export statistique Nielsen, thèmes d'écran | | 3 |

## Où Jana est déjà devant
Serveur multi-postes chiffré avec places et licence signée ; vente hors ligne avec rejeu sans doublon (leur caisse relit des fichiers « bons » sur le réseau) ; lots et péremptions, numéros de série, kits, douane, échéancier et balance âgée, clôtures de période, droits avec mot de passe superviseur, sauvegarde quotidienne chiffrée par le disque, FR / AR complets, mise à jour depuis le serveur.

## Matériel observé (marché cible)
Ticket 80 mm (« POS-80C ») sur port série 19200 bauds, 48 colonnes ; tiroir RJ11 sur l'imprimante ; afficheur client VFD sur COM 9600 bauds avec message d'attente après N secondes et sous-total temporisé ; imprimante d'étiquettes Postek ; balances DIGI SM-100 / ACLAS / DIBAL.

## Catalogue de démarrage (`data/catalogue-demarrage.csv`)
La table `PRODUIT.dat` se lit (enregistrements de 372 octets : désignation en tête, code-barres à l'octet 51, prix d'achat à 72, prix de vente à 81, textes en Windows-1256). **877 produits** (aucun doublon) : 525 codes-barres locaux `613…` valides, 208 EAN-13 étrangers valides, 3 EAN-13 invalides, 141 codes internes (PLU de balance ou maison, pas des codes-barres). Désignations **en arabe seulement**, sans famille (la table des familles est vide). Le fichier ne garde que le code, la désignation et un **prix de vente indicatif** ; les prix d'achat, stocks et fournisseurs de l'archive ne sont pas repris. Les clients et fournisseurs de l'archive sont vides.
Usage prévu : assistant de premier démarrage (« pré-remplir avec 877 produits courants »), jeu de démonstration réaliste de l'essai, et base de recherche par code-barres.
