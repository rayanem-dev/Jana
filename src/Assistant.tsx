import { useCallback, useEffect, useState } from 'react';
import { appel, type Demarrage, type Serveur } from './api';
import { useT } from './i18n';
import CatalogueDemarrage from './CatalogueDemarrage';
import { Erreur, msg } from './ui';
import { useLangue } from './i18n';

type User = { id: number; login: string; nom?: string; role: string };

/** Logo officiel utilisé tel quel (emblème, nom arabe et latin), sur le fond bleu nuit de l'image. */
export function Marque({ grand }: { grand?: boolean }) {
  return <img className={`logo-jana${grand ? ' grand' : ''}`} src="./logo-jana-complet.png" alt="Jana جنى" />;
}

const normaliser = (a: string) => {
  let x = a.trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(x)) x = `https://${x.replace(/^http:\/\//, '')}`;
  if (!/:\d+$/.test(x)) x += ':5174';
  return x;
};

/** Premier démarrage : choix du rôle de ce PC, création du magasin ou recherche du serveur. */
/** Choix de la langue de l'interface (français / arabe), disponible dès l'écran d'accueil. */
export function SelecteurLangue() {
  const { langue, setLangue } = useLangue();
  return (
    <div className="langue-accueil" role="group" aria-label="Langue / اللغة">
      <button type="button" className={langue === 'fr' ? 'actif' : ''} onClick={() => setLangue('fr')}>Français</button>
      <button type="button" className={langue === 'ar' ? 'actif' : ''} onClick={() => setLangue('ar')}>العربية</button>
    </div>
  );
}

export default function Assistant({ dem, onUser, onPoste }: { dem: Demarrage; onUser: (u: User) => void; onPoste: () => void }) {
  const t = useT();
  const [etape, setEtape] = useState<'role' | 'compte' | 'admin' | 'poste' | 'catalogue'>(dem.role === 'principal' ? 'admin' : 'role');
  const [cree, setCree] = useState<User | null>(null);
  return (
    <div className="connexion">
      <div className="assistant">
        <SelecteurLangue />
        <Marque grand />
        <h1>{t('as_bienvenue')}</h1>
        {etape === 'role' && (
          <>
            <p>{t('as_role_q')}</p>
            <button className="choix" onClick={() => setEtape('compte')}><strong>{t('as_principal')}</strong><span>{t('as_principal_d')}</span></button>
            <button className="choix" onClick={() => setEtape('poste')}><strong>{t('as_poste')}</strong><span>{t('as_poste_d')}</span></button>
          </>
        )}
        {etape === 'compte' && <Compte onSuite={() => setEtape('admin')} onRetour={() => setEtape('role')} />}
        {etape === 'admin' && <Principal dem={dem} onUser={(u) => { setCree(u); setEtape('catalogue'); }} onRetour={dem.role ? undefined : () => setEtape('role')} />}
        {etape === 'catalogue' && cree && (
          <>
            <p className="doux">{t('cat_assistant')}</p>
            <CatalogueDemarrage onFait={() => onUser(cree)} sous={<button type="button" onClick={() => onUser(cree)}>{t('cat_plus_tard')}</button>} />
          </>
        )}
        {etape === 'poste' && <Poste onPoste={onPoste} onRetour={() => setEtape('role')} />}
      </div>
    </div>
  );
}

function Principal({ dem, onUser, onRetour }: { dem: Demarrage; onUser: (u: User) => void; onRetour?: () => void }) {
  const t = useT();
  const [f, setF] = useState({ magasin: '', nom: '', login: 'admin', mdp: '', mdp2: '' });
  const [partage, setPartage] = useState(true);
  const [e, setE] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [configure, setConfigure] = useState(!!dem.role);   // le rôle n'est enregistré qu'une fois, même après une erreur de saisie
  const maj = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: ev.target.value });
  const creer = async (ev: React.FormEvent) => {
    ev.preventDefault();
    // Contrôles avant tout enregistrement (mêmes règles que le noyau).
    const login = f.login.trim();
    if (!f.magasin.trim()) { setE(t('as_err_magasin')); return; }
    if (login.length < 3) { setE(t('as_err_login')); return; }
    if (f.mdp.length < 6) { setE(t('as_err_mdp')); return; }
    if (f.mdp === login) { setE(t('as_err_egal')); return; }
    if (f.mdp !== f.mdp2) { setE(t('as_mdp_diff')); return; }
    setEnCours(true); setE('');
    try {
      if (!configure) { const r = await window.gc!.configurer({ role: 'principal', partage }); if (r.erreur) throw new Error(r.erreur); setConfigure(true); }
      await appel('installation_creer', { magasin: f.magasin, nom: f.nom, login: f.login, mdp: f.mdp });
      onUser(await appel<User>('login', { login, mdp: f.mdp }));
    } catch (x) { setE(msg(x)); } finally { setEnCours(false); }
  };
  return (
    <form onSubmit={creer} className="grille-form">
      <h2>{t('as_admin')}</h2>
      <p className="doux">{t('as_admin_d')}</p>
      <Erreur texte={e} />
      <label className="champ"><span>{t('as_magasin')}</span><input value={f.magasin} onChange={maj('magasin')} autoFocus required /></label>
      <label className="champ"><span>{t('as_nom')}</span><input value={f.nom} onChange={maj('nom')} /></label>
      <label className="champ"><span>{t('as_login')}</span><input value={f.login} onChange={maj('login')} autoComplete="username" required /></label>
      <label className="champ"><span>{t('as_mdp')}</span><input type="password" value={f.mdp} onChange={maj('mdp')} autoComplete="new-password" required /></label>
      <label className="champ"><span>{t('as_mdp2')}</span><input type="password" value={f.mdp2} onChange={maj('mdp2')} autoComplete="new-password" required /></label>
      {!configure && <label className="case"><input type="checkbox" checked={partage} onChange={(ev) => setPartage(ev.target.checked)} /> {t('as_partager')}</label>}
      <div className="actions">
        {onRetour && <button type="button" onClick={onRetour}>{t('as_retour')}</button>}
        <button className="primaire" type="submit" disabled={enCours}>{t('as_creer')}</button>
      </div>
    </form>
  );
}

function Poste({ onPoste, onRetour }: { onPoste: () => void; onRetour: () => void }) {
  const t = useT();
  const [liste, setListe] = useState<Serveur[] | null>(null);
  const [manuel, setManuel] = useState('');
  const [e, setE] = useState('');
  const chercher = useCallback(() => { setListe(null); window.gc!.chercherServeurs().then(setListe).catch(() => setListe([])); }, []);
  useEffect(() => { chercher(); }, [chercher]);
  const relier = async (url: string) => {
    setE('');
    const test = await window.gc!.testerServeur(url);
    if (test.erreur) { setE(test.erreur); return; }
    const r = await window.gc!.configurer({ role: 'poste', serveur: url, empreinte: test.ok!.empreinte });
    if (r.erreur) setE(r.erreur); else onPoste();
  };
  return (
    <div className="grille-form">
      <Erreur texte={e} />
      {liste === null && <p className="doux">{t('as_recherche')}</p>}
      {liste?.map((s) => (
        <button key={s.url} className="choix" onClick={() => relier(s.url)}><strong>{s.nom || s.url}</strong><span>{s.url}{s.version ? ` · v${s.version}` : ''}{s.empreinte ? ` · ${t('as_empreinte')} ${s.empreinte.split(':').slice(0, 4).join(':')}` : ''}</span></button>
      ))}
      {liste?.length === 0 && <p className="doux">{t('as_aucun')}</p>}
      <label className="champ"><span>{t('as_adresse')}</span><input value={manuel} onChange={(ev) => setManuel(ev.target.value)} dir="ltr" /></label>
      <div className="actions">
        <button type="button" onClick={onRetour}>{t('as_retour')}</button>
        <button type="button" onClick={chercher}>{t('as_encore')}</button>
        <button className="primaire" type="button" disabled={!manuel.trim()} onClick={() => relier(normaliser(manuel))}>{t('as_relier')}</button>
      </div>
    </div>
  );
}

/** Poste dont la version diffère de celle du serveur : mise à jour téléchargée depuis le serveur. */
export function MiseAJour({ dem, onChanger }: { dem: Demarrage; onChanger: () => void }) {
  const t = useT();
  const [e, setE] = useState('');
  const [attente, setAttente] = useState(false);
  const lancer = async () => {
    setE(''); setAttente(true);
    const r = await window.gc!.installerMiseAJour();
    if (r.erreur) { setE(r.erreur); setAttente(false); }
  };
  return (
    <div className="connexion">
      <div className="assistant">
        <Marque grand />
        <h1>{t('as_maj_titre')}</h1>
        <p>{t('as_maj_texte').replace('{l}', dem.version).replace('{s}', dem.etat?.versionServeur || '?')}</p>
        <Erreur texte={e} />
        <div className="actions">
          <button type="button" onClick={onChanger}>{t('as_changer')}</button>
          <button className="primaire" type="button" disabled={attente} onClick={lancer}>{attente ? t('as_maj_encours') : t('as_maj_bouton')}</button>
        </div>
      </div>
    </div>
  );
}

/** Connexion au compte Jana : active la licence du client, ou ouvre la démonstration (identifiant demo, mot de passe demo). */
export function Compte({ onSuite, onRetour }: { onSuite: () => void; onRetour?: () => void }) {
  const t = useT();
  const [f, setF] = useState({ identifiant: '', mdp: '' });
  const [e, setE] = useState('');
  const [etat, setEtat] = useState<'' | 'attente' | 'demo' | 'test' | 'restaure'>('');
  const [copie, setCopie] = useState<{ quand: string; taille: number } | null>(null);
  const entrer = async (ev?: React.FormEvent, o = f) => {
    ev?.preventDefault(); setE(''); setEtat('attente');
    const r = await window.gc!.licence.compte(o);
    if (r.erreur) { setE(r.erreur); setEtat(''); return; }
    if (r.demo) { setEtat('demo'); return; }          // Jana redémarre en mode démonstration
    if (!r.test) {                                      // licence activée : une copie en ligne existe-t-elle (réinstallation après une panne) ?
      const d = await window.gc!.sauvegarde.internetDepart().catch(() => ({ ok: null }));
      if (d.ok) { setCopie(d.ok); setEtat(''); return; }
    }
    setEtat(r.test ? 'test' : ''); onSuite();
  };
  const restaurer = async () => { setE(''); setEtat('restaure'); const r = await window.gc!.sauvegarde.restaurerDepart(); if (r.erreur) { setE(r.erreur); setEtat(''); } };
  if (etat === 'demo') return <p className="doux">{t('ac_redemarrage')}</p>;
  if (etat === 'restaure') return <><Erreur texte={e} /><p className="doux">{t('sv_depart_encours')}</p></>;
  if (copie) return (
    <div className="grille-form">
      <h2>{t('sv_depart_titre')}</h2>
      <p className="doux">{t('sv_depart_aide').replace('{d}', copie.quand.slice(0, 16).replace('T', ' '))}</p>
      <Erreur texte={e} />
      <div className="actions"><button onClick={onSuite}>{t('sv_depart_nouveau')}</button><button className="primaire" onClick={restaurer}>{t('sv_depart_restaurer')}</button></div>
    </div>
  );
  return (
    <form onSubmit={entrer} className="grille-form">
      <h2>{t('ac_titre')}</h2>
      <p className="doux">{t('ac_aide')}</p>
      <Erreur texte={e} />
      <label className="champ"><span>{t('ac_identifiant')}</span><input value={f.identifiant} onChange={(ev) => setF({ ...f, identifiant: ev.target.value })} autoFocus autoComplete="username" required /></label>
      <label className="champ"><span>{t('mdp')}</span><input type="password" value={f.mdp} onChange={(ev) => setF({ ...f, mdp: ev.target.value })} autoComplete="current-password" required /></label>
      <div className="actions">
        {onRetour && <button type="button" onClick={onRetour}>{t('as_retour')}</button>}
        <button type="button" onClick={() => entrer(undefined, { identifiant: 'demo', mdp: 'demo' })} disabled={etat === 'attente'}>{t('ac_demo')}</button>
        <button className="primaire" type="submit" disabled={etat === 'attente'}>{t('connexion')}</button>
      </div>
      <p className="doux petit">{t('ac_demo_aide')}</p>
    </form>
  );
}
