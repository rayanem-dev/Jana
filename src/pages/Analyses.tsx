// Analyses de gestion : ventes, achats, stock valorisé, TVA et créances/dettes par ancienneté, avec graphique,
// export Excel natif (.xlsx) et PDF via la barre d'export commune (BarreExport).
import { useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { BarresH, Courbe } from '../graphiques';
import { useLangue, useT } from '../i18n';
import type { Cell, Rapport } from '../rapports';
import { Champ, Erreur, Table, fmt, qfmt, useCharge } from '../ui';

const pct = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const debutMois = () => `${iso(new Date()).slice(0, 7)}-01`;

type TypeRapport = 'ventes' | 'achats' | 'stock' | 'tva' | 'age' | 'recettes' | 'depenses' | 'flux' | 'cheques' | 'caisse' | 'mouvements' | 'ruptures' | 'peremptions' | 'series' | 'abc' | 'pertes';
/** Rapports rangés par thème : même point d'entrée, chaque rapport s'exporte en Excel et en PDF. */
const GROUPES: { cle: string; rapports: TypeRapport[] }[] = [
  { cle: 'ventes', rapports: ['ventes', 'caisse'] }, { cle: 'achats', rapports: ['achats'] },
  { cle: 'stock', rapports: ['stock', 'mouvements', 'ruptures', 'peremptions', 'series', 'abc', 'pertes'] },
  { cle: 'finances', rapports: ['recettes', 'depenses', 'flux', 'cheques', 'tva', 'age'] },
];

export default function Analyses() {
  const t = useT();
  const { langue } = useLangue();
  const [type, setType] = useState<TypeRapport>('ventes');
  const [par, setPar] = useState('article');
  const [sens, setSens] = useState<'C' | 'F'>('C');
  const [du, setDu] = useState(debutMois());
  const [au, setAu] = useState(iso(new Date()));
  const [articleId, setArticleId] = useState<number | ''>('');
  const [jours, setJours] = useState(60);
  const [critere, setCritere] = useState<'ca' | 'marge' | 'qte'>('ca');
  const [articles] = useCharge<{ id: number; code: string; designation_fr: string }[]>(() => appel('articles_liste', {}).catch(() => []), [], []);
  const parOptions = type === 'achats' ? ['fournisseur', 'article', 'mois'] : type === 'recettes' ? ['mode', 'jour', 'mois', 'compte', 'tiers'] : type === 'depenses' ? ['categorie', 'jour', 'mois', 'compte'] : type === 'caisse' ? ['vendeur', 'jour', 'vendeur_jour'] : type === 'pertes' ? ['type', 'article', 'jour', 'mois'] : ['article', 'famille', 'client', 'caissier', 'jour', 'mois'];
  const parEff = parOptions.includes(par) ? par : parOptions[0];

  const [rap, , err] = useCharge<Rapport | null>(async () => {
    const nomT = (x: { nom_fr?: string; nom_ar?: string }) => (langue === 'ar' && x.nom_ar ? x.nom_ar : x.nom_fr) ?? '';
    if (type === 'ventes') {
      const r = await appel<{ marges: boolean; lignes: { libelle: string; docs: number; qte: number; ca: number; part: number; marge: number | null; taux_marge: number | null }[] }>('rapport_ventes', { du, au, par: parEff });
      const col = [t(`ta_par_${parEff}`), t('ta_documents'), t('ta_qte'), t('ta_ca'), t('ta_part'), ...(r.marges ? [t('ta_marge'), t('marge_pct')] : [])];
      const temps = parEff === 'jour' || parEff === 'mois';
      return { titre: `${t('ta_r_ventes')} — ${t(`ta_par_${parEff}`)}`, colonnes: col, formats: [undefined, 'n', 'q', undefined, undefined, undefined, 'pct'], lignes: r.lignes.map((l) => [l.libelle, l.docs, l.qte, l.ca, pct(l.part), ...(r.marges ? [l.marge, l.taux_marge] : [])]),
        graphe: temps ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: l.libelle, valeur: l.ca })), serie: temps ? r.lignes.map((l) => ({ k: l.libelle, ca: l.ca })) : undefined };
    }
    if (type === 'achats') {
      const r = await appel<{ lignes: { libelle: string; docs: number; qte: number; montant: number; part: number }[] }>('rapport_achats', { du, au, par: parEff });
      return { titre: `${t('ta_r_achats')} — ${t(`ta_par_${parEff}`)}`, colonnes: [t(`ta_par_${parEff}`), t('ta_documents'), t('ta_qte'), t('ta_achats'), t('ta_part')], formats: [undefined, 'n', 'q'], lignes: r.lignes.map((l) => [l.libelle, l.docs, l.qte, l.montant, pct(l.part)]),
        graphe: parEff === 'mois' ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: l.libelle, valeur: l.montant })), serie: parEff === 'mois' ? r.lignes.map((l) => ({ k: l.libelle, ca: l.montant })) : undefined };
    }
    if (type === 'stock') {
      const r = await appel<{ total: number; lignes: { code: string; designation_fr: string; famille: string; stock: number; cout: number; valeur: number; vendu_90j: number; couverture_jours: number | null }[] }>('rapport_stock_valorise');
      return { titre: t('ta_r_stock'), colonnes: [t('code'), t('designation'), t('famille'), t('stock'), t('ta_cout'), t('ta_valeur'), t('ta_vendu90'), t('ta_couverture')],
        formats: [undefined, undefined, undefined, 'q', undefined, undefined, 'q', 'n'], lignes: r.lignes.map((l) => [l.code, l.designation_fr, l.famille, l.stock, l.cout, l.valeur, l.vendu_90j, l.couverture_jours]),
        graphe: [...r.lignes].sort((a, b) => b.valeur - a.valeur).slice(0, 10).map((l) => ({ libelle: l.designation_fr, valeur: l.valeur })), resume: [[t('ta_valeur_stock'), fmt(r.total)]] };
    }
    if (type === 'tva') {
      const r = await appel<{ collectee: { taux: number; base: number; tva: number }[]; deductible: { taux: number; base: number; tva: number }[]; total_collectee: number; total_deductible: number; a_payer: number }>('rapport_tva', { du, au });
      const lignes: Cell[][] = [...r.collectee.map((x) => [t('ta_collectee'), `${x.taux} %`, x.base, x.tva]), ...r.deductible.map((x) => [t('ta_deductible'), `${x.taux} %`, x.base, x.tva])];
      return { titre: t('ta_r_tva'), colonnes: [t('type'), t('ta_taux'), t('ta_base'), t('tva')], lignes, resume: [[t('ta_collectee'), fmt(r.total_collectee)], [t('ta_deductible'), fmt(r.total_deductible)], [r.a_payer >= 0 ? t('ta_a_payer') : t('ta_credit_tva'), fmt(Math.abs(r.a_payer))]] };
    }
    if (type === 'caisse') {
      type L = { cle: string; jour: string | null; vendeur: string | null; tickets: number; ca_ttc: number; panier: number; remises: number; taux_remise: number; annulations: number; montant_annul: number; especes: number; cheques: number; cartes: number; virements: number; sessions: number; ecart: number; marge: number | null };
      const r = await appel<{ marges: boolean; lignes: L[]; total: { tickets: number; ca_ttc: number; panier: number; remises: number; annulations: number; montant_annul: number; ecart: number; marge: number | null } }>('rapport_caisse', { du, au, par: parEff });
      const debut: string[] = parEff === 'vendeur' ? [t('ta_par_vendeur')] : parEff === 'jour' ? [t('date')] : [t('date'), t('ta_par_vendeur')];
      const cellDebut = (l: L): Cell[] => (parEff === 'vendeur' ? [l.vendeur] : parEff === 'jour' ? [l.jour] : [l.jour, l.vendeur]);
      const col = [...debut, t('cv_tickets'), t('cv_ca_ttc'), t('ta_panier'), t('cv_remises'), t('cv_taux_remise'), t('cv_annul'), t('cv_montant_annul'), t('cv_especes'), t('cv_cheques'), t('cv_cartes'), t('cv_sessions'), t('cv_ecart'), ...(r.marges ? [t('ta_marge')] : [])];
      const formats: ('n' | 'q' | 'pct' | undefined)[] = [...debut.map(() => undefined), 'n', undefined, undefined, undefined, 'pct', 'n', undefined, undefined, undefined, undefined, 'n'];
      return { titre: `${t('ta_r_caisse')} — ${t(`ta_par_${parEff}`)}`, colonnes: col, formats,
        lignes: r.lignes.map((l) => [...cellDebut(l), l.tickets, l.ca_ttc, l.panier, l.remises, l.taux_remise, l.annulations, l.montant_annul, l.especes, l.cheques, l.cartes + l.virements, l.sessions, l.ecart, ...(r.marges ? [l.marge] : [])]),
        resume: [[t('cv_tickets'), String(r.total.tickets)], [t('cv_ca_ttc'), fmt(r.total.ca_ttc)], [t('ta_panier'), fmt(r.total.panier)], [t('cv_remises'), fmt(r.total.remises)], [t('cv_montant_annul'), fmt(r.total.montant_annul)], [t('cv_ecart'), fmt(r.total.ecart)]],
        graphe: parEff === 'vendeur' ? r.lignes.slice(0, 10).map((l) => ({ libelle: l.vendeur ?? '', valeur: l.ca_ttc })) : undefined,
        serie: parEff === 'jour' ? r.lignes.map((l) => ({ k: l.jour ?? '', ca: l.ca_ttc })) : undefined } as Rapport;
    }
    if (type === 'mouvements') {
      type M = { date: string; code: string; designation_fr: string; designation_ar?: string; depot: string; depot_ar?: string; origine: string; reference: string; note: string; entree: number; sortie: number; solde: number | null };
      const r = await appel<{ ouverture: number | null; cloture: number | null; total_entrees: number; total_sorties: number; tronque: boolean; lignes: M[] }>('rapport_stock_mouvements', { du, au, article_id: articleId || undefined });
      const fiche = articleId !== '';
      return { titre: fiche ? t('sm_fiche') : t('ta_r_mouvements'), colonnes: [t('date'), t('code'), t('designation'), t('depot'), t('sm_origine'), t('ref'), t('sm_entree'), t('sm_sortie'), ...(fiche ? [t('tr_solde')] : []), t('ch_note')],
        formats: [undefined, undefined, undefined, undefined, undefined, undefined, 'q', 'q', ...(fiche ? ['q' as const] : [])],
        lignes: r.lignes.map((m) => [m.date, m.code, langue === 'ar' && m.designation_ar ? m.designation_ar : m.designation_fr, langue === 'ar' && m.depot_ar ? m.depot_ar : m.depot, t(`sm_${m.origine}`), m.reference, m.entree, m.sortie, ...(fiche ? [m.solde] : []), m.note]),
        resume: [[t('sm_entree'), qfmt(r.total_entrees)], [t('sm_sortie'), qfmt(r.total_sorties)], ...(fiche ? [[t('sm_ouverture'), qfmt(r.ouverture ?? 0)] as [string, string], [t('sm_cloture'), qfmt(r.cloture ?? 0)] as [string, string]] : [])] };
    }
    if (type === 'ruptures') {
      type R = { code: string; designation_fr: string; designation_ar?: string; famille: string; famille_ar?: string; stock: number; seuil: number; manque: number; vendu_30j: number; couverture_jours: number | null; etat: string };
      const r = await appel<{ lignes: R[]; nb_negatifs: number; nb_ruptures: number; nb_sous_seuil: number }>('rapport_stock_ruptures', {});
      return { titre: t('ta_r_ruptures'), colonnes: [t('code'), t('designation'), t('famille'), t('stock'), t('seuil'), t('sm_manque'), t('sm_vendu30'), t('ta_couverture'), t('ch_statut')], formats: [undefined, undefined, undefined, 'q', 'q', 'q', 'q', 'n'],
        lignes: r.lignes.map((l) => [l.code, langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation_fr, langue === 'ar' && l.famille_ar ? l.famille_ar : l.famille, l.stock, l.seuil, l.manque, l.vendu_30j, l.couverture_jours, t(`sm_etat_${l.etat}`)]),
        resume: [[t('sm_etat_negatif'), String(r.nb_negatifs)], [t('sm_etat_rupture'), String(r.nb_ruptures)], [t('sm_etat_sous_seuil'), String(r.nb_sous_seuil)]] };
    }
    if (type === 'peremptions') {
      type Pe = { code: string; designation_fr: string; numero: string; dlc: string; jours_restants: number; perime: boolean; stock: number; valeur: number | null };
      const r = await appel<{ lignes: Pe[]; nb_perimes: number; valeur_perimes: number | null; valeur_a_venir: number | null }>('rapport_peremptions', { jours });
      const voit = r.valeur_perimes !== null;
      return { titre: t('ta_r_peremptions'), colonnes: [t('code'), t('designation'), t('sm_lot'), t('dlc'), t('sm_jours_restants'), t('stock'), ...(voit ? [t('ta_valeur')] : []), t('ch_statut')], formats: [undefined, undefined, undefined, undefined, 'n', 'q'],
        lignes: r.lignes.map((l) => [l.code, l.designation_fr, l.numero, l.dlc, l.jours_restants, l.stock, ...(voit ? [l.valeur] : []), l.perime ? t('sm_perime') : t('sm_a_venir')]),
        resume: [[t('sm_perimes'), String(r.nb_perimes)], ...(voit ? [[t('sm_valeur_perimee'), fmt(r.valeur_perimes)] as [string, string], [t('sm_valeur_a_venir'), fmt(r.valeur_a_venir)] as [string, string]] : [])] };
    }
    if (type === 'series') {
      type Se = { code: string; designation_fr: string; serie: string; statut: string; client: string | null; client_ar?: string | null; date_entree: string | null; date_sortie: string | null; garantie_fin: string | null; garantie: string };
      const r = await appel<{ lignes: Se[]; en_stock: number; vendus: number; sous_garantie: number }>('rapport_series', {});
      return { titre: t('ta_r_series'), colonnes: [t('code'), t('designation'), t('sm_serie'), t('ch_statut'), t('tiers'), t('sm_date_entree'), t('sm_date_sortie'), t('sm_fin_garantie'), t('sm_garantie')],
        lignes: r.lignes.map((l) => [l.code, l.designation_fr, l.serie, l.statut === 'vendu' ? t('sm_vendu') : t('sm_en_stock'), langue === 'ar' && l.client_ar ? l.client_ar : (l.client ?? ''), l.date_entree ?? '', l.date_sortie ?? '', l.garantie_fin ?? '', t(`sm_g_${l.garantie}`)]),
        resume: [[t('sm_en_stock'), String(r.en_stock)], [t('sm_vendu'), String(r.vendus)], [t('sm_g_en_cours'), String(r.sous_garantie)]] };
    }
    if (type === 'abc') {
      type Ab = { rang: number; code: string; designation_fr: string; designation_ar?: string; famille: string; valeur: number; part: number; cumul: number; classe: string };
      const r = await appel<{ total: number; classes: Record<string, { nb: number; part: number }>; lignes: Ab[] }>('rapport_abc', { du, au, critere });
      return { titre: `${t('ta_r_abc')} — ${t(`sm_c_${critere}`)}`, colonnes: [t('sm_rang'), t('code'), t('designation'), t('famille'), t(`sm_c_${critere}`), t('ta_part'), t('sm_cumul'), t('sm_classe')], formats: [ 'n', undefined, undefined, undefined, critere === 'qte' ? 'q' : undefined, 'pct', 'pct'],
        lignes: r.lignes.map((l) => [l.rang, l.code, langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation_fr, l.famille, l.valeur, l.part, l.cumul, l.classe]),
        resume: (['A', 'B', 'C'] as const).map((c) => [`${t('sm_classe')} ${c} — ${r.classes[c].nb} ${t('sm_articles')}`, pct(r.classes[c].part)] as [string, string]),
        graphe: r.lignes.slice(0, 10).map((l) => ({ libelle: langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation_fr, valeur: l.valeur })) };
    }
    if (type === 'pertes') {
      const r = await appel<{ voit_valeur: boolean; total: number | null; lignes: { cle: string; libelle: string; nb: number; qte: number; valeur: number | null }[] }>('rapport_pertes', { du, au, par: parEff });
      const nom = (l: { libelle: string }) => (parEff === 'type' ? t(`jc_p_${l.libelle}`) : l.libelle);
      const temps = parEff === 'jour' || parEff === 'mois';
      return { titre: `${t('ta_r_pertes')} — ${t(`ta_par_${parEff}`)}`, colonnes: [t(`ta_par_${parEff}`), t('sm_declarations'), t('ta_qte'), ...(r.voit_valeur ? [t('ta_valeur')] : [])], formats: [undefined, 'n', 'q'],
        lignes: r.lignes.map((l) => [nom(l), l.nb, l.qte, ...(r.voit_valeur ? [l.valeur] : [])]), resume: r.voit_valeur ? [[t('total'), fmt(r.total)]] : undefined,
        graphe: temps || !r.voit_valeur ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: nom(l), valeur: l.valeur ?? 0 })), serie: temps && r.voit_valeur ? r.lignes.map((l) => ({ k: String(l.libelle), ca: l.valeur ?? 0 })) : undefined };
    }
    if (type === 'recettes' || type === 'depenses') {
      const recettes = type === 'recettes';
      const r = await appel<{ total: number; lignes: { cle: string | number; libelle: string; nom_ar?: string | null; nb: number; montant: number; part: number }[] }>(recettes ? 'rapport_recettes' : 'rapport_depenses', { du, au, par: parEff });
      const nom = (l: { cle: string | number; libelle: string; nom_ar?: string | null }) => {
        if (parEff === 'mode') return t(`tr_mode_${l.cle}`) === `tr_mode_${l.cle}` ? String(l.cle) : t(`tr_mode_${l.cle}`);
        if (parEff === 'categorie') return String(l.cle) === 'fournisseurs' ? t('tr_cat_fournisseurs') : String(l.cle) === 'autres_sorties' ? t('tr_cat_autres') : t(`jc_t_${l.cle}`);
        return langue === 'ar' && l.nom_ar ? l.nom_ar : l.libelle;
      };
      const temps = parEff === 'jour' || parEff === 'mois';
      return { titre: `${t(recettes ? 'ta_r_recettes' : 'ta_r_depenses')} — ${t(`ta_par_${parEff}`)}`, colonnes: [t(`ta_par_${parEff}`), t('ta_documents'), t(recettes ? 'ta_r_recettes' : 'ta_r_depenses'), t('ta_part')], formats: [undefined, 'n', undefined, 'pct'],
        lignes: r.lignes.map((l) => [nom(l), l.nb, l.montant, l.part]), resume: [[t('total'), fmt(r.total)]],
        graphe: temps ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: nom(l), valeur: l.montant })), serie: temps ? r.lignes.map((l) => ({ k: String(l.libelle), ca: l.montant })) : undefined };
    }
    if (type === 'flux') {
      const r = await appel<{ ouverture: number; cloture: number; total_entrees: number; total_sorties: number; lignes: { k: string; entrees: number; sorties: number; net: number; solde: number }[] }>('rapport_flux', { du, au });
      return { titre: t('ta_r_flux'), colonnes: [t('date'), t('tr_entrees'), t('tr_sorties'), t('tr_net'), t('tr_solde')], lignes: r.lignes.map((l) => [l.k, l.entrees, l.sorties, l.net, l.solde]),
        serie: r.lignes.map((l) => ({ k: l.k, ca: l.solde })), resume: [[t('tr_ouverture'), fmt(r.ouverture)], [t('tr_entrees'), fmt(r.total_entrees)], [t('tr_sorties'), fmt(r.total_sorties)], [t('tr_cloture'), fmt(r.cloture)]] };
    }
    if (type === 'cheques') {
      type L = { date: string; sens: string; tiers: string; tiers_ar?: string | null; num_piece: string; banque: string; echeance: string | null; statut: string; montant: number; compte: string };
      const r = await appel<{ recus: number; emis: number; a_encaisser: number; encaisses: number; impayes: number; lignes: L[] }>('rapport_cheques', { du, au });
      const lib = (l: L) => (l.statut === 'recu' ? (l.sens === 'E' ? t('ch_recu') : t('ch_emis')) : l.statut === 'remis' ? t('ch_remis') : l.statut === 'encaisse' ? (l.sens === 'E' ? t('ch_encaisse') : t('ch_debite')) : t('ch_impaye'));
      return { titre: t('ta_r_cheques'), colonnes: [t('date'), t('type'), t('tiers'), t('tr_piece'), t('ch_banque'), t('ch_echeance'), t('ch_statut'), t('compte'), t('tr_montant')],
        lignes: r.lignes.map((l) => [l.date, l.sens === 'E' ? t('tr_recu') : t('tr_emis'), langue === 'ar' && l.tiers_ar ? l.tiers_ar : l.tiers, l.num_piece, l.banque, l.echeance ?? '', lib(l), l.compte, l.montant]),
        resume: [[t('tr_cheques_recus'), fmt(r.recus)], [t('tr_cheques_emis'), fmt(r.emis)], [t('ch_a_encaisser'), fmt(r.a_encaisser)], [t('ch_f_encaisse'), fmt(r.encaisses)], [t('ch_impayes'), fmt(r.impayes)]] };
    }
    const r = await appel<{ tranches: number[]; lignes: { nom_fr: string; nom_ar?: string; courant: number; t1: number; t2: number; t3: number; total: number }[] }>('rapport_anciennete', { sens });
    return { titre: sens === 'C' ? t('ta_sens_c') : t('ta_sens_f'), colonnes: [t('tiers'), t('ta_courant'), t('ta_j30'), t('ta_j60'), t('ta_j61'), t('total')], lignes: r.lignes.map((l) => [nomT(l), l.courant, l.t1, l.t2, l.t3, l.total]),
      graphe: r.lignes.slice(0, 10).map((l) => ({ libelle: nomT(l), valeur: l.total })), resume: [[t('ta_courant'), fmt(r.tranches[0])], [t('ta_j30'), fmt(r.tranches[1])], [t('ta_j60'), fmt(r.tranches[2])], [t('ta_j61'), fmt(r.tranches[3])]] };
  }, [type, parEff, sens, du, au, langue, articleId, jours, critere], null);

  const dateBloc = ['ventes', 'achats', 'tva', 'recettes', 'depenses', 'flux', 'cheques', 'caisse', 'mouvements', 'abc', 'pertes'].includes(type);
  return (
    <>
      {GROUPES.map((g) => (
        <div className="periodes masque-impression" key={g.cle}>
          <strong className="doux" style={{ minWidth: 86 }}>{t(`ta_g_${g.cle}`)}</strong>
          {g.rapports.map((k) => <button key={k} className={type === k ? 'actif' : ''} onClick={() => { setType(k); setPar(''); }}>{t(k === 'age' ? 'ta_r_age' : `ta_r_${k}`)}</button>)}
        </div>
      ))}
      <div className="periodes masque-impression">
        {dateBloc && <><Champ label={t('ta_du')}><input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></Champ><Champ label={t('ta_au')}><input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></Champ></>}
        {(type === 'ventes' || type === 'achats' || type === 'recettes' || type === 'depenses' || type === 'caisse' || type === 'pertes') && <Champ label={t('ta_par')}><select value={parEff} onChange={(e) => setPar(e.target.value)}>{parOptions.map((p) => <option key={p} value={p}>{t(`ta_par_${p}`)}</option>)}</select></Champ>}
        {type === 'mouvements' && <Champ label={t('article')}><select value={articleId} onChange={(e) => setArticleId(e.target.value ? Number(e.target.value) : '')}><option value="">{t('sm_tous_articles')}</option>{articles.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.designation_fr}</option>)}</select></Champ>}
        {type === 'peremptions' && <Champ label={t('sm_horizon')}><select value={jours} onChange={(e) => setJours(Number(e.target.value))}>{[30, 60, 90, 180].map((j) => <option key={j} value={j}>{j} {t('ta_jours')}</option>)}</select></Champ>}
        {type === 'abc' && <Champ label={t('sm_critere')}><select value={critere} onChange={(e) => setCritere(e.target.value as 'ca' | 'marge' | 'qte')}><option value="ca">{t('sm_c_ca')}</option><option value="marge">{t('sm_c_marge')}</option><option value="qte">{t('sm_c_qte')}</option></select></Champ>}
        {type === 'age' && <Champ label={t('type')}><select value={sens} onChange={(e) => setSens(e.target.value as 'C' | 'F')}><option value="C">{t('ta_sens_c')}</option><option value="F">{t('ta_sens_f')}</option></select></Champ>}
        <div className="fin" style={{ marginInlineStart: 'auto', display: 'flex', gap: 8 }}>
          <BarreExport rapport={rap} periode={dateBloc ? `${du} → ${au}` : undefined} />
        </div>
      </div>
      <Erreur texte={err} />
      {rap && (
        <div className="panneau" style={{ marginBottom: 14 }}>
          <h3>{rap.titre}<small>{dateBloc ? `${du} → ${au}` : ''}</small></h3>
          {rap.resume && <div className="cartes" style={{ marginBottom: 10 }}>{rap.resume.map(([l, v]) => <div className="carte" key={l}><div className="lib">{l}</div><div className="val">{v}</div></div>)}</div>}
          {rap.serie && rap.serie.length > 1 && <Courbe serie={rap.serie} etiquette={(k) => (k.length === 7 ? `${k.slice(5)}/${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`)} />}
          {rap.graphe && rap.graphe.length > 0 && <div style={{ marginBottom: 12 }}><BarresH lignes={rap.graphe} format={(n) => fmt(n)} /></div>}
          <Table<{ id: number; c: Cell[] }> lignes={rap.lignes.map((c, i) => ({ id: i, c }))} cols={rap.colonnes.map((titre, j) => ({ titre, num: typeof rap.lignes[0]?.[j] === 'number', rendu: (l) => { const v = l.c[j]; const f = rap.formats?.[j]; return typeof v === 'number' ? (f === 'n' ? String(v) : f === 'q' ? qfmt(v) : f === 'pct' ? pct(v) : fmt(v)) : (v ?? ''); } }))} />
        </div>
      )}
    </>
  );
}
