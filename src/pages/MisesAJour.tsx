import { useCallback, useEffect, useState } from 'react';
import { type EtatMaj } from '../api';
import { useT } from '../i18n';
import { Case, Champ, Erreur, Table, msg } from '../ui';

const quand = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');

/** Mises à jour : détection automatique, téléchargement vérifié, installation planifiée (cette nuit) ou immédiate ; les postes suivent. */
export default function MisesAJour() {
  const t = useT();
  const [s, setS] = useState<EtatMaj | null>(null);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const [attente, setAttente] = useState(false);
  const charger = useCallback(() => { window.gc!.maj.etat().then(setS).catch((x) => setE(msg(x))); }, []);
  useEffect(() => { charger(); const i = setInterval(charger, 5000); return () => clearInterval(i); }, [charger]);
  const agir = async (f: () => Promise<EtatMaj & { erreur?: string }>, m = '✓') => {
    setE(''); setAttente(true);
    const r = await f(); setAttente(false);
    if (r.erreur && !r.version_actuelle) setE(r.erreur); else { setS(r); if (r.erreur) setE(r.erreur); else { setOk(m); setTimeout(() => setOk(''), 3000); } }
  };
  if (!s) return <Erreur texte={e} />;
  const gc = window.gc!.maj;
  const postesAncien = s.postes.filter((p) => p.version && p.version !== s.version_actuelle).length;
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {ok && <div className="succes" role="status">{ok}</div>}
      <p className="doux">{t('mj_aide')}</p>
      <div className="carte" style={{ maxWidth: 640 }}>
        <p><strong>{t('mj_actuelle')} : v{s.version_actuelle}</strong>{' · '}
          {s.disponible ? <strong style={{ color: 'var(--ok)' }}>{t('mj_disponible')} v{s.version}</strong> : <span>{t('mj_a_jour')}</span>}</p>
        {s.disponible && s.notes && <p className="doux">{s.notes}</p>}
        <p className="doux">{t('mj_verifie')} : {quand(s.verifie_le)}</p>
        {s.disponible && <p>{s.prete ? `✅ ${t('mj_prete')}` : `⬇ ${t('mj_a_telecharger')}${s.taille ? ` (${(s.taille / 1048576).toFixed(0)} Mo)` : ''}`}{s.planifiee ? ` · 🕛 ${t('mj_planifiee')} ${quand(s.planifiee)}` : ''}</p>}
        <div className="actions-ligne">
          <button disabled={attente} onClick={() => agir(() => gc.verifier())}>{t('mj_verifier')}</button>
          {s.disponible && !s.prete && <button className="primaire" disabled={attente} onClick={() => agir(() => gc.telecharger())}>{t('mj_telecharger')}</button>}
          {s.disponible && s.prete && !s.planifiee && <button className="primaire" onClick={() => agir(() => gc.planifier({}), t('mj_planifiee_ok'))}>{t('mj_planifier')} {s.config.heure}</button>}
          {s.planifiee && <button onClick={() => agir(() => gc.planifier({ annuler: true }))}>{t('mj_annuler')}</button>}
          {s.disponible && s.prete && <button className="danger" onClick={() => { if (confirm(t('mj_maintenant_q').replace('{n}', String(s.postes.filter((p) => p.statut === 'actif' && !p.principal).length)))) void agir(() => gc.appliquer(), t('mj_lance')); }}>{t('mj_maintenant')}</button>}
        </div>
      </div>
      <h3>{t('mj_reglages')}</h3>
      <div className="grille-form" style={{ maxWidth: 520 }}>
        <Case label={t('mj_auto_verif')} valeur={s.config.auto_verif} onChange={(v) => agir(() => gc.config({ auto_verif: !!v }))} />
        <Case label={t('mj_auto_tel')} valeur={s.config.auto_telecharger} onChange={(v) => agir(() => gc.config({ auto_telecharger: !!v }))} />
        <Champ label={t('mj_heure')}><input type="time" value={s.config.heure} onChange={(ev) => ev.target.value && agir(() => gc.config({ heure: ev.target.value }))} /></Champ>
        <Champ label={t('mj_canal')}><select value={s.config.canal} onChange={(ev) => agir(() => gc.config({ canal: ev.target.value as 'stable' | 'pilote' }))}><option value="stable">{t('mj_stable')}</option><option value="pilote">{t('mj_pilote')}</option></select></Champ>
      </div>
      <h3>{t('mj_postes')}</h3>
      <p className="doux">{t('mj_postes_aide')}{postesAncien ? ` — ${postesAncien} ${t('mj_postes_retard')}` : ''}</p>
      <Table<{ nom: string; version: string | null; statut: string; principal: number; id: string }> lignes={s.postes.map((p, i) => ({ ...p, id: `${i}` }))} cols={[
        { titre: t('poste'), rendu: (p) => `${p.nom}${p.principal ? ` (${t('rs_principal')})` : ''}` },
        { titre: t('mj_version'), rendu: (p) => (p.version ? `v${p.version}` : '—') },
        { titre: t('statut'), rendu: (p) => (p.principal || p.version === s.version_actuelle ? `✅ ${t('mj_a_jour')}` : p.version ? `⏳ ${t('mj_retard')}` : '—') },
      ]} />
    </div>
  );
}
