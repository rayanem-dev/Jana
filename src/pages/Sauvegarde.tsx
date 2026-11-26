import { useCallback, useEffect, useState } from 'react';
import { type EtatSauv, type ResSauv } from '../api';
import { useT } from '../i18n';
import { Case, Champ, Erreur, Table, msg } from '../ui';

const mo = (n: number) => `${(n / 1048576).toFixed(1)} Mo`;
const quand = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');
type Copie = { nom: string; taille: number; quand?: string; date?: string | null };

/** Sauvegardes : heure planifiée, copies locales (dossier principal et second dossier), sauvegarde Internet automatique. */
export default function Sauvegarde() {
  const t = useT();
  const [s, setS] = useState<EtatSauv | null>(null);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const [form, setForm] = useState<{ heure: string; garder: number; internet: boolean }>({ heure: '00:01', garder: 30, internet: false });
  const [enLigne, setEnLigne] = useState<Copie | null | undefined>(undefined);      // undefined : pas encore vérifié

  const appliquer = useCallback((r: EtatSauv) => { setS(r); setForm((f) => ({ ...f, heure: r.plan.heure, garder: r.plan.garder, internet: r.internet.actif })); }, []);
  const charger = useCallback(() => { window.gc!.sauvegarde.etat().then((r) => (r.erreur && !r.dossier ? setE(r.erreur) : appliquer(r))).catch((x) => setE(msg(x))); }, [appliquer]);
  useEffect(charger, [charger]);
  useEffect(() => { const i = setInterval(() => { if (s?.enCours) charger(); }, 2000); return () => clearInterval(i); }, [s?.enCours, charger]);
  const copieEnLigne = useCallback(() => {
    if (!s?.internet.licence || !s.internet.actif) { setEnLigne(undefined); return; }
    window.gc!.sauvegarde.listeDistante('internet').then((r) => setEnLigne(r.erreur ? undefined : (r.ok?.[0] ?? null))).catch(() => setEnLigne(undefined));
  }, [s?.internet.licence, s?.internet.actif]);
  useEffect(copieEnLigne, [copieEnLigne, s?.resultats.internet?.quand]);

  const info = (m: string) => { setOk(m); setTimeout(() => setOk(''), 3500); };
  const enregistrer = async () => {
    setE('');
    const r = await window.gc!.sauvegarde.config({ heure: form.heure, garder: Number(form.garder), internet: { actif: form.internet } });
    if (r.erreur && !r.dossier) { setE(r.erreur); return; }
    appliquer(r); info('✓');
  };
  const maintenant = async () => { setE(''); const r = await window.gc!.sauvegarde.maintenant(); if (r.erreur && !r.dossier) setE(r.erreur); else { appliquer(r); info(r.erreur ? '' : '✓'); } };
  const telecharger = async () => { setE(''); const r = await window.gc!.sauvegarde.internetTelecharger(); if (r.erreur) setE(r.erreur); else if (r.ok) info(r.fichier ?? '✓'); };
  const restaurerInternet = async () => {
    if (!enLigne || !confirm(t('sv_restaurer_q').replace('{f}', quand(enLigne.quand)))) return;
    const r = await window.gc!.sauvegarde.restaurerDistante({ source: 'internet', nom: enLigne.nom });
    if (r.erreur) setE(r.erreur);
  };
  const restaurer = async (fichier: string, extra: boolean) => {
    if (!confirm(t('sv_restaurer_q').replace('{f}', fichier))) return;
    const r = await window.gc!.sauvegarde.restaurer(fichier, extra);
    if (r.erreur) setE(r.erreur);
  };
  const supprimer = async (fichier: string, extra: boolean) => {
    if (!confirm(t('sv_supprimer_q').replace('{f}', fichier))) return;
    const r = await window.gc!.sauvegarde.supprimer(fichier, extra);
    if (r.erreur && !r.dossier) setE(r.erreur); else appliquer(r);
  };
  const cols = (extra: boolean) => [
    { titre: t('date'), rendu: (x: EtatSauv['liste'][number]) => x.fichier.replace(/^jana-|\.db$/g, '') },
    { titre: t('sv_taille'), rendu: (x: EtatSauv['liste'][number]) => mo(x.taille), num: true },
    { titre: '', rendu: (x: EtatSauv['liste'][number]) => <span style={{ display: 'inline-flex', gap: 6 }}><button className="danger" onClick={() => restaurer(x.fichier, extra)}>{t('sv_restaurer')}</button><button className="icone danger" title={t('sv_supprimer')} aria-label={t('sv_supprimer')} onClick={() => supprimer(x.fichier, extra)}>🗑</button></span> },
  ];
  const badge = (lib: string, r: ResSauv) => (
    <div className="ligne-liste" key={lib}><span>{lib}</span><span>{r ? (r.ok ? `✓ ${quand(r.quand)}` : <span style={{ color: 'var(--alerte)' }}>✗ {r.erreur}</span>) : '—'}</span></div>
  );

  return (
    <div className="graphe">
      <Erreur texte={e} />
      {ok && <div className="succes" role="status">{ok}</div>}
      <p className="doux">{t('sv_info')}</p>
      {s && (
        <>
          <h3>{t('sv2_plan')}</h3>
          <div className="mapping">
            <Champ label={t('sv2_heure')}><input type="time" value={form.heure} onChange={(ev) => setForm({ ...form, heure: ev.target.value })} /></Champ>
            <Champ label={t('sv2_garder')}><input type="number" min={1} max={365} value={form.garder} onChange={(ev) => setForm({ ...form, garder: Number(ev.target.value) })} /></Champ>
          </div>
          <p className="doux">{t('sv2_derniere')} : {quand(s.plan.derniere)} · {t('sv2_prochaine')} : {quand(s.plan.prochaine)}{s.enCours ? ` · ${t('sv_encours')}` : ''}</p>

          <h3>{t('sv2_destinations')}</h3>
          <p>💽 {t('sv_dossier')} : <code dir="ltr">{s.dossier}</code></p>
          <p>🗂 {t('sv_extra')} : {s.extra ? <code dir="ltr">{s.extra}</code> : <em>{t('sv_aucun')}</em>}{' '}
            <button onClick={async () => { appliquer(await window.gc!.sauvegarde.dossier()); }}>{t('sv_choisir')}</button>
            {s.extra && <button onClick={async () => appliquer(await window.gc!.sauvegarde.dossier(true))}>{t('sv_retirer')}</button>}</p>

          <div className="carte catalogue">
            <Case label={t('sv2_internet')} valeur={form.internet} onChange={(v) => setForm({ ...form, internet: !!v })} />
            <p className="doux">{s.internet.licence ? t('sv_internet_info') : t('sv2_internet_nolic')}</p>
            {form.internet && s.internet.licence && (
              <>
                <p>{enLigne === undefined ? '' : enLigne ? `☁ ${t('sv_internet_derniere')} : ${quand(enLigne.quand)} · ${mo(enLigne.taille)}` : `☁ ${t('sv_internet_aucune')}`}</p>
                {enLigne && <div className="actions-ligne"><button onClick={telecharger}>{t('sv_internet_telecharger')}</button><button className="danger" onClick={restaurerInternet}>{t('sv_internet_restaurer')}</button></div>}
              </>
            )}
          </div>

          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            <button className="primaire" onClick={enregistrer}>{t('enregistrer')}</button>
            <button onClick={maintenant} disabled={s.enCours}>{t('sv_maintenant')}</button>
            <button onClick={async () => { const r = await window.gc!.sauvegarder(); if (r.erreur) setE(r.erreur); else if (r.ok) info(r.fichier ?? '✓'); }}>{t('sauvegarde')}</button>
          </div>

          <h3>{t('sv2_dernier_resultat')}</h3>
          {badge(t('sv_dossier'), s.resultats.local)}
          {s.extra && badge(t('sv_extra'), s.resultats.dossier)}
          {s.internet.actif && badge('Internet', s.resultats.internet)}

          <h3>{t('sv_copies')} ({s.liste.length})</h3>
          <Table lignes={s.liste.map((x) => ({ ...x, id: x.fichier }))} cols={cols(false)} />
          {s.extra && <><h3>{t('sv_copies_extra')} ({s.listeExtra.length})</h3><Table lignes={s.listeExtra.map((x) => ({ ...x, id: x.fichier }))} cols={cols(true)} /></>}
        </>
      )}
    </div>
  );
}
