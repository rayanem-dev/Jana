// Textes des lots 1 à 3 (français / arabe).
type E = { fr: string; ar: string };
const t = (fr: string, ar: string): E => ({ fr, ar });

export const D2: Record<string, E> = {
  app: t('Jana', 'جنى'),
  description: t('Description', 'الوصف'),
  slogan: t('Commerce de proximité · Gestion commerciale complète', 'التجارة القريبة · التسيير التجاري الكامل'),
  // Navigation
  rapports: t('Rapports', 'التقارير'),
  autres_tiers: t('Autres tiers', 'أطراف أخرى'),
  // Fiche article
  onglet_general: t('Général', 'عام'), onglet_prix: t('Prix', 'الأسعار'), onglet_stock: t('Stock', 'المخزون'), onglet_codes: t('Codes et fournisseurs', 'الرموز والموردون'), onglet_avance: t('Avancé', 'متقدم'),
  ref2: t('Référence 2', 'المرجع 2'), ref3: t('Référence 3', 'المرجع 3'), ref4: t('Référence 4', 'المرجع 4'),
  marque: t('Marque', 'العلامة'), marques: t('Marques', 'العلامات'), poids: t('Poids (kg)', 'الوزن (كغ)'), volume: t('Volume (m³)', 'الحجم (م³)'), plu: t('PLU (balance)', 'رمز الميزان PLU'),
  vrac: t('Vente en vrac', 'بيع بالجملة السائبة'), cartons_seul: t('Vendu en cartons uniquement', 'يباع بالكراتين فقط'),
  prix_detail: t('Prix détail HT', 'سعر التجزئة خ.ر'), prix_gros_ht: t('Prix gros HT', 'سعر الجملة خ.ر'), prix_p3: t('Prix P3 HT', 'السعر P3 خ.ر'), prix_p4: t('Prix P4 HT', 'السعر P4 خ.ر'),
  prix_nego: t('Prix négociable', 'سعر قابل للتفاوض'), prix_var: t('Prix variables selon la quantité', 'أسعار حسب الكمية'), seuil_p3: t('À partir de (P3)', 'ابتداء من (P3)'), seuil_detail: t('À partir de (détail)', 'ابتداء من (التجزئة)'), seuil_gros: t('À partir de (gros)', 'ابتداء من (الجملة)'),
  prix_auto: t('Prix calculés depuis le coût', 'أسعار محسوبة من التكلفة'), calculer_prix: t('Recalculer depuis le coût', 'إعادة الحساب من التكلفة'), cmp: t('Coût moyen pondéré', 'متوسط التكلفة المرجح'), dernier_achat: t('Dernier prix d\'achat', 'آخر سعر شراء'),
  stock_critique: t('Stock critique', 'المخزون الحرج'), stock_max: t('Stock maximum', 'المخزون الأقصى'), suivi_stock: t('Suivre le stock', 'تتبع المخزون'),
  code_equiv: t('Codes-barres équivalents (cartons…)', 'رموز شريطية مكافئة (كراتين…)'), colisages: t('Colisages', 'التعبئة'), fournisseurs_art: t('Fournisseurs de l\'article', 'موردو المنتج'), principal: t('Principal', 'أساسي'),
  multi_lots: t('Gestion par lots et péremption', 'تسيير بالدفعات وتاريخ الانتهاء'), suivi_serie: t('Numéros de série', 'أرقام تسلسلية'), garantie: t('Garantie (mois)', 'الضمان (أشهر)'), est_kit: t('Article composé (kit)', 'منتج مركب (طقم)'), composants: t('Composants', 'المكونات'),
  douane: t('Droits de douane (import)', 'الحقوق الجمركية (استيراد)'), dd: t('DD %', 'ح.ج %'), daps: t('DAPS %', 'DAPS %'), tsc: t('TSC %', 'TSC %'), tee: t('TEE %', 'TEE %'),
  familles: t('Familles', 'العائلات'), famille_parent: t('Famille parente', 'العائلة الأم'), commission: t('Commission %', 'العمولة %'), nouvelle_ligne: t('Ajouter', 'إضافة'),
  // Tiers
  cat_prix: t('Catégorie de prix', 'فئة السعر'), cat_D: t('Détail', 'تجزئة'), cat_G: t('Gros', 'جملة'), cat_3: t('P3', 'P3'), cat_4: t('P4', 'P4'), cat_R: t('Prix de revient', 'سعر التكلفة'), cat_A: t('Dernier prix d\'achat', 'آخر سعر شراء'),
  majoration: t('Majoration de marge %', 'زيادة الهامش %'), objectif_ca: t('Objectif de CA annuel', 'هدف رقم الأعمال السنوي'), delai_paiement: t('Délai de paiement (jours)', 'أجل الدفع (أيام)'),
  bloquer_apres: t('Bloquer la vente après (jours de retard)', 'منع البيع بعد (أيام التأخر)'), appeler_avant: t('Appeler avant l\'échéance (jours)', 'الاتصال قبل الاستحقاق (أيام)'),
  groupe: t('Groupe', 'المجموعة'), specialite: t('Spécialité', 'التخصص'), remise_mode: t('Application de la remise', 'تطبيق التخفيض'), rm_A: t('Automatique', 'تلقائي'), rm_P: t('Automatique si prix négociable', 'تلقائي إذا كان السعر قابلا للتفاوض'), rm_N: t('Jamais automatique', 'غير تلقائي'),
  remise_achat: t('Remise d\'achat %', 'تخفيض الشراء %'), resilie: t('Résilié', 'مفسوخ'), employe: t('Employé', 'موظف'), representant: t('Représentant', 'مندوب'), carte_fid: t('Carte de fidélité', 'بطاقة ولاء'), points_tiers: t('Points', 'النقاط'),
  // Documents
  lot: t('Lot', 'الدفعة'), dlc: t('DLC', 'تاريخ الانتهاء'), series: t('N° de série (un par ligne)', 'الأرقام التسلسلية (واحد في كل سطر)'), modele: t('Modèle d\'impression', 'نموذج الطباعة'), modele1: t('Classique', 'كلاسيكي'), modele2: t('Compact', 'مختصر'), modele3: t('Détaillé avec poids', 'مفصل مع الوزن'),
  frais_approche: t('Frais d\'approche', 'مصاريف الاقتناء'), import_douane: t('Achat à l\'import (droits de douane)', 'شراء مستورد (حقوق جمركية)'), poids_total: t('Poids total', 'الوزن الإجمالي'),
  // Caisse
  echange: t('Échange / retour', 'استبدال / إرجاع'), manuel: t('Saisie manuelle', 'إدخال يدوي'), bons_fid: t('Bons d\'achat fidélité', 'قسائم الولاء'), retourner: t('Quantité rendue', 'الكمية المرجعة'),
  superviseur: t('Autorisation du responsable', 'ترخيص المسؤول'), identifiant_resp: t('Identifiant du responsable', 'معرّف المسؤول'), ticket_origine: t('Ticket d\'origine', 'التذكرة الأصلية'),
  mode_F: t('Bon fidélité', 'قسيمة الولاء'), designation_libre: t('Désignation', 'التسمية'), prix_ttc_libre: t('Prix TTC', 'السعر شامل الرسم'),
  // Tableaux de bord
  a_appeler: t('Clients à appeler', 'زبائن للاتصال بهم'), ordres_paiement: t('Ordres de paiement', 'أوامر الدفع'), balance_agee: t('Balance âgée', 'الأرصدة حسب الأقدمية'), peremptions: t('Péremptions', 'انتهاء الصلاحية'),
  retard: t('Retard (jours)', 'التأخر (أيام)'), echeance: t('Échéance', 'الاستحقاق'), jours: t('jours', 'أيام'), courant: t('Courant', 'جار'), plus_de: t('Plus de', 'أكثر من'), perime: t('Périmé', 'منتهي'), nb_docs: t('Documents', 'الوثائق'),
  // Stock
  reappro: t('Réapprovisionnement', 'إعادة التموين'), a_commander: t('À commander', 'للطلب'), fournisseur: t('Fournisseur', 'المورد'), commander: t('Créer les commandes', 'إنشاء الطلبيات'), commandee: t('Déjà commandé', 'مطلوب مسبقا'),
  numeros_serie: t('Numéros de série', 'الأرقام التسلسلية'), sous_garantie: t('Sous garantie', 'تحت الضمان'), vendu_a: t('Vendu à', 'بيع إلى'), statut_serie: t('État', 'الحالة'), en_stock: t('En stock', 'في المخزون'),
  // Rapports
  marges: t('Marges', 'الهوامش'), marge: t('Marge', 'الهامش'), taux_marge: t('Taux de marge %', 'نسبة الهامش %'), ca_ht: t('CA HT', 'رقم الأعمال خ.ر'), cout: t('Coût', 'التكلفة'), par_article: t('Par article', 'حسب المنتج'), par_famille: t('Par famille', 'حسب العائلة'),
  export_compta: t('Export comptable', 'التصدير المحاسبي'), telecharger: t('Télécharger le CSV', 'تنزيل CSV'), equilibre: t('Écritures équilibrées', 'القيود متوازنة'), desequilibre: t('Écritures déséquilibrées', 'القيود غير متوازنة'),
  etiquettes: t('Étiquettes', 'الملصقات'), imprimer_etiquettes: t('Imprimer les étiquettes', 'طباعة الملصقات'), nb_etiquettes: t('Nombre par article', 'العدد لكل منتج'),
  // Paramètres
  timbre_t1: t('Timbre : 1re tranche de 100 DA', 'الطابع: الشريحة الأولى 100 د.ج'), timbre_autres: t('Timbre : autres tranches', 'الطابع: الشرائح الأخرى'), timbre_plafond: t('Timbre : plafond', 'الطابع: السقف'), timbre_min: t('Timbre : minimum', 'الطابع: الحد الأدنى'),
  marges_defaut: t('Marges par défaut (%)', 'الهوامش الافتراضية (%)'), marge_gros: t('Gros', 'جملة'), marge_detail: t('Détail', 'تجزئة'), marge_min: t('Minimum', 'الأدنى'), controle_marge: t('Interdire la vente sous le minimum', 'منع البيع تحت الحد الأدنى'),
  fidelite: t('Fidélité', 'الولاء'), fid_val_point: t('Dinars dépensés pour 1 point', 'دينار مقابل نقطة'), fid_seuil: t('Points pour un bon d\'achat', 'نقاط للحصول على قسيمة'), fid_pct: t('Valeur du bon en %', 'قيمة القسيمة %'), fid_validite: t('Validité du bon (jours, 0 = illimitée)', 'صلاحية القسيمة (أيام، 0 = بلا حد)'),
  balance_cfg: t('Balance (codes-barres poids / prix)', 'الميزان (رموز الوزن / السعر)'), balance_prefixe: t('Préfixe', 'البادئة'), balance_mode: t('Le code contient', 'الرمز يحتوي'), bm_poids: t('Le poids (grammes)', 'الوزن (غرام)'), bm_prix: t('Le prix (centimes)', 'السعر (سنتيم)'),
  periodes: t('Périodes de la balance âgée (jours)', 'فترات الأرصدة حسب الأقدمية (أيام)'), pos_manuel_cfg: t('Autoriser la saisie manuelle en caisse', 'السماح بالإدخال اليدوي في الصندوق'), remise_max: t('Remise maximale en caisse %', 'أقصى تخفيض في الصندوق %'), bloquer_perimes: t('Interdire la vente des lots périmés', 'منع بيع الدفعات المنتهية'),
  comptes_compta: t('Comptes de l\'export comptable', 'حسابات التصدير المحاسبي'),
  clotures: t('Clôtures', 'الإقفالات'), fermer_mois: t('Clôturer ce mois', 'إقفال هذا الشهر'), rouvrir: t('Rouvrir', 'إعادة الفتح'), exercice: t('Clôturer l\'exercice', 'إقفال السنة المالية'), annee: t('Année', 'السنة'), mois: t('Mois', 'الشهر'), ventes_achats: t('Ventes et achats', 'المبيعات والمشتريات'),
  droits: t('Droits', 'الصلاحيات'), d_marges: t('Voir les marges', 'رؤية الهوامش'), d_modif_prix: t('Modifier les prix', 'تعديل الأسعار'), d_annuler_ticket: t('Annuler / échanger un ticket', 'إلغاء / استبدال تذكرة'), d_supprimer_doc: t('Supprimer des documents', 'حذف الوثائق'), d_remise_haute: t('Remises élevées', 'تخفيضات كبيرة'), d_prix_bas: t('Vendre sous le prix minimum', 'البيع تحت الحد الأدنى'), d_modifier_clotures: t('Gérer les clôtures', 'تسيير الإقفالات'),
  edition: t('Édition', 'الإصدار'), modules: t('Modules actifs', 'الوحدات المفعلة'), ed_jana: t('Jana (commerce de proximité)', 'جنى (التجارة القريبة)'), ed_bayan: t('Bayan (gestion intégrale)', 'بيان (التسيير المتكامل)'), ed_complet: t('Complet', 'كامل'),
  reseau: t('Plusieurs caisses (réseau)', 'عدة صناديق (شبكة)'), demarrer_reseau: t('Partager sur le réseau', 'المشاركة عبر الشبكة'), arreter_reseau: t('Arrêter le partage', 'إيقاف المشاركة'), adresses_reseau: t('Les autres postes ouvrent une de ces adresses dans le navigateur :', 'تفتح الأجهزة الأخرى أحد هذه العناوين في المتصفح:'),
  postes: t('Postes connectés', 'الأجهزة المتصلة'), poste: t('Poste', 'الجهاز'), deconnecter: t('Déconnecter', 'قطع الاتصال'),
  mod_ventes: t('Ventes', 'المبيعات'), mod_achats: t('Achats', 'المشتريات'), mod_caisse: t('Caisse', 'الصندوق'), mod_stock: t('Stock', 'المخزون'), mod_tresorerie: t('Trésorerie', 'الخزينة'), mod_fidelite: t('Fidélité', 'الولاء'), mod_promotions: t('Promotions', 'العروض'), mod_balance: t('Balance', 'الميزان'), mod_echeancier: t('Échéancier', 'جدول الاستحقاقات'), mod_marges: t('Marges', 'الهوامش'), mod_lots: t('Lots et péremption', 'الدفعات وانتهاء الصلاحية'), mod_series: t('Numéros de série', 'الأرقام التسلسلية'), mod_kits: t('Kits', 'الأطقم'), mod_import: t('Import et douane', 'الاستيراد والجمارك'), mod_compta: t('Export comptable', 'التصدير المحاسبي'), mod_etiquettes: t('Étiquettes', 'الملصقات'), mod_reseau: t('Réseau', 'الشبكة'),
  modele_facture_def: t('Modèle de facture par défaut', 'نموذج الفاتورة الافتراضي'),
  valider_mois: t('Clôture enregistrée', 'تم تسجيل الإقفال'),
};
