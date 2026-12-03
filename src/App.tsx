import { useCallback, useEffect, useState } from 'react';
import { appel, type Demarrage } from './api';
import Assistant, { Compte, Marque, MiseAJour, SelecteurLangue } from './Assistant';
import Bandeau, { CompteARebours, useEssai } from './Bandeau';
import { Ctx, useT, type Langue } from './i18n';
import Accueil from './pages/Accueil';
import Articles from './pages/Articles';
import Caisse from './pages/Caisse';
import Achats from './pages/Achats';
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
  const [phase, setPhase] = useState<'chargement' | 'assistant' | 'maj' | 'verrou' | 'connexion'>('chargement');
  const [dem, setDem] = useState<Demarrage | null>(null);
  // Application de bureau : rôle de ce PC (principal / poste) ; premier démarrage → assistant.
  const demarrer = useCallback(async () => {
    if (!window.gc) { setPhase('connexion'); return; }
    const d = await window.gc.demarrage();
    setDem(d);
    if (!d.role) { setPhase('assistant'); return; }
    if (d.role === 'poste' && d.etat?.versionDifferente) { setPhase('maj'); return; }
    if (d.role === 'principal' && !(await appel<{ configure: boolean }>('installation_etat')).configure) { setPhase('assistant'); return; }
    // PC principal déjà configuré : un PC qui n'a jamais été activé (ou dont le jeton a disparu) est verrouillé dès
    // le démarrage, sans délai d'évaluation — l'assistant gère déjà ce cas pour une toute nouvelle installation.
    if (d.role === 'principal') {
      try { const e = await window.gc.licence.etat(); if (e.protegee && e.etat === 'verrouillee') { setPhase('verrou'); return; } } catch { /* pas de blocage si l'état est indisponible */ }
    }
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
        : phase === 'verrou' ? <Verrou onSuite={() => void demarrer()} />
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
  // Indicateur « mise à jour disponible » sur la page de démarrage (demande du 27/11) ; même état que Paramètres → Mises à jour.
  const [majDispo, setMajDispo] = useState('');
  useEffect(() => { window.gc?.maj.etat().then((s) => setMajDispo(s.disponible && s.version ? s.version : '')).catch(() => {}); }, []);
  const entrer = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try { onUser(await appel<User>('login', { login, mdp })); } catch (x) {
      // Connexion unique : si l'identifiant n'est pas un compte du magasin, on essaie le compte Jana (démonstration, ou activation
      // de la licence tant que ce PC n'est pas activé). Les identifiants du magasin ne sont jamais envoyés quand la licence est active.
      const jana = window.gc?.licence;
      if (jana && !essai && dem?.role !== 'poste' && login.trim() && mdp) {
        const demo = login.trim().toLowerCase() === 'demo' && mdp === 'demo';
        let aActiver = demo;
        if (!demo) { try { const e = await jana.etat(); aActiver = e.protegee && !['active', 'tolerance', 'non_protegee', 'demo'].includes(e.etat); } catch { /* aucune activation possible */ } }
        if (aActiver) {
          setE(''); setInfo(t('ac_verification'));
          const r = await jana.compte({ identifiant: login.trim(), mdp });
          if (r.demo) { setInfo(t('ac_redemarrage')); return; }
          if (r.ok && !r.test) { setInfo(`${t('ac_active')}${r.client ? ` (${r.client})` : ''}`); return; }
          setInfo('');
          if (r.erreur && !demo) { setE(`${msg(x)} — ${r.erreur}`); return; }
        }
      }
      // Poste connecté à un PC principal verrouillé (jamais activé, ou jeton disparu) : message clair plutôt que
      // l'erreur brute du noyau, qui parle d'« activer votre compte » — ce qui n'a de sens que sur le principal.
      if (dem?.role === 'poste' && msg(x).includes('Aucune licence activée')) { setE(t('verrou_poste')); return; }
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
        <p className="doux petit version">{t('version')} {dem?.version || __APP_VERSION__}</p>
        {majDispo && <p className="doux petit">⚠️ {t('mj_disponible')} : v{majDispo}</p>}
        {window.gc && (
          <button type="button" className="afficheur-prix" title={t('afficheur_prix')}
            onClick={async () => { const r = await window.gc!.prixPleinEcran(); if (r.erreur) alert(r.erreur); }}>
            🏷️ {t('afficheur_prix')}
          </button>
        )}
        {dem?.role === 'poste' && dem.etat && !dem.etat.joignable && <Erreur texte={dem.etat.erreur || ''} />}
        {dem?.role === 'poste' && (
          <p className="doux petit">{t('as_serveur')} : <code>{dem.serveur}</code>{' '}
            <button type="button" className="lien" onClick={async () => { if (confirm(t('as_changer_q'))) { await window.gc!.changerServeur(); onChanger(); } }}>{t('as_changer')}</button></p>
        )}
      </form>
    </div>
  );
}

// PC principal jamais activé (ou dont le jeton a disparu) : verrouillé dès le démarrage, aucune évaluation gratuite.
// Même formulaire que l'assistant (compte Jana ou démonstration 20 min) ; onSuite relance le démarrage une fois activé.
function Verrou({ onSuite }: { onSuite: () => void }) {
  const t = useT();
  return (
    <div className="connexion">
      <div className="assistant">
        <SelecteurLangue />
        <Marque grand />
        <h1>{t('verrou_titre')}</h1>
        <p className="doux">{t('verrou_texte')}</p>
        <Compte onSuite={onSuite} />
      </div>
    </div>
  );
}

// Accès de l'utilisateur connecté (menus par profil, réglables utilisateur par utilisateur : Paramètres → Utilisateurs).
type Acces = { admin: boolean; modules: Record<string, 'aucun' | 'lecture' | 'complet'>; droits: Record<string, boolean> };
const a = (x: Acces, m: string) => !!x.modules[m] && x.modules[m] !== 'aucun';
// Chaque entrée : module à activer (éditions Jana / Bayan) et règle d'accès du profil.
const MENU: { page: Page; cle: string; ok: (x: Acces) => boolean; module?: string }[] = [
  { page: 'accueil', cle: 'accueil', ok: (x) => a(x, 'tableau') && !!x.droits.voir_ca },
  { page: 'caisse', cle: 'caisse_pos', ok: (x) => a(x, 'caisse'), module: 'caisse' },
  { page: 'ventes', cle: 'ventes', ok: (x) => a(x, 'ventes'), module: 'ventes' },
  { page: 'achats', cle: 'achats', ok: (x) => a(x, 'achats'), module: 'achats' },
  { page: 'clients', cle: 'clients', ok: (x) => a(x, 'tiers'), module: 'ventes' },
  { page: 'fournisseurs', cle: 'fournisseurs', ok: (x) => a(x, 'tiers') && (a(x, 'achats') || a(x, 'tresorerie')), module: 'achats' },
  { page: 'autres', cle: 'autres_tiers', ok: (x) => a(x, 'autres_tiers') },
  { page: 'articles', cle: 'articles', ok: (x) => a(x, 'articles') },
  { page: 'stock', cle: 'stock', ok: (x) => a(x, 'stock'), module: 'stock' },
  { page: 'tresorerie', cle: 'tresorerie', ok: (x) => a(x, 'tresorerie'), module: 'tresorerie' },
  { page: 'rapports', cle: 'rapports', ok: (x) => a(x, 'rapports') },
  { page: 'parametres', cle: 'parametres', ok: () => true },
];

function Coque({ user, onSortie, theme, setTheme }: { user: User; onSortie: () => void; theme: string; setTheme: (t: string) => void }) {
  const t = useT();
  const [modules, setModules] = useState<string[]>([]);
  const [droits, setDroits] = useState<Record<string, boolean>>({});
  const chargerModules = useCallback(() => { appel<{ actifs: string[] }>('modules_lire').then((m) => setModules(m.actifs)).catch(() => undefined); }, []);
  useEffect(() => { chargerModules(); appel<Record<string, boolean>>('mes_droits').then(setDroits).catch(() => undefined); }, [chargerModules]);
  const [acces, setAcces] = useState<Acces | null>(null);
  useEffect(() => { appel<Acces>('mon_acces').then(setAcces).catch(() => undefined); }, [user.id]);
  const menu = acces ? MENU.filter((m) => m.ok(acces) && (!m.module || modules.includes(m.module))) : [];
  const [page, setPage] = useState<Page>('accueil');
  const [choisi, setChoisi] = useState(false);
  useEffect(() => {   // page de départ : le tableau de bord s'il est permis, sinon le premier menu du profil
    if (choisi || !acces || !modules.length) return;
    setChoisi(true);
    const premier = user.role === 'caissier' && menu.some((m) => m.page === 'caisse') ? 'caisse' : (menu[0]?.page ?? 'parametres');
    setPage(menu.some((m) => m.page === 'accueil') ? 'accueil' : premier);
  }, [acces, modules, choisi]); // eslint-disable-line react-hooks/exhaustive-deps
  const [achatsOnglet, setAchatsOnglet] = useState<'documents' | 'acommander' | null>(null);   // « À commander » ouvert depuis le Stock
  const [cmdFourn, setCmdFourn] = useState<number | null>(null);   // « Nouvelle commande » lancée depuis un fournisseur
  return (
    <AppCtx.Provider value={{ modules, droits, user: { nom: user.nom, login: user.login, role: user.role } }}>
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
          {page === 'achats' && <Achats commande={cmdFourn} onCommandeOuverte={() => setCmdFourn(null)} ongletDepart={achatsOnglet} onOngletDepart={() => setAchatsOnglet(null)} />}
          {page === 'clients' && <Tiers genre="C" />}
          {page === 'fournisseurs' && <Tiers genre="F" onCommander={(id) => { setCmdFourn(id); setPage('achats'); }} />}
          {page === 'autres' && <Tiers genre="X" />}
          {page === 'articles' && <Articles />}
          {page === 'stock' && <Stock onAllerAchats={() => { setAchatsOnglet('acommander'); setPage('achats'); }} />}
          {page === 'tresorerie' && <Tresorerie />}
          {page === 'rapports' && <Rapports />}
          {page === 'parametres' && <Parametres theme={theme} setTheme={setTheme} role={user.role} onModules={chargerModules} />}
        </main>
      </div>
    </AppCtx.Provider>
  );
}
