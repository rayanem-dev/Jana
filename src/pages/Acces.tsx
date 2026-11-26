// Utilisateurs et profils : accès aux menus, droits, plafonds, dépôts. Choisir un profil coche et décoche d'office les cases
// selon ce dont le poste a normalement besoin ; l'administrateur ajuste ensuite avant d'enregistrer.
import { useState } from 'react';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Case, Champ, Erreur, Modal, Table, msg, nomL, useCharge } from '../ui';

type Niveau = 'aucun' | 'lecture' | 'complet';
type Valeur = { modules: Record<string, Niveau>; droits: Record<string, boolean>; plafonds: Record<string, number | ''>; depots: number[] };
type Profil = { id: number | string; nom: string; nom_ar?: string; systeme: boolean; base_role: string; modules: Record<string, Niveau>; droits: Record<string, boolean>; plafonds: Record<string, number> };
type Cfg = { modules: { cle: string; lecture: boolean }[]; droits: string[]; plafonds: string[]; roles: string[]; profils: Profil[] };
type U = { id?: number; login: string; nom?: string; role: string; actif: number; mdp?: string; profil_id?: number | null };
type Depot = { id: number; nom_fr: string; nom_ar?: string };

const GROUPES: { titre: string; droits: string[] }[] = [
  { titre: 'dg_ventes', droits: ['modif_prix', 'prix_bas', 'remise_haute', 'annuler_ticket', 'supprimer_doc', 'antidater', 'modifier_clotures'] },
  { titre: 'dg_achats', droits: ['reception_excedent', 'reception_hors_commande', 'prix_achat_ecart', 'facture_ecart'] },
  { titre: 'dg_visibilite', droits: ['voir_ca', 'marges', 'voir_prix_achat', 'voir_finances'] },
];

const depuisProfil = (p: Profil): Valeur => ({ modules: { ...p.modules }, droits: { ...p.droits }, plafonds: { ...p.plafonds }, depots: [] });

/** Cases d'accès : menus (aucun / lecture / complet), droits regroupés, plafonds chiffrés, dépôts autorisés. */
function EditeurAcces({ cfg, v, onChange, depots }: { cfg: Cfg; v: Valeur; onChange: (v: Valeur) => void; depots?: Depot[] }) {
  const t = useT();
  const { langue } = useLangue();
  return (
    <>
      <h3>{t('ac_menus')}</h3>
      <div className="grille">
        {cfg.modules.map((m) => (
          <Champ key={m.cle} label={t(`am_${m.cle}`)}>
            <select value={v.modules[m.cle] ?? 'aucun'} onChange={(e) => onChange({ ...v, modules: { ...v.modules, [m.cle]: e.target.value as Niveau } })}>
              <option value="aucun">{t('niv_aucun')}</option>{m.lecture && <option value="lecture">{t('niv_lecture')}</option>}<option value="complet">{t('niv_complet')}</option>
            </select>
          </Champ>
        ))}
      </div>
      <h3>{t('droits')}</h3>
      {GROUPES.map((g) => (
        <div key={g.titre} style={{ marginBottom: 8 }}>
          <div className="doux" style={{ fontSize: 12, margin: '6px 0' }}>{t(g.titre)}</div>
          <div className="grille">{g.droits.filter((d) => cfg.droits.includes(d)).map((d) => <Case key={d} label={t(`d_${d}`)} valeur={v.droits[d]} onChange={(x) => onChange({ ...v, droits: { ...v.droits, [d]: !!x } })} />)}</div>
        </div>
      ))}
      <h3>{t('plafonds')}</h3>
      <div className="grille">
        {cfg.plafonds.map((k) => (
          <Champ key={k} label={t(`pl_${k}`)}>
            <input type="number" min="0" step="any" value={v.plafonds[k] ?? ''} placeholder={t('pl_aucun')} onChange={(e) => onChange({ ...v, plafonds: { ...v.plafonds, [k]: e.target.value === '' ? '' : Number(e.target.value) } })} />
          </Champ>
        ))}
      </div>
      {depots && depots.length > 1 && (
        <>
          <h3>{t('dp_titre')}</h3>
          <p className="doux petit">{t('dp_aide')}</p>
          <div className="grille">{depots.map((d) => <Case key={d.id} label={nomL(d, langue)} valeur={v.depots.includes(d.id)} onChange={(x) => onChange({ ...v, depots: x ? [...v.depots, d.id] : v.depots.filter((i) => i !== d.id) })} />)}</div>
        </>
      )}
    </>
  );
}

export function Utilisateurs() {
  const t = useT();
  const [users, rech] = useCharge<(U & { id: number })[]>(() => appel('users_liste'), [], []);
  const [cfg] = useCharge<Cfg | null>(() => appel('profils_liste'), [], null);
  const [depots] = useCharge<Depot[]>(() => appel('depots_liste'), [], []);
  const [edit, setEdit] = useState<U | null>(null);
  const [profil, setProfil] = useState<string>('');       // « role:caissier » ou identifiant d'un profil personnalisé
  const [v, setV] = useState<Valeur | null>(null);
  const [e, setE] = useState('');

  const trouver = (cle: string) => cfg?.profils.find((p) => String(p.id) === cle);
  const choisirProfil = (cle: string) => {
    setProfil(cle);
    if (cle === 'admin') { setEdit((x) => x && { ...x, role: 'admin' }); return; }
    const p = trouver(cle);
    if (!p) return;
    setEdit((x) => x && { ...x, role: p.base_role, profil_id: typeof p.id === 'number' ? p.id : null });
    setV(depuisProfil(p));                                // cases cochées / décochées d'office
  };
  const ouvrir = async (u: U) => {
    setE(''); setEdit({ ...u, mdp: '' });
    if (u.id && u.role !== 'admin') {
      const a = await appel<{ modules: Valeur['modules']; droits: Valeur['droits']; plafonds: Valeur['plafonds']; depots: number[] | null; profil_id: number | null }>('acces_utilisateur', { id: u.id });
      setProfil(a.profil_id ? String(a.profil_id) : `role:${u.role}`); setV({ modules: a.modules, droits: a.droits, plafonds: a.plafonds, depots: a.depots ?? [] });
    } else if (u.id) { setProfil('admin'); setV(null); } else {
      const p = cfg?.profils.find((x) => x.id === 'role:caissier');
      setProfil('role:caissier'); setV(p ? depuisProfil(p) : null); setEdit({ ...u, role: 'caissier', mdp: '' });
    }
  };
  const sauver = async () => {
    try {
      const id = await appel<number>('users_enregistrer', { ...edit, role: edit!.role });
      if (edit!.role !== 'admin' && v) await appel('acces_ecrire', { id: edit!.id ?? id, profil_id: edit!.profil_id ?? null, modules: v.modules, droits: v.droits, plafonds: v.plafonds, depots: v.depots });
      setEdit(null); rech();
    } catch (x) { setE(msg(x)); }
  };
  const nomProfil = (u: U) => (u.role === 'admin' ? t('profil_admin') : t(`role_${u.role}`));
  return (
    <>
      <div className="entete"><div className="fin"><button className="primaire" disabled={!cfg} onClick={() => ouvrir({ login: '', role: 'caissier', actif: 1 })}>+ {t('nouveau')}</button></div></div>
      <Table<U & { id: number }> lignes={users} onClick={ouvrir} cols={[
        { titre: t('login'), rendu: (u) => u.login }, { titre: t('nom'), rendu: (u) => u.nom ?? '' }, { titre: t('profil'), rendu: nomProfil }, { titre: t('actif'), rendu: (u) => (u.actif ? '✓' : '') },
      ]} />
      {edit && cfg && (
        <Modal large titre={t('utilisateurs')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('login')}><input value={edit.login} onChange={(ev) => setEdit({ ...edit, login: ev.target.value })} /></Champ>
            <Champ label={t('nom')}><input value={edit.nom ?? ''} onChange={(ev) => setEdit({ ...edit, nom: ev.target.value })} /></Champ>
            <Champ label={t('profil')}>
              <select value={profil} onChange={(ev) => choisirProfil(ev.target.value)}>
                {edit.role === 'admin' && edit.id && <option value="admin">{t('profil_admin')}</option>}
                <optgroup label={t('profils_base')}>{cfg.profils.filter((p) => p.systeme).map((p) => <option key={p.id} value={String(p.id)}>{t(`role_${p.base_role}`)}</option>)}</optgroup>
                {cfg.profils.some((p) => !p.systeme) && <optgroup label={t('profils_perso')}>{cfg.profils.filter((p) => !p.systeme).map((p) => <option key={p.id} value={String(p.id)}>{p.nom}</option>)}</optgroup>}
              </select>
            </Champ>
            <Champ label={t('mdp')}><input type="password" autoComplete="new-password" value={edit.mdp ?? ''} onChange={(ev) => setEdit({ ...edit, mdp: ev.target.value })} placeholder={edit.id ? '••••' : ''} /></Champ>
            <Case label={t('actif')} valeur={edit.actif} onChange={(x) => setEdit({ ...edit, actif: x })} />
          </div>
          {edit.role !== 'admin' && v && (<><p className="doux petit">{t('ac_profil_aide')}</p><EditeurAcces cfg={cfg} v={v} onChange={setV} depots={depots} /></>)}
          <div className="pied"><button onClick={() => setEdit(null)}>{t('annuler')}</button><button className="primaire" onClick={sauver}>{t('enregistrer')}</button></div>
        </Modal>
      )}
    </>
  );
}

export function Profils() {
  const t = useT();
  const [cfg, rech] = useCharge<Cfg | null>(() => appel('profils_liste'), [], null);
  const [edit, setEdit] = useState<{ id?: number; nom: string; nom_ar?: string; base_role: string; v: Valeur } | null>(null);
  const [e, setE] = useState('');
  if (!cfg) return null;
  const perso = cfg.profils.filter((p) => !p.systeme);
  const nouveau = () => { const base = cfg.profils.find((p) => p.id === 'role:caissier')!; setE(''); setEdit({ nom: '', base_role: 'caissier', v: depuisProfil(base) }); };
  const changerBase = (r: string) => { const base = cfg.profils.find((p) => p.id === `role:${r}`); if (base && edit) setEdit({ ...edit, base_role: r, v: depuisProfil(base) }); };
  const sauver = async () => {
    try {
      await appel('profils_enregistrer', { id: edit!.id, nom: edit!.nom, nom_ar: edit!.nom_ar, base_role: edit!.base_role, modules: edit!.v.modules, droits: edit!.v.droits, plafonds: edit!.v.plafonds });
      setEdit(null); rech();
    } catch (x) { setE(msg(x)); }
  };
  return (
    <>
      <p className="doux">{t('pf_aide')}</p>
      <div className="entete"><div className="fin"><button className="primaire" onClick={nouveau}>+ {t('nouveau')}</button></div></div>
      <Table<Profil & { id: number }> lignes={perso as (Profil & { id: number })[]} onClick={(p) => { setE(''); setEdit({ id: p.id, nom: p.nom, nom_ar: p.nom_ar, base_role: p.base_role, v: depuisProfil(p) }); }} vide={t('pf_aucun')} cols={[
        { titre: t('nom'), rendu: (p) => p.nom }, { titre: t('pf_base'), rendu: (p) => t(`role_${p.base_role}`) },
        { titre: '', rendu: (p) => <button className="danger" onClick={async (ev) => { ev.stopPropagation(); if (confirm(t('pf_supprimer_q'))) { await appel('profils_supprimer', { id: p.id }); rech(); } }}>🗑</button> },
      ]} />
      {edit && (
        <Modal large titre={t('profil')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('nom')}><input value={edit.nom} onChange={(ev) => setEdit({ ...edit, nom: ev.target.value })} placeholder="Chef de rayon" /></Champ>
            <Champ label={t('nom_ar_champ')}><input dir="rtl" value={edit.nom_ar ?? ''} onChange={(ev) => setEdit({ ...edit, nom_ar: ev.target.value })} /></Champ>
            <Champ label={t('pf_base')}><select value={edit.base_role} onChange={(ev) => changerBase(ev.target.value)}>{cfg.roles.map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}</select></Champ>
          </div>
          <p className="doux petit">{t('pf_base_aide')}</p>
          <EditeurAcces cfg={cfg} v={edit.v} onChange={(v) => setEdit({ ...edit, v })} />
          <div className="pied"><button onClick={() => setEdit(null)}>{t('annuler')}</button><button className="primaire" onClick={sauver}>{t('enregistrer')}</button></div>
        </Modal>
      )}
    </>
  );
}
