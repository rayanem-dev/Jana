// Suivi des chèques : reçu → remis en banque → encaissé, ou impayé. Échéance (chèque postdaté), banque, historique.
import { useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Erreur, Modal, Table, aujourdhui, demander, fmt, msg, useCharge } from '../ui';

type Cheque = { id: number; date: string; sens: 'E' | 'S'; tiers: string; tiers_ar?: string | null; num_piece: string; montant: number; compte: string; statut: 'recu' | 'remis' | 'encaisse' | 'impaye'; echeance: string | null; banque: string; date_statut: string | null; a_traiter: boolean; echu: boolean };
type Resume = { a_encaisser: { nb: number; montant: number }; echus: { nb: number; montant: number }; remis: { nb: number; montant: number }; impayes: { nb: number; montant: number }; emis_en_circulation: { nb: number; montant: number } };
type Hist = { statut: string; date: string; note: string | null; utilisateur: string | null };
const FILTRES = ['a_traiter', 'tous', 'encaisse', 'impaye'] as const;

export default function Cheques({ onChange }: { onChange: () => void }) {
  const t = useT();
  const { langue } = useLangue();
  const [filtre, setFiltre] = useState<(typeof FILTRES)[number]>('a_traiter');
  const [sens, setSens] = useState<'' | 'E' | 'S'>('');
  const [recherche, setRecherche] = useState('');
  const args = { ...(filtre === 'a_traiter' ? { a_traiter: true } : filtre === 'tous' ? {} : { statut: filtre }), ...(sens ? { sens } : {}), recherche: recherche || undefined };
  const [liste, recharger, err] = useCharge<Cheque[]>(() => appel('cheques_liste', args), [filtre, sens, recherche], []);
  const [resume, rechR] = useCharge<Resume | null>(() => appel('cheques_resume'), [], null);
  const [histo, setHisto] = useState<{ c: Cheque; l: Hist[] } | null>(null);
  const [e, setE] = useState('');
  const maj = () => { recharger(); rechR(); onChange(); };
  const nom = (c: Cheque) => (langue === 'ar' && c.tiers_ar ? c.tiers_ar : c.tiers);
  /** « Débité » pour un chèque que nous avons émis, « encaissé » pour un chèque reçu. */
  const libStatut = (c: Cheque) => (c.statut === 'recu' ? (c.sens === 'E' ? t('ch_recu') : t('ch_emis')) : c.statut === 'remis' ? t('ch_remis') : c.statut === 'encaisse' ? (c.sens === 'E' ? t('ch_encaisse') : t('ch_debite')) : t('ch_impaye'));
  const agir = async (c: Cheque, statut: 'remis' | 'encaisse' | 'impaye') => {
    try {
      let banque: string | undefined;
      if (statut === 'remis' && !c.banque) { const b = await demander(t('ch_banque_q'), ''); if (!b) return; banque = b; }
      if (statut === 'impaye' && !confirm(t('ch_impaye_q'))) return;
      await appel('cheque_statut', { id: c.id, statut, banque });
      setE(''); maj();
    } catch (x) { setE(msg(x)); }
  };
  const modifier = async (c: Cheque) => {
    const d = await demander(t('ch_echeance_q'), c.echeance ?? '');
    if (d === null) return;
    const b = await demander(t('ch_banque_q'), c.banque);
    if (b === null) return;
    try { await appel('cheque_modifier', { id: c.id, echeance: d || null, banque: b || null }); setE(''); maj(); } catch (x) { setE(msg(x)); }
  };
  const voirHisto = async (c: Cheque) => { try { setHisto({ c, l: await appel<Hist[]>('cheque_historique', { id: c.id }) }); } catch (x) { setE(msg(x)); } };
  const carte = (lib: string, v?: { nb: number; montant: number }, rouge = false) => <div className="carte"><div className="lib">{lib}</div><div className={`val${rouge && v?.nb ? ' neg' : ''}`}>{fmt(v?.montant ?? 0)}</div><div className="var doux">{v?.nb ?? 0} {t('ch_cheques')}</div></div>;
  const rapport: Rapport = {
    titre: t('ta_r_cheques'), colonnes: [t('date'), t('type'), t('tiers'), t('tr_piece'), t('ch_banque'), t('ch_echeance'), t('ch_statut'), t('tr_montant')],
    lignes: liste.map((c) => [c.date, c.sens === 'E' ? t('tr_recu') : t('tr_emis'), nom(c), c.num_piece, c.banque, c.echeance ?? '', libStatut(c), c.montant]),
  };

  return (
    <>
      <div className="cartes">
        {carte(t('ch_a_encaisser'), resume?.a_encaisser)}
        {carte(t('ch_echus'), resume?.echus, true)}
        {carte(t('ch_remis_banque'), resume?.remis)}
        {carte(t('ch_impayes'), resume?.impayes, true)}
        {carte(t('ch_emis_circ'), resume?.emis_en_circulation)}
      </div>
      <div className="periodes masque-impression">
        {FILTRES.map((f) => <button key={f} className={filtre === f ? 'actif' : ''} onClick={() => setFiltre(f)}>{t(`ch_f_${f}`)}</button>)}
        <select value={sens} onChange={(ev) => setSens(ev.target.value as '' | 'E' | 'S')} aria-label={t('type')}><option value="">{t('ch_tous_sens')}</option><option value="E">{t('tr_cheques_recus')}</option><option value="S">{t('tr_cheques_emis')}</option></select>
        <input placeholder={t('rechercher')} value={recherche} onChange={(ev) => setRecherche(ev.target.value)} aria-label={t('rechercher')} style={{ maxWidth: 220 }} />
        <div className="fin" style={{ marginInlineStart: 'auto' }}><BarreExport rapport={rapport} periode={aujourdhui()} /></div>
      </div>
      <Erreur texte={e || err} />
      <Table<Cheque> lignes={liste} vide={t('aucun')} onClick={voirHisto} cols={[
        { titre: t('date'), rendu: (c) => c.date }, { titre: t('tiers'), rendu: nom }, { titre: t('tr_piece'), rendu: (c) => c.num_piece }, { titre: t('ch_banque'), rendu: (c) => c.banque },
        { titre: t('ch_echeance'), rendu: (c) => (c.echeance ? <span className={c.echu ? 'neg' : ''}>{c.echeance}{c.echu ? ' ⚠' : ''}</span> : '') },
        { titre: t('tr_montant'), num: true, rendu: (c) => <span className={c.sens === 'S' ? 'neg' : ''}>{c.sens === 'S' ? '−' : ''}{fmt(c.montant)}</span> },
        { titre: t('ch_statut'), rendu: (c) => <span className={`etiquette${c.statut === 'impaye' ? ' alerte' : c.statut === 'encaisse' ? ' ok' : ''}`}>{libStatut(c)}</span> },
        { titre: '', rendu: (c) => (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }} onClick={(ev) => ev.stopPropagation()}>
            {c.statut === 'recu' && c.sens === 'E' && <button onClick={() => agir(c, 'remis')}>{t('ch_act_remettre')}</button>}
            {(c.statut === 'recu' || c.statut === 'remis') && <button className="primaire" onClick={() => agir(c, 'encaisse')}>{c.sens === 'E' ? t('ch_act_encaisser') : t('ch_act_debite')}</button>}
            {c.a_traiter && <button onClick={() => modifier(c)}>{t('ch_act_modifier')}</button>}
            {c.statut !== 'impaye' && <button className="danger" onClick={() => agir(c, 'impaye')}>{t('ch_act_impaye')}</button>}
          </span>) },
      ]} />
      {histo && (
        <Modal titre={`${t('ch_historique')} — ${histo.c.num_piece || nom(histo.c)}`} onClose={() => setHisto(null)}>
          <Table<Hist & { id: number }> lignes={histo.l.map((h, i) => ({ ...h, id: i }))} cols={[
            { titre: t('date'), rendu: (h) => h.date }, { titre: t('ch_statut'), rendu: (h) => t(`ch_s_${h.statut}`) }, { titre: t('ch_note'), rendu: (h) => h.note ?? '' }, { titre: t('utilisateur'), rendu: (h) => h.utilisateur ?? '' },
          ]} />
          <div className="pied"><button onClick={() => setHisto(null)}>{t('fermer')}</button></div>
        </Modal>
      )}
    </>
  );
}
