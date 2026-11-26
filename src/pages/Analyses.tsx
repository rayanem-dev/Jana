// Analyses de gestion : ventes, achats, stock valorisé, TVA et créances/dettes par ancienneté, avec graphique,
// export Excel (CSV lisible par Excel) et impression / PDF.
import { useState } from 'react';
import { appel } from '../api';
import { BarresH, Courbe } from '../graphiques';
import { useLangue, useT } from '../i18n';
import { Champ, Erreur, Table, fmt, qfmt, useCharge } from '../ui';

const pct = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

type Cell = string | number | null | undefined;
type Rapport = { formats?: ('n' | 'q')[]; titre: string; colonnes: string[]; lignes: Cell[][]; graphe?: { libelle: string; valeur: number }[]; serie?: { k: string; ca: number }[]; resume?: [string, string][] };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const debutMois = () => `${iso(new Date()).slice(0, 7)}-01`;

/** Export Excel : CSV avec séparateur « ; » et BOM UTF-8 (s'ouvre directement dans Excel, accents et arabe compris). */
export function exporterCsv(nom: string, colonnes: string[], lignes: Cell[][]) {
  const esc = (c: Cell) => { const s = c == null ? '' : String(c); return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const texte = `﻿${[colonnes, ...lignes].map((l) => l.map(esc).join(';')).join('\r\n')}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texte], { type: 'text/csv;charset=utf-8' }));
  a.download = `${nom.replace(/[^\w؀-ۿ-]+/g, '_')}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function Analyses() {
  const t = useT();
  const { langue } = useLangue();
  const [type, setType] = useState<'ventes' | 'achats' | 'stock' | 'tva' | 'age'>('ventes');
  const [par, setPar] = useState('article');
  const [sens, setSens] = useState<'C' | 'F'>('C');
  const [du, setDu] = useState(debutMois());
  const [au, setAu] = useState(iso(new Date()));
  const parOptions = type === 'achats' ? ['fournisseur', 'article', 'mois'] : ['article', 'famille', 'client', 'caissier', 'jour', 'mois'];
  const parEff = parOptions.includes(par) ? par : parOptions[0];

  const [rap, , err] = useCharge<Rapport | null>(async () => {
    const nomT = (x: { nom_fr?: string; nom_ar?: string }) => (langue === 'ar' && x.nom_ar ? x.nom_ar : x.nom_fr) ?? '';
    if (type === 'ventes') {
      const r = await appel<{ marges: boolean; lignes: { libelle: string; docs: number; qte: number; ca: number; part: number; marge: number | null; taux_marge: number | null }[] }>('rapport_ventes', { du, au, par: parEff });
      const col = [t(`ta_par_${parEff}`), t('ta_documents'), t('ta_qte'), t('ta_ca'), t('ta_part'), ...(r.marges ? [t('ta_marge'), t('marge_pct')] : [])];
      const temps = parEff === 'jour' || parEff === 'mois';
      return { titre: `${t('ta_r_ventes')} — ${t(`ta_par_${parEff}`)}`, colonnes: col, formats: [undefined as never, 'n', 'q'], lignes: r.lignes.map((l) => [l.libelle, l.docs, l.qte, l.ca, pct(l.part), ...(r.marges ? [l.marge, l.taux_marge] : [])]),
        graphe: temps ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: l.libelle, valeur: l.ca })), serie: temps ? r.lignes.map((l) => ({ k: l.libelle, ca: l.ca })) : undefined };
    }
    if (type === 'achats') {
      const r = await appel<{ lignes: { libelle: string; docs: number; qte: number; montant: number; part: number }[] }>('rapport_achats', { du, au, par: parEff });
      return { titre: `${t('ta_r_achats')} — ${t(`ta_par_${parEff}`)}`, colonnes: [t(`ta_par_${parEff}`), t('ta_documents'), t('ta_qte'), t('ta_achats'), t('ta_part')], formats: [undefined as never, 'n', 'q'], lignes: r.lignes.map((l) => [l.libelle, l.docs, l.qte, l.montant, pct(l.part)]),
        graphe: parEff === 'mois' ? undefined : r.lignes.slice(0, 10).map((l) => ({ libelle: l.libelle, valeur: l.montant })), serie: parEff === 'mois' ? r.lignes.map((l) => ({ k: l.libelle, ca: l.montant })) : undefined };
    }
    if (type === 'stock') {
      const r = await appel<{ total: number; lignes: { code: string; designation_fr: string; famille: string; stock: number; cout: number; valeur: number; vendu_90j: number; couverture_jours: number | null }[] }>('rapport_stock_valorise');
      return { titre: t('ta_r_stock'), colonnes: [t('code'), t('designation'), t('famille'), t('stock'), t('ta_cout'), t('ta_valeur'), t('ta_vendu90'), t('ta_couverture')],
        formats: [undefined as never, undefined as never, undefined as never, 'q', undefined as never, undefined as never, 'q', 'n'], lignes: r.lignes.map((l) => [l.code, l.designation_fr, l.famille, l.stock, l.cout, l.valeur, l.vendu_90j, l.couverture_jours]),
        graphe: [...r.lignes].sort((a, b) => b.valeur - a.valeur).slice(0, 10).map((l) => ({ libelle: l.designation_fr, valeur: l.valeur })), resume: [[t('ta_valeur_stock'), fmt(r.total)]] };
    }
    if (type === 'tva') {
      const r = await appel<{ collectee: { taux: number; base: number; tva: number }[]; deductible: { taux: number; base: number; tva: number }[]; total_collectee: number; total_deductible: number; a_payer: number }>('rapport_tva', { du, au });
      const lignes: Cell[][] = [...r.collectee.map((x) => [t('ta_collectee'), `${x.taux} %`, x.base, x.tva]), ...r.deductible.map((x) => [t('ta_deductible'), `${x.taux} %`, x.base, x.tva])];
      return { titre: t('ta_r_tva'), colonnes: [t('type'), t('ta_taux'), t('ta_base'), t('tva')], lignes, resume: [[t('ta_collectee'), fmt(r.total_collectee)], [t('ta_deductible'), fmt(r.total_deductible)], [r.a_payer >= 0 ? t('ta_a_payer') : t('ta_credit_tva'), fmt(Math.abs(r.a_payer))]] };
    }
    const r = await appel<{ tranches: number[]; lignes: { nom_fr: string; nom_ar?: string; courant: number; t1: number; t2: number; t3: number; total: number }[] }>('rapport_anciennete', { sens });
    return { titre: sens === 'C' ? t('ta_sens_c') : t('ta_sens_f'), colonnes: [t('tiers'), t('ta_courant'), t('ta_j30'), t('ta_j60'), t('ta_j61'), t('total')], lignes: r.lignes.map((l) => [nomT(l), l.courant, l.t1, l.t2, l.t3, l.total]),
      graphe: r.lignes.slice(0, 10).map((l) => ({ libelle: nomT(l), valeur: l.total })), resume: [[t('ta_courant'), fmt(r.tranches[0])], [t('ta_j30'), fmt(r.tranches[1])], [t('ta_j60'), fmt(r.tranches[2])], [t('ta_j61'), fmt(r.tranches[3])]] };
  }, [type, parEff, sens, du, au, langue], null);

  const dateBloc = type === 'ventes' || type === 'achats' || type === 'tva';
  return (
    <>
      <div className="periodes masque-impression">
        {(['ventes', 'achats', 'stock', 'tva', 'age'] as const).map((k) => <button key={k} className={type === k ? 'actif' : ''} onClick={() => setType(k)}>{t(k === 'age' ? 'ta_r_age' : `ta_r_${k}`)}</button>)}
      </div>
      <div className="periodes masque-impression">
        {dateBloc && <><Champ label={t('ta_du')}><input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></Champ><Champ label={t('ta_au')}><input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></Champ></>}
        {(type === 'ventes' || type === 'achats') && <Champ label={t('ta_par')}><select value={parEff} onChange={(e) => setPar(e.target.value)}>{parOptions.map((p) => <option key={p} value={p}>{t(`ta_par_${p}`)}</option>)}</select></Champ>}
        {type === 'age' && <Champ label={t('type')}><select value={sens} onChange={(e) => setSens(e.target.value as 'C' | 'F')}><option value="C">{t('ta_sens_c')}</option><option value="F">{t('ta_sens_f')}</option></select></Champ>}
        <div className="fin" style={{ marginInlineStart: 'auto', display: 'flex', gap: 8 }}>
          <button disabled={!rap} onClick={() => rap && exporterCsv(rap.titre, rap.colonnes, rap.lignes)}>{t('ta_exporter')}</button>
          <button disabled={!rap} onClick={() => window.print()}>{t('ta_imprimer')}</button>
        </div>
      </div>
      <Erreur texte={err} />
      {rap && (
        <div className="panneau" style={{ marginBottom: 14 }}>
          <h3>{rap.titre}<small>{dateBloc ? `${du} → ${au}` : ''}</small></h3>
          {rap.resume && <div className="cartes" style={{ marginBottom: 10 }}>{rap.resume.map(([l, v]) => <div className="carte" key={l}><div className="lib">{l}</div><div className="val">{v}</div></div>)}</div>}
          {rap.serie && rap.serie.length > 1 && <Courbe serie={rap.serie} etiquette={(k) => (k.length === 7 ? `${k.slice(5)}/${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`)} />}
          {rap.graphe && rap.graphe.length > 0 && <div style={{ marginBottom: 12 }}><BarresH lignes={rap.graphe} format={(n) => fmt(n)} /></div>}
          <Table<{ id: number; c: Cell[] }> lignes={rap.lignes.map((c, i) => ({ id: i, c }))} cols={rap.colonnes.map((titre, j) => ({ titre, num: typeof rap.lignes[0]?.[j] === 'number', rendu: (l) => { const v = l.c[j]; const f = rap.formats?.[j]; return typeof v === 'number' ? (f === 'n' ? String(v) : f === 'q' ? qfmt(v) : fmt(v)) : (v ?? ''); } }))} />
        </div>
      )}
    </>
  );
}
