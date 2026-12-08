import { useEffect, useState } from 'react';
import { appel, type EtatHorsLigne, type EtatMaj, type Licence } from './api';
import { useT } from './i18n';

const mmss = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Version d'essai : compte à rebours avant la remise à zéro de la base (bureau uniquement). */
export function useEssai() {
  const [e, setE] = useState<{ essai: boolean; fin: number; licence_demo?: boolean } | null>(null);
  const [reste, setReste] = useState(0);
  useEffect(() => { void window.gc?.essai().then((x) => { setE(x); if (x.essai) document.body.dataset.essai = '1'; }); }, []);
  useEffect(() => {
    if (!e?.essai) return;
    const f = () => setReste(Math.max(0, e.fin - Date.now()));
    f(); const i = setInterval(f, 1000); return () => clearInterval(i);
  }, [e]);
  return e?.essai ? { reste, licenceDemo: !!e.licence_demo } : null;
}

export function CompteARebours({ reste, licenceDemo }: { reste: number; licenceDemo?: boolean }) {
  const t = useT();
  const urgent = reste < 120000;
  return <div className={`bandeau essai${urgent ? ' urgent' : ''}`} role="status"><bdi>{t('essai_label')}</bdi> · {t('essai_reset')} <bdi><strong>{mmss(reste)}</strong></bdi>{urgent ? ` — ${t('essai_avert')}` : ''}{licenceDemo && <> <button type="button" onClick={() => { if (confirm(t('ac_quitter_q'))) void window.gc?.licence.quitterDemo(); }}>{t('ac_quitter_demo')}</button></>}</div>;
}

/** Bandeau du haut : compte à rebours de l'essai, ou état de la licence quand il demande l'attention. */
function useHorsLigne() {
  const [e, setE] = useState<EtatHorsLigne | null>(null);
  const charger = () => { void window.gc?.horsLigne.etat().then(setE).catch(() => undefined); };
  useEffect(() => { charger(); const i = setInterval(charger, 3000); return () => clearInterval(i); }, []);
  return { e, acquitter: async () => { await window.gc?.horsLigne.acquitter(); charger(); } };
}

function useMaj() {
  const [m, setM] = useState<EtatMaj | null>(null);
  useEffect(() => { const f = () => { void window.gc?.maj.etat().then(setM).catch(() => undefined); }; f(); const i = setInterval(f, 300000); return () => clearInterval(i); }, []);
  return m;
}

export default function Bandeau({ onReconnecter }: { onReconnecter?: () => void }) {
  const t = useT();
  const majEtat = useMaj();
  const essai = useEssai();
  const hl = useHorsLigne();
  const [lic, setLic] = useState<Licence | null>(null);
  useEffect(() => { const f = () => appel<Licence>('licence_etat').then(setLic).catch(() => undefined); void f(); const i = setInterval(f, 300000); return () => clearInterval(i); }, []);
  const h = hl.e;
  if (h && (h.hors || h.conflits.length)) {
    return (
      <>
        {h.hors && <div className="bandeau urgent" role="status">📴 {t('hl_titre')} — {h.en_attente} {t('hl_en_attente')}{h.retour ? <> · {t('hl_retour')} <button className="primaire" onClick={onReconnecter}>{t('hl_reconnecter')}</button></> : null}</div>}
        {h.conflits.length > 0 && (
          <div className="bandeau urgent" role="alert">
            {t('hl_conflits')} : {h.conflits.map((c) => `${c.ref_locale || ''} (${c.net_a_payer ?? ''}) — ${c.erreur ?? ''}`).join(' · ')}{' '}
            <button onClick={hl.acquitter}>{t('hl_compris')}</button>
          </div>
        )}
      </>
    );
  }
  if (essai) return <CompteARebours reste={essai.reste} licenceDemo={essai.licenceDemo} />;
  if (majEtat?.role === 'principal' && majEtat.disponible) return <div className="bandeau info" role="status">⬆ {t('mj_bandeau').replace('{v}', majEtat.version ?? '')}{majEtat.planifiee ? ` · ${t('mj_planifiee')} ${majEtat.planifiee.slice(0, 16).replace('T', ' ')}` : ''}</div>;
  if (!lic || ['active', 'non_protegee'].includes(lic.etat)) return null;
  return <div className={`bandeau${lic.bloquee ? ' urgent' : ' info'}`} role="status">{lic.bloquee ? `🔒 ${t('lic_lecture_seule')} — ` : ''}{lic.message}</div>;
}
