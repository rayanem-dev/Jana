# Journal des versions

Historique des versions publiées de Jana, en langage clair (pas les messages de commit). Sert de mémoire interne et de source de la page « nouveautés » de la vitrine : les lignes **Vitrine (fr / en / ar)** de chaque version (une phrase simple, sans détail technique) alimentent `service/public/nouveautes.json` via `node outils/nouveautes.mjs`.

**À tenir à jour** : ajouter une entrée à chaque incrément de version (`package.json`), dans le même commit, avec ses trois lignes **Vitrine (fr / en / ar)**, puis lancer `node outils/nouveautes.mjs` (le test `npm test` vérifie que le fichier publié est à jour).

## 0.9.11 — 24/12/2026
- Nouveau module « Application web » (Paramètres → Modules, désactivé d'office) : une page pour téléphone et tablette servie par le PC principal sur le Wi-Fi du magasin (adresse affichée dans Paramètres → Réseau, suffixe `/m`). Le gérant y voit son tableau de bord et ses alertes, l'employé sa session de caisse, le gestionnaire de stock les articles à commander, les ruptures et l'inventaire par scan (caméra ou lecteur) ; tous ont le lecteur de prix. Aucune place de poste consommée, liste de méthodes autorisées, droits du profil appliqués, limite d'essais de connexion.
- **Vitrine (fr)** : Nouvelle application web : le gérant suit son magasin depuis son téléphone, l'employé sa caisse, le magasinier son stock, et tous lisent les prix.
- **Vitrine (en)** : New web app: the manager follows the store from a phone, employees see their till, the stock keeper sees the stock, and everyone can look up prices.
- **Vitrine (ar)** : تطبيق ويب جديد: يتابع المدير متجره من هاتفه، والموظف صندوقه، وأمين المخزن مخزونه، ويطّلع الجميع على الأسعار.

## 0.9.10 — 07/12/2026
- Démonstration : le vocabulaire devient « évaluation gratuite » (bandeau, écran de connexion) au lieu de « essai ». Ajout du kit commercial (démonstration simulée, manuel, présentation, e-mails, flyer, dépliant, captures et fiche de contenu pour la vitrine) dans `kit/`.
- **Vitrine (fr)** : L'évaluation gratuite s'ouvre en un clic avec le compte demo, sur un magasin fictif : aucune donnée réelle n'est utilisée.
- **Vitrine (en)** : The free evaluation opens in one click with the demo account, on a fictitious store: no real data is used.
- **Vitrine (ar)** : يُفتح التقييم المجاني بنقرة واحدة بالحساب demo على متجر وهمي: لا تُستعمل أي بيانات حقيقية.

## 0.9.9 — 03/12/2026
- Achats : nouvel onglet « À commander » qui remplace Stock → Réapprovisionnement et Stock → Alertes de stock ; fournisseur prérempli et modifiable par ligne, quantités proposées, un brouillon de commande par fournisseur.
- **Vitrine (fr)** : Réapprovisionnement simplifié : un seul écran « À commander » dans Achats prépare les commandes, une par fournisseur.
- **Vitrine (en)** : Simpler restocking: a single “To order” screen in Purchases prepares the orders, one per supplier.
- **Vitrine (ar)** : إعادة تموين أبسط: شاشة واحدة «للطلب» في المشتريات تُعدّ الطلبيات، طلبية لكل مورد.

## 0.9.8 — 02/12/2026
- Nouvel onglet Rapports → Contrôle (administrateur) : compteurs, alertes de tentatives de connexion répétées, activité sensible par utilisateur, journal de contrôle exportable ; nouveaux événements journalisés (recours à un responsable, accès refusés, pertes, droits).
- **Vitrine (fr)** : Contrôle des opérations sensibles : connexions refusées, remises, annulations et recours à un responsable sont suivis et signalés.
- **Vitrine (en)** : Control of sensitive operations: refused logins, discounts, cancellations and manager approvals are tracked and flagged.
- **Vitrine (ar)** : مراقبة العمليات الحساسة: محاولات الدخول المرفوضة والتخفيضات والإلغاءات واللجوء إلى مسؤول تُتابَع وتُنبَّه.

## 0.9.7 — 02/12/2026
- Six nouveaux rapports de stock (mouvements et fiche de stock, ruptures et seuils, péremptions, numéros de série et garanties, analyse ABC, pertes) ; page Rapports rangée par thèmes.
- **Vitrine (fr)** : Nouveaux rapports de stock : fiche d'un article, ruptures, péremptions, numéros de série, analyse ABC et pertes.
- **Vitrine (en)** : New stock reports: item stock card, shortages, expiry dates, serial numbers, ABC analysis and losses.
- **Vitrine (ar)** : تقارير مخزون جديدة: بطاقة المنتج، النفاد، تواريخ الصلاحية، الأرقام التسلسلية، تحليل ABC والخسائر.

## 0.9.6 — 02/12/2026
- Rapport « Caisse par vendeur » : tickets, panier moyen, remises, annulations, encaissements par mode, écarts de caisse.
- **Vitrine (fr)** : Rapport de caisse par vendeur : ventes, panier moyen, remises, annulations et écarts de caisse.
- **Vitrine (en)** : Cash report by cashier: sales, average basket, discounts, cancellations and cash differences.
- **Vitrine (ar)** : تقرير الصندوق حسب البائع: المبيعات ومتوسط السلة والتخفيضات والإلغاءات وفروقات الصندوق.

## 0.9.5 — 02/12/2026
- Suivi des chèques (Trésorerie → Chèques) : statuts, échéance, banque, historique, impayé avec annulation de son effet, alertes au tableau de bord.
- **Vitrine (fr)** : Suivi des chèques : reçu, remis en banque, encaissé ou impayé, avec échéances et alertes.
- **Vitrine (en)** : Cheque tracking: received, deposited, cashed or bounced, with due dates and alerts.
- **Vitrine (ar)** : متابعة الشيكات: مستلَم، مودَع في البنك، محصَّل أو غير مدفوع، مع الاستحقاقات والتنبيهات.

## 0.9.4 — 02/12/2026
- Rapports de trésorerie : recettes, dépenses, flux de trésorerie, chèques ; accents corrigés dans les noms de fichiers exportés.
- **Vitrine (fr)** : Rapports de trésorerie : recettes, dépenses et flux, avec export Excel et PDF.
- **Vitrine (en)** : Treasury reports: income, expenses and cash flow, with Excel and PDF export.
- **Vitrine (ar)** : تقارير الخزينة: المقبوضات والمصروفات والتدفق النقدي، مع تصدير إلى إكسل وPDF.

## 0.9.3 — 02/12/2026
- Export Excel et PDF ajoutés au relevé de compte d'un client/fournisseur et aux alertes de stock.
- **Vitrine (fr)** : Export Excel et PDF du relevé de compte d'un client ou fournisseur et des alertes de stock.
- **Vitrine (en)** : Excel and PDF export of customer or supplier statements and stock alerts.
- **Vitrine (ar)** : تصدير إكسل وPDF لكشف حساب الزبون أو المورد وتنبيهات المخزون.

## 0.9.2 — 01/12/2026
- Export Excel et PDF ajoutés à l'état de stock et au journal d'audit.
- **Vitrine (fr)** : Export Excel et PDF de l'état du stock et du journal d'activité.
- **Vitrine (en)** : Excel and PDF export of the stock status and the activity log.
- **Vitrine (ar)** : تصدير إكسل وPDF لحالة المخزون وسجل النشاط.

## 0.9.1 — 01/12/2026
- Export Excel et PDF ajoutés aux listes Articles, Clients, Fournisseurs, Autres tiers, Ventes et Achats.
- **Vitrine (fr)** : Export Excel et PDF des listes d'articles, de clients, de fournisseurs, de ventes et d'achats.
- **Vitrine (en)** : Excel and PDF export of item, customer, supplier, sales and purchase lists.
- **Vitrine (ar)** : تصدير إكسل وPDF لقوائم المنتجات والزبائن والموردين والمبيعات والمشتريات.

## 0.9.0 — 01/12/2026
- Nouveau : export Excel (.xlsx) et PDF ajoutés aux rapports de gestion (ventes, achats, stock, TVA, créances, marges) et à l'export comptable, avec totaux et mise en page soignée (en-tête magasin, période, utilisateur, date).
- Première étape d'un centre de rapports plus complet à venir.
- **Vitrine (fr)** : Export Excel et PDF des rapports de gestion : ventes, achats, stock, TVA, créances et marges.
- **Vitrine (en)** : Excel and PDF export of management reports: sales, purchases, stock, VAT, receivables and margins.
- **Vitrine (ar)** : تصدير إكسل وPDF لتقارير التسيير: المبيعات والمشتريات والمخزون والرسم والديون والهوامش.

## 0.8.2 — 30/11/2026
- Caisse : les produits les plus vendus ces 90 derniers jours s'affichent maintenant en premier dans la grille (recherche et liste complète), pour retrouver plus vite les articles qui partent le plus.
- **Vitrine (fr)** : La caisse affiche d'abord les produits les plus vendus, pour les retrouver plus vite.
- **Vitrine (en)** : The till shows best-selling products first, so they are quicker to find.
- **Vitrine (ar)** : يعرض الصندوق المنتجات الأكثر مبيعًا أولًا لتسهيل الوصول إليها.

## 0.8.1 — 29/11/2026
- Correction : sur certains hébergements, les mises à jour et la sauvegarde Internet échouaient avec « Licence inconnue » alors que la licence était bien active.
- Écran de connexion : icône ⚠️ quand une nouvelle version est disponible ; icône « Afficheur de prix » dédiée (vérification de prix par scan de code-barres), utilisable en libre-service sans se connecter.
- Premier démarrage (création du magasin) : champs du compte administrateur renommés pour ne plus se confondre avec ceux de la licence (« Nom de l'administrateur », « Identifiant de l'administrateur », « Mot de passe de l'administrateur »).
- **Vitrine (fr)** : Écran de connexion plus clair et mises à jour automatiques plus fiables.
- **Vitrine (en)** : Clearer login screen and more reliable automatic updates.
- **Vitrine (ar)** : شاشة دخول أوضح وتحديثات تلقائية أكثر موثوقية.

## 0.8.0 — 29/11/2026
- Verrou de licence : plus aucun accès à l'application sans licence activée (fin de la période d'essai de 30 jours ; reste la démonstration de 20 minutes).
- Écran de connexion : indicateur « nouvelle version disponible ».
- Nouveau : afficheur de prix plein écran (vérification de prix par scan de code-barres).
- **Vitrine (fr)** : Afficheur de prix plein écran : un client scanne un code-barres et voit le prix.
- **Vitrine (en)** : Full-screen price checker: a customer scans a barcode and sees the price.
- **Vitrine (ar)** : شاشة فحص الأسعار بملء الشاشة: يمسح الزبون الباركود فيرى السعر.

## 0.7.0 — 28/11/2026
- Correction d'un blocage des envois de fichiers volumineux (sauvegarde Internet, mises à jour) sur certains hébergements.
- Administration : téléchargement d'une version publiée, et passage d'une version en canal stable.
- Administration : correction du champ de mot de passe qui ne recevait plus la saisie.
- **Vitrine (fr)** : Envoi plus fiable des sauvegardes et des mises à jour.
- **Vitrine (en)** : More reliable delivery of backups and updates.
- **Vitrine (ar)** : إرسال أكثر موثوقية للنسخ الاحتياطية والتحديثات.

## 0.6.0 — 26/11/2026
- Tableau de bord intelligent et rapports avec graphiques ; profils personnalisables, droits de visibilité, plafonds par utilisateur, droits par dépôt ; sauvegarde Internet automatique ; scanner tolérant aux claviers AZERTY et arabe ; connexion unique ; désinstallation avec suppression facultative des données ; dates jj/mm/aaaa.
- **Vitrine (fr)** : Nouveau tableau de bord avec graphiques, rapports plus riches, profils et droits personnalisables, sauvegarde automatique sur Internet et lecture des codes-barres plus fiable.
- **Vitrine (en)** : New dashboard with charts, richer reports, customizable profiles and permissions, automatic online backup and more reliable barcode scanning.
- **Vitrine (ar)** : لوحة قيادة جديدة بالرسوم البيانية، تقارير أغنى، ملفات وصلاحيات قابلة للتخصيص، نسخ احتياطي تلقائي عبر الإنترنت وقراءة أدق للباركود.

## Avant le 28/11/2026
Versions antérieures non détaillées dans ce journal.
