import { useEffect, useState } from 'react';
import { appel, estBureau } from '../api';
import { useLangue, useT } from '../i18n';
import { Champ, Erreur, Modal, Table, msg, useCharge } from '../ui';
import Promotions from './Promotions';

type U = { id?: number; login: string; nom?: string; role: string; actif: number; mdp?: string };
const ROLES = ['admin', 'ventes', 'caissier', 'achats', 'tresorerie', 'stock'];

export default function Parametres({ theme, setTheme, role }: { theme: string; setTheme: (t: string) => void; role: string }) {
  const t = useT();
  const { langue, setLangue } = useLangue();
  const admin = role === 'admin';
  const [p, setP] = useState<Record<string, string>>({});
  const [msgOk, setMsgOk] = useState('');
  const [e, setE] = useState('');
  const [users, rechU] = useCharge<U[]>(() => (admin ? appel('users_liste') : Promise.resolve([])), [admin], []);
  const [edit, setEdit] = useState<U | null>(null);
  const [mdp, setMdp] = useState({ ancien: '', nouveau: '' });
  useEffect(() => { if (admin) appel('parametres_lire').then(setP).catch((x) => setE(msg(x))); }, [admin]);
  const champ = (k: string, lib: string) => <Champ label={lib}><input value={p[k] ?? ''} onChange={(ev) => setP({ ...p, [k]: ev.target.value })} /></Champ>;
  const info = (m: string) => { setMsgOk(m); setTimeout(() => setMsgOk(''), 3000); };

  const sauverSociete = async () => { try { await appel('parametres_ecrire', p); setE(''); info('✓'); } catch (x) { setE(msg(x)); } };
  const sauverUser = async () => { try { await appel('users_enregistrer', edit); setEdit(null); rechU(); } catch (x) { setE(msg(x)); } };
  const changerMdp = async () => { try { await appel('users_changer_mdp', mdp); setMdp({ ancien: '', nouveau: '' }); setE(''); info('✓'); } catch (x) { setE(msg(x)); } };
  const sauvegarde = async () => { const r = await window.gc!.sauvegarder(); if (r.erreur) setE(r.erreur); else if (r.ok) info(r.fichier ?? '✓'); };

  return (
    <>
      <div className="entete"><h1>{t('parametres')}</h1>{msgOk && <span className="etiquette ok">{msgOk}</span>}</div>
      <Erreur texte={e} />
      <div className="graphe" style={{ marginBottom: 16 }}>
        <h3>{t('langue')}</h3>
        <div className="grille">
          <Champ label={t('langue')}><select value={langue} onChange={(ev) => setLangue(ev.target.value as 'fr' | 'ar')}><option value="fr">Français</option><option value="ar">العربية</option></select></Champ>
          <Champ label={t('theme')}><input type="checkbox" checked={theme === 'sombre'} onChange={(ev) => setTheme(ev.target.checked ? 'sombre' : 'clair')} /></Champ>
        </div>
      </div>
      <div className="graphe" style={{ marginBottom: 16 }}>
        <h3>{t('changer_mdp')}</h3>
        <div className="grille">
          <Champ label={t('ancien_mdp')}><input type="password" autoComplete="current-password" value={mdp.ancien} onChange={(ev) => setMdp({ ...mdp, ancien: ev.target.value })} /></Champ>
          <Champ label={t('nouveau_mdp')}><input type="password" autoComplete="new-password" value={mdp.nouveau} onChange={(ev) => setMdp({ ...mdp, nouveau: ev.target.value })} /></Champ>
        </div>
        <div className="pied" style={{ marginTop: 10 }}><button onClick={changerMdp}>{t('enregistrer')}</button></div>
      </div>
      {admin && (
        <>
          <div className="graphe" style={{ marginBottom: 16 }}>
            <h3>{t('societe')}</h3>
            <div className="grille">
              {champ('societe_nom', t('nom'))}{champ('societe_adresse', t('adresse'))}{champ('societe_tel', t('tel'))}{champ('societe_mf', t('nif'))}
              {champ('societe_rc', t('rc'))}{champ('societe_ai', t('ai'))}{champ('societe_nis', t('nis'))}{champ('devise', 'Devise')}
              {champ('timbre_taux', `${t('timbre')} %`)}{champ('timbre_min', `${t('timbre')} min`)}{champ('timbre_max', `${t('timbre')} max`)}
              <Champ label={t('stock_negatif')}><input type="checkbox" checked={p.stock_negatif === '1'} onChange={(ev) => setP({ ...p, stock_negatif: ev.target.checked ? '1' : '0' })} /></Champ>
              <Champ label={t('modif_prix_pos')}><input type="checkbox" checked={p.pos_modif_prix === '1'} onChange={(ev) => setP({ ...p, pos_modif_prix: ev.target.checked ? '1' : '0' })} /></Champ>
              {champ('fidelite_dinars_par_point', t('dinars_par_point'))}{champ('fidelite_valeur_point', t('valeur_point'))}{champ('ticket_pied', t('pied_ticket'))}
            </div>
            <div className="pied" style={{ marginTop: 10 }}>
              {estBureau() && <button onClick={sauvegarde}>{t('sauvegarde')}</button>}
              <button className="primaire" onClick={sauverSociete}>{t('enregistrer')}</button>
            </div>
          </div>
          <Promotions />
          <div className="entete" style={{ marginTop: 20 }}><h1 style={{ fontSize: 16 }}>{t('utilisateurs')}</h1><div className="fin"><button className="primaire" onClick={() => setEdit({ login: '', role: 'ventes', actif: 1 })}>+ {t('nouveau')}</button></div></div>
          <Table<U & { id: number }> lignes={users as (U & { id: number })[]} onClick={(u) => setEdit({ ...u, mdp: '' })} cols={[
            { titre: t('login'), rendu: (u) => u.login }, { titre: t('nom'), rendu: (u) => u.nom ?? '' }, { titre: t('profil'), rendu: (u) => u.role }, { titre: t('actif'), rendu: (u) => (u.actif ? '✓' : '') },
          ]} />
        </>
      )}
      {edit && (
        <Modal titre={t('utilisateurs')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('login')}><input value={edit.login} onChange={(ev) => setEdit({ ...edit, login: ev.target.value })} /></Champ>
            <Champ label={t('nom')}><input value={edit.nom ?? ''} onChange={(ev) => setEdit({ ...edit, nom: ev.target.value })} /></Champ>
            <Champ label={t('profil')}><select value={edit.role} onChange={(ev) => setEdit({ ...edit, role: ev.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Champ>
            <Champ label={t('mdp')}><input type="password" autoComplete="new-password" value={edit.mdp ?? ''} onChange={(ev) => setEdit({ ...edit, mdp: ev.target.value })} placeholder={edit.id ? '••••' : ''} /></Champ>
            <Champ label={t('actif')}><input type="checkbox" checked={!!edit.actif} onChange={(ev) => setEdit({ ...edit, actif: ev.target.checked ? 1 : 0 })} /></Champ>
          </div>
          <div className="pied"><button onClick={() => setEdit(null)}>{t('annuler')}</button><button className="primaire" onClick={sauverUser}>{t('enregistrer')}</button></div>
        </Modal>
      )}
    </>
  );
}
