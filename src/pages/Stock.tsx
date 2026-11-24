import { useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Champ, Erreur, Modal, Table, fmt, msg, qfmt, useCharge } from '../ui';

type S = { id: number; code: string; designation_fr: string; unite: string; prix_achat: number; qte: number; valeur: number; alerte: boolean; seuil_alerte: number };
type Mv = { id: number; date: string; qte: number; source: string; note: string; depot: string };

export default function Stock() {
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
  const valeur = liste.reduce((s, x) => s + x.valeur, 0);

  const ouvrir = async (s: S) => { setSel(s); setReel(s.qte); setE(''); setMvts(await appel('stock_mouvements', { article_id: s.id })); };
  const refresh = async () => { recharger(); if (sel) setMvts(await appel('stock_mouvements', { article_id: sel.id })); };
  const depotCourant = Number(depot || depots[0]?.id || 1);
  const ajuster = async () => { try { await appel('stock_ajuster', { article_id: sel!.id, depot_id: depotCourant, qte_reelle: reel }); await refresh(); setE(''); } catch (x) { setE(msg(x)); } };
  const transferer = async () => { try { await appel('stock_transferer', { article_id: sel!.id, depot_source: depotCourant, depot_dest: vers, qte }); await refresh(); setE(''); } catch (x) { setE(msg(x)); } };
  const nouveauDepot = async () => { const n = prompt(t('depot')); if (n) { await appel('depots_enregistrer', { nom_fr: n }); rechD(); } };

  return (
    <>
      <div className="entete">
        <h1>{t('stock')}</h1>
        <select style={{ width: 200 }} value={depot} onChange={(ev) => setDepot(ev.target.value ? Number(ev.target.value) : '')} aria-label={t('depot')}><option value="">{t('tout')}</option>{depots.map((d) => <option key={d.id} value={d.id}>{d.nom_fr}</option>)}</select>
        <button onClick={nouveauDepot}>+ {t('depot')}</button>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin"><strong>{t('valeur')} : {fmt(valeur)}</strong></div>
      </div>
      <Erreur texte={err} />
      <Table<S> lignes={liste} onClick={ouvrir} cols={[
        { titre: t('code'), rendu: (s) => s.code }, { titre: t('designation'), rendu: (s) => s.designation_fr },
        { titre: t('qte_stock'), num: true, rendu: (s) => <span className={s.alerte ? 'neg' : ''}>{qfmt(s.qte)} {s.unite}</span> },
        { titre: t('seuil'), num: true, rendu: (s) => (s.seuil_alerte ? qfmt(s.seuil_alerte) : '') },
        { titre: t('prix_achat'), num: true, rendu: (s) => fmt(s.prix_achat) }, { titre: t('valeur'), num: true, rendu: (s) => fmt(s.valeur) },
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
                <button onClick={transferer} disabled={!vers}>{t('valider')}</button>
              </div>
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
