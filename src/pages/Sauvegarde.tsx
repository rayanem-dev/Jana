import { useCallback, useEffect, useState } from 'react';
import { type EtatSauv, type ResSauv } from '../api';
import { useT } from '../i18n';
import { Case, Champ, Erreur, Table, msg, demander } from '../ui';

const mo = (n: number) => `${(n / 1048576).toFixed(1)} Mo`;
const quand = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');
type Copie = { nom: string; taille: number; date: string | null };
type FormFtp = { actif: boolean; protocole: 'ftp' | 'ftps'; hote: string; port: string | number; utilisateur: string; mdp: string; dossier: string; certificat_auto_signe: boolean };

/** Sauvegardes : heure planifiée, destinations (disque local, second dossier, FTP/FTPS, Internet), chiffrement, restauration. */
export default function Sauvegarde() {
  const t = useT();
  const [s, setS] = useState<EtatSauv | null>(null);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const [form, setForm] = useState<{ heure: string; garder: number; phrase: string; ftp: FormFtp; internet: boolean }>({
    heure: '00:01', garder: 30, phrase: '', internet: false,
    ftp: { actif: false, protocole: 'ftp', hote: '', port: '', utilisateur: '', mdp: '', dossier: '/jana', certificat_auto_signe: false },
  });
  const [distantes, setDistantes] = useState<{ source: 'ftp' | 'internet'; liste: Copie[] } | null>(null);
  const [espace, setEspace] = useState('');

  const appliquer = useCallback((r: EtatSauv) => {
    setS(r);
    setForm((f) => ({
      ...f, heure: r.plan.heure, garder: r.plan.garder, internet: r.internet.actif,
      ftp: { ...f.ftp, actif: r.ftp.actif, protocole: r.ftp.protocole, hote: r.ftp.hote, port: r.ftp.port, utilisateur: r.ftp.utilisateur, dossier: r.ftp.dossier || '/jana', certificat_auto_signe: r.ftp.certificat_auto_signe, mdp: '' },
    }));
  }, []);
  const charger = useCallback(() => { window.gc!.sauvegarde.etat().then((r) => (r.erreur && !r.dossier ? setE(r.erreur) : appliquer(r))).catch((x) => setE(msg(x))); }, [appliquer]);
  useEffect(charger, [charger]);
  useEffect(() => { const i = setInterval(() => { if (s?.enCours) charger(); }, 2000); return () => clearInterval(i); }, [s?.enCours, charger]);

  const info = (m: string) => { setOk(m); setTimeout(() => setOk(''), 3500); };
  const enregistrer = async () => {
    setE('');
    const r = await window.gc!.sauvegarde.config({ heure: form.heure, garder: Number(form.garder), phrase: form.phrase || undefined, ftp: { ...form.ftp, port: form.ftp.port === '' ? undefined : Number(form.ftp.port) }, internet: { actif: form.internet } });
    if (r.erreur && !r.dossier) { setE(r.erreur); return; }
    appliquer(r); setForm((f) => ({ ...f, phrase: '' })); info('✓');
  };
  const maintenant = async () => { setE(''); const r = await window.gc!.sauvegarde.maintenant(); if (r.erreur && !r.dossier) setE(r.erreur); else { appliquer(r); info(r.erreur ? '' : '✓'); } };
  const tester = async () => {
    setE('');
    const r = await window.gc!.sauvegarde.testerFtp({ ...form.ftp, port: form.ftp.port === '' ? undefined : Number(form.ftp.port) });
    if (r.erreur) setE(r.erreur); else info(t('sv2_ftp_ok'));
  };
  const espaceInternet = async () => {
    const r = await window.gc!.sauvegarde.etatInternet();
    if (r.erreur) setE(r.erreur); else if (r.ok) setEspace(`${t('sv2_utilise')} ${r.ok.utilise_mo} / ${r.ok.quota_mo} Mo · ${r.ok.copies_max} ${t('sv2_copies_max')} · ${r.ok.taille_max_mo} Mo ${t('sv2_par_copie')}`);
  };
  const lister = async (source: 'ftp' | 'internet') => {
    setE('');
    const r = await window.gc!.sauvegarde.listeDistante(source);
    if (r.erreur) setE(r.erreur); else setDistantes({ source, liste: r.ok ?? [] });
  };
  const restaurerDistante = async (source: 'ftp' | 'internet', nom: string) => {
    const phrase = await demander(t('sv2_phrase_q'), '');
    if (phrase === null || !confirm(t('sv_restaurer_q').replace('{f}', nom))) return;
    const r = await window.gc!.sauvegarde.restaurerDistante({ source, nom, phrase: phrase || undefined });
    if (r.erreur) setE(r.erreur);
  };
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
  const badge = (lib: string, r: ResSauv) => (
    <div className="ligne-liste" key={lib}><span>{lib}</span><span>{r ? (r.ok ? `✓ ${quand(r.quand)}` : <span style={{ color: 'var(--alerte)' }}>✗ {r.erreur}</span>) : '—'}</span></div>
  );
  const f = (k: keyof FormFtp, v: string | boolean) => setForm({ ...form, ftp: { ...form.ftp, [k]: v } });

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
            <Case label={t('sv2_ftp')} valeur={form.ftp.actif} onChange={(v) => f('actif', !!v)} />
            {form.ftp.actif && (
              <div className="mapping">
                <Champ label={t('sv2_protocole')}><select value={form.ftp.protocole} onChange={(ev) => f('protocole', ev.target.value)}><option value="ftp">FTP</option><option value="ftps">FTPS (TLS)</option></select></Champ>
                <Champ label={t('sv2_hote')}><input dir="ltr" value={form.ftp.hote} onChange={(ev) => f('hote', ev.target.value)} placeholder="ftp.exemple.com" /></Champ>
                <Champ label={t('sv2_port')}><input dir="ltr" value={form.ftp.port} onChange={(ev) => f('port', ev.target.value)} placeholder="21" /></Champ>
                <Champ label={t('login')}><input dir="ltr" value={form.ftp.utilisateur} onChange={(ev) => f('utilisateur', ev.target.value)} autoComplete="off" /></Champ>
                <Champ label={t('mdp')}><input type="password" value={form.ftp.mdp} onChange={(ev) => f('mdp', ev.target.value)} placeholder={s.ftp.a_mdp ? t('sv2_inchange') : ''} autoComplete="new-password" /></Champ>
                <Champ label={t('sv2_dossier_distant')}><input dir="ltr" value={form.ftp.dossier} onChange={(ev) => f('dossier', ev.target.value)} /></Champ>
                <Case label={t('sv2_cert_auto')} valeur={form.ftp.certificat_auto_signe} onChange={(v) => f('certificat_auto_signe', !!v)} />
                <div><button onClick={tester}>{t('sv2_tester')}</button></div>
              </div>
            )}
          </div>

          <div className="carte catalogue">
            <Case label={t('sv2_internet')} valeur={form.internet} onChange={(v) => setForm({ ...form, internet: !!v })} />
            <p className="doux">{s.internet.licence ? t('sv2_internet_d') : t('sv2_internet_nolic')}</p>
            {form.internet && s.internet.licence && <div className="actions-ligne"><button onClick={espaceInternet}>{t('sv2_mon_espace')}</button>{espace && <span className="doux">{espace}</span>}</div>}
          </div>

          {(form.ftp.actif || form.internet) && (
            <>
              <Champ label={s.phrase_definie ? t('sv2_phrase_def') : t('sv2_phrase')}>
                <input type="password" value={form.phrase} onChange={(ev) => setForm({ ...form, phrase: ev.target.value })} autoComplete="new-password" />
              </Champ>
              <p className="erreur">{t('sv2_phrase_alerte')}</p>
              {!s.secrets_proteges && <p className="erreur">{t('sv2_secrets_clair')}</p>}
            </>
          )}
          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            <button className="primaire" onClick={enregistrer}>{t('enregistrer')}</button>
            <button onClick={maintenant} disabled={s.enCours}>{t('sv_maintenant')}</button>
            <button onClick={async () => { const r = await window.gc!.sauvegarder(); if (r.erreur) setE(r.erreur); else if (r.ok) info(r.fichier ?? '✓'); }}>{t('sauvegarde')}</button>
          </div>

          <h3>{t('sv2_dernier_resultat')}</h3>
          {badge(t('sv_dossier'), s.resultats.local)}
          {s.extra && badge(t('sv_extra'), s.resultats.dossier)}
          {s.ftp.actif && badge('FTP', s.resultats.ftp)}
          {s.internet.actif && badge('Internet', s.resultats.internet)}

          <h3>{t('sv_copies')} ({s.liste.length})</h3>
          <Table lignes={s.liste.map((x) => ({ ...x, id: x.fichier }))} cols={cols(false)} />
          {s.extra && <><h3>{t('sv_copies_extra')} ({s.listeExtra.length})</h3><Table lignes={s.listeExtra.map((x) => ({ ...x, id: x.fichier }))} cols={cols(true)} /></>}

          <h3>{t('sv2_restaurer_distant')}</h3>
          <p className="doux">{t('sv2_restaurer_aide')}</p>
          <div className="actions-ligne">
            {s.ftp.actif && <button onClick={() => lister('ftp')}>{t('sv2_lister')} FTP</button>}
            {s.internet.actif && <button onClick={() => lister('internet')}>{t('sv2_lister')} Internet</button>}
          </div>
          {distantes && (
            <Table<Copie & { id: string }> lignes={distantes.liste.map((x) => ({ ...x, id: x.nom }))} cols={[
              { titre: t('date'), rendu: (x) => x.nom.replace(/^jana-|\.jbk$/g, '') }, { titre: t('sv_taille'), rendu: (x) => mo(x.taille), num: true },
              { titre: '', rendu: (x) => <button className="danger" onClick={() => restaurerDistante(distantes.source, x.nom)}>{t('sv_restaurer')}</button> },
            ]} />
          )}
        </>
      )}
    </div>
  );
}
