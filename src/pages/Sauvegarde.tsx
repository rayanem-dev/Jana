import { useCallback, useEffect, useState } from 'react';
import { type EtatSauv } from '../api';
import { useT } from '../i18n';
import { Erreur, Table, msg } from '../ui';

const mo = (n: number) => `${(n / 1048576).toFixed(1)} Mo`;

/** Sauvegarde automatique quotidienne : état, copie manuelle, second dossier, restauration. */
export default function Sauvegarde() {
  const t = useT();
  const [s, setS] = useState<EtatSauv | null>(null);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const charger = useCallback(() => { window.gc!.sauvegarde.etat().then((r) => (r.erreur && !r.dossier ? setE(r.erreur) : setS(r))).catch((x) => setE(msg(x))); }, []);
  useEffect(charger, [charger]);
  const agir = async (f: () => Promise<EtatSauv>, m = '✓') => { try { const r = await f(); setS(r); setE(r.erreur || ''); setOk(r.erreur ? '' : m); setTimeout(() => setOk(''), 3000); } catch (x) { setE(msg(x)); } };
  const restaurer = async (fichier: string, extra: boolean) => {
    if (!confirm(t('sv_restaurer_q').replace('{f}', fichier))) return;
    const r = await window.gc!.sauvegarde.restaurer(fichier, extra);
    if (r.erreur) setE(r.erreur);
  };
  const cols = (extra: boolean) => [
    { titre: t('date'), rendu: (x: EtatSauv['liste'][number]) => x.fichier.replace(/^jana-|\.db$/g, '') },
    { titre: t('sv_taille'), rendu: (x: EtatSauv['liste'][number]) => mo(x.taille), num: true },
    { titre: '', rendu: (x: EtatSauv['liste'][number]) => <button className="danger" onClick={() => restaurer(x.fichier, extra)}>{t('sv_restaurer')}</button> },
  ];
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {ok && <div className="succes" role="status">{ok}</div>}
      <p className="doux">{t('sv_info')}</p>
      {s && (
        <>
          <p>{t('sv_dossier')} : <code dir="ltr">{s.dossier}</code></p>
          <p>{t('sv_extra')} : {s.extra ? <code dir="ltr">{s.extra}</code> : <em>{t('sv_aucun')}</em>}</p>
          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            <button className="primaire" onClick={() => agir(() => window.gc!.sauvegarde.maintenant())}>{t('sv_maintenant')}</button>
            <button onClick={() => agir(() => window.gc!.sauvegarde.dossier())}>{t('sv_choisir')}</button>
            {s.extra && <button onClick={() => agir(() => window.gc!.sauvegarde.dossier(true))}>{t('sv_retirer')}</button>}
            <button onClick={async () => { const r = await window.gc!.sauvegarder(); if (r.erreur) setE(r.erreur); else if (r.ok) setOk(r.fichier ?? '✓'); }}>{t('sauvegarde')}</button>
          </div>
          <h3>{t('sv_copies')} ({s.liste.length})</h3>
          <Table lignes={s.liste.map((x) => ({ ...x, id: x.fichier }))} cols={cols(false)} />
          {s.extra && <><h3>{t('sv_copies_extra')} ({s.listeExtra.length})</h3><Table lignes={s.listeExtra.map((x) => ({ ...x, id: x.fichier }))} cols={cols(true)} /></>}
        </>
      )}
    </div>
  );
}
