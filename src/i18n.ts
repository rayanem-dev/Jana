import { createContext, useContext } from 'react';

export type Langue = 'fr' | 'ar';
type Entree = { fr: string; ar: string };

import { D2 } from './i18n2';

const D1: Record<string, Entree> = {
  login: { fr: 'Identifiant', ar: 'اسم المستخدم' },
  mdp: { fr: 'Mot de passe', ar: 'كلمة المرور' },
  connexion: { fr: 'Se connecter', ar: 'دخول' },
  deconnexion: { fr: 'Déconnexion', ar: 'خروج' },
  accueil: { fr: 'Tableau de bord', ar: 'لوحة القيادة' },
  ventes: { fr: 'Ventes', ar: 'المبيعات' },
  achats: { fr: 'Achats', ar: 'المشتريات' },
  articles: { fr: 'Articles', ar: 'المنتجات' },
  clients: { fr: 'Clients', ar: 'الزبائن' },
  fournisseurs: { fr: 'Fournisseurs', ar: 'الموردون' },
  stock: { fr: 'Stock', ar: 'المخزون' },
  tresorerie: { fr: 'Trésorerie', ar: 'الخزينة' },
  parametres: { fr: 'Paramètres', ar: 'الإعدادات' },
  nouveau: { fr: 'Nouveau', ar: 'جديد' },
  modifier: { fr: 'Modifier', ar: 'تعديل' },
  supprimer: { fr: 'Supprimer', ar: 'حذف' },
  enregistrer: { fr: 'Enregistrer', ar: 'حفظ' },
  annuler: { fr: 'Annuler', ar: 'إلغاء' },
  fermer: { fr: 'Fermer', ar: 'إغلاق' },
  rechercher: { fr: 'Rechercher…', ar: 'بحث…' },
  imprimer: { fr: 'Imprimer', ar: 'طباعة' },
  valider: { fr: 'Valider', ar: 'تأكيد' },
  devalider: { fr: 'Dévalider', ar: 'إلغاء التأكيد' },
  brouillon: { fr: 'Brouillon', ar: 'مسودة' },
  valide: { fr: 'Validé', ar: 'مؤكد' },
  code: { fr: 'Code', ar: 'الرمز' },
  designation: { fr: 'Désignation', ar: 'التسمية' },
  designation_ar: { fr: 'Désignation (arabe)', ar: 'التسمية (بالعربية)' },
  reference: { fr: 'Référence', ar: 'المرجع' },
  code_barre: { fr: 'Code-barres', ar: 'الباركود' },
  famille: { fr: 'Famille', ar: 'العائلة' },
  tva: { fr: 'TVA', ar: 'الرسم على القيمة المضافة' },
  unite: { fr: 'Unité', ar: 'الوحدة' },
  prix_achat: { fr: 'Prix d\'achat', ar: 'سعر الشراء' },
  prix_vente: { fr: 'Prix de vente', ar: 'سعر البيع' },
  prix_gros: { fr: 'Prix de gros', ar: 'سعر الجملة' },
  seuil: { fr: 'Seuil d\'alerte', ar: 'حد التنبيه' },
  qte: { fr: 'Qté', ar: 'الكمية' },
  prix_ht: { fr: 'P.U. HT', ar: 'السعر خ.ر' },
  remise: { fr: 'Remise %', ar: 'التخفيض %' },
  montant_ht: { fr: 'Montant HT', ar: 'المبلغ خ.ر' },
  total_ht: { fr: 'Total HT', ar: 'المجموع خ.ر' },
  total_tva: { fr: 'TVA', ar: 'الرسم' },
  timbre: { fr: 'Timbre', ar: 'الطابع' },
  net: { fr: 'Net à payer', ar: 'الصافي للدفع' },
  regle: { fr: 'Réglé', ar: 'المدفوع' },
  reste: { fr: 'Reste', ar: 'المتبقي' },
  nom: { fr: 'Nom', ar: 'الاسم' },
  nom_ar: { fr: 'Nom (arabe)', ar: 'الاسم (بالعربية)' },
  adresse: { fr: 'Adresse', ar: 'العنوان' },
  ville: { fr: 'Ville', ar: 'المدينة' },
  tel: { fr: 'Téléphone', ar: 'الهاتف' },
  email: { fr: 'E-mail', ar: 'البريد الإلكتروني' },
  responsable: { fr: 'Responsable', ar: 'المسؤول' },
  solde: { fr: 'Solde', ar: 'الرصيد' },
  solde_initial: { fr: 'Solde initial', ar: 'الرصيد الابتدائي' },
  solde_max: { fr: 'Plafond de crédit', ar: 'سقف الدين' },
  exonere: { fr: 'Exonéré de TVA', ar: 'معفى من الرسم' },
  bloque: { fr: 'Bloqué', ar: 'محظور' },
  date: { fr: 'Date', ar: 'التاريخ' },
  ref: { fr: 'N°', ar: 'الرقم' },
  journal: { fr: 'Journal', ar: 'السجل' },
  tiers: { fr: 'Tiers', ar: 'الطرف' },
  depot: { fr: 'Dépôt', ar: 'المخزن' },
  type: { fr: 'Type', ar: 'النوع' },
  statut: { fr: 'Statut', ar: 'الحالة' },
  observation: { fr: 'Observation', ar: 'ملاحظة' },
  ajouter_ligne: { fr: 'Ajouter une ligne', ar: 'إضافة سطر' },
  transformer: { fr: 'Transformer en…', ar: 'تحويل إلى…' },
  reglement: { fr: 'Règlement', ar: 'تسديد' },
  encaissement: { fr: 'Encaissement', ar: 'قبض' },
  decaissement: { fr: 'Décaissement', ar: 'دفع' },
  compte: { fr: 'Compte', ar: 'الحساب' },
  mode: { fr: 'Mode', ar: 'الطريقة' },
  especes: { fr: 'Espèces', ar: 'نقدا' },
  cheque: { fr: 'Chèque', ar: 'شيك' },
  virement: { fr: 'Virement', ar: 'تحويل' },
  carte: { fr: 'Carte', ar: 'بطاقة' },
  montant: { fr: 'Montant', ar: 'المبلغ' },
  piece: { fr: 'N° pièce', ar: 'رقم الوثيقة' },
  libelle: { fr: 'Libellé', ar: 'البيان' },
  releve: { fr: 'Relevé', ar: 'كشف الحساب' },
  debit: { fr: 'Débit', ar: 'مدين' },
  credit: { fr: 'Crédit', ar: 'دائن' },
  qte_stock: { fr: 'Stock', ar: 'المخزون' },
  valeur: { fr: 'Valeur', ar: 'القيمة' },
  inventaire: { fr: 'Inventaire', ar: 'جرد' },
  transfert: { fr: 'Transfert', ar: 'تحويل مخزون' },
  mouvements: { fr: 'Mouvements', ar: 'الحركات' },
  ca_mois: { fr: 'Chiffre d\'affaires du mois', ar: 'رقم أعمال الشهر' },
  achats_mois: { fr: 'Achats du mois', ar: 'مشتريات الشهر' },
  creances: { fr: 'Créances clients', ar: 'ديون الزبائن' },
  dettes: { fr: 'Dettes fournisseurs', ar: 'ديون الموردين' },
  valeur_stock: { fr: 'Valeur du stock', ar: 'قيمة المخزون' },
  alertes: { fr: 'Articles en alerte', ar: 'منتجات في حالة تنبيه' },
  impayees: { fr: 'Factures impayées', ar: 'فواتير غير مدفوعة' },
  ca_12: { fr: 'Chiffre d\'affaires HT par mois', ar: 'رقم الأعمال خ.ر شهريا' },
  societe: { fr: 'Société', ar: 'المؤسسة' },
  utilisateurs: { fr: 'Utilisateurs', ar: 'المستخدمون' },
  profil: { fr: 'Profil', ar: 'الصلاحية' },
  sauvegarde: { fr: 'Sauvegarder la base', ar: 'نسخ احتياطي' },
  langue: { fr: 'Langue', ar: 'اللغة' },
  theme: { fr: 'Thème sombre', ar: 'الوضع الداكن' },
  comptes: { fr: 'Comptes', ar: 'الحسابات' },
  caisse: { fr: 'Caisse', ar: 'صندوق' },
  banque: { fr: 'Banque', ar: 'بنك' },
  aucun: { fr: 'Aucun résultat', ar: 'لا توجد نتائج' },
  confirmer_sup: { fr: 'Confirmer la suppression ?', ar: 'تأكيد الحذف؟' },
  actif: { fr: 'Actif', ar: 'نشط' },
  ancien_mdp: { fr: 'Ancien mot de passe', ar: 'كلمة المرور القديمة' },
  nouveau_mdp: { fr: 'Nouveau mot de passe', ar: 'كلمة المرور الجديدة' },
  changer_mdp: { fr: 'Changer mon mot de passe', ar: 'تغيير كلمة المرور' },
  affecter: { fr: 'Affecter aux factures', ar: 'تخصيص للفواتير' },
  tout: { fr: 'Tout', ar: 'الكل' },
  nif: { fr: 'NIF / MF', ar: 'رقم التعريف الجبائي' },
  rc: { fr: 'N° RC', ar: 'السجل التجاري' },
  ai: { fr: 'N° article d\'imposition', ar: 'رقم المادة' },
  nis: { fr: 'NIS', ar: 'رقم التعريف الإحصائي' },
  timbre_actif: { fr: 'Droit de timbre', ar: 'حق الطابع' },
  arreter: { fr: 'Arrêté la présente facture à la somme de', ar: 'أوقفت هذه الفاتورة عند مبلغ' },
  pdf: { fr: 'Exporter en PDF', ar: 'تصدير PDF' },
  stock_negatif: { fr: 'Autoriser le stock négatif', ar: 'السماح بالمخزون السالب' },
  date_du: { fr: 'Du', ar: 'من' },
  date_au: { fr: 'Au', ar: 'إلى' },
  imprime_le: { fr: 'Imprimé le', ar: 'طبع في' },
  caisse_pos: { fr: 'Caisse', ar: 'نقطة البيع' },
  ouvrir_caisse: { fr: 'Ouvrir la caisse', ar: 'فتح الصندوق' },
  fond_caisse: { fr: 'Fond de caisse', ar: 'رصيد الصندوق الابتدائي' },
  cloturer: { fr: 'Clôturer la caisse', ar: 'إغلاق الصندوق' },
  bilan: { fr: 'Bilan de caisse', ar: 'كشف الصندوق' },
  payer: { fr: 'PAYER', ar: 'الدفع' },
  attente: { fr: 'Mettre en attente', ar: 'تعليق' },
  reprendre: { fr: 'Reprendre', ar: 'استرجاع' },
  vider: { fr: 'Annuler la vente', ar: 'إلغاء البيع' },
  client: { fr: 'Client', ar: 'الزبون' },
  comptoir: { fr: 'Client comptoir', ar: 'زبون الصندوق' },
  total_ttc: { fr: 'TOTAL TTC', ar: 'المجموع شامل الرسم' },
  recu: { fr: 'Reçu', ar: 'المبلغ المستلم' },
  rendu: { fr: 'Rendu', ar: 'الباقي للزبون' },
  exact: { fr: 'Exact', ar: 'المبلغ بالضبط' },
  ajouter_paiement: { fr: 'Ajouter ce paiement', ar: 'إضافة الدفعة' },
  points: { fr: 'Points', ar: 'النقاط' },
  points_utiliser: { fr: 'Points à utiliser', ar: 'نقاط للاستعمال' },
  points_gagnes: { fr: 'Points gagnés', ar: 'نقاط مكتسبة' },
  nouvelle_vente: { fr: 'Nouvelle vente', ar: 'بيع جديد' },
  scanner: { fr: 'Scanner ou rechercher un article…', ar: 'امسح أو ابحث عن منتج…' },
  raccourcis: { fr: 'Raccourcis', ar: 'اختصارات' },
  editer_raccourcis: { fr: 'Modifier les raccourcis', ar: 'تعديل الاختصارات' },
  tickets_recents: { fr: 'Derniers tickets', ar: 'آخر التذاكر' },
  annuler_ticket: { fr: 'Annuler le ticket', ar: 'إلغاء التذكرة' },
  ticket_annule: { fr: 'Annulé', ar: 'ملغاة' },
  especes_comptees: { fr: 'Espèces comptées', ar: 'النقد المعدود' },
  especes_attendues: { fr: 'Espèces attendues', ar: 'النقد المنتظر' },
  ecart: { fr: 'Écart', ar: 'الفارق' },
  tickets: { fr: 'Tickets', ar: 'التذاكر' },
  ca: { fr: 'Chiffre d\'affaires', ar: 'رقم الأعمال' },
  repere: { fr: 'Repère (ex. : dame au manteau rouge)', ar: 'علامة تذكيرية' },
  offert: { fr: 'offert', ar: 'مجاني' },
  credit_client: { fr: 'Valider à crédit', ar: 'تأكيد بالدين' },
  valider_vente: { fr: 'Valider la vente', ar: 'تأكيد البيع' },
  reste_a_payer: { fr: 'Reste à payer', ar: 'المتبقي للدفع' },
  promotions: { fr: 'Promotions', ar: 'العروض الترويجية' },
  achetes: { fr: 'Achetés', ar: 'المشترى' },
  offerts: { fr: 'Offerts', ar: 'المجاني' },
  periode: { fr: 'Période', ar: 'الفترة' },
  debut: { fr: 'Début', ar: 'البداية' },
  fin: { fr: 'Fin', ar: 'النهاية' },
  modif_prix_pos: { fr: 'Autoriser la modification du prix en caisse', ar: 'السماح بتعديل السعر في الصندوق' },
  dinars_par_point: { fr: 'Dinars dépensés pour 1 point (0 = pas de fidélité)', ar: 'دينار مقابل نقطة واحدة (0 = بدون ولاء)' },
  valeur_point: { fr: 'Valeur d\'un point (en dinars)', ar: 'قيمة النقطة (بالدينار)' },
  pied_ticket: { fr: 'Message en bas du ticket', ar: 'رسالة أسفل التذكرة' },
  prix_modifie: { fr: 'Prix TTC', ar: 'السعر شامل الرسم' },
  fermer_sans: { fr: 'Fermer', ar: 'إغلاق' },
  oui: { fr: 'Oui', ar: 'نعم' },
  tous: { fr: 'Tous', ar: 'الكل' },
  stock_court: { fr: 'Stock', ar: 'المخزون' },
  ticket_caisse: { fr: 'Ticket de caisse', ar: 'تذكرة الصندوق' },
};

const D: Record<string, Entree> = { ...D1, ...D2 };

export const Ctx = createContext<{ langue: Langue; setLangue: (l: Langue) => void }>({ langue: 'fr', setLangue: () => {} });
export const useLangue = () => useContext(Ctx);

export function useT() {
  const { langue } = useLangue();
  return (cle: string) => D[cle]?.[langue] ?? D[cle]?.fr ?? cle;
}

export const nomDoc = (domaine: 'V' | 'A', type: string, langue: Langue): string => {
  const fr: Record<string, string> = { DV: 'Devis', CV: 'Commande client', BL: 'Bon de livraison', FA: 'Facture', AV: 'Avoir', TK: 'Ticket de caisse', DA: 'Demande de prix', CA: 'Commande fournisseur', BR: 'Bon de réception', FF: 'Facture fournisseur', AF: 'Avoir fournisseur' };
  const ar: Record<string, string> = { DV: 'عرض سعر', CV: 'طلبية زبون', BL: 'وصل تسليم', FA: 'فاتورة', AV: 'إشعار دائن', TK: 'تذكرة صندوق', DA: 'طلب أسعار', CA: 'طلبية مورد', BR: 'وصل استلام', FF: 'فاتورة مورد', AF: 'إشعار دائن مورد' };
  void domaine;
  return (langue === 'ar' ? ar : fr)[type] ?? type;
};

/** Montant en lettres (français), pour « Arrêté la présente facture à la somme de ». */
export function enLettres(n: number): string {
  const u = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const d = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  const moins100 = (x: number): string => {
    if (x < 20) return u[x];
    const diz = Math.floor(x / 10); const un = x % 10;
    if (diz === 7 || diz === 9) return `${d[diz]}${diz === 7 && un === 1 ? ' et ' : '-'}${u[10 + un]}`;
    if (un === 0) return diz === 8 ? 'quatre-vingts' : d[diz];
    return `${d[diz]}${un === 1 && diz < 8 ? ' et ' : '-'}${u[un]}`;
  };
  const moins1000 = (x: number): string => {
    const c = Math.floor(x / 100); const r = x % 100;
    const cent = c === 0 ? '' : c === 1 ? 'cent' : `${u[c]} cent${r === 0 ? 's' : ''}`;
    return [cent, r ? moins100(r) : ''].filter(Boolean).join(' ');
  };
  const entier = (x: number): string => {
    if (x === 0) return 'zéro';
    const mil = Math.floor(x / 1_000_000); const k = Math.floor((x % 1_000_000) / 1000); const r = x % 1000;
    const p: string[] = [];
    if (mil) p.push(`${entier(mil)} million${mil > 1 ? 's' : ''}`);
    if (k) p.push(k === 1 ? 'mille' : `${moins1000(k)} mille`);
    if (r) p.push(moins1000(r));
    return p.join(' ');
  };
  const e = Math.floor(Math.round(n * 100) / 100); const c = Math.round((n - e) * 100);
  return `${entier(e)} dinar${e > 1 ? 's' : ''}${c ? ` et ${entier(c)} centime${c > 1 ? 's' : ''}` : ''}`;
}
