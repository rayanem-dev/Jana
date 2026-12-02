import Analyses from './Analyses';
import Controle from './Controle';
import { ChargesPertesCoffre, EtatZ } from './JourneeCaisse';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { barres } from '../code128';
import { useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Erreur, Onglets, Table, fmt, msg, useCharge, useDroit, useModule, useUtilisateur } from '../ui';

type M = { cle: number; libelle: string; code: string; qte: number; ca_ht: number; cout: number; marge: number; taux_marge: number };
type Compta = { lignes: { date: string; journal: string; piece: string; compte: string; libelle: string; debit: number; credit: number }[]; total: { debit: number; credit: number }; equilibre: boolean; csv: string };
type Etiq = { id: number; code: string; code_barre: string; designation_fr: string; designation_ar?: string; prix_ttc: number };

export default function Rapports() {
  const t = useT();
  const droitMarges = useDroit('marges'); const modMarges = useModule('marges'); const compta = useModule('compta'); const etiq = useModule('etiquettes');
  const admin = useUtilisateur()?.role === 'admin';
  const onglets = [{ cle: 'analyses', titre: t('ta_analyses') }, ...(admin ? [{ cle: 'controle', titre: t('ct_onglet') }] : []), ...(droitMarges && modMarges ? [{ cle: 'marges', titre: t('marges') }] : []), ...(compta ? [{ cle: 'compta', titre: t('export_compta') }] : []), ...(etiq ? [{ cle: 'etiq', titre: t('etiquettes') }] : []), { cle: 'z', titre: t('jc_z_titre') }, { cle: 'jc', titre: t('jc_onglet') }];
  const [onglet, setOnglet] = useState(onglets[0]?.cle ?? 'marges');
  return (
    <>
      <div className="entete"><h1>{t('rapports')}</h1></div>
      <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />
      {onglet === 'analyses' && <Analyses />}
      {onglet === 'controle' && <Controle />}
      {onglet === 'marges' && <Marges />}
      {onglet === 'compta' && <ExportCompta />}
      {onglet === 'etiq' && <Etiquettes />}
      {onglet === 'z' && <EtatZ />}
      {onglet === 'jc' && <ChargesPertesCoffre />}
    </>
  );
}

function Periode({ du, au, setDu, setAu }: { du: string; au: string; setDu: (v: string) => void; setAu: (v: string) => void }) {
  const t = useT();
  return <>
    <label>{t('date_du')} <input type="date" value={du} onChange={(e) => setDu(e.target.value)} style={{ width: 150 }} /></label>
    <label>{t('date_au')} <input type="date" value={au} onChange={(e) => setAu(e.target.value)} style={{ width: 150 }} /></label>
  </>;
}

function Marges() {
  const t = useT();
  const [du, setDu] = useState(''); const [au, setAu] = useState(''); const [par, setPar] = useState<'article' | 'famille'>('article');
  const [l, , err] = useCharge<M[]>(() => appel('rapport_marges', { du: du || undefined, au: au || undefined, par }), [du, au, par], []);
  const tot = l.reduce((s, x) => ({ ca: s.ca + x.ca_ht, marge: s.marge + x.marge }), { ca: 0, marge: 0 });
  const rap: Rapport | null = l.length ? {
    titre: `${t('marges')} — ${par === 'article' ? t('par_article') : t('par_famille')}`,
    colonnes: [t('code'), t('designation'), t('qte'), t('ca_ht'), t('cout'), t('marge'), t('taux_marge')],
    formats: [undefined, undefined, 'q', undefined, undefined, undefined, 'pct'],
    lignes: l.map((x) => [x.code, x.libelle, x.qte, x.ca_ht, x.cout, x.marge, x.taux_marge]),
    resume: [[t('marge'), `${fmt(tot.marge)} (${tot.ca ? fmt((tot.marge / tot.ca) * 100) : '0,00'} %)`]],
  } : null;
  return (
    <>
      <div className="entete"><Periode du={du} au={au} setDu={setDu} setAu={setAu} />
        <select style={{ width: 160 }} value={par} onChange={(e) => setPar(e.target.value as 'article' | 'famille')}><option value="article">{t('par_article')}</option><option value="famille">{t('par_famille')}</option></select>
        <div className="fin" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><strong>{t('marge')} : {fmt(tot.marge)} ({tot.ca ? fmt((tot.marge / tot.ca) * 100) : '0,00'} %)</strong>
          <BarreExport rapport={rap} periode={`${du} → ${au}`} /></div></div>
      <Erreur texte={err} />
      <Table<M & { id: number }> lignes={l.map((x) => ({ ...x, id: x.cle }))} cols={[
        { titre: t('code'), rendu: (x) => x.code }, { titre: t('designation'), rendu: (x) => x.libelle }, { titre: t('qte'), num: true, rendu: (x) => x.qte },
        { titre: t('ca_ht'), num: true, rendu: (x) => fmt(x.ca_ht) }, { titre: t('cout'), num: true, rendu: (x) => fmt(x.cout) },
        { titre: t('marge'), num: true, rendu: (x) => <span className={x.marge < 0 ? 'neg' : ''}>{fmt(x.marge)}</span> }, { titre: t('taux_marge'), num: true, rendu: (x) => fmt(x.taux_marge) },
      ]} />
    </>
  );
}

function ExportCompta() {
  const t = useT();
  const [du, setDu] = useState(''); const [au, setAu] = useState('');
  const [r, , err] = useCharge<Compta | null>(() => appel('export_compta', { du: du || undefined, au: au || undefined }), [du, au], null);
  const telecharger = () => {
    if (!r) return;
    const blob = new Blob(['﻿', r.csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ecritures-${du || 'debut'}-${au || 'fin'}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  // Le CSV comptable (format réglementaire exact) reste téléchargeable tel quel ; Excel/PDF génériques s'ajoutent pour la lecture et l'impression.
  const rap: Rapport | null = r?.lignes.length ? {
    titre: t('export_compta'),
    colonnes: [t('date'), 'Jnl', t('ref'), t('compte'), t('libelle'), t('debit'), t('credit')],
    lignes: r.lignes.map((x) => [x.date, x.journal, x.piece, x.compte, x.libelle, x.debit || null, x.credit || null]),
    resume: [[t('debit'), fmt(r.total.debit)], [t('credit'), fmt(r.total.credit)]],
  } : null;
  return (
    <>
      <div className="entete"><Periode du={du} au={au} setDu={setDu} setAu={setAu} />
        {r && <span className={`etiquette ${r.equilibre ? 'ok' : 'alerte'}`}>{r.equilibre ? t('equilibre') : t('desequilibre')} · {fmt(r.total.debit)} / {fmt(r.total.credit)}</span>}
        <div className="fin" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="primaire" onClick={telecharger} disabled={!r?.lignes.length}>{t('telecharger')}</button>
          <BarreExport rapport={rap} periode={`${du || '…'} → ${au || '…'}`} />
        </div></div>
      <Erreur texte={err} />
      <Table<Compta['lignes'][0] & { id?: number }> lignes={r?.lignes ?? []} cols={[
        { titre: t('date'), rendu: (x) => x.date }, { titre: 'Jnl', rendu: (x) => x.journal }, { titre: t('ref'), rendu: (x) => x.piece }, { titre: t('compte'), rendu: (x) => x.compte },
        { titre: t('libelle'), rendu: (x) => x.libelle }, { titre: t('debit'), num: true, rendu: (x) => (x.debit ? fmt(x.debit) : '') }, { titre: t('credit'), num: true, rendu: (x) => (x.credit ? fmt(x.credit) : '') },
      ]} />
    </>
  );
}

/** Étiquettes de prix avec code-barres (Code 128) : choisir les articles et le nombre d'étiquettes, puis imprimer. */
function Etiquettes() {
  const t = useT();
  const [articles] = useCharge<{ id: number; code: string; designation_fr: string; code_barre?: string }[]>(() => appel('articles_liste'), [], []);
  const [nb, setNb] = useState<Record<number, number>>({});
  const [rech, setRech] = useState('');
  const [a_imprimer, setAImprimer] = useState<Etiq[] | null>(null);
  const [e, setE] = useState('');
  const choisis = Object.entries(nb).filter(([, v]) => v > 0);
  const imprimer = async () => {
    try {
      const ids = choisis.map(([id]) => Number(id));
      const donnees = await appel<Etiq[]>('etiquettes_donnees', { article_ids: ids });
      const liste = donnees.flatMap((d) => Array.from({ length: nb[d.id] }, () => d));
      setAImprimer(liste); setE('');
      setTimeout(() => (window.gc ? window.gc.imprimer('etiquettes') : window.print()), 200);
    } catch (x) { setE(msg(x)); }
  };
  const filtre = articles.filter((a) => !rech || `${a.code} ${a.designation_fr}`.toLowerCase().includes(rech.toLowerCase())).slice(0, 200);
  return (
    <>
      <div className="entete"><input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin"><button className="primaire" disabled={!choisis.length} onClick={imprimer}>{t('imprimer_etiquettes')} ({choisis.reduce((s, [, v]) => s + v, 0)})</button></div></div>
      <Erreur texte={e} />
      <Table<{ id: number; code: string; designation_fr: string }> lignes={filtre} cols={[
        { titre: t('code'), rendu: (a) => a.code }, { titre: t('designation'), rendu: (a) => a.designation_fr },
        { titre: t('nb_etiquettes'), num: true, rendu: (a) => <input type="number" min={0} style={{ width: 80, textAlign: 'end' }} value={nb[a.id] ?? 0} onChange={(ev) => setNb({ ...nb, [a.id]: Math.max(0, Math.floor(Number(ev.target.value))) })} aria-label={`${t('nb_etiquettes')} ${a.code}`} /> },
      ]} />
      {a_imprimer && createPortal(<div className="impression etiquettes">{a_imprimer.map((x, i) => <Etiquette key={i} e={x} />)}</div>, document.body)}
    </>
  );
}

function Etiquette({ e }: { e: Etiq }) {
  let b: ReturnType<typeof barres> | null = null;
  try { b = barres(e.code_barre); } catch { b = null; }
  return (
    <div className="etiquette-prix">
      <div className="nom">{e.designation_fr}</div>
      <div className="prix">{fmt(e.prix_ttc)} DA</div>
      {b && <svg viewBox={`0 0 ${b.largeur} 30`} preserveAspectRatio="none" aria-label={e.code_barre}>{b.barres.map(([x, w], i) => <rect key={i} x={x} y={0} width={w} height={30} fill="#000" />)}</svg>}
      <div className="code">{e.code_barre}</div>
    </div>
  );
}
