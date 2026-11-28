import { useCallback, useEffect, useState } from 'react';
import { appel, estBureau, type Licence } from '../api';
import { useT } from '../i18n';
import { Champ, Erreur, msg } from '../ui';

const LIBELLES: Record<string, string> = { non_protegee: 'lic_non_protegee', essai: 'lic_essai', active: 'lic_active', tolerance: 'lic_tolerance', verification_requise: 'lic_verif', expiree: 'lic_expiree', revoquee: 'lic_revoquee', horloge: 'lic_horloge', autre_machine: 'lic_autre_pc', invalide: 'lic_invalide', verrouillee: 'lic_verrouillee' };

/** Licence : état, places, expiration, activation (PC principal), vérification en ligne. */
export default function LicencePage() {
  const t = useT();
  const [l, setL] = useState<Licence | null>(null);
  const [machine, setMachine] = useState<{ machine: string; protegee: boolean } | null>(null);
  const [compte, setCompte] = useState({ identifiant: '', mdp: '' });
  const [e, setE] = useState('');
  const [attente, setAttente] = useState(false);
  const charger = useCallback(() => { appel<Licence>('licence_etat').then(setL).catch((x) => setE(msg(x))); if (estBureau()) void window.gc!.licence.machine().then(setMachine); }, []);
  useEffect(charger, [charger]);
  const agir = async (f: () => Promise<{ ok?: Licence; erreur?: string }>) => { setE(''); setAttente(true); const r = await f(); setAttente(false); if (r.erreur) setE(r.erreur); else if (r.ok) setL({ ...r.ok, essai: false }); charger(); };
  if (!l) return <Erreur texte={e} />;
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <div className="carte" style={{ maxWidth: 560 }}>
        <p><strong>{t(LIBELLES[l.etat] || 'lic_invalide')}</strong></p>
        {l.message && <p className={l.bloquee ? 'erreur' : 'doux'}>{l.message}</p>}
        <dl className="detail">
          {l.client ? <><dt>{t('lic_client')}</dt><dd>{l.client}</dd></> : null}
          <dt>{t('rs_places')}</dt><dd>{l.etat === 'non_protegee' ? '∞' : l.places}</dd>
          {l.expire ? <><dt>{t('lic_expire')}</dt><dd>{l.expire}</dd></> : null}
        </dl>
      </div>
      {machine && !machine.protegee && <p className="doux">{t('lic_pas_protegee')}</p>}
      {machine?.protegee && (
        <>
          <div className="grille-form" style={{ maxWidth: 560 }}>
            <Champ label={t('ac_identifiant')}><input dir="ltr" value={compte.identifiant} onChange={(ev) => setCompte({ ...compte, identifiant: ev.target.value })} autoComplete="username" /></Champ>
            <Champ label={t('mdp')}><input type="password" value={compte.mdp} onChange={(ev) => setCompte({ ...compte, mdp: ev.target.value })} autoComplete="current-password" /></Champ>
            <div className="actions-ligne">
              <button className="primaire" disabled={!compte.identifiant.trim() || !compte.mdp || attente} onClick={async () => { setE(''); setAttente(true); const r = await window.gc!.licence.compte(compte); setAttente(false); if (r.erreur) setE(r.erreur); else { setCompte({ identifiant: '', mdp: '' }); charger(); } }}>{t('lic_activer')}</button>
              <button disabled={attente} onClick={() => agir(() => window.gc!.licence.verifier())}>{t('lic_verifier')}</button>
            </div>
          </div>
          <p className="doux">{t('lic_pc')} : <code dir="ltr">{machine.machine}</code></p>
        </>
      )}
      <p className="doux">{t('lic_note')}</p>
    </div>
  );
}
