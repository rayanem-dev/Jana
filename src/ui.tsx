import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useT } from './i18n';

export const fmt = (n: number | null | undefined, d = 2) =>
  (Number(n) || 0).toLocaleString('fr-DZ', { minimumFractionDigits: d, maximumFractionDigits: d });
export const qfmt = (n: number) => (Number(n) || 0).toLocaleString('fr-DZ', { maximumFractionDigits: 3 });
export const aujourdhui = () => new Date().toISOString().slice(0, 10);
export const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Modal({ titre, onClose, children, large }: { titre: string; onClose: () => void; children: ReactNode; large?: boolean }) {
  const t = useT();
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [onClose]);
  return (
    <div className="voile" role="dialog" aria-modal="true" aria-label={titre}>
      <div className={`modale${large ? ' large' : ''}`}>
        <header><h2>{titre}</h2><button className="icone" onClick={onClose} aria-label={t('fermer')}>✕</button></header>
        <div className="corps">{children}</div>
      </div>
    </div>
  );
}

export function Champ({ label, children, large }: { label: string; children: ReactNode; large?: boolean }) {
  return <label className={`champ${large ? ' large' : ''}`}><span>{label}</span>{children}</label>;
}

export function Erreur({ texte }: { texte: string }) {
  return texte ? <div className="erreur" role="alert">{texte}</div> : null;
}

export type Col<T> = { titre: string; rendu: (l: T) => ReactNode; num?: boolean; cle?: string };

export function Table<T extends { id?: number | string }>({ cols, lignes, onClick, vide }: { cols: Col<T>[]; lignes: T[]; onClick?: (l: T) => void; vide?: string }) {
  const t = useT();
  return (
    <div className="tableau-wrap">
      <table className="tableau">
        <thead><tr>{cols.map((c, i) => <th key={i} className={c.num ? 'num' : ''}>{c.titre}</th>)}</tr></thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={l.id ?? i} onClick={onClick ? () => onClick(l) : undefined} className={onClick ? 'cliquable' : ''}>
              {cols.map((c, j) => <td key={j} className={c.num ? 'num' : ''}>{c.rendu(l)}</td>)}
            </tr>
          ))}
          {!lignes.length && <tr><td colSpan={cols.length} className="vide">{vide ?? t('aucun')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Charge des données et les recharge à la demande. */
export function useCharge<T>(f: () => Promise<T>, deps: unknown[], initial: T): [T, () => void, string] {
  const [v, setV] = useState<T>(initial);
  const [n, setN] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    let vivant = true;
    f().then((r) => { if (vivant) { setV(r); setErr(''); } }).catch((e) => vivant && setErr(msg(e)));
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return [v, () => setN((x) => x + 1), err];
}

/** Modules activés (éditions Jana / Bayan), droits et utilisateur connecté, fournis par App. */
export const AppCtx = createContext<{ modules: string[]; droits: Record<string, boolean>; user?: { nom?: string; login: string; role: string } }>({ modules: [], droits: {} });
export const useModule = (nom: string) => useContext(AppCtx).modules.includes(nom);
export const useDroit = (nom: string) => !!useContext(AppCtx).droits[nom];
export const useUtilisateur = () => useContext(AppCtx).user;

export function Onglets({ liste, actif, onChange }: { liste: { cle: string; titre: string }[]; actif: string; onChange: (c: string) => void }) {
  return <div className="onglets" role="tablist">{liste.map((o) => <button key={o.cle} role="tab" aria-selected={o.cle === actif} className={o.cle === actif ? 'actif' : ''} onClick={() => onChange(o.cle)}>{o.titre}</button>)}</div>;
}

export const Case = ({ valeur, onChange, label }: { valeur: unknown; onChange: (v: number) => void; label: string }) => (
  <label className="case"><input type="checkbox" checked={!!valeur} onChange={(e) => onChange(e.target.checked ? 1 : 0)} /><span>{label}</span></label>
);

/** Désignation d'une ligne dans la langue de l'interface (le texte libre saisi à la main reste tel quel). */
export const nomLigne = (l: { designation?: string; article_designation_fr?: string; article_designation_ar?: string; designation_ar?: string }, langue: string) =>
  langue === 'ar' ? (l.designation_ar || (l.article_designation_ar && l.designation === l.article_designation_fr ? l.article_designation_ar : l.designation)) : l.designation;

/**
 * Fenêtre de saisie (remplace `window.prompt`, absent d'Electron). Renvoie le texte saisi, ou `null` si l'utilisateur annule.
 * Construite directement dans la page : utilisable depuis n'importe quel gestionnaire d'évènement, avec `await`.
 */
export function demander(message: string, defaut = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const ar = document.documentElement.lang === 'ar';
    const voile = document.createElement('div'); voile.className = 'voile'; voile.setAttribute('role', 'dialog'); voile.setAttribute('aria-modal', 'true');
    const boite = document.createElement('div'); boite.className = 'modale'; boite.dir = ar ? 'rtl' : 'ltr';
    const corps = document.createElement('div'); corps.className = 'corps'; corps.style.display = 'grid'; corps.style.gap = '12px';
    const texte = document.createElement('div'); texte.textContent = message;
    const champ = document.createElement('input'); champ.value = defaut; champ.setAttribute('aria-label', message);
    const pied = document.createElement('div'); pied.className = 'pied';
    const non = document.createElement('button'); non.textContent = ar ? 'إلغاء' : 'Annuler';
    const oui = document.createElement('button'); oui.className = 'primaire'; oui.textContent = ar ? 'موافق' : 'OK';
    const fin = (v: string | null) => { voile.remove(); resolve(v); };
    non.onclick = () => fin(null); oui.onclick = () => fin(champ.value);
    champ.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin(champ.value); } else if (e.key === 'Escape') { e.preventDefault(); fin(null); } };
    pied.append(non, oui); corps.append(texte, champ, pied); boite.append(corps); voile.append(boite); document.body.append(voile);
    champ.focus(); champ.select();
  });
}

/** Nom d'une donnée (famille, dépôt, compte, tiers) dans la langue de l'interface ; retombe sur le français si l'arabe manque. */
export const nomL = (x: { nom_fr?: string; nom_ar?: string | null } | null | undefined, langue: string) => (langue === 'ar' && x?.nom_ar ? x.nom_ar : x?.nom_fr ?? '');
