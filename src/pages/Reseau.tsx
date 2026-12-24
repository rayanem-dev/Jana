import { useCallback, useEffect, useState } from 'react';
import { appel, estBureau, type Reseau } from '../api';
import { useT } from '../i18n';
import { Case, Champ, Erreur, Table, msg } from '../ui';

type P = { id: string; nom: string; ip: string | null; version?: string | null; statut: string; reserve: number; principal: number; derniere: string; connecte: boolean; absent_h: number };
type Liste = { places: number; utilises: number; delai_h: number; auto: boolean; navigateur: boolean; verificateur: boolean; postes: P[] };
type J = { id: number; date: string; type: string; poste: string; detail: string };

/** Partage sur le réseau du magasin : places, postes, journal, mise à jour depuis le serveur. */
export default function ReseauPostes() {
  const t = useT();
  const bureau = estBureau();
  const [etat, setEtat] = useState<Reseau>({ actif: false, port: 0, urls: [] });
  const [l, setL] = useState<Liste | null>(null);
  const [appweb, setAppweb] = useState(false);
  useEffect(() => { appel<{ actifs: string[] }>('modules_lire').then((m) => setAppweb(m.actifs.includes('appweb'))).catch(() => setAppweb(false)); }, []);
  const [j, setJ] = useState<J[]>([]);
  const [inst, setInst] = useState<{ version: string } | null>(null);
  const [e, setE] = useState('');
  const [ok, setOk] = useState('');
  const charger = useCallback(async () => {
    try {
      if (bureau) { setEtat(await window.gc!.reseau.etat()); setInst(await window.gc!.etatInstallateur()); }
      setL(await appel<Liste>('postes_liste')); setJ(await appel<J[]>('postes_journal', { limite: 30 }));
    } catch (x) { setE(msg(x)); }
  }, [bureau]);
  useEffect(() => { void charger(); const i = setInterval(charger, 5000); return () => clearInterval(i); }, [charger]);
  const agir = async (f: () => Promise<unknown>) => { try { await f(); setE(''); await charger(); } catch (x) { setE(msg(x)); } };
  const reseau = async (f: () => Promise<Reseau>) => { const r = await f(); if (r.erreur) setE(r.erreur); else { setE(''); setEtat(r); } };
  const reglage = (o: Record<string, unknown>) => agir(() => appel('postes_reglages', o));
  const libelleStatut = (p: P) => (p.principal ? t('rs_principal') : p.statut === 'attente' ? t('rs_attente') : p.statut === 'remplace' ? t('rs_remplace') : p.connecte ? t('rs_en_ligne') : `${t('rs_absent')} ${p.absent_h} h`);
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {ok && <div className="succes" role="status">{ok}</div>}
      {bureau && (
        <>
          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            {etat.actif ? <button className="danger" onClick={() => reseau(() => window.gc!.reseau.arreter())}>{t('arreter_reseau')}</button> : <button className="primaire" onClick={() => reseau(() => window.gc!.reseau.demarrer())}>{t('demarrer_reseau')}</button>}
          </div>
          {etat.actif && (
            <>
              <p>{t('adresses_reseau')}</p>
              <ul>{etat.urls.map((u) => <li key={u}><code dir="ltr">{u}</code></li>)}</ul>
              {etat.empreinte && <p className="doux">{t('rs_empreinte')} : <code dir="ltr">{etat.empreinte.split(':').slice(0, 8).join(':')}</code></p>}
            </>
          )}
        </>
      )}
      {l && (
        <>
          <h3>{t('postes')} · {l.utilises} / {l.places} {t('rs_places')}</h3>
          <Table<P> lignes={l.postes} cols={[
            { titre: t('poste'), rendu: (x) => <>{x.nom}{x.reserve ? ' 🔒' : ''}</> },
            { titre: 'IP', rendu: (x) => x.ip || '' }, { titre: t('mj_version'), rendu: (x) => (x.version ? `v${x.version}` : '') },
            { titre: t('rs_etat'), rendu: libelleStatut },
            { titre: '', rendu: (x) => (x.principal ? '' : (
              <span className="actions-ligne">
                {x.statut === 'attente' && <button className="primaire" onClick={() => agir(() => appel('poste_approuver', { id: x.id }))}>{t('rs_approuver')}</button>}
                {x.statut === 'actif' && <button onClick={() => agir(() => appel('poste_reserver', { id: x.id, reserve: !x.reserve }))}>{x.reserve ? t('rs_dereserver') : t('rs_reserver')}</button>}
                {x.statut === 'actif' && <button className="danger" onClick={() => agir(() => appel('poste_liberer', { id: x.id }))}>{t('rs_liberer')}</button>}
              </span>
            )) },
          ]} />
          <div className="grille-form" style={{ maxWidth: 420 }}>
            <Champ label={t('rs_delai')}><input type="number" min={1} max={72} defaultValue={l.delai_h} onBlur={(ev) => reglage({ delai_h: Number(ev.target.value) })} /></Champ>
            <Case label={t('rs_auto')} valeur={l.auto} onChange={(v) => reglage({ auto: v })} />
            <Case label={t('rs_navigateur')} valeur={l.navigateur} onChange={(v) => reglage({ navigateur: v })} />
            <Case label={t('rs_verificateur')} valeur={l.verificateur} onChange={(v) => reglage({ verificateur: v })} />
            {l.verificateur && etat.urls[0] && <p className="doux">{t('rs_verificateur_url')} : <code dir="ltr">{etat.urls[0]}/prix</code></p>}
            {appweb && etat.urls[0] && <p className="doux">{t('rs_appweb_url')} : <code dir="ltr">{etat.urls[0]}/m</code></p>}
          </div>
          <p className="doux">{t('rs_wifi')}</p>
        </>
      )}
      {bureau && (
        <>
          <h3>{t('rs_maj')}</h3>
          <p className="doux">{t('rs_maj_d')}</p>
          <div className="pied" style={{ justifyContent: 'flex-start' }}>
            <button onClick={async () => { const r = await window.gc!.publierInstallateur(); if (r.erreur) setE(r.erreur); else if (r.ok) { setE(''); setOk(t('rs_maj_ok')); void charger(); } }}>{t('rs_maj_choisir')}</button>
            {inst && <span className="doux">{t('rs_maj_dispo')} : v{inst.version}</span>}
          </div>
        </>
      )}
      <h3>{t('rs_journal')}</h3>
      <Table<J> lignes={j} cols={[
        { titre: t('date'), rendu: (x) => x.date.slice(0, 16).replace('T', ' ') },
        { titre: t('poste'), rendu: (x) => x.poste }, { titre: t('rs_evenement'), rendu: (x) => t(`rs_ev_${x.type}`) },
        { titre: t('description'), rendu: (x) => x.detail },
      ]} />
    </div>
  );
}
