import { useCallback, useEffect, useState } from 'react';
import { type Materiel } from '../api';
import { useT } from '../i18n';
import { Case, Champ, Erreur, msg } from '../ui';

type Imp = { nom: string; affiche: string; defaut: boolean };
type Test = 'ticket' | 'a4' | 'etiquettes' | 'tiroir' | 'afficheur';

/** Matériel de ce PC : imprimante par type de document, tiroir-caisse, afficheur client, balance, avec boutons de test. */
export default function MaterielPage() {
  const t = useT();
  const [m, setM] = useState<Materiel | null>(null);
  const [imps, setImps] = useState<Imp[]>([]);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const [poids, setPoids] = useState('');
  const charger = useCallback(() => { window.gc!.materiel.lire().then(setM).catch((x) => setE(msg(x))); window.gc!.materiel.imprimantes().then(setImps).catch(() => setImps([])); }, []);
  useEffect(charger, [charger]);
  if (!m) return <Erreur texte={e} />;
  const maj = async (p: Partial<Materiel>) => { const n = { ...m, ...p }; setM(n); const r = await window.gc!.materiel.ecrire(p); if (r.erreur) setE(r.erreur); };
  const majSous = (cle: 'afficheur' | 'balance', p: Record<string, unknown>) => maj({ [cle]: { ...m[cle], ...p } } as Partial<Materiel>);
  const tester = async (type: Test) => { setE(''); setOk(''); const r = await window.gc!.materiel.tester(type); if (r.erreur) setE(r.erreur); else { setOk(t('mt_ok')); setTimeout(() => setOk(''), 3500); } };
  const lire = async () => {
    setE(''); setPoids('');
    const r = await window.gc!.materiel.peser();
    if (r.erreur) setE(r.erreur); else if (typeof r.ok === 'object') setPoids(`${r.ok.poids_kg} kg (${r.ok.stable ? t('mt_stable') : t('mt_instable')})`);
  };
  const select = (cle: 'imprimante_ticket' | 'imprimante_a4' | 'imprimante_etiquettes', lib: string, test: Test) => (
    <div className="ligne-materiel">
      <Champ label={lib}>
        <select value={m[cle]} onChange={(ev) => maj({ [cle]: ev.target.value } as Partial<Materiel>)}>
          <option value="">{t('mt_defaut')}</option>
          {imps.map((i) => <option key={i.nom} value={i.nom}>{i.affiche}{i.defaut ? ' ★' : ''}</option>)}
        </select>
      </Champ>
      <button onClick={() => tester(test)}>{t('mt_test')}</button>
    </div>
  );
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {ok && <div className="succes" role="status">{ok}</div>}
      <p className="doux">{t('mt_note')}</p>
      <h3>{t('mt_imprimantes')} <button onClick={charger}>{t('mt_actualiser')}</button></h3>
      <div className="grille-form" style={{ maxWidth: 560 }}>
        {select('imprimante_ticket', t('mt_ticket'), 'ticket')}
        {select('imprimante_a4', t('mt_a4'), 'a4')}
        {select('imprimante_etiquettes', t('mt_etiq'), 'etiquettes')}
        <Champ label={t('mt_largeur')}>
          <select value={m.largeur_ticket} onChange={(ev) => maj({ largeur_ticket: Number(ev.target.value) })}><option value={512}>{t('mt_l80')}</option><option value={384}>{t('mt_l58')}</option></select>
        </Champ>
        <Case label={t('mt_tiroir_auto')} valeur={m.tiroir_auto} onChange={(v) => maj({ tiroir_auto: !!v })} />
        <Case label={t('mt_ticket_auto')} valeur={m.ticket_auto} onChange={(v) => maj({ ticket_auto: !!v })} />
        <div><button onClick={() => tester('tiroir')}>{t('mt_test_tiroir')}</button></div>
      </div>
      <h3>{t('mt_afficheur')}</h3>
      <div className="grille-form" style={{ maxWidth: 560 }}>
        <Case label={t('mt_actif')} valeur={m.afficheur.actif} onChange={(v) => majSous('afficheur', { actif: !!v })} />
        <Champ label={t('mt_port')}><input dir="ltr" value={m.afficheur.port} onChange={(ev) => majSous('afficheur', { port: ev.target.value })} /></Champ>
        <Champ label={t('mt_baud')}><input type="number" value={m.afficheur.baud} onChange={(ev) => majSous('afficheur', { baud: Number(ev.target.value) })} /></Champ>
        <Champ label={t('mt_protocole')}><select value={m.afficheur.protocole} onChange={(ev) => majSous('afficheur', { protocole: ev.target.value })}><option value="cd5220">CD5220 / ESC-POS</option><option value="simple">Texte simple</option></select></Champ>
        <div><button onClick={() => tester('afficheur')}>{t('mt_test')}</button></div>
      </div>
      <h3>{t('mt_balance')}</h3>
      <div className="grille-form" style={{ maxWidth: 560 }}>
        <Case label={t('mt_actif')} valeur={m.balance.actif} onChange={(v) => majSous('balance', { actif: !!v })} />
        <Champ label={t('mt_port')}><input dir="ltr" value={m.balance.port} onChange={(ev) => majSous('balance', { port: ev.target.value })} /></Champ>
        <Champ label={t('mt_baud')}><input type="number" value={m.balance.baud} onChange={(ev) => majSous('balance', { baud: Number(ev.target.value) })} /></Champ>
        <Champ label={t('mt_requete')}><input dir="ltr" value={m.balance.requete} onChange={(ev) => majSous('balance', { requete: ev.target.value })} /></Champ>
        <div className="actions-ligne"><button onClick={lire}>{t('mt_lire_poids')}</button>{poids && <strong>{t('mt_poids')} : {poids}</strong>}</div>
      </div>
    </div>
  );
}
