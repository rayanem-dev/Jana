import { useEffect, useState } from 'react';
import { appel } from './api';
import { Ctx, useT, type Langue } from './i18n';
import Accueil from './pages/Accueil';
import Articles from './pages/Articles';
import Caisse from './pages/Caisse';
import Documents from './pages/Documents';
import Parametres from './pages/Parametres';
import Stock from './pages/Stock';
import Tiers from './pages/Tiers';
import Tresorerie from './pages/Tresorerie';
import { Erreur, msg } from './ui';

type User = { id: number; login: string; nom?: string; role: string };
type Page = 'accueil' | 'caisse' | 'ventes' | 'achats' | 'articles' | 'clients' | 'fournisseurs' | 'stock' | 'tresorerie' | 'parametres';

const lire = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const ecrire = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignoré */ } };

export default function App() {
  const [langue, setLangueEtat] = useState<Langue>(lire('gc_langue', 'fr') as Langue);
  const [theme, setThemeEtat] = useState(lire('gc_theme', 'clair'));
  const setLangue = (l: Langue) => { setLangueEtat(l); ecrire('gc_langue', l); };
  const setTheme = (x: string) => { setThemeEtat(x); ecrire('gc_theme', x); };
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => { document.documentElement.dir = langue === 'ar' ? 'rtl' : 'ltr'; document.documentElement.lang = langue; }, [langue]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { appel<User | null>('session').then(setUser).catch(() => setUser(null)); }, []);

  return (
    <Ctx.Provider value={{ langue, setLangue }}>
      {user === undefined ? null : user ? <Coque user={user} onSortie={() => setUser(null)} theme={theme} setTheme={setTheme} /> : <Connexion onUser={setUser} />}
    </Ctx.Provider>
  );
}

function Connexion({ onUser }: { onUser: (u: User) => void }) {
  const t = useT();
  const [login, setLogin] = useState('');
  const [mdp, setMdp] = useState('');
  const [e, setE] = useState('');
  const entrer = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try { onUser(await appel<User>('login', { login, mdp })); } catch (x) { setE(msg(x)); }
  };
  return (
    <div className="connexion">
      <form onSubmit={entrer}>
        <h1>{t('app')}</h1>
        <Erreur texte={e} />
        <label className="champ"><span>{t('login')}</span><input value={login} onChange={(ev) => setLogin(ev.target.value)} autoFocus autoComplete="username" /></label>
        <label className="champ"><span>{t('mdp')}</span><input type="password" value={mdp} onChange={(ev) => setMdp(ev.target.value)} autoComplete="current-password" /></label>
        <button className="primaire" type="submit">{t('connexion')}</button>
      </form>
    </div>
  );
}

const MENU: { page: Page; cle: string; roles: string[] }[] = [
  { page: 'accueil', cle: 'accueil', roles: ['admin', 'ventes', 'achats', 'tresorerie'] },
  { page: 'caisse', cle: 'caisse_pos', roles: ['admin', 'ventes', 'caissier'] },
  { page: 'ventes', cle: 'ventes', roles: ['admin', 'ventes', 'caissier'] },
  { page: 'achats', cle: 'achats', roles: ['admin', 'achats', 'stock'] },
  { page: 'clients', cle: 'clients', roles: ['admin', 'ventes', 'tresorerie', 'caissier'] },
  { page: 'fournisseurs', cle: 'fournisseurs', roles: ['admin', 'achats', 'tresorerie'] },
  { page: 'articles', cle: 'articles', roles: ['admin', 'ventes', 'achats', 'stock', 'caissier'] },
  { page: 'stock', cle: 'stock', roles: ['admin', 'ventes', 'stock'] },
  { page: 'tresorerie', cle: 'tresorerie', roles: ['admin', 'ventes', 'tresorerie'] },
  { page: 'parametres', cle: 'parametres', roles: ['*'] },
];

function Coque({ user, onSortie, theme, setTheme }: { user: User; onSortie: () => void; theme: string; setTheme: (t: string) => void }) {
  const t = useT();
  const [page, setPage] = useState<Page>(['caissier', 'stock'].includes(user.role) ? (user.role === 'caissier' ? 'caisse' : 'stock') : 'accueil');
  const menu = MENU.filter((m) => m.roles.includes('*') || m.roles.includes(user.role));
  return (
    <div className="appli">
      <nav className="lateral" aria-label="Navigation">
        <div className="logo">{t('app')}</div>
        {menu.map((m) => <button key={m.page} className={page === m.page ? 'actif' : ''} aria-current={page === m.page ? 'page' : undefined} onClick={() => setPage(m.page)}>{t(m.cle)}</button>)}
        <div className="espace" />
        <div className="utilisateur">{user.nom || user.login} · {user.role}</div>
        <button onClick={async () => { await appel('logout'); onSortie(); }}>{t('deconnexion')}</button>
      </nav>
      <main className="principal">
        {page === 'accueil' && <Accueil />}
        {page === 'caisse' && <Caisse role={user.role} />}
        {page === 'ventes' && <Documents domaine="V" />}
        {page === 'achats' && <Documents domaine="A" />}
        {page === 'clients' && <Tiers genre="C" />}
        {page === 'fournisseurs' && <Tiers genre="F" />}
        {page === 'articles' && <Articles />}
        {page === 'stock' && <Stock />}
        {page === 'tresorerie' && <Tresorerie />}
        {page === 'parametres' && <Parametres theme={theme} setTheme={setTheme} role={user.role} />}
      </main>
    </div>
  );
}
