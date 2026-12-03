import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import BarreExport from '../BarreExport';
import { appel, estBureau } from '../api';
import { enLettres, nomDoc, useLangue, useT } from '../i18n';
import type { Rapport } from '../rapports';
import { BandeauAchats } from './AchatsAlertes';
import SuiviCommande from './SuiviCommande';
import { Champ, Erreur, Modal, Table, aujourdhui, fmt, msg, nomLigne, qfmt, useCharge, useModule, demander } from '../ui';
import type { Article } from './Articles';
import type { Tiers } from './Tiers';

type Dom = 'V' | 'A';
type L = { article_id: number; article_code?: string; designation?: string; article_designation_fr?: string; article_designation_ar?: string; qte: number; prix_ht: number; remise_pct: number; tva_taux: number; lot_numero?: string; lot_dlc?: string; origine_ligne_id?: number | null; qte_commandee?: number | null; ecart_motif?: string | null; lot_id?: number | null; series?: string | null };
type Doc = {
  id?: number; domaine: Dom; type: string; ref?: string; date: string; tiers_id: number | ''; depot_id: number; statut?: string; remise_pct: number; timbre_actif: number;
  observation?: string; num_bon_cmd?: string; lignes: L[]; total_ht?: number; total_remise?: number; total_tva?: number; timbre?: number; net_a_payer?: number; regle?: number; reste?: number;
  frais_approche?: number; import_douane?: number; tiers_nom?: string; tiers_adresse?: string; tiers_mf?: string; tiers_rc?: string; tiers_nis?: string; tiers_ai?: string; tiers_nom_ar?: string; origine_id?: number | null;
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
  if (d.timbre_actif && ttc > 0) {
    const brut = (+p.timbre_tranche1 || 1) + Math.max(0, Math.ceil(ttc / 100) - 1) * (+p.timbre_autres || 1);
    timbre = r(Math.min(Math.max(brut, +p.timbre_min || 5), +p.timbre_plafond || 2500));
  }
  return { remise, tht, ttva, timbre, net: r(ttc + timbre) };
}

const seriesTexte = (v?: string | null) => { if (!v) return ''; try { const a = JSON.parse(v); return Array.isArray(a) ? a.join('\n') : v; } catch { return v; } };

export default function Documents({ domaine, commande, onCommandeOuverte, onACommander, typeDemarrage, onTypeDemarrage }: { domaine: Dom; commande?: number | null; onCommandeOuverte?: () => void; onACommander?: () => void; typeDemarrage?: string | null; onTypeDemarrage?: () => void }) {
  const t = useT();
  const { langue } = useLangue();
  const [type, setType] = useState(TYPES[domaine][domaine === 'V' ? 3 : 2]);
  const [rech, setRech] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  useEffect(() => { setType(TYPES[domaine][domaine === 'V' ? 3 : 2]); }, [domaine]);
  const [liste, recharger, err] = useCharge<Ligne[]>(() => appel('documents_liste', { domaine, type, recherche: rech, du, au }), [domaine, type, rech, du, au], []);
  const [ouvert, setOuvert] = useState<Doc | null>(null);

  useEffect(() => { if (typeDemarrage && TYPES[domaine].includes(typeDemarrage)) { setType(typeDemarrage); onTypeDemarrage?.(); } }, [typeDemarrage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // depuis la fiche d'un fournisseur : commande neuve déjà rattachée à lui
    if (!commande || domaine !== 'A') return;
    setType('CA'); setOuvert({ domaine: 'A', type: 'CA', date: aujourdhui(), tiers_id: commande, depot_id: 1, remise_pct: 0, timbre_actif: 0, lignes: [] }); onCommandeOuverte?.();
  }, [commande]); // eslint-disable-line react-hooks/exhaustive-deps

  const nouveau = (): Doc => ({ domaine, type, date: aujourdhui(), tiers_id: '', depot_id: 1, remise_pct: 0, timbre_actif: 0, lignes: [] });
  const ouvrir = async (id: number) => setOuvert(await appel('documents_lire', { id }));
  const rapListe: Rapport | null = liste.length ? {
    titre: `${t('journal')} — ${nomDoc(domaine, type, langue)}`,
    colonnes: [t('ref'), t('date'), t('tiers'), t('total_ht'), t('net'), t('reste'), t('statut')],
    lignes: liste.map((d) => [d.ref, d.date, d.tiers_nom, d.total_ht ?? 0, d.net_a_payer ?? 0, d.statut === 'valide' && ['TK', 'FA', 'FF', 'BL', 'BR'].includes(d.type) ? d.reste ?? 0 : null, d.statut === 'valide' ? t('valide') : t('brouillon')]),
  } : null;

  return (
    <>
      <div className="entete">
        <h1>{domaine === 'V' ? t('ventes') : t('achats')}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(e) => setRech(e.target.value)} aria-label={t('rechercher')} />
        <label>{t('date_du')} <input type="date" value={du} onChange={(e) => setDu(e.target.value)} style={{ width: 150 }} /></label>
        <label>{t('date_au')} <input type="date" value={au} onChange={(e) => setAu(e.target.value)} style={{ width: 150 }} /></label>
        <div className="fin"><BarreExport rapport={rapListe} periode={du || au ? `${du || '…'} → ${au || '…'}` : undefined} /><button className="primaire" onClick={() => setOuvert(nouveau())}>+ {nomDoc(domaine, type, langue)}</button></div>
      </div>
      {domaine === 'A' && <BandeauAchats onACommander={onACommander} />}
      <div className="onglets" role="tablist">{TYPES[domaine].map((x) => <button key={x} role="tab" aria-selected={x === type} className={x === type ? 'actif' : ''} onClick={() => setType(x)}>{nomDoc(domaine, x, langue)}</button>)}</div>
      <Erreur texte={err} />
      <Table<Ligne> lignes={liste} onClick={(d) => ouvrir(d.id)} cols={[
        { titre: t('ref'), rendu: (d) => d.ref }, { titre: t('date'), rendu: (d) => d.date }, { titre: t('tiers'), rendu: (d) => d.tiers_nom },
        { titre: t('total_ht'), num: true, rendu: (d) => fmt(d.total_ht) }, { titre: t('net'), num: true, rendu: (d) => fmt(d.net_a_payer) },
        { titre: t('reste'), num: true, rendu: (d) => (d.statut === 'valide' && ['TK', 'FA', 'FF', 'BL', 'BR'].includes(d.type) ? fmt(d.reste) : '') },
        { titre: t('statut'), rendu: (d) => <span className={`etiquette ${d.statut === 'valide' ? 'ok' : ''}`}>{d.statut === 'valide' ? t('valide') : t('brouillon')}</span> },
      ]} />
      {ouvert && <Editeur key={ouvert.id ?? 'nouveau'} doc={ouvert} onClose={() => { setOuvert(null); recharger(); }} onOuvrir={setOuvert} />}
    </>
  );
}

function Editeur({ doc, onClose, onOuvrir }: { doc: Doc; onClose: () => void; onOuvrir: (d: Doc) => void }) {
  const t = useT();
  const { langue } = useLangue();
  const [d, setD] = useState<Doc>({ ...doc, lignes: doc.lignes.map((l) => ({ ...l, series: seriesTexte(l.series) })) });
  const lots = useModule('lots'); const seriesOn = useModule('series'); const imp = useModule('import');
  const [e, setE] = useState('');
  const [tiers] = useCharge<Tiers[]>(() => appel('tiers_liste', { type: doc.domaine === 'V' ? 'C' : 'F' }), [doc.domaine], []);
  const [articles] = useCharge<Article[]>(() => appel('articles_liste'), [], []);
  const [depots] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('depots_liste'), [], []);
  const [p] = useCharge<P>(() => appel('parametres_publics'), [], {});
  const [session] = useCharge<{ role: string } | null>(() => appel('session'), [], null);
  const verrou = d.statut === 'valide';
  const [propose, setPropose] = useState<number>(0);
  /** Commande fournisseur neuve : dès que le fournisseur est choisi, ses articles en alerte sont proposés (quantités de la dernière commande). */
  const choisirTiers = async (id: number) => {
    setD((x) => ({ ...x, tiers_id: id }));
    if (!(d.domaine === 'A' && d.type === 'CA' && !d.id && id && d.lignes.length === 0)) return;
    try {
      const r = await appel<{ lignes: { article_id: number; designation: string; qte: number; prix_ht: number; tva_taux: number }[] }>('reappro_proposition', { fournisseur_id: id });
      if (r.lignes.length) { setD((x) => ({ ...x, tiers_id: id, lignes: r.lignes.map((l) => ({ article_id: l.article_id, designation: l.designation, qte: l.qte, prix_ht: l.prix_ht, remise_pct: 0, tva_taux: l.tva_taux })) })); setPropose(r.lignes.length); } else setPropose(0);
    } catch (x) { setE(msg(x)); }
  };
  useEffect(() => { if (d.domaine === 'A' && d.type === 'CA' && !d.id && d.tiers_id && d.lignes.length === 0) void choisirTiers(Number(d.tiers_id)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ligneVide: L = { article_id: 0, qte: 1, prix_ht: 0, remise_pct: 0, tva_taux: 0 };
  const cible = tiers.find((x) => x.id === d.tiers_id);
  const tot = useMemo(() => totaux(d, !!cible?.exonere_tva, p), [d, cible, p]);
  const parLibelle = useMemo(() => new Map(articles.map((a) => [`${a.code} — ${a.designation_fr}`, a])), [articles]);
  const libelle = (id: number) => { const a = articles.find((x) => x.id === id); return a ? `${a.code} — ${a.designation_fr}` : ''; };

  const majLigne = (i: number, patch: Partial<L>) => setD((x) => ({ ...x, lignes: x.lignes.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  /** Prix, TVA et remise proposés par le noyau (niveau de prix du client, seuils de quantité, remise automatique). */
  const appliquerTarif = async (i: number, article_id: number, qte: number) => {
    try {
      const tf = await appel<{ prix_ht: number; tva_taux: number; remise_pct: number }>('tarif', { article_id, tiers_id: d.tiers_id || undefined, qte, domaine: d.domaine });
      majLigne(i, { prix_ht: tf.prix_ht, tva_taux: tf.tva_taux, remise_pct: tf.remise_pct });
    } catch (x) { setE(msg(x)); }
  };
  const choisirArticle = (i: number, texte: string) => {
    const a = parLibelle.get(texte);
    if (!a) return;
    majLigne(i, { article_id: a.id!, designation: a.designation_fr });
    appliquerTarif(i, a.id!, d.lignes[i]?.qte || 1);
  };
  const changerQte = (i: number, qte: number) => {
    majLigne(i, { qte });
    const a = articles.find((x) => x.id === d.lignes[i].article_id);
    if (a?.prix_variables) appliquerTarif(i, a.id!, qte);
  };
  const entree = ['BR', 'FF', 'AV'].includes(d.type);

  type Sup = { login: string; mdp: string };
  const [supDem, setSupDem] = useState<{ fn: (s: Sup) => Promise<unknown>; message: string } | null>(null);
  const [supSaisie, setSupSaisie] = useState({ login: '', mdp: '' });
  const [suivi, setSuivi] = useState(false);
  /** Exécute l'action ; si un contrôle exige un responsable (excédent, hors commande, écart de prix…), son identifiant et son mot de passe sont demandés. */
  const avecSup = async (fn: (s?: Sup) => Promise<unknown>) => {
    try { await fn(); setE(''); } catch (x) { const m = msg(x); if (/responsable/.test(m)) { setE(m); setSupDem({ fn: (s) => fn(s), message: m }); } else setE(m); }
  };
  const sauverBrut = async (sup?: Sup): Promise<Doc> => { const r = await appel<Doc>('documents_enregistrer', { ...d, superviseur: sup }); setD(r); return r; };
  const valider = () => avecSup(async (sup) => { const r = await sauverBrut(sup); setD(await appel('documents_valider', { id: r.id, superviseur: sup })); });
  const agir = async (m: string, args: object, apres?: (r: any) => void) => {
    try { const r = await appel(m, args); setE(''); apres?.(r); } catch (x) { setE(msg(x)); }
  };
  const imprimer = async () => { window.gc ? await window.gc.imprimer('a4') : window.print(); };

  return (
    <Modal large titre={`${nomDoc(d.domaine, d.type, langue)} ${d.ref ?? ''}`} onClose={onClose}>
      <Erreur texte={e} />
      {propose > 0 && !d.id && <div className="bandeau info" role="status">📦 {t('al_prerempli').replace('{n}', String(propose))}</div>}
      <div className="grille">
        <Champ label={t('tiers')}>
          <select value={d.tiers_id} disabled={verrou} onChange={(ev) => void choisirTiers(Number(ev.target.value))}>
            <option value="" />{tiers.filter((x) => !x.bloque || x.id === d.tiers_id).map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}
          </select>
        </Champ>
        <Champ label={t('date')}><input type="date" value={d.date} disabled={verrou} onChange={(ev) => setD({ ...d, date: ev.target.value })} /></Champ>
        <Champ label={t('depot')}><select value={d.depot_id} disabled={verrou} onChange={(ev) => setD({ ...d, depot_id: Number(ev.target.value) })}>{depots.map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}</select></Champ>
        <Champ label={t('remise')}><input type="number" step="any" value={d.remise_pct} disabled={verrou} onChange={(ev) => setD({ ...d, remise_pct: Number(ev.target.value) })} /></Champ>
        {['FA', 'FF', 'BL', 'AV'].includes(d.type) && <Champ label={t('timbre_actif')}><input type="checkbox" checked={!!d.timbre_actif} disabled={verrou} onChange={(ev) => setD({ ...d, timbre_actif: ev.target.checked ? 1 : 0 })} /></Champ>}
      </div>
      {d.domaine === 'A' && ['BR', 'FF'].includes(d.type) && (
        <div className="grille">
          <Champ label={t('frais_approche')}><input type="number" step="any" value={d.frais_approche ?? 0} disabled={verrou} onChange={(ev) => setD({ ...d, frais_approche: Number(ev.target.value) })} /></Champ>
          {imp && <Champ label={t('import_douane')}><input type="checkbox" checked={!!d.import_douane} disabled={verrou} onChange={(ev) => setD({ ...d, import_douane: ev.target.checked ? 1 : 0 })} /></Champ>}
        </div>
      )}
      <datalist id="liste-articles">{articles.filter((a) => a.actif).map((a) => <option key={a.id} value={`${a.code} — ${a.designation_fr}`} />)}</datalist>
      <div className="tableau-wrap">
        <table className="tableau lignes-doc">
          <thead><tr><th>{t('articles')}</th><th className="num">{t('qte')}</th><th className="num">{t('prix_ht')}</th><th className="num">{t('remise')}</th><th className="num">{t('tva')} %</th><th className="num">{t('montant_ht')}</th><th /></tr></thead>
          <tbody>
            {d.lignes.map((l, i) => { const a = articles.find((x) => x.id === l.article_id); return (
              <><tr key={i}>
                <td style={{ minWidth: 260 }}><input list="liste-articles" disabled={verrou} defaultValue={libelle(l.article_id)} key={`${i}-${l.article_id}`} placeholder={t('rechercher')} aria-label={t('articles')} onBlur={(ev) => choisirArticle(i, ev.target.value)} onChange={(ev) => parLibelle.has(ev.target.value) && choisirArticle(i, ev.target.value)} /></td>
                {(['qte', 'prix_ht', 'remise_pct', 'tva_taux'] as const).map((k) => <td key={k} className="num"><input type="number" step="any" style={{ width: 96, textAlign: 'end' }} value={l[k]} disabled={verrou} aria-label={k} onChange={(ev) => (k === 'qte' ? changerQte(i, Number(ev.target.value)) : majLigne(i, { [k]: Number(ev.target.value) }))} /></td>)}
                <td className="num">{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100))}</td>
                <td>{!verrou && <button className="icone" aria-label={t('supprimer')} onClick={() => setD({ ...d, lignes: d.lignes.filter((_, j) => j !== i) })}>✕</button>}</td>
              </tr>
              {d.type === 'BR' && l.origine_ligne_id != null && (
                <tr key={`${i}-r`}><td colSpan={7} style={{ background: 'var(--survol)' }}>
                  <div className="grille">
                    {l.qte_commandee != null && <span className="doux">{t('rc_attendu')} : <strong>{qfmt(l.qte_commandee)}</strong> · {t('rc_ecart')} : <strong style={{ color: l.qte < l.qte_commandee ? 'var(--alerte)' : undefined }}>{qfmt(l.qte - l.qte_commandee)}</strong></span>}
                    <Champ label={t('rc_motif')}><select value={l.ecart_motif ?? ''} disabled={verrou} onChange={(ev) => majLigne(i, { ecart_motif: ev.target.value || null })}>
                      <option value="">—</option><option value="non_recu">{t('rc_m_non_recu')}</option><option value="errone">{t('rc_m_errone')}</option><option value="abime">{t('rc_m_abime')}</option><option value="autre">{t('rc_m_autre')}</option>
                    </select></Champ>
                  </div>
                </td></tr>
              )}
              {(!!((lots && a?.multi_lots && entree) || (seriesOn && a?.suivi_serie))) && (
                <tr key={`${i}-s`}><td colSpan={7} style={{ background: 'var(--survol)' }}>
                  <div className="grille">
                    {!!(lots && a?.multi_lots && entree) && <>
                      <Champ label={t('lot')}><input value={l.lot_numero ?? ''} disabled={verrou} onChange={(ev) => majLigne(i, { lot_numero: ev.target.value })} /></Champ>
                      <Champ label={t('dlc')}><input type="date" value={l.lot_dlc ?? ''} disabled={verrou} onChange={(ev) => majLigne(i, { lot_dlc: ev.target.value })} /></Champ>
                    </>}
                    {!!(seriesOn && a?.suivi_serie) && <Champ label={t('series')} large><textarea rows={Math.min(5, Math.max(2, Math.round(l.qte)))} value={l.series ?? ''} disabled={verrou} onChange={(ev) => majLigne(i, { series: ev.target.value })} /></Champ>}
                  </div>
                </td></tr>
              )}</>
            ); })}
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
        {d.id && verrou && session?.role === 'admin' && <button onClick={async () => { const m = await demander(t('motif_correction')); if (m) void agir('documents_devalider', { id: d.id, motif: m }, setD); }}>{t('devalider')}</button>}
        {d.id && verrou && d.type === 'CA' && <>
          <button className="primaire" onClick={() => agir('reception_depuis_commande', { commande_id: d.id }, onOuvrir)}>{t('rc_creer')}</button>
          <button onClick={() => setSuivi(true)}>{t('rc_suivi')}</button>
          <button onClick={async () => { const m = await demander(t('rc_solder_q')); if (m) void agir('commande_solder', { id: d.id, motif: m }, () => setSuivi(true)); }}>{t('rc_solder')}</button>
        </>}
        {d.id && SUITES[d.type]?.filter((s) => !(d.type === 'CA' && s === 'BR')).map((s) => <button key={s} onClick={() => agir('documents_transformer', { id: d.id, type: s }, onOuvrir)}>{t('transformer').replace('…', '')} {nomDoc(d.domaine, s, langue)}</button>)}
        {d.id && <button onClick={imprimer}>{t('imprimer')}</button>}
        {d.id && estBureau() && <button onClick={() => window.gc!.pdf(d.ref ?? 'document')}>{t('pdf')}</button>}
        {!verrou && <button onClick={() => avecSup((sup) => sauverBrut(sup))}>{t('enregistrer')}</button>}
        {!verrou && <button className="primaire" onClick={valider}>{t('valider')}</button>}
      </div>
      {suivi && d.id && <SuiviCommande id={d.id} onClose={() => setSuivi(false)} />}
      {supDem && (
        <Modal titre={t('superviseur')} onClose={() => setSupDem(null)}>
          <p className="doux">{supDem.message}</p>
          <label className="champ"><span>{t('login')}</span><input autoFocus value={supSaisie.login} onChange={(ev) => setSupSaisie({ ...supSaisie, login: ev.target.value })} autoComplete="off" /></label>
          <label className="champ"><span>{t('mdp')}</span><input type="password" value={supSaisie.mdp} onChange={(ev) => setSupSaisie({ ...supSaisie, mdp: ev.target.value })} autoComplete="off" /></label>
          <div className="pied"><button onClick={() => setSupDem(null)}>{t('annuler')}</button>
            <button className="primaire" onClick={async () => { const f = supDem.fn; setSupDem(null); try { await f(supSaisie); setE(''); } catch (x) { setE(msg(x)); } setSupSaisie({ login: '', mdp: '' }); }}>{t('valider')}</button></div>
        </Modal>
      )}
      {d.id && createPortal(<Impression d={d} p={p} cible={cible} tot={tot} modele={Number(cible?.modele_facture) || Number(p.modele_facture) || 1} poids={new Map(articles.map((a) => [a.id!, Number(a.poids) || 0]))} />, document.body)}
    </Modal>
  );
}

function Impression({ d, p, cible, tot, modele, poids }: { d: Doc; p: P; cible?: Tiers; tot: ReturnType<typeof totaux>; modele: number; poids: Map<number, number> }) {
  const t = useT();
  const { langue } = useLangue();
  const ttc = (l: L) => l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 + l.tva_taux / 100);
  const poidsTotal = d.lignes.reduce((s, l) => s + (poids.get(l.article_id) || 0) * l.qte, 0);
  const ident = (x: string, v?: string) => (v ? `${x} : ${v}` : '');
  return (
    <div className={`impression modele${modele}`} dir={langue === 'ar' ? 'rtl' : 'ltr'}>
      <div className="tete">
        <div><h1>{p.societe_nom}</h1><div>{p.societe_adresse}</div><div>{p.societe_tel}</div>
          <div>{[ident(t('nif'), p.societe_mf), ident(t('rc'), p.societe_rc), ident(t('ai'), p.societe_ai), ident(t('nis'), p.societe_nis)].filter(Boolean).join(' — ')}</div></div>
        <div><h1>{nomDoc(d.domaine, d.type, langue)} {d.ref}</h1><div>{t('date')} : {d.date}</div>
          <div><strong>{langue === 'ar' && d.tiers_nom_ar ? d.tiers_nom_ar : (d.tiers_nom ?? cible?.nom_fr)}</strong></div><div>{d.tiers_adresse ?? cible?.adresse}</div>
          <div>{[ident(t('nif'), d.tiers_mf), ident(t('rc'), d.tiers_rc), ident(t('nis'), d.tiers_nis)].filter(Boolean).join(' — ')}</div></div>
      </div>
      {modele === 2 ? (
        <table>
          <thead><tr><th>{t('designation')}</th><th className="num">{t('qte')}</th><th className="num">{t('prix_ht')} {t('tva')}</th><th className="num">{t('montant')}</th></tr></thead>
          <tbody>{d.lignes.map((l, i) => <tr key={i}><td>{nomLigne(l, langue)}</td><td className="num">{l.qte}</td><td className="num">{fmt(l.prix_ht * (1 + l.tva_taux / 100))}</td><td className="num">{fmt(ttc(l))}</td></tr>)}</tbody>
        </table>
      ) : (
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('designation')}</th><th className="num">{t('qte')}</th><th className="num">{t('prix_ht')}</th><th className="num">{t('remise')}</th><th className="num">{t('tva')} %</th>{modele === 3 && <th className="num">{t('poids')}</th>}<th className="num">{t('montant_ht')}</th></tr></thead>
          <tbody>{d.lignes.map((l, i) => (
            <tr key={i}><td>{l.article_code}</td><td>{nomLigne(l, langue)}{l.lot_numero ? ` (${t('lot')} ${l.lot_numero})` : ''}</td><td className="num">{l.qte}</td><td className="num">{fmt(l.prix_ht)}</td><td className="num">{l.remise_pct || ''}</td><td className="num">{l.tva_taux}</td>{modele === 3 && <td className="num">{fmt((poids.get(l.article_id) || 0) * l.qte, 3)}</td>}<td className="num">{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100))}</td></tr>
          ))}</tbody>
        </table>
      )}
      <div className="totaux" style={{ marginInlineStart: 'auto' }}>
        {modele !== 2 && <div><span>{t('total_ht')}</span><span>{fmt(tot.tht)}</span></div>}
        {tot.remise > 0 && <div><span>{t('remise')}</span><span>-{fmt(tot.remise)}</span></div>}
        {modele !== 2 && <div><span>{t('total_tva')}</span><span>{fmt(tot.ttva)}</span></div>}
        {tot.timbre > 0 && <div><span>{t('timbre')}</span><span>{fmt(tot.timbre)}</span></div>}
        <div className="fort"><span>{t('net')}</span><span>{fmt(tot.net)} {p.devise}</span></div>
      </div>
      {modele === 3 && poidsTotal > 0 && <p>{t('poids_total')} : <strong>{fmt(poidsTotal, 3)} kg</strong></p>}
      {['FA', 'FF', 'AV', 'AF'].includes(d.type) && <p>{t('arreter')} : <strong>{enLettres(tot.net)}</strong></p>}
      {d.observation && <p>{d.observation}</p>}
      {modele === 3 && <div className="signatures"><div>{t('client')}</div><div>{p.societe_nom}</div></div>}
    </div>
  );
}
