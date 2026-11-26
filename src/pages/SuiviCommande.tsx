import { useEffect, useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Erreur, Modal, Table, fmt, msg, qfmt } from '../ui';

type L = { id: number; article_code?: string; designation?: string; commande: number; recu: number; reste: number; refus: number };
type S = { ref: string; etat: string; solde_motif?: string | null; lignes: L[]; receptions: { id: number; ref: string; date: string; statut: string; net_a_payer: number }[] };

/** Suivi d'une commande fournisseur : commandé / reçu / reste par article, et les réceptions qui s'y rattachent. */
export default function SuiviCommande({ id, onClose }: { id: number; onClose: () => void }) {
  const t = useT();
  const [s, setS] = useState<S | null>(null);
  const [e, setE] = useState('');
  useEffect(() => { appel<S>('commande_suivi', { id }).then(setS).catch((x) => setE(msg(x))); }, [id]);
  return (
    <Modal large titre={`${t('rc_suivi')} ${s?.ref ?? ''}`} onClose={onClose}>
      <Erreur texte={e} />
      {s && (
        <>
          <p><strong>{t(`rc_etat_${s.etat}`)}</strong>{s.solde_motif ? ` — ${s.solde_motif}` : ''}</p>
          <Table<L & { id: number }> lignes={s.lignes} cols={[
            { titre: t('code'), rendu: (l) => l.article_code ?? '' }, { titre: t('designation'), rendu: (l) => l.designation ?? '' },
            { titre: t('rc_commande'), rendu: (l) => qfmt(l.commande), num: true }, { titre: t('rc_recu'), rendu: (l) => qfmt(l.recu), num: true },
            { titre: t('rc_reste'), rendu: (l) => <strong style={{ color: l.reste > 0 ? 'var(--alerte)' : undefined }}>{qfmt(l.reste)}</strong>, num: true },
            { titre: t('rc_refus'), rendu: (l) => (l.refus ? `⚠ ${l.refus}` : ''), num: true },
          ]} />
          <h3>{t('rc_receptions')}</h3>
          {!s.receptions.length && <div className="vide-ticket">{t('aucun')}</div>}
          {s.receptions.map((r) => <div className="ligne-liste" key={r.id}><span>{r.ref} — {r.date}</span><span>{fmt(r.net_a_payer)} · {r.statut === 'valide' ? t('valide') : t('brouillon')}</span></div>)}
        </>
      )}
    </Modal>
  );
}
