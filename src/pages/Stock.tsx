import { AlertesStock } from './AchatsAlertes';
import Inventaire from './Inventaire';
import Transfert from './Transfert';
import { useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Champ, Erreur, Modal, Onglets, Table, fmt, msg, qfmt, useCharge, useDroit, useModule, demander } from '../ui';

type S = { id: number; code: string; designation_fr: string; unite: string; prix_achat: number; cmp: number; qte: number; valeur: number; alerte: boolean; seuil_alerte: number };
type Mv = { id: number; date: string; qte: number; source: string; note: string; depot: string };
type R = { id: number; code: string; designation_fr: string; qte: number; commandee: number; a_commander: number; fournisseur_id: number | null; fournisseur: string | null; prix: number; critique: boolean };
type Serie = { id: number; serie: string; code: string; designation_fr: string; statut: string; client?: string; garantie_fin?: string; sous_garantie: boolean };

export default function Stock() {
  const t = useT();
  const lots = useModule('lots'); const series = useModule('series');
  const [onglet, setOnglet] = useState('etat');
  const onglets = [{ cle: 'etat', titre: t('stock') }, { cle: 'reappro', titre: t('reappro') }, { cle: 'alertes', titre: t('al_titre') }, { cle: 'inventaire', titre: t('inv_titre') }, { cle: 'transfert', titre: t('tr_titre') }, ...(series ? [{ cle: 'series', titre: t('numeros_serie') }] : [])];
  void lots;
  return (
    <>
      <div className="entete"><h1>{t('stock')}</h1></div>
      <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />
      {onglet === 'etat' && <Etat />}
      {onglet === 'reappro' && <Reappro />}
      {onglet === 'alertes' && <AlertesStock />}
      {onglet === 'inventaire' && <Inventaire />}
      {onglet === 'transfert' && <Transfert />}
      {onglet === 'series' && <Series />}
    </>
  );
}

function Etat() {
  const voitAchat = useDroit('voir_prix_achat');
  const t = useT();
  const [depot, setDepot] = useState<number | ''>('');
  const [rech, setRech] = useState('');
  const [depots, rechD] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('depots_liste'), [], []);
  const [liste, recharger, err] = useCharge<S[]>(() => appel('stock_etat', { depot_id: depot || undefined, recherche: rech }), [depot, rech], []);
  const [sel, setSel] = useState<S | null>(null);
  const [mvts, setMvts] = useState<Mv[]>([]);
  const [e, setE] = useState('');
  const [reel, setReel] = useState(0);
  const [vers, setVers] = useState<number | ''>('');
  const [qte, setQte] = useState(0);
  const [dispo, setDispo] = useState(0); // stock de l'article dans le dépôt source (celui du filtre, sinon le premier)
  const valeur = liste.reduce((s, x) => s + x.valeur, 0);
  const depotCourant = Number(depot || depots[0]?.id || 1);
  const ouvrir = async (s: S) => {
    setSel(s); setReel(s.qte); setE(''); setVers('');
    // La quantité à transférer est préremplie avec le stock disponible du dépôt source.
    const d = (await appel<S[]>('stock_etat', { depot_id: depotCourant, recherche: s.code })).find((x) => x.id === s.id)?.qte ?? 0;
    setDispo(d); setQte(d);
    setMvts(await appel('stock_mouvements', { article_id: s.id }));
  };
  const refresh = async () => { recharger(); if (sel) setMvts(await appel('stock_mouvements', { article_id: sel.id })); };
  const ajuster = async () => { try { await appel('stock_ajuster', { article_id: sel!.id, depot_id: depotCourant, qte_reelle: reel }); await refresh(); setE(''); } catch (x) { setE(msg(x)); } };
  const transferer = async () => { try { await appel('stock_transferer', { article_id: sel!.id, depot_source: depotCourant, depot_dest: vers, qte }); await refresh(); setE(''); setDispo(dispo - qte); setQte(Math.max(0, dispo - qte)); } catch (x) { setE(msg(x)); } };
  const pbTransfert = !(qte > 0) ? t('tr_invalide') : qte > dispo + 1e-9 ? t('tr_insuffisant').replace('{n}', qfmt(dispo)) : '';
  const nouveauDepot = async () => { const n = await demander(t('depot')); if (n) { await appel('depots_enregistrer', { nom_fr: n }); rechD(); } };
  const rap: Rapport | null = liste.length ? {
    titre: t('stock'),
    colonnes: [t('code'), t('designation'), t('qte_stock'), t('seuil'), ...(voitAchat ? [t('cmp'), t('valeur')] : [])],
    formats: [undefined, undefined, 'q', 'q', ...(voitAchat ? [undefined, undefined] : [])],
    lignes: liste.map((s) => [s.code, s.designation_fr, s.qte, s.seuil_alerte || null, ...(voitAchat ? [s.cmp > 0 ? s.cmp : s.prix_achat, s.valeur] : [])]),
    resume: [[t('valeur'), fmt(valeur)]],
  } : null;
  return (
    <>
      <div className="entete">
        <select style={{ width: 200 }} value={depot} onChange={(ev) => setDepot(ev.target.value ? Number(ev.target.value) : '')} aria-label={t('depot')}><option value="">{t('tout')}</option>{depots.map((d) => <option key={d.id} value={d.id}>{d.nom_fr}</option>)}</select>
        <button onClick={nouveauDepot}>+ {t('depot')}</button>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><strong>{t('valeur')} : {fmt(valeur)}</strong><BarreExport rapport={rap} /></div>
      </div>
      <Erreur texte={err} />
      <Table<S> lignes={liste} onClick={ouvrir} cols={[
        { titre: t('code'), rendu: (s) => s.code }, { titre: t('designation'), rendu: (s) => s.designation_fr },
        { titre: t('qte_stock'), num: true, rendu: (s) => <span className={s.alerte ? 'neg' : ''}>{qfmt(s.qte)} {s.unite}</span> },
        { titre: t('seuil'), num: true, rendu: (s) => (s.seuil_alerte ? qfmt(s.seuil_alerte) : '') },
        ...(voitAchat ? [{ titre: t('cmp'), num: true, rendu: (s: S) => fmt(s.cmp > 0 ? s.cmp : s.prix_achat) }, { titre: t('valeur'), num: true, rendu: (s: S) => fmt(s.valeur) }] : []),
      ]} />
      {sel && (
        <Modal large titre={`${sel.code} — ${sel.designation_fr}`} onClose={() => setSel(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={`${t('inventaire')} (${depots.find((d) => d.id === depotCourant)?.nom_fr ?? ''})`}>
              <div style={{ display: 'flex', gap: 6 }}><input type="number" step="any" value={reel} onChange={(ev) => setReel(Number(ev.target.value))} /><button onClick={ajuster}>{t('valider')}</button></div>
            </Champ>
            <Champ label={t('transfert')}>
              <div style={{ display: 'flex', gap: 6 }}>
                <select value={vers} onChange={(ev) => setVers(ev.target.value ? Number(ev.target.value) : '')}><option value="" />{depots.filter((d) => d.id !== depotCourant).map((d) => <option key={d.id} value={d.id}>{d.nom_fr}</option>)}</select>
                <input type="number" step="any" style={{ width: 90 }} value={qte} onChange={(ev) => setQte(Number(ev.target.value))} aria-label={t('qte')} />
                <button onClick={transferer} disabled={!vers || !!pbTransfert}>{t('valider')}</button>
              </div>
              {pbTransfert && <div className="neg" role="alert">{pbTransfert}</div>}
            </Champ>
          </div>
          <Table<Mv> lignes={mvts} cols={[
            { titre: t('date'), rendu: (m) => m.date }, { titre: t('depot'), rendu: (m) => m.depot }, { titre: t('libelle'), rendu: (m) => m.note ?? m.source },
            { titre: t('qte'), num: true, rendu: (m) => <span className={m.qte < 0 ? 'neg' : ''}>{qfmt(m.qte)}</span> },
          ]} />
        </Modal>
      )}
    </>
  );
}

/** Articles sous leur seuil, quantité proposée, fournisseur principal : les commandes sont créées par fournisseur. */
function Reappro() {
  const t = useT();
  const [liste, recharger, err] = useCharge<R[]>(() => appel('reappro_liste'), [], []);
  const [qtes, setQtes] = useState<Record<number, number>>({});
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const q = (r: R) => qtes[r.id] ?? r.a_commander;
  const commander = async () => {
    try {
      const docs = await appel<{ ref: string }[]>('reappro_generer', { lignes: liste.map((r) => ({ article_id: r.id, qte: q(r), fournisseur_id: r.fournisseur_id, prix: r.prix })) });
      setE(''); setOk(docs.map((d) => d.ref).join(', ')); recharger();
    } catch (x) { setE(msg(x)); setOk(''); }
  };
  return (
    <>
      <Erreur texte={err || e} />
      {ok && <div className="etiquette ok" style={{ marginBottom: 8 }}>✓ {ok}</div>}
      <Table<R> lignes={liste} cols={[
        { titre: t('code'), rendu: (r) => r.code }, { titre: t('designation'), rendu: (r) => <span className={r.critique ? 'neg' : ''}>{r.designation_fr}</span> },
        { titre: t('qte_stock'), num: true, rendu: (r) => qfmt(r.qte) }, { titre: t('commandee'), num: true, rendu: (r) => (r.commandee ? qfmt(r.commandee) : '') },
        { titre: t('fournisseur'), rendu: (r) => r.fournisseur ?? '—' },
        { titre: t('a_commander'), num: true, rendu: (r) => <input type="number" step="any" style={{ width: 90, textAlign: 'end' }} value={q(r)} onChange={(ev) => setQtes({ ...qtes, [r.id]: Number(ev.target.value) })} aria-label={t('a_commander')} /> },
      ]} />
      <div className="pied" style={{ marginTop: 10 }}><button className="primaire gros" disabled={!liste.length} onClick={commander}>{t('commander')}</button></div>
    </>
  );
}

function Series() {
  const t = useT();
  const [rech, setRech] = useState('');
  const [liste, , err] = useCharge<Serie[]>(() => appel('series_liste', { recherche: rech }), [rech], []);
  return (
    <>
      <div className="entete"><input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} /></div>
      <Erreur texte={err} />
      <Table<Serie> lignes={liste} cols={[
        { titre: t('numeros_serie'), rendu: (s) => s.serie }, { titre: t('designation'), rendu: (s) => `${s.code} — ${s.designation_fr}` },
        { titre: t('statut_serie'), rendu: (s) => <span className={`etiquette ${s.statut === 'stock' ? 'ok' : ''}`}>{s.statut === 'stock' ? t('en_stock') : s.statut}</span> },
        { titre: t('vendu_a'), rendu: (s) => s.client ?? '' }, { titre: t('garantie'), rendu: (s) => (s.garantie_fin ? <span className={s.sous_garantie ? '' : 'neg'}>{s.garantie_fin}{s.sous_garantie ? ` · ${t('sous_garantie')}` : ''}</span> : '') },
      ]} />
    </>
  );
}
