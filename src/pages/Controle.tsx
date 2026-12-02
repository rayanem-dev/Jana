// Contrôle des opérations sensibles (administrateur) : compteurs, alertes, activité par utilisateur et journal de contrôle filtrable,
// avec export Excel / PDF. S'appuie sur le journal d'audit : chaque opération est classée par catégorie et gravité.
import { useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Champ, Erreur, Table, aujourdhui, fmt, useCharge } from '../ui';

type Resume = {
  periode: { du: string; au: string };
  compteurs: Record<string, number>;
  par_categorie: Record<string, number>; par_gravite: Record<string, number>;
  tentatives_repetees: { login: string; essais: number; derniere: string }[];
  utilisateurs: { login: string; haute: number; moyenne: number; annulations: number; remises: number; responsable: number; echecs: number; refus: number; suppressions: number }[];
};
type Op = { id: number; quand: string; login: string; action: string; categorie: string; gravite: 'haute' | 'moyenne' | 'basse'; ref: string; resume: string };
const CATEGORIES = ['acces', 'responsable', 'ventes', 'stock', 'argent', 'droits', 'systeme', 'autre'];
const PERIODES = ['jour', '7j', '30j', 'perso'] as const;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const il = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const bornes = (p: (typeof PERIODES)[number]) => (p === 'jour' ? { du: il(0), au: il(0) } : p === '30j' ? { du: il(29), au: il(0) } : { du: il(6), au: il(0) });

export default function Controle() {
  const t = useT();
  const [per, setPer] = useState<(typeof PERIODES)[number]>('7j');
  const [perso, setPerso] = useState(bornes('7j'));
  const b = per === 'perso' ? perso : bornes(per);
  const [categorie, setCategorie] = useState(''); const [gravite, setGravite] = useState(''); const [login, setLogin] = useState(''); const [recherche, setRecherche] = useState('');
  const [r, , err] = useCharge<Resume | null>(() => appel<Resume>('controle_resume', b), [b.du, b.au], null);
  const [ops, , err2] = useCharge<{ total: number; tronque: boolean; lignes: Op[] } | null>(() => appel('controle_operations', { ...b, categorie: categorie || undefined, gravite: gravite || undefined, login: login || undefined, recherche: recherche || undefined }), [b.du, b.au, categorie, gravite, login, recherche], null);
  const libAction = (a: string) => (t(`ct_a_${a}`) === `ct_a_${a}` ? a : t(`ct_a_${a}`));
  const c = r?.compteurs;
  const carte = (lib: string, v: number | string | undefined, mauvais = false) => <div className="carte" key={lib}><div className="lib">{lib}</div><div className={`val${mauvais && Number(v) > 0 ? ' neg' : ''}`}>{v ?? 0}</div></div>;
  const rapport: Rapport | null = ops ? {
    titre: t('ct_onglet'), colonnes: [t('date'), t('utilisateur'), t('ct_categorie'), t('ct_gravite'), t('ct_action'), t('ref'), t('ct_detail')],
    lignes: ops.lignes.map((o) => [o.quand, o.login, t(`ct_cat_${o.categorie}`), t(`ct_g_${o.gravite}`), libAction(o.action), o.ref, o.resume]),
  } : null;

  return (
    <>
      <div className="periodes masque-impression">
        {PERIODES.filter((p) => p !== 'perso').map((p) => <button key={p} className={per === p ? 'actif' : ''} onClick={() => setPer(p)}>{t(`ct_p_${p}`)}</button>)}
        <button className={per === 'perso' ? 'actif' : ''} onClick={() => setPer('perso')}>{t('ta_perso')}</button>
        {per === 'perso' && <><input type="date" value={perso.du} onChange={(e) => setPerso({ ...perso, du: e.target.value })} aria-label={t('ta_du')} /><span>→</span><input type="date" value={perso.au} onChange={(e) => setPerso({ ...perso, au: e.target.value })} aria-label={t('ta_au')} /></>}
      </div>
      <Erreur texte={err || err2} />
      {r && c && (
        <>
          {(r.tentatives_repetees.length > 0 || c.responsable_refuses > 0 || c.acces_refuses > 0) && (
            <div className="alertes" style={{ marginBottom: 14 }}>
              {r.tentatives_repetees.length > 0 && <div className="alerte-bloc"><h4>{t('ct_alerte_tentatives')}</h4><ul>{r.tentatives_repetees.map((x) => <li key={x.login}>{x.login || '—'} : {x.essais} {t('ct_essais')} ({t('ct_derniere')} {x.derniere})</li>)}</ul></div>}
              {c.responsable_refuses > 0 && <div className="alerte-bloc"><h4>{c.responsable_refuses} {t('ct_alerte_responsable')}</h4></div>}
              {c.acces_refuses > 0 && <div className="alerte-bloc info"><h4>{c.acces_refuses} {t('ct_alerte_acces')}</h4></div>}
            </div>
          )}
          <div className="cartes">
            {carte(t('ct_echecs'), c.echecs_connexion, true)}{carte(t('ct_acces_refuses'), c.acces_refuses, true)}{carte(t('ct_validations'), c.validations_responsable)}{carte(t('ct_annulations'), c.annulations)}
            {carte(t('ct_remises'), c.remises)}{carte(t('ct_suppressions'), c.suppressions, true)}{carte(t('ct_ajustements'), c.ajustements_stock)}{carte(t('ct_pertes'), c.pertes)}
            {carte(t('ct_prix'), c.prix_modifies)}{carte(t('ct_droits'), c.droits_modifies)}{carte(t('ct_ecarts'), `${c.ecarts_caisse} · ${fmt(c.montant_ecarts)}`, c.ecarts_caisse > 0)}
          </div>
          <div className="panneau" style={{ marginBottom: 14 }}>
            <h3>{t('ct_par_utilisateur')}</h3>
            {r.utilisateurs.length === 0 ? <span className="doux">{t('ct_rien')}</span> : (
              <Table<Resume['utilisateurs'][number] & { id: string }> lignes={r.utilisateurs.map((u) => ({ ...u, id: u.login }))} onClick={(u) => setLogin(login === u.login ? '' : u.login)} cols={[
                { titre: t('utilisateur'), rendu: (u) => u.login }, { titre: t('ct_g_haute'), num: true, rendu: (u) => (u.haute ? <span className="neg">{u.haute}</span> : 0) }, { titre: t('ct_g_moyenne'), num: true, rendu: (u) => u.moyenne },
                { titre: t('ct_annulations'), num: true, rendu: (u) => u.annulations }, { titre: t('ct_remises'), num: true, rendu: (u) => u.remises }, { titre: t('ct_validations'), num: true, rendu: (u) => u.responsable },
                { titre: t('ct_echecs'), num: true, rendu: (u) => u.echecs }, { titre: t('ct_acces_refuses'), num: true, rendu: (u) => u.refus }, { titre: t('ct_suppressions'), num: true, rendu: (u) => u.suppressions },
              ]} />
            )}
            <p className="doux petit">{t('ct_clic_filtre')}</p>
          </div>
        </>
      )}
      <div className="periodes masque-impression">
        <Champ label={t('ct_categorie')}><select value={categorie} onChange={(e) => setCategorie(e.target.value)}><option value="">{t('ct_toutes')}</option>{CATEGORIES.map((x) => <option key={x} value={x}>{t(`ct_cat_${x}`)}</option>)}</select></Champ>
        <Champ label={t('ct_gravite')}><select value={gravite} onChange={(e) => setGravite(e.target.value)}><option value="">{t('ct_toutes')}</option>{['haute', 'moyenne', 'basse'].map((x) => <option key={x} value={x}>{t(`ct_g_${x}`)}</option>)}</select></Champ>
        <Champ label={t('utilisateur')}><select value={login} onChange={(e) => setLogin(e.target.value)}><option value="">{t('ct_tous')}</option>{(r?.utilisateurs ?? []).map((u) => <option key={u.login} value={u.login}>{u.login}</option>)}{login && !(r?.utilisateurs ?? []).some((u) => u.login === login) && <option value={login}>{login}</option>}</select></Champ>
        <Champ label={t('rechercher')}><input value={recherche} onChange={(e) => setRecherche(e.target.value)} /></Champ>
        <div className="fin" style={{ marginInlineStart: 'auto' }}><BarreExport rapport={rapport} periode={`${b.du} → ${b.au}`} /></div>
      </div>
      <div className="panneau">
        <h3>{t('ct_journal')}<small>{ops ? `${ops.total} ${t('ct_operations')}${ops.tronque ? ` (${t('ct_tronque')})` : ''}` : ''}</small></h3>
        <Table<Op> lignes={ops?.lignes ?? []} vide={t('aucun')} cols={[
          { titre: t('date'), rendu: (o) => o.quand }, { titre: t('utilisateur'), rendu: (o) => o.login }, { titre: t('ct_categorie'), rendu: (o) => t(`ct_cat_${o.categorie}`) },
          { titre: t('ct_gravite'), rendu: (o) => <span className={`etiquette${o.gravite === 'haute' ? ' alerte' : o.gravite === 'basse' ? ' ok' : ''}`}>{t(`ct_g_${o.gravite}`)}</span> },
          { titre: t('ct_action'), rendu: (o) => libAction(o.action) }, { titre: t('ref'), rendu: (o) => o.ref }, { titre: t('ct_detail'), rendu: (o) => <span className="doux">{o.resume}</span> },
        ]} />
      </div>
    </>
  );
}
