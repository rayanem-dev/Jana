import { useEffect, useState } from 'react';
import { appel, estBureau, type Poste, type Reseau } from '../api';
import { useLangue, useT } from '../i18n';
import { Case, Champ, Erreur, Modal, Onglets, Table, msg, useCharge } from '../ui';
import Promotions from './Promotions';

type U = { id?: number; login: string; nom?: string; role: string; actif: number; mdp?: string };
type Cloture = { annee: number; mois: number; domaine: string };
type Mods = { edition: string; actifs: string[]; tous: string[]; editions: string[] };
const ROLES = ['admin', 'ventes', 'caissier', 'achats', 'tresorerie', 'stock'];
const DROITS = ['marges', 'modif_prix', 'annuler_ticket', 'supprimer_doc', 'remise_haute', 'prix_bas', 'modifier_clotures'];

export default function Parametres({ theme, setTheme, role, onModules }: { theme: string; setTheme: (t: string) => void; role: string; onModules: () => void }) {
  const t = useT();
  const { langue, setLangue } = useLangue();
  const admin = role === 'admin';
  const [onglet, setOnglet] = useState('general');
  const [p, setP] = useState<Record<string, string>>({});
  const [msgOk, setMsgOk] = useState('');
  const [e, setE] = useState('');
  const [mdp, setMdp] = useState({ ancien: '', nouveau: '' });
  useEffect(() => { if (admin) appel('parametres_lire').then(setP).catch((x) => setE(msg(x))); }, [admin]);
  const info = (m: string) => { setMsgOk(m); setTimeout(() => setMsgOk(''), 3000); };
  const champ = (k: string, lib: string, type = 'text') => <Champ label={lib}><input type={type} step="any" value={p[k] ?? ''} onChange={(ev) => setP({ ...p, [k]: ev.target.value })} /></Champ>;
  const bool = (k: string, lib: string) => <Case label={lib} valeur={p[k] === '1'} onChange={(v) => setP({ ...p, [k]: v ? '1' : '0' })} />;
  const sauverParams = async () => { try { await appel('parametres_ecrire', p); setE(''); info('✓'); } catch (x) { setE(msg(x)); } };
  const changerMdp = async () => { try { await appel('users_changer_mdp', mdp); setMdp({ ancien: '', nouveau: '' }); setE(''); info('✓'); } catch (x) { setE(msg(x)); } };

  const onglets = [{ cle: 'general', titre: t('onglet_general') }, ...(admin ? [{ cle: 'societe', titre: t('societe') }, { cle: 'calculs', titre: t('marges_defaut') }, { cle: 'caisse', titre: t('caisse_pos') }, { cle: 'utilisateurs', titre: t('utilisateurs') }, { cle: 'clotures', titre: t('clotures') }, { cle: 'edition', titre: t('edition') }, { cle: 'reseau', titre: t('reseau') }] : [])];
  const barreSauver = <div className="pied" style={{ marginTop: 10 }}><button className="primaire" onClick={sauverParams}>{t('enregistrer')}</button></div>;

  return (
    <>
      <div className="entete"><h1>{t('parametres')}</h1>{msgOk && <span className="etiquette ok">{msgOk}</span>}</div>
      <Erreur texte={e} />
      <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />
      {onglet === 'general' && (
        <>
          <div className="graphe" style={{ marginBottom: 16 }}>
            <h3>{t('langue')}</h3>
            <div className="grille">
              <Champ label={t('langue')}><select value={langue} onChange={(ev) => setLangue(ev.target.value as 'fr' | 'ar')}><option value="fr">Français</option><option value="ar">العربية</option></select></Champ>
              <Champ label={t('theme')}><input type="checkbox" checked={theme === 'sombre'} onChange={(ev) => setTheme(ev.target.checked ? 'sombre' : 'clair')} /></Champ>
            </div>
          </div>
          <div className="graphe">
            <h3>{t('changer_mdp')}</h3>
            <div className="grille">
              <Champ label={t('ancien_mdp')}><input type="password" autoComplete="current-password" value={mdp.ancien} onChange={(ev) => setMdp({ ...mdp, ancien: ev.target.value })} /></Champ>
              <Champ label={t('nouveau_mdp')}><input type="password" autoComplete="new-password" value={mdp.nouveau} onChange={(ev) => setMdp({ ...mdp, nouveau: ev.target.value })} /></Champ>
            </div>
            <div className="pied" style={{ marginTop: 10 }}><button onClick={changerMdp}>{t('enregistrer')}</button></div>
          </div>
        </>
      )}
      {admin && onglet === 'societe' && (
        <div className="graphe">
          <div className="grille">
            {champ('societe_nom', t('nom'))}{champ('societe_adresse', t('adresse'))}{champ('societe_tel', t('tel'))}{champ('societe_mf', t('nif'))}
            {champ('societe_rc', t('rc'))}{champ('societe_ai', t('ai'))}{champ('societe_nis', t('nis'))}{champ('devise', 'Devise')}
            <Champ label={t('modele_facture_def')}><select value={p.modele_facture ?? '1'} onChange={(ev) => setP({ ...p, modele_facture: ev.target.value })}>{[1, 2, 3].map((m) => <option key={m} value={m}>{t(`modele${m}`)}</option>)}</select></Champ>
            {bool('stock_negatif', t('stock_negatif'))}
          </div>
          <div className="pied" style={{ marginTop: 10 }}>{estBureau() && <button onClick={async () => { const r = await window.gc!.sauvegarder(); if (r.erreur) setE(r.erreur); else if (r.ok) info(r.fichier ?? '✓'); }}>{t('sauvegarde')}</button>}<button className="primaire" onClick={sauverParams}>{t('enregistrer')}</button></div>
        </div>
      )}
      {admin && onglet === 'calculs' && (
        <div className="graphe">
          <h3>{t('timbre')}</h3>
          <div className="grille">{champ('timbre_tranche1', t('timbre_t1'), 'number')}{champ('timbre_autres', t('timbre_autres'), 'number')}{champ('timbre_plafond', t('timbre_plafond'), 'number')}{champ('timbre_min', t('timbre_min'), 'number')}</div>
          <h3 style={{ marginTop: 16 }}>{t('marges_defaut')}</h3>
          <div className="grille">{champ('marge_gros', `${t('marge_gros')} %`, 'number')}{champ('marge_detail', `${t('marge_detail')} %`, 'number')}{champ('marge_p3', 'P3 %', 'number')}{champ('marge_p4', 'P4 %', 'number')}{champ('marge_min', `${t('marge_min')} %`, 'number')}{bool('controle_marge_min', t('controle_marge'))}</div>
          <h3 style={{ marginTop: 16 }}>{t('periodes')}</h3>
          <div className="grille">{champ('periode1', '1', 'number')}{champ('periode2', '2', 'number')}{champ('periode3', '3', 'number')}</div>
          <h3 style={{ marginTop: 16 }}>{t('comptes_compta')}</h3>
          <div className="grille">
            {['achat_ht', 'achat_tva', 'achat_timbre', 'achat_ttc', 'vente_ht', 'vente_tva', 'vente_timbre', 'vente_ttc', 'caisse', 'banque'].map((c) => champ(`compte_${c}`, c.replace('_', ' ')))}
          </div>
          {barreSauver}
        </div>
      )}
      {admin && onglet === 'caisse' && (
        <div className="graphe">
          <div className="grille">
            {bool('pos_modif_prix', t('modif_prix_pos'))}{bool('pos_manuel', t('pos_manuel_cfg'))}{champ('pos_remise_max', t('remise_max'), 'number')}{champ('ticket_pied', t('pied_ticket'))}{bool('bloquer_perimes', t('bloquer_perimes'))}
          </div>
          <h3 style={{ marginTop: 16 }}>{t('fidelite')}</h3>
          <div className="grille">{champ('fidelite_val_point', t('fid_val_point'), 'number')}{champ('fidelite_seuil', t('fid_seuil'), 'number')}{champ('fidelite_pct', t('fid_pct'), 'number')}{champ('fidelite_validite', t('fid_validite'), 'number')}</div>
          <h3 style={{ marginTop: 16 }}>{t('balance_cfg')}</h3>
          <div className="grille">{champ('balance_prefixe', t('balance_prefixe'))}<Champ label={t('balance_mode')}><select value={p.balance_mode ?? 'poids'} onChange={(ev) => setP({ ...p, balance_mode: ev.target.value })}><option value="poids">{t('bm_poids')}</option><option value="prix">{t('bm_prix')}</option></select></Champ></div>
          {barreSauver}
          <div style={{ marginTop: 20 }}><Promotions /></div>
        </div>
      )}
      {admin && onglet === 'utilisateurs' && <Utilisateurs />}
      {admin && onglet === 'clotures' && <Clotures />}
      {admin && onglet === 'edition' && <Edition onChange={onModules} />}
      {admin && onglet === 'reseau' && <ReseauPostes />}
    </>
  );
}

function Utilisateurs() {
  const t = useT();
  const [users, rech] = useCharge<(U & { id: number })[]>(() => appel('users_liste'), [], []);
  const [edit, setEdit] = useState<U | null>(null);
  const [droits, setDroits] = useState<Record<string, boolean>>({});
  const [e, setE] = useState('');
  const ouvrir = async (u: U) => {
    setEdit({ ...u, mdp: '' }); setE('');
    if (u.id) { const d = await appel<{ droits: Record<string, boolean> }>('droits_utilisateur', { id: u.id }); setDroits(d.droits); } else setDroits({});
  };
  const sauver = async () => {
    try {
      const id = await appel<number>('users_enregistrer', edit);
      if (edit!.role !== 'admin') await appel('droits_ecrire', { id: edit!.id ?? id, droits });
      setEdit(null); rech();
    } catch (x) { setE(msg(x)); }
  };
  return (
    <>
      <div className="entete"><div className="fin"><button className="primaire" onClick={() => ouvrir({ login: '', role: 'ventes', actif: 1 })}>+ {t('nouveau')}</button></div></div>
      <Table<U & { id: number }> lignes={users} onClick={ouvrir} cols={[
        { titre: t('login'), rendu: (u) => u.login }, { titre: t('nom'), rendu: (u) => u.nom ?? '' }, { titre: t('profil'), rendu: (u) => u.role }, { titre: t('actif'), rendu: (u) => (u.actif ? '✓' : '') },
      ]} />
      {edit && (
        <Modal large titre={t('utilisateurs')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('login')}><input value={edit.login} onChange={(ev) => setEdit({ ...edit, login: ev.target.value })} /></Champ>
            <Champ label={t('nom')}><input value={edit.nom ?? ''} onChange={(ev) => setEdit({ ...edit, nom: ev.target.value })} /></Champ>
            <Champ label={t('profil')}><select value={edit.role} onChange={(ev) => setEdit({ ...edit, role: ev.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Champ>
            <Champ label={t('mdp')}><input type="password" autoComplete="new-password" value={edit.mdp ?? ''} onChange={(ev) => setEdit({ ...edit, mdp: ev.target.value })} placeholder={edit.id ? '••••' : ''} /></Champ>
            <Case label={t('actif')} valeur={edit.actif} onChange={(v) => setEdit({ ...edit, actif: v })} />
          </div>
          {edit.role !== 'admin' && (
            <>
              <h3>{t('droits')}</h3>
              <div className="grille">{DROITS.map((d) => <Case key={d} label={t(`d_${d}`)} valeur={droits[d]} onChange={(v) => setDroits({ ...droits, [d]: !!v })} />)}</div>
            </>
          )}
          <div className="pied"><button onClick={() => setEdit(null)}>{t('annuler')}</button><button className="primaire" onClick={sauver}>{t('enregistrer')}</button></div>
        </Modal>
      )}
    </>
  );
}

function Clotures() {
  const t = useT();
  const an = new Date().getFullYear();
  const [annee, setAnnee] = useState(an);
  const [mois, setMois] = useState(new Date().getMonth() + 1);
  const [dom, setDom] = useState('*');
  const [liste, rech, err] = useCharge<Cloture[]>(() => appel('cloture_liste', { annee }), [annee], []);
  const [e, setE] = useState('');
  const agir = async (m: string, a: object) => { try { await appel(m, a); setE(''); rech(); } catch (x) { setE(msg(x)); } };
  return (
    <div className="graphe">
      <Erreur texte={e || err} />
      <div className="grille" style={{ alignItems: 'end' }}>
        <Champ label={t('annee')}><input type="number" value={annee} onChange={(ev) => setAnnee(Number(ev.target.value))} /></Champ>
        <Champ label={t('mois')}><select value={mois} onChange={(ev) => setMois(Number(ev.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></Champ>
        <Champ label={t('type')}><select value={dom} onChange={(ev) => setDom(ev.target.value)}><option value="*">{t('ventes_achats')}</option><option value="V">{t('ventes')}</option><option value="A">{t('achats')}</option></select></Champ>
        <button onClick={() => agir('cloture_fermer', { annee, mois, domaine: dom })}>{t('fermer_mois')}</button>
        <button onClick={() => agir('cloture_ouvrir', { annee, mois, domaine: dom })}>{t('rouvrir')}</button>
        <button className="danger" onClick={() => confirm(`${t('exercice')} ${annee} ?`) && agir('exercice_cloturer', { annee })}>{t('exercice')}</button>
      </div>
      <Table<Cloture & { id?: number }> lignes={liste} cols={[{ titre: t('annee'), rendu: (c) => c.annee }, { titre: t('mois'), rendu: (c) => c.mois }, { titre: t('type'), rendu: (c) => (c.domaine === 'V' ? t('ventes') : t('achats')) }]} />
    </div>
  );
}

function Edition({ onChange }: { onChange: () => void }) {
  const t = useT();
  const [m, rech] = useCharge<Mods | null>(() => appel('modules_lire'), [], null);
  const [sel, setSel] = useState<string[] | null>(null);
  const [e, setE] = useState('');
  if (!m) return null;
  const actifs = sel ?? m.actifs;
  const appliquer = async (arg: object) => { try { await appel('modules_ecrire', arg); setSel(null); setE(''); rech(); onChange(); } catch (x) { setE(msg(x)); } };
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <div className="grille" style={{ alignItems: 'end' }}>
        <Champ label={t('edition')}><input readOnly value={m.edition} /></Champ>
        {m.editions.map((ed) => <button key={ed} onClick={() => appliquer({ edition: ed })}>{t(`ed_${ed}`)}</button>)}
      </div>
      <h3 style={{ marginTop: 16 }}>{t('modules')}</h3>
      <div className="grille">{m.tous.map((x) => <Case key={x} label={t(`mod_${x}`)} valeur={actifs.includes(x)} onChange={(v) => setSel(v ? [...actifs, x] : actifs.filter((y) => y !== x))} />)}</div>
      <div className="pied" style={{ marginTop: 10 }}><button className="primaire" disabled={!sel} onClick={() => appliquer({ modules: sel })}>{t('enregistrer')}</button></div>
    </div>
  );
}

function ReseauPostes() {
  const t = useT();
  const [etat, setEtat] = useState<Reseau>({ actif: false, port: 0, urls: [] });
  const [postes, setPostes] = useState<Poste[]>([]);
  const [e, setE] = useState('');
  const bureau = estBureau();
  const charger = async () => {
    try {
      if (bureau) { setEtat(await window.gc!.reseau.etat()); setPostes(await window.gc!.reseau.postes()); } else setPostes(await appel<Poste[]>('postes_connectes'));
    } catch { /* hors réseau : rien à afficher */ }
  };
  useEffect(() => { charger(); const i = setInterval(charger, 5000); return () => clearInterval(i); }, []);
  const agir = async (f: () => Promise<Reseau>) => { const r = await f(); if (r.erreur) setE(r.erreur); else { setE(''); setEtat(r); } };
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {bureau && (
        <>
          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            {etat.actif ? <button className="danger" onClick={() => agir(() => window.gc!.reseau.arreter())}>{t('arreter_reseau')}</button> : <button className="primaire" onClick={() => agir(() => window.gc!.reseau.demarrer())}>{t('demarrer_reseau')}</button>}
          </div>
          {etat.actif && <><p>{t('adresses_reseau')}</p><ul>{etat.urls.map((u) => <li key={u}><code>{u}</code></li>)}</ul></>}
        </>
      )}
      <h3>{t('postes')}</h3>
      <Table<Poste> lignes={postes} cols={[
        { titre: t('poste'), rendu: (x) => x.poste || x.ip }, { titre: t('login'), rendu: (x) => x.login }, { titre: t('profil'), rendu: (x) => x.role }, { titre: 'IP', rendu: (x) => x.ip },
        { titre: t('date'), rendu: (x) => x.derniere.slice(11, 19) },
        { titre: '', rendu: (x) => (!bureau && !x.moi ? <button onClick={async () => { await appel('deconnecter_poste', { id: x.id }); charger(); }}>{t('deconnecter')}</button> : '') },
      ]} />
    </div>
  );
}
