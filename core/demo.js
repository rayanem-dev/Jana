// Données de démonstration (version d'essai) : un petit magasin fictif, dates relatives à aujourd'hui.
const jourMoins = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

const FAMILLES = ['Épicerie', 'Boissons', 'Produits laitiers', 'Fruits et légumes', 'Hygiène', 'Boulangerie'];
const FAMILLES_AR = ['بقالة', 'مشروبات', 'منتجات الألبان', 'فواكه وخضر', 'نظافة', 'مخبزة'];
// [code, désignation FR, désignation AR, famille, TVA %, achat, vente]
const ARTICLES = [
  ['EP001', 'Semoule fine 1 kg', 'سميد رفيع 1 كغ', 0, 9, 70, 95], ['EP002', 'Pâtes spaghetti 500 g', 'معكرونة 500 غ', 0, 9, 55, 75],
  ['EP003', 'Huile de table 1 L', 'زيت المائدة 1 ل', 0, 9, 190, 240], ['EP004', 'Sucre blanc 1 kg', 'سكر 1 كغ', 0, 9, 95, 120],
  ['EP005', 'Café moulu 250 g', 'قهوة مطحونة 250 غ', 0, 19, 260, 340], ['EP006', 'Lentilles 1 kg', 'عدس 1 كغ', 0, 0, 160, 210],
  ['EP007', 'Tomate concentrée 400 g', 'معجون الطماطم 400 غ', 0, 9, 110, 145], ['EP008', 'Thon à l\'huile 160 g', 'تونة بالزيت 160 غ', 0, 19, 150, 195],
  ['EP009', 'Biscuits chocolat', 'بسكويت بالشوكولا', 0, 19, 60, 90], ['EP010', 'Riz long 1 kg', 'أرز طويل 1 كغ', 0, 9, 120, 160],
  ['BO001', 'Eau minérale 1,5 L', 'ماء معدني 1.5 ل', 1, 9, 28, 40], ['BO002', 'Limonade 1 L', 'مشروب غازي 1 ل', 1, 19, 70, 100],
  ['BO003', 'Jus d\'orange 1 L', 'عصير برتقال 1 ل', 1, 19, 110, 150], ['BO004', 'Soda cola 2 L', 'كولا 2 ل', 1, 19, 120, 165],
  ['BO005', 'Thé vert 100 g', 'شاي أخضر 100 غ', 1, 19, 90, 130], ['BO006', 'Eau gazeuse 1 L', 'ماء غازي 1 ل', 1, 19, 45, 65],
  ['LA001', 'Lait UHT 1 L', 'حليب 1 ل', 2, 0, 85, 110], ['LA002', 'Yaourt nature x4', 'زبادي طبيعي x4', 2, 9, 120, 160],
  ['LA003', 'Fromage fondu x8', 'جبن مثلثات x8', 2, 19, 170, 230], ['LA004', 'Beurre 250 g', 'زبدة 250 غ', 2, 9, 300, 380],
  ['LA005', 'Œufs x30', 'بيض x30', 2, 0, 480, 560], ['LA006', 'Crème dessert', 'حلوى كريمة', 2, 19, 40, 60],
  ['FL001', 'Pommes de terre 1 kg', 'بطاطا 1 كغ', 3, 0, 50, 80], ['FL002', 'Tomates 1 kg', 'طماطم 1 كغ', 3, 0, 70, 110],
  ['FL003', 'Oignons 1 kg', 'بصل 1 كغ', 3, 0, 40, 65], ['FL004', 'Bananes 1 kg', 'موز 1 كغ', 3, 0, 220, 290],
  ['FL005', 'Oranges 1 kg', 'برتقال 1 كغ', 3, 0, 100, 150], ['FL006', 'Carottes 1 kg', 'جزر 1 كغ', 3, 0, 45, 75],
  ['HY001', 'Savon de toilette', 'صابون', 4, 19, 40, 65], ['HY002', 'Shampoing 400 ml', 'شامبو 400 مل', 4, 19, 260, 340],
  ['HY003', 'Dentifrice 75 ml', 'معجون أسنان 75 مل', 4, 19, 120, 170], ['HY004', 'Papier toilette x6', 'ورق صحي x6', 4, 19, 150, 210],
  ['HY005', 'Lessive 1 kg', 'مسحوق غسيل 1 كغ', 4, 19, 260, 350], ['HY006', 'Liquide vaisselle 500 ml', 'سائل الأواني 500 مل', 4, 19, 110, 155],
  ['PA001', 'Baguette', 'خبز باغيت', 5, 0, 8, 15], ['PA002', 'Pain complet', 'خبز كامل', 5, 0, 14, 25],
  ['PA003', 'Croissant', 'كرواسون', 5, 9, 18, 30], ['PA004', 'Gâteau traditionnel', 'حلويات تقليدية', 5, 9, 25, 45],
];
const CLIENTS = [['Karim Benali', 'كريم بن علي'], ['Samia Haddad', 'سامية حداد'], ['Épicerie du Centre', 'بقالة الوسط'], ['Restaurant El Baraka', 'مطعم البركة'], ['Yacine Merabet', 'ياسين مرابط']];
const FOURNISSEURS = [['Grossiste Alimentaire SARL', 'مجمع المواد الغذائية'], ['Laiterie du Sud', 'مصنع ألبان الجنوب'], ['Hygiène Plus', 'النظافة بلوس']];

/** Remplit une base neuve. L'utilisateur de démonstration est `demo` / `demo`. */
export function amorcerDemo(api, db) {
  const admin = { id: 1, login: 'demo', role: 'admin' };
  api.users_enregistrer({ login: 'demo', mdp: 'demo', nom: 'Démonstration', role: 'admin' }, { role: 'admin', login: 'x' });
  api.parametres_ecrire({ societe_nom: 'Supérette Démo', societe_adresse: '12 rue de la Liberté, Alger', societe_tel: '0550 00 00 00', ticket_pied: 'Merci de votre visite — شكرا لزيارتكم' }, { role: 'admin' });
  const tva = Object.fromEntries(db.prepare('SELECT id, taux FROM tva').all().map((x) => [x.taux, x.id]));
  const fam = FAMILLES.map((n, i) => api.familles_enregistrer({ nom_fr: n, nom_ar: FAMILLES_AR[i] }, admin).id);
  const arts = ARTICLES.map((a, i) => api.articles_enregistrer({ code: a[0], code_barre: `61300${String(i + 1).padStart(7, '0')}`, designation_fr: a[1], designation_ar: a[2], famille_id: fam[a[3]], tva_id: tva[a[4]], prix_achat: a[5], prix_vente: a[6], seuil_alerte: 10 }, admin));
  const clients = CLIENTS.map((c, i) => api.tiers_enregistrer({ code: `C${i + 1}`, type: 'C', nom_fr: c[0], nom_ar: c[1], solde_max: 200000 }, admin));
  const fourns = FOURNISSEURS.map((c, i) => api.tiers_enregistrer({ code: `F${i + 1}`, type: 'F', nom_fr: c[0], nom_ar: c[1] }, admin));
  db.prepare('UPDATE comptes SET solde_initial = 150000 WHERE id = 1').run();   // fonds de départ de la caisse
  // Approvisionnement : un bon de réception par fournisseur, il y a 20 jours.
  fourns.forEach((f, k) => {
    const lignes = arts.filter((_, i) => i % 3 === k).map((a) => ({ article_id: a.id, qte: 20, prix_ht: a.prix_achat }));
    const br = api.documents_valider({ id: api.documents_enregistrer({ type: 'BR', date: jourMoins(20), tiers_id: f.id, lignes }, admin).id }, admin);
    // Les fournisseurs sont payés aux deux tiers : il reste une dette réaliste.
    const paye = Math.round(br.net_a_payer * 0.66);
    api.reglements_enregistrer({ tiers_id: f.id, compte_id: 1, sens: 'S', montant: paye, date: jourMoins(10), documents: [{ document_id: br.id, montant: paye }] }, admin);
  });
  // Ventes des 4 dernières semaines : factures à des clients, une partie encaissée.
  const factures = [];
  for (let j = 27; j >= 0; j -= 1) {
    if (j % 2 === 1 && j > 5) continue;
    const c = clients[j % clients.length];
    const lignes = [0, 1, 2].map((n) => ({ article_id: arts[(j * 3 + n * 7) % arts.length].id, qte: 2 + ((j + n) % 5), prix_ht: arts[(j * 3 + n * 7) % arts.length].prix_vente }));
    const d = api.documents_valider({ id: api.documents_enregistrer({ type: 'FA', date: jourMoins(j), tiers_id: c.id, lignes }, admin).id }, admin);
    factures.push(d);
  }
  factures.filter((_, i) => i % 3 !== 0).forEach((d) => api.reglements_enregistrer({ tiers_id: d.tiers_id, compte_id: 1, sens: 'E', montant: d.net_a_payer, date: d.date, documents: [{ document_id: d.id, montant: d.net_a_payer }] }, admin));
  return { articles: arts.length, clients: clients.length, factures: factures.length };
}
