import { useCallback, useEffect, useState } from 'react';
import { appel, type Demarrage } from './api';
import Assistant, { Marque, MiseAJour, SelecteurLangue } from './Assistant';
import Bandeau, { CompteARebours, useEssai } from './Bandeau';
import { Ctx, useT, type Langue } from './i18n';
import Accueil from './pages/Accueil';
import Articles from './pages/Articles';
import Caisse from './pages/Caisse';
import Documents from './pages/Documents';
import Parametres from './pages/Parametres';
import Rapports from './pages/Rapports';
import Stock from './pages/Stock';
import Tiers from './pages/Tiers';
import Tresorerie from './pages/Tresorerie';
import { AppCtx, Erreur, msg } from './ui';

type User = { id: number; login: string; nom?: string; role: string };
type Page = 'accueil' | 'caisse' | 'ventes' | 'achats' | 'articles' | 'clients' | 'fournisseurs' | 'autres' | 'stock' | 'tresorerie' | 'rapports' | 'parametres';

const lire = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const ecrire = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignoré */ } };

export default function App() {
  const [langue, setLangueEtat] = useState<Langue>(lire('gc_langue', 'fr') as Langue);
  const [theme, setThemeEtat] = useState(lire('gc_theme', 'clair'));
  const setLangue = (l: Langue) => { setLangueEtat(l); ecrire('gc_langue', l); };
  const setTheme = (x: string) => { setThemeEtat(x); ecrire('gc_theme', x); };
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [phase, setPhase] = useState<'chargement' | 'assistant' | 'maj' | 'connexion'>('chargement');
  const [dem, setDem] = useState<Demarrage | null>(null);
  // Application de bureau : rôle de ce PC (principal / poste) ; premier démarrage → assistant.
  const demarrer = useCallback(async () => {
    if (!window.gc) { setPhase('connexion'); return; }
    const d = await window.gc.demarrage();
    setDem(d);
    if (!d.role) { setPhase('assistant'); return; }
    if (d.role === 'poste' && d.etat?.versionDifferente) { setPhase('maj'); return; }
    if (d.role === 'principal' && !(await appel<{ configure: boolean }>('installation_etat')).configure) { setPhase('assistant'); return; }
    setPhase('connexion');
  }, []);
  useEffect(() => { demarrer().catch(() => setPhase('connexion')); }, [demarrer]);

  useEffect(() => { document.documentElement.dir = langue === 'ar' ? 'rtl' : 'ltr'; document.documentElement.lang = langue; document.title = 'Jana / جنى'; }, [langue]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (phase === 'connexion') appel<User | null>('session').then(setUser).catch(() => setUser(null)); }, [phase]);

  return (
    <Ctx.Provider value={{ langue, setLangue }}>
      {phase === 'chargement' ? null
        : phase === 'maj' && dem ? <MiseAJour dem={dem} onChanger={async () => { await window.gc!.changerServeur(); setUser(undefined); void demarrer(); }} />
        : phase === 'assistant' && dem ? <Assistant dem={dem} onUser={(u) => { setUser(u); setPhase('connexion'); void demarrer(); }} onPoste={() => { setUser(undefined); void demarrer(); }} />
        : user === undefined ? null
        : user ? <Coque user={user} onSortie={() => setUser(null)} theme={theme} setTheme={setTheme} />
        : <Connexion onUser={setUser} dem={dem} onChanger={() => { setUser(undefined); void demarrer(); }} />}
    </Ctx.Provider>
  );
}

function Connexion({ onUser, dem, onChanger }: { onUser: (u: User) => void; dem: Demarrage | null; onChanger: () => void }) {
  const t = useT();
  const [login, setLogin] = useState('');
  const essai = useEssai();
  const [mdp, setMdp] = useState('');
  const [e, setE] = useState('');
  const [info, setInfo] = useState('');
  const entrer = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try { onUser(await appel<User>('login', { login, mdp })); } catch (x) {
      // demo / demo : ouvre la démonstration (base fictive en mémoire, sans toucher aux vraies données), comme dans l'assistant
      if (login.trim().toLowerCase() === 'demo' && mdp === 'demo' && !essai && dem?.role !== 'poste' && window.gc?.licence) {
        setE('');
        const r = await window.gc.licence.compte({ identifiant: 'demo', mdp: 'demo' });
        if (r.demo) { setInfo(t('ac_redemarrage')); return; }
        setE(r.erreur || msg(x)); return;
      }
      setE(msg(x));
    }
  };
  return (
    <div className="connexion">
      <form onSubmit={entrer}>
        <SelecteurLangue />
        <Marque grand />
        <p className="slogan">{t('slogan')}</p>
        {essai && <><CompteARebours reste={essai.reste} licenceDemo={essai.licenceDemo} /><p className="doux petit">{t('essai_acces')}</p></>}
        <Erreur texte={e} />
        {info && <p className="doux">{info}</p>}
        <label className="champ"><span>{t('login')}</span><input value={login} onChange={(ev) => setLogin(ev.target.value)} autoFocus autoComplete="username" /></label>
        <label className="champ"><span>{t('mdp')}</span><input type="password" value={mdp} onChange={(ev) => setMdp(ev.target.value)} autoComplete="current-password" /></label>
        <button className="primaire" type="submit">{t('connexion')}</button>
        {dem?.role === 'poste' && dem.etat && !dem.etat.joignable && <Erreur texte={dem.etat.erreur || ''} />}
        {dem?.role === 'poste' && (
          <p className="doux petit">{t('as_serveur')} : <code>{dem.serveur}</code>{' '}
            <button type="button" className="lien" onClick={async () => { if (confirm(t('as_changer_q'))) { await window.gc!.changerServeur(); onChanger(); } }}>{t('as_changer')}</button></p>
        )}
      </form>
    </div>
  );
}

// Chaque entrée : module à activer (éditions Jana / Bayan) et profils concernés.
const MENU: { page: Page; cle: string; roles: string[]; module?: string }[] = [
  { page: 'accueil', cle: 'accueil', roles: ['admin', 'ventes', 'achats', 'tresorerie'] },
  { page: 'caisse', cle: 'caisse_pos', roles: ['admin', 'ventes', 'caissier'], module: 'caisse' },
  { page: 'ventes', cle: 'ventes', roles: ['admin', 'ventes', 'caissier'], module: 'ventes' },
  { page: 'achats', cle: 'achats', roles: ['admin', 'achats', 'stock'], module: 'achats' },
  { page: 'clients', cle: 'clients', roles: ['admin', 'ventes', 'tresorerie', 'caissier'], module: 'ventes' },
  { page: 'fournisseurs', cle: 'fournisseurs', roles: ['admin', 'achats', 'tresorerie'], module: 'achats' },
  { page: 'autres', cle: 'autres_tiers', roles: ['admin', 'ventes'] },
  { page: 'articles', cle: 'articles', roles: ['admin', 'ventes', 'achats', 'stock', 'caissier'] },
  { page: 'stock', cle: 'stock', roles: ['admin', 'ventes', 'stock'], module: 'stock' },
  { page: 'tresorerie', cle: 'tresorerie', roles: ['admin', 'ventes', 'tresorerie'], module: 'tresorerie' },
  { page: 'rapports', cle: 'rapports', roles: ['admin', 'ventes', 'achats', 'stock'] },
  { page: 'parametres', cle: 'parametres', roles: ['admin', 'ventes', 'caissier', 'achats', 'tresorerie', 'stock'] },
];

function Coque({ user, onSortie, theme, setTheme }: { user: User; onSortie: () => void; theme: string; setTheme: (t: string) => void }) {
  const t = useT();
  const [modules, setModules] = useState<string[]>([]);
  const [droits, setDroits] = useState<Record<string, boolean>>({});
  const chargerModules = useCallback(() => { appel<{ actifs: string[] }>('modules_lire').then((m) => setModules(m.actifs)).catch(() => undefined); }, []);
  useEffect(() => { chargerModules(); appel<Record<string, boolean>>('mes_droits').then(setDroits).catch(() => undefined); }, [chargerModules]);
  const menu = MENU.filter((m) => m.roles.includes(user.role) && (!m.module || modules.includes(m.module)));
  const depart: Page = user.role === 'caissier' ? 'caisse' : user.role === 'stock' ? 'stock' : 'accueil';
  const [page, setPage] = useState<Page>(depart);
  return (
    <AppCtx.Provider value={{ modules, droits }}>
      <div className="appli">
        <nav className="lateral" aria-label="Navigation">
          <div className="logo"><Marque /></div>
          {menu.map((m) => <button key={m.page} className={page === m.page ? 'actif' : ''} aria-current={page === m.page ? 'page' : undefined} onClick={() => setPage(m.page)}>{t(m.cle)}</button>)}
          <div className="espace" />
          <div className="utilisateur">{user.nom || user.login} · {user.role}</div>
          <button onClick={async () => { await appel('logout'); onSortie(); }}>{t('deconnexion')}</button>
        </nav>
        <main className="principal">
          <Bandeau onReconnecter={async () => { await appel('logout'); onSortie(); }} />
          {page === 'accueil' && <Accueil />}
          {page === 'caisse' && <Caisse role={user.role} />}
          {page === 'ventes' && <Documents domaine="V" />}
          {page === 'achats' && <Documents domaine="A" />}
          {page === 'clients' && <Tiers genre="C" />}
          {page === 'fournisseurs' && <Tiers genre="F" />}
          {page === 'autres' && <Tiers genre="X" />}
          {page === 'articles' && <Articles />}
          {page === 'stock' && <Stock />}
          {page === 'tresorerie' && <Tresorerie />}
          {page === 'rapports' && <Rapports />}
          {page === 'parametres' && <Parametres theme={theme} setTheme={setTheme} role={user.role} onModules={chargerModules} />}
        </main>
      </div>
    </AppCtx.Provider>
  );
}
