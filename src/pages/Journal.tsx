import { useCallback, useEffect, useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Erreur, Table, msg } from '../ui';

type J = { id: number; quand: string; login?: string | null; action: string; entite?: string | null; ref?: string | null; detail: unknown };

/** Journal d'audit : qui a fait quoi et quand (validations, corrections, prix, annulations, connexions…). Consultation seule. */
export default function Journal() {
  const t = useT();
  const [liste, setListe] = useState<J[]>([]);
  const [meta, setMeta] = useState<{ actions: { action: string; n: number }[]; utilisateurs: string[] }>({ actions: [], utilisateurs: [] });
  const [f, setF] = useState({ du: '', au: '', action: '', login: '', recherche: '' });
  const [e, setE] = useState('');
  const charger = useCallback(() => { appel<J[]>('journal_liste', { ...f, limite: 500 }).then(setListe).catch((x) => setE(msg(x))); }, [f]);
  useEffect(() => { appel<typeof meta>('journal_actions').then(setMeta).catch(() => undefined); }, []);
  useEffect(() => { charger(); }, [charger]);
  const libelle = (a: string) => { const k = `ja_${a}`; const v = t(k); return v === k ? a : v; };
  const resume = (d: unknown) => (d == null ? '' : typeof d === 'string' ? d : JSON.stringify(d).replace(/[{}"]/g, '').slice(0, 160));
  const rap: Rapport | null = liste.length ? {
    titre: t('ja_titre'),
    colonnes: [t('date'), t('login'), t('ja_action'), t('ref'), t('description')],
    lignes: liste.map((j) => [j.quand.slice(0, 16), j.login ?? '', libelle(j.action), j.ref ?? '', resume(j.detail)]),
  } : null;
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <p className="doux">{t('ja_aide')}</p>
      <div className="mapping">
        <label className="champ"><span>{t('date_du')}</span><input type="date" value={f.du} onChange={(ev) => setF({ ...f, du: ev.target.value })} /></label>
        <label className="champ"><span>{t('date_au')}</span><input type="date" value={f.au} onChange={(ev) => setF({ ...f, au: ev.target.value })} /></label>
        <label className="champ"><span>{t('ja_action')}</span><select value={f.action} onChange={(ev) => setF({ ...f, action: ev.target.value })}><option value="">—</option>{meta.actions.map((a) => <option key={a.action} value={a.action}>{libelle(a.action)} ({a.n})</option>)}</select></label>
        <label className="champ"><span>{t('login')}</span><select value={f.login} onChange={(ev) => setF({ ...f, login: ev.target.value })}><option value="">—</option>{meta.utilisateurs.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
        <label className="champ"><span>{t('rechercher')}</span><input value={f.recherche} onChange={(ev) => setF({ ...f, recherche: ev.target.value })} /></label>
        <BarreExport rapport={rap} periode={f.du || f.au ? `${f.du || '…'} → ${f.au || '…'}` : undefined} />
      </div>
      <Table<J> lignes={liste} cols={[
        { titre: t('date'), rendu: (j) => j.quand.slice(0, 16) }, { titre: t('login'), rendu: (j) => j.login ?? '' },
        { titre: t('ja_action'), rendu: (j) => <strong>{libelle(j.action)}</strong> }, { titre: t('ref'), rendu: (j) => j.ref ?? '' },
        { titre: t('description'), rendu: (j) => <small>{resume(j.detail)}</small> },
      ]} />
    </div>
  );
}
