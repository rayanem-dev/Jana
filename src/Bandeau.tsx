import { useEffect, useState } from 'react';
import { appel, type Licence } from './api';
import { useT } from './i18n';

const mmss = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Version d'essai : compte à rebours avant la remise à zéro de la base (bureau uniquement). */
export function useEssai() {
  const [e, setE] = useState<{ essai: boolean; fin: number } | null>(null);
  const [reste, setReste] = useState(0);
  useEffect(() => { void window.gc?.essai().then((x) => { setE(x); if (x.essai) document.body.dataset.essai = '1'; }); }, []);
  useEffect(() => {
    if (!e?.essai) return;
    const f = () => setReste(Math.max(0, e.fin - Date.now()));
    f(); const i = setInterval(f, 1000); return () => clearInterval(i);
  }, [e]);
  return e?.essai ? { reste } : null;
}

export function CompteARebours({ reste }: { reste: number }) {
  const t = useT();
  const urgent = reste < 120000;
  return <div className={`bandeau essai${urgent ? ' urgent' : ''}`} role="status">ESSAI · {t('essai_reset')} <strong>{mmss(reste)}</strong>{urgent ? ` — ${t('essai_avert')}` : ''}</div>;
}

/** Bandeau du haut : compte à rebours de l'essai, ou état de la licence quand il demande l'attention. */
export default function Bandeau() {
  const t = useT();
  const essai = useEssai();
  const [lic, setLic] = useState<Licence | null>(null);
  useEffect(() => { const f = () => appel<Licence>('licence_etat').then(setLic).catch(() => undefined); void f(); const i = setInterval(f, 300000); return () => clearInterval(i); }, []);
  if (essai) return <CompteARebours reste={essai.reste} />;
  if (!lic || ['active', 'non_protegee'].includes(lic.etat)) return null;
  return <div className={`bandeau${lic.bloquee ? ' urgent' : ' info'}`} role="status">{lic.bloquee ? `🔒 ${t('lic_lecture_seule')} — ` : ''}{lic.message}</div>;
}
