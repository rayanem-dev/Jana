import { useEffect, useState } from 'react';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Champ, Erreur, Modal, Onglets, Table, aujourdhui, fmt, msg, nomL, useCharge } from '../ui';
import Cheques from './Cheques';
import type { Tiers } from './Tiers';

type Compte = { id: number; nom_fr: string; nom_ar?: string; type: string; solde: number; solde_initial: number };
type Reg = { cheque_echeance?: string | null; cheque_banque?: string | null; id?: number; date: string; tiers_id: number | null; compte_id: number; sens: 'E' | 'S'; mode: string; montant: number; num_piece?: string; libelle?: string; tiers_nom?: string; compte_nom?: string; affecte?: number; documents?: { document_id: number; montant: number }[] };
type Impaye = { id: number; ref: string; date: string; type: string; net_a_payer: number; reste: number };

export default function Tresorerie() {
  const t = useT();
  const { langue } = useLangue();
  const [comptes, rechC] = useCharge<Compte[]>(() => appel('comptes_liste'), [], []);
  const [compteId, setCompteId] = useState<number | ''>('');
  const [liste, recharger, err] = useCharge<Reg[]>(() => appel('reglements_liste', compteId ? { compte_id: compteId } : {}), [compteId], []);
  const [edit, setEdit] = useState<Reg | null>(null);
  const [compteEdit, setCompteEdit] = useState<Partial<Compte> | null>(null);
  const [onglet, setOnglet] = useState('reglements');
  const modes: Record<string, string> = { E: t('especes'), C: t('cheque'), V: t('virement'), B: t('carte') };
  const maj = () => { recharger(); rechC(); };
  const total = comptes.reduce((s, c) => s + c.solde, 0);

  return (
    <>
      <div className="entete">
        <h1>{t('tresorerie')}</h1>
        <div className="fin">
          <button onClick={() => setCompteEdit({ type: 'C', solde_initial: 0 })}>+ {t('compte')}</button>
          <button className="primaire" onClick={() => setEdit({ date: aujourdhui(), tiers_id: null, compte_id: comptes[0]?.id ?? 1, sens: 'E', mode: 'E', montant: 0 })}>+ {t('reglement')}</button>
        </div>
      </div>
      <div className="cartes">
        {comptes.map((c) => <div className="carte" key={c.id} onClick={() => setCompteId(compteId === c.id ? '' : c.id)} style={{ cursor: 'pointer', outline: compteId === c.id ? '2px solid var(--accent)' : undefined }}>
          <div className="lib">{c.type === 'B' ? t('banque') : t('caisse')} — {nomL(c, langue)}</div><div className="val">{fmt(c.solde)}</div></div>)}
        <div className="carte"><div className="lib">{t('total_ht').replace(' HT', '')}</div><div className="val">{fmt(total)}</div></div>
      </div>
      <Onglets liste={[{ cle: 'reglements', titre: t('reglements') }, { cle: 'cheques', titre: t('ch_onglet') }]} actif={onglet} onChange={setOnglet} />
      {onglet === 'cheques' && <Cheques onChange={maj} />}
      {onglet === 'reglements' && <>
      <Erreur texte={err} />
      <Table<Reg & { id: number }> lignes={liste as (Reg & { id: number })[]} onClick={(r) => setEdit(r)} cols={[
        { titre: t('date'), rendu: (r) => r.date }, { titre: t('tiers'), rendu: (r) => r.tiers_nom ?? '' }, { titre: t('compte'), rendu: (r) => r.compte_nom ?? '' },
        { titre: t('mode'), rendu: (r) => modes[r.mode] }, { titre: t('piece'), rendu: (r) => r.num_piece ?? '' }, { titre: t('libelle'), rendu: (r) => r.libelle ?? '' },
        { titre: t('encaissement'), num: true, rendu: (r) => (r.sens === 'E' ? fmt(r.montant) : '') }, { titre: t('decaissement'), num: true, rendu: (r) => (r.sens === 'S' ? fmt(r.montant) : '') },
      ]} />
      </>}
      {edit && <FormReglement reg={edit} comptes={comptes} onClose={() => { setEdit(null); maj(); }} />}
      {compteEdit && <FormCompte c={compteEdit} onClose={() => { setCompteEdit(null); maj(); }} />}
    </>
  );
}

function FormCompte({ c, onClose }: { c: Partial<Compte>; onClose: () => void }) {
  const t = useT();
  const [v, setV] = useState(c); const [e, setE] = useState('');
  return (
    <Modal titre={t('compte')} onClose={onClose}>
      <Erreur texte={e} />
      <div className="grille">
        <Champ label={t('nom')}><input value={v.nom_fr ?? ''} onChange={(ev) => setV({ ...v, nom_fr: ev.target.value })} autoFocus /></Champ>
        <Champ label={t('type')}><select value={v.type} onChange={(ev) => setV({ ...v, type: ev.target.value })}><option value="C">{t('caisse')}</option><option value="B">{t('banque')}</option></select></Champ>
        <Champ label={t('solde_initial')}><input type="number" step="any" value={v.solde_initial ?? 0} onChange={(ev) => setV({ ...v, solde_initial: Number(ev.target.value) })} /></Champ>
      </div>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button>
        <button className="primaire" onClick={async () => { try { await appel('comptes_enregistrer', v); onClose(); } catch (x) { setE(msg(x)); } }}>{t('enregistrer')}</button></div>
    </Modal>
  );
}

function FormReglement({ reg, comptes, onClose }: { reg: Reg; comptes: Compte[]; onClose: () => void }) {
  const t = useT();
  const [r, setR] = useState<Reg>(reg); const [e, setE] = useState('');
  const [tiers] = useCharge<Tiers[]>(() => appel('tiers_liste'), [], []);
  const [impayes, setImpayes] = useState<Impaye[]>([]);
  const [aff, setAff] = useState<Record<number, number>>({});
  useEffect(() => { if (r.tiers_id) appel<Impaye[]>('tiers_impayes', { id: r.tiers_id }).then(setImpayes).catch(() => setImpayes([])); else setImpayes([]); setAff({}); }, [r.tiers_id]);
  const totalAff = Object.values(aff).reduce((a, b) => a + (+b || 0), 0);
  const auto = () => { let reste = r.montant; const n: Record<number, number> = {}; for (const d of impayes) { const m = Math.min(reste, d.reste); if (m > 0) { n[d.id] = m; reste -= m; } } setAff(n); };
  const sauver = async () => {
    try {
      await appel('reglements_enregistrer', { ...r, documents: Object.entries(aff).filter(([, m]) => +m > 0).map(([id, m]) => ({ document_id: Number(id), montant: +m })) });
      onClose();
    } catch (x) { setE(msg(x)); }
  };
  const supprimer = async () => { if (r.id && confirm(t('confirmer_sup'))) { await appel('reglements_supprimer', { id: r.id }); onClose(); } };
  return (
    <Modal large titre={t('reglement')} onClose={onClose}>
      <Erreur texte={e} />
      <div className="grille">
        <Champ label={t('type')}><select value={r.sens} onChange={(ev) => setR({ ...r, sens: ev.target.value as 'E' | 'S' })}><option value="E">{t('encaissement')}</option><option value="S">{t('decaissement')}</option></select></Champ>
        <Champ label={t('date')}><input type="date" value={r.date} onChange={(ev) => setR({ ...r, date: ev.target.value })} /></Champ>
        <Champ label={t('tiers')}><select value={r.tiers_id ?? ''} onChange={(ev) => setR({ ...r, tiers_id: ev.target.value ? Number(ev.target.value) : null })}><option value="" />{tiers.map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}</select></Champ>
        <Champ label={t('compte')}><select value={r.compte_id} onChange={(ev) => setR({ ...r, compte_id: Number(ev.target.value) })}>{comptes.map((c) => <option key={c.id} value={c.id}>{c.nom_fr}</option>)}</select></Champ>
        <Champ label={t('mode')}><select value={r.mode} onChange={(ev) => setR({ ...r, mode: ev.target.value })}><option value="E">{t('especes')}</option><option value="C">{t('cheque')}</option><option value="V">{t('virement')}</option><option value="B">{t('carte')}</option></select></Champ>
        <Champ label={t('montant')}><input type="number" step="any" value={r.montant} onChange={(ev) => setR({ ...r, montant: Number(ev.target.value) })} /></Champ>
        <Champ label={t('piece')}><input value={r.num_piece ?? ''} onChange={(ev) => setR({ ...r, num_piece: ev.target.value })} /></Champ>
        {r.mode === 'C' && !r.id && <><Champ label={t('ch_echeance')}><input type="date" value={r.cheque_echeance ?? ''} onChange={(ev) => setR({ ...r, cheque_echeance: ev.target.value })} /></Champ><Champ label={t('ch_banque')}><input value={r.cheque_banque ?? ''} onChange={(ev) => setR({ ...r, cheque_banque: ev.target.value })} /></Champ></>}
        <Champ label={t('libelle')}><input value={r.libelle ?? ''} onChange={(ev) => setR({ ...r, libelle: ev.target.value })} /></Champ>
      </div>
      {!r.id && impayes.length > 0 && (
        <>
          <div className="entete" style={{ margin: 0 }}><strong>{t('affecter')}</strong><button onClick={auto}>Auto</button><span>{fmt(totalAff)} / {fmt(r.montant)}</span></div>
          <Table<Impaye> lignes={impayes} cols={[
            { titre: t('ref'), rendu: (d) => d.ref }, { titre: t('date'), rendu: (d) => d.date }, { titre: t('net'), num: true, rendu: (d) => fmt(d.net_a_payer) }, { titre: t('reste'), num: true, rendu: (d) => fmt(d.reste) },
            { titre: t('montant'), num: true, rendu: (d) => <input type="number" step="any" style={{ width: 110, textAlign: 'end' }} value={aff[d.id] ?? ''} aria-label={`${t('montant')} ${d.ref}`} onChange={(ev) => setAff({ ...aff, [d.id]: Number(ev.target.value) })} /> },
          ]} />
        </>
      )}
      <div className="pied">
        {r.id && <button className="danger" onClick={supprimer}>{t('supprimer')}</button>}
        <button onClick={onClose}>{t('annuler')}</button>
        {!r.id && <button className="primaire" onClick={sauver}>{t('enregistrer')}</button>}
      </div>
    </Modal>
  );
}
