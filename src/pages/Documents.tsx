import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { appel, estBureau } from '../api';
import { enLettres, nomDoc, useLangue, useT } from '../i18n';
import { Champ, Erreur, Modal, Table, aujourdhui, fmt, msg, useCharge } from '../ui';
import type { Article } from './Articles';
import type { Tiers } from './Tiers';

type Dom = 'V' | 'A';
type L = { article_id: number; article_code?: string; designation?: string; qte: number; prix_ht: number; remise_pct: number; tva_taux: number };
type Doc = {
  id?: number; domaine: Dom; type: string; ref?: string; date: string; tiers_id: number | ''; depot_id: number; statut?: string; remise_pct: number; timbre_actif: number;
  observation?: string; num_bon_cmd?: string; lignes: L[]; total_ht?: number; total_remise?: number; total_tva?: number; timbre?: number; net_a_payer?: number; regle?: number; reste?: number;
  tiers_nom?: string; tiers_adresse?: string; tiers_mf?: string; tiers_rc?: string; tiers_nis?: string; tiers_ai?: string; tiers_nom_ar?: string; origine_id?: number | null;
};
type Ligne = Doc & { id: number; tiers_nom: string };
type P = Record<string, string>;

const TYPES: Record<Dom, string[]> = { V: ['DV', 'CV', 'BL', 'FA', 'AV', 'TK'], A: ['DA', 'CA', 'BR', 'FF', 'AF'] };
const SUITES: Record<string, string[]> = { DV: ['CV', 'BL', 'FA'], CV: ['BL', 'FA'], BL: ['FA', 'AV'], FA: ['AV'], TK: ['AV'], DA: ['CA'], CA: ['BR', 'FF'], BR: ['FF', 'AF'], FF: ['AF'] };

/** Même calcul que le noyau (core/api.js) pour l'aperçu en direct. */
export function totaux(d: Pick<Doc, 'lignes' | 'remise_pct' | 'timbre_actif'>, exonere: boolean, p: P) {
  let ht = 0; let tva = 0;
  for (const l of d.lignes) { const h = (+l.qte || 0) * (+l.prix_ht || 0) * (1 - (+l.remise_pct || 0) / 100); ht += h; if (!exonere) tva += (h * (+l.tva_taux || 0)) / 100; }
  const k = 1 - (+d.remise_pct || 0) / 100;
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const remise = r(ht * (1 - k)); const tht = r(ht - remise); const ttva = r(tva * k); const ttc = tht + ttva;
  let timbre = 0;
  if (d.timbre_actif && ttc > 0) timbre = r(Math.min(Math.max((ttc * (+p.timbre_taux || 1)) / 100, +p.timbre_min || 5), +p.timbre_max || 2500));
  return { remise, tht, ttva, timbre, net: r(ttc + timbre) };
}

export default function Documents({ domaine }: { domaine: Dom }) {
  const t = useT();
  const { langue } = useLangue();
  const [type, setType] = useState(TYPES[domaine][domaine === 'V' ? 3 : 2]);
  const [rech, setRech] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  useEffect(() => { setType(TYPES[domaine][domaine === 'V' ? 3 : 2]); }, [domaine]);
  const [liste, recharger, err] = useCharge<Ligne[]>(() => appel('documents_liste', { domaine, type, recherche: rech, du, au }), [domaine, type, rech, du, au], []);
  const [ouvert, setOuvert] = useState<Doc | null>(null);

  const nouveau = (): Doc => ({ domaine, type, date: aujourdhui(), tiers_id: '', depot_id: 1, remise_pct: 0, timbre_actif: 0, lignes: [] });
  const ouvrir = async (id: number) => setOuvert(await appel('documents_lire', { id }));

  return (
    <>
      <div className="entete">
        <h1>{domaine === 'V' ? t('ventes') : t('achats')}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(e) => setRech(e.target.value)} aria-label={t('rechercher')} />
        <label>{t('date_du')} <input type="date" value={du} onChange={(e) => setDu(e.target.value)} style={{ width: 150 }} /></label>
        <label>{t('date_au')} <input type="date" value={au} onChange={(e) => setAu(e.target.value)} style={{ width: 150 }} /></label>
        <div className="fin"><button className="primaire" onClick={() => setOuvert(nouveau())}>+ {nomDoc(domaine, type, langue)}</button></div>
      </div>
      <div className="onglets" role="tablist">{TYPES[domaine].map((x) => <button key={x} role="tab" aria-selected={x === type} className={x === type ? 'actif' : ''} onClick={() => setType(x)}>{nomDoc(domaine, x, langue)}</button>)}</div>
      <Erreur texte={err} />
      <Table<Ligne> lignes={liste} onClick={(d) => ouvrir(d.id)} cols={[
        { titre: t('ref'), rendu: (d) => d.ref }, { titre: t('date'), rendu: (d) => d.date }, { titre: t('tiers'), rendu: (d) => d.tiers_nom },
        { titre: t('total_ht'), num: true, rendu: (d) => fmt(d.total_ht) }, { titre: t('net'), num: true, rendu: (d) => fmt(d.net_a_payer) },
        { titre: t('reste'), num: true, rendu: (d) => (d.statut === 'valide' && ['TK', 'FA', 'FF', 'BL', 'BR'].includes(d.type) ? fmt(d.reste) : '') },
        { titre: t('statut'), rendu: (d) => <span className={`etiquette ${d.statut === 'valide' ? 'ok' : ''}`}>{d.statut === 'valide' ? t('valide') : t('brouillon')}</span> },
      ]} />
      {ouvert && <Editeur doc={ouvert} onClose={() => { setOuvert(null); recharger(); }} onOuvrir={setOuvert} />}
    </>
  );
}

function Editeur({ doc, onClose, onOuvrir }: { doc: Doc; onClose: () => void; onOuvrir: (d: Doc) => void }) {
  const t = useT();
  const { langue } = useLangue();
  const [d, setD] = useState<Doc>(doc);
  const [e, setE] = useState('');
  const [tiers] = useCharge<Tiers[]>(() => appel('tiers_liste', { type: doc.domaine === 'V' ? 'C' : 'F' }), [doc.domaine], []);
  const [articles] = useCharge<Article[]>(() => appel('articles_liste'), [], []);
  const [depots] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('depots_liste'), [], []);
  const [p] = useCharge<P>(() => appel('parametres_publics'), [], {});
  const [session] = useCharge<{ role: string } | null>(() => appel('session'), [], null);
  const verrou = d.statut === 'valide';
  const ligneVide: L = { article_id: 0, qte: 1, prix_ht: 0, remise_pct: 0, tva_taux: 0 };
  const cible = tiers.find((x) => x.id === d.tiers_id);
  const tot = useMemo(() => totaux(d, !!cible?.exonere_tva, p), [d, cible, p]);
  const parLibelle = useMemo(() => new Map(articles.map((a) => [`${a.code} — ${a.designation_fr}`, a])), [articles]);
  const libelle = (id: number) => { const a = articles.find((x) => x.id === id); return a ? `${a.code} — ${a.designation_fr}` : ''; };

  const majLigne = (i: number, patch: Partial<L>) => setD((x) => ({ ...x, lignes: x.lignes.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const choisirArticle = (i: number, texte: string) => {
    const a = parLibelle.get(texte);
    if (!a) return;
    const prix = d.domaine === 'A' ? a.prix_achat : cible?.categorie_prix === 'G' && a.prix_vente_gros > 0 ? a.prix_vente_gros : a.prix_vente;
    const remise = d.domaine === 'V' ? cible?.remise ?? 0 : 0;
    majLigne(i, { article_id: a.id!, prix_ht: prix, tva_taux: a.tva_taux ?? 0, remise_pct: remise, designation: a.designation_fr });
  };

  const sauver = async (): Promise<Doc | null> => {
    try { const r = await appel<Doc>('documents_enregistrer', d); setD(r); setE(''); return r; } catch (x) { setE(msg(x)); return null; }
  };
  const valider = async () => {
    const r = await sauver(); if (!r) return;
    try { setD(await appel('documents_valider', { id: r.id })); setE(''); } catch (x) { setE(msg(x)); }
  };
  const agir = async (m: string, args: object, apres?: (r: any) => void) => {
    try { const r = await appel(m, args); setE(''); apres?.(r); } catch (x) { setE(msg(x)); }
  };
  const imprimer = async () => { window.gc ? await window.gc.imprimer() : window.print(); };

  return (
    <Modal large titre={`${nomDoc(d.domaine, d.type, langue)} ${d.ref ?? ''}`} onClose={onClose}>
      <Erreur texte={e} />
      <div className="grille">
        <Champ label={t('tiers')}>
          <select value={d.tiers_id} disabled={verrou} onChange={(ev) => setD({ ...d, tiers_id: Number(ev.target.value) })}>
            <option value="" />{tiers.filter((x) => !x.bloque || x.id === d.tiers_id).map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}
          </select>
        </Champ>
        <Champ label={t('date')}><input type="date" value={d.date} disabled={verrou} onChange={(ev) => setD({ ...d, date: ev.target.value })} /></Champ>
        <Champ label={t('depot')}><select value={d.depot_id} disabled={verrou} onChange={(ev) => setD({ ...d, depot_id: Number(ev.target.value) })}>{depots.map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}</select></Champ>
        <Champ label={t('remise')}><input type="number" step="any" value={d.remise_pct} disabled={verrou} onChange={(ev) => setD({ ...d, remise_pct: Number(ev.target.value) })} /></Champ>
        {['FA', 'FF', 'BL', 'AV'].includes(d.type) && <Champ label={t('timbre_actif')}><input type="checkbox" checked={!!d.timbre_actif} disabled={verrou} onChange={(ev) => setD({ ...d, timbre_actif: ev.target.checked ? 1 : 0 })} /></Champ>}
      </div>
      <datalist id="liste-articles">{articles.filter((a) => a.actif).map((a) => <option key={a.id} value={`${a.code} — ${a.designation_fr}`} />)}</datalist>
      <div className="tableau-wrap">
        <table className="tableau lignes-doc">
          <thead><tr><th>{t('articles')}</th><th className="num">{t('qte')}</th><th className="num">{t('prix_ht')}</th><th className="num">{t('remise')}</th><th className="num">{t('tva')} %</th><th className="num">{t('montant_ht')}</th><th /></tr></thead>
          <tbody>
            {d.lignes.map((l, i) => (
              <tr key={i}>
                <td style={{ minWidth: 260 }}><input list="liste-articles" disabled={verrou} defaultValue={libelle(l.article_id)} key={`${i}-${l.article_id}`} placeholder={t('rechercher')} aria-label={t('articles')} onBlur={(ev) => choisirArticle(i, ev.target.value)} onChange={(ev) => parLibelle.has(ev.target.value) && choisirArticle(i, ev.target.value)} /></td>
                {(['qte', 'prix_ht', 'remise_pct', 'tva_taux'] as const).map((k) => <td key={k} className="num"><input type="number" step="any" style={{ width: 96, textAlign: 'end' }} value={l[k]} disabled={verrou} aria-label={k} onChange={(ev) => majLigne(i, { [k]: Number(ev.target.value) })} /></td>)}
                <td className="num">{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100))}</td>
                <td>{!verrou && <button className="icone" aria-label={t('supprimer')} onClick={() => setD({ ...d, lignes: d.lignes.filter((_, j) => j !== i) })}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!verrou && <div><button onClick={() => setD({ ...d, lignes: [...d.lignes, { ...ligneVide }] })}>+ {t('ajouter_ligne')}</button></div>}
      <div className="totaux">
        <div><span>{t('total_ht')}</span><span>{fmt(tot.tht)}</span></div>
        {tot.remise > 0 && <div><span>{t('remise')}</span><span>-{fmt(tot.remise)}</span></div>}
        <div><span>{t('total_tva')}</span><span>{fmt(tot.ttva)}</span></div>
        {tot.timbre > 0 && <div><span>{t('timbre')}</span><span>{fmt(tot.timbre)}</span></div>}
        <div className="fort"><span>{t('net')}</span><span>{fmt(tot.net)}</span></div>
        {verrou && d.id && ['TK', 'FA', 'FF', 'BL', 'BR'].includes(d.type) && <><div><span>{t('regle')}</span><span>{fmt(d.regle)}</span></div><div><span>{t('reste')}</span><span>{fmt(d.reste)}</span></div></>}
      </div>
      <Champ label={t('observation')} large><textarea rows={2} value={d.observation ?? ''} disabled={verrou} onChange={(ev) => setD({ ...d, observation: ev.target.value })} /></Champ>
      <div className="pied">
        {d.id && !verrou && <button className="danger" onClick={() => confirm(t('confirmer_sup')) && agir('documents_supprimer', { id: d.id }, onClose)}>{t('supprimer')}</button>}
        {d.id && verrou && session?.role === 'admin' && <button onClick={() => agir('documents_devalider', { id: d.id }, setD)}>{t('devalider')}</button>}
        {d.id && SUITES[d.type]?.map((s) => <button key={s} onClick={() => agir('documents_transformer', { id: d.id, type: s }, onOuvrir)}>{t('transformer').replace('…', '')} {nomDoc(d.domaine, s, langue)}</button>)}
        {d.id && <button onClick={imprimer}>{t('imprimer')}</button>}
        {d.id && estBureau() && <button onClick={() => window.gc!.pdf(d.ref ?? 'document')}>{t('pdf')}</button>}
        {!verrou && <button onClick={sauver}>{t('enregistrer')}</button>}
        {!verrou && <button className="primaire" onClick={valider}>{t('valider')}</button>}
      </div>
      {d.id && createPortal(<Impression d={d} p={p} cible={cible} tot={tot} />, document.body)}
    </Modal>
  );
}

function Impression({ d, p, cible, tot }: { d: Doc; p: P; cible?: Tiers; tot: ReturnType<typeof totaux> }) {
  const t = useT();
  const { langue } = useLangue();
  return (
    <div className="impression" dir={langue === 'ar' ? 'rtl' : 'ltr'}>
      <div className="tete">
        <div><h1>{p.societe_nom}</h1><div>{p.societe_adresse}</div><div>{p.societe_tel}</div>
          <div>{[p.societe_mf && `${t('nif')} : ${p.societe_mf}`, p.societe_rc && `${t('rc')} : ${p.societe_rc}`, p.societe_ai && `${t('ai')} : ${p.societe_ai}`, p.societe_nis && `${t('nis')} : ${p.societe_nis}`].filter(Boolean).join(' — ')}</div></div>
        <div><h1>{nomDoc(d.domaine, d.type, langue)} {d.ref}</h1><div>{t('date')} : {d.date}</div>
          <div><strong>{d.tiers_nom ?? cible?.nom_fr}</strong></div><div>{d.tiers_adresse ?? cible?.adresse}</div>
          <div>{[d.tiers_mf && `${t('nif')} : ${d.tiers_mf}`, d.tiers_rc && `${t('rc')} : ${d.tiers_rc}`, d.tiers_nis && `${t('nis')} : ${d.tiers_nis}`].filter(Boolean).join(' — ')}</div></div>
      </div>
      <table>
        <thead><tr><th>{t('code')}</th><th>{t('designation')}</th><th className="num">{t('qte')}</th><th className="num">{t('prix_ht')}</th><th className="num">{t('remise')}</th><th className="num">{t('tva')} %</th><th className="num">{t('montant_ht')}</th></tr></thead>
        <tbody>{d.lignes.map((l, i) => (
          <tr key={i}><td>{l.article_code}</td><td>{l.designation}</td><td className="num">{l.qte}</td><td className="num">{fmt(l.prix_ht)}</td><td className="num">{l.remise_pct || ''}</td><td className="num">{l.tva_taux}</td><td className="num">{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100))}</td></tr>
        ))}</tbody>
      </table>
      <div className="totaux" style={{ marginInlineStart: 'auto' }}>
        <div><span>{t('total_ht')}</span><span>{fmt(tot.tht)}</span></div>
        {tot.remise > 0 && <div><span>{t('remise')}</span><span>-{fmt(tot.remise)}</span></div>}
        <div><span>{t('total_tva')}</span><span>{fmt(tot.ttva)}</span></div>
        {tot.timbre > 0 && <div><span>{t('timbre')}</span><span>{fmt(tot.timbre)}</span></div>}
        <div className="fort"><span>{t('net')}</span><span>{fmt(tot.net)} {p.devise}</span></div>
      </div>
      {['FA', 'FF', 'AV', 'AF'].includes(d.type) && <p>{t('arreter')} : <strong>{enLettres(tot.net)}</strong></p>}
      {d.observation && <p>{d.observation}</p>}
    </div>
  );
}
