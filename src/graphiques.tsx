// Graphiques SVG légers (aucune bibliothèque) : courbe comparée, barres, histogramme, anneau, carte d'indicateur.
// Couleurs et polices viennent des variables CSS : thèmes clair et sombre, arabe de droite à gauche, impression.
import type { ReactNode } from 'react';
import { fmt } from './ui';

export const COULEURS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];

/** Nombre compact : 1 250 000 → 1,25 M ; 12 400 → 12,4 k. */
export const court = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',')} M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)} k`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace('.', ',')} k`;
  return String(Math.round(n));
};

/** Carte d'indicateur : valeur, flèche de variation par rapport à la période précédente. */
export function Kpi({ libelle, valeur, variation, aide, bon = 'hausse' }: { libelle: string; valeur: ReactNode; variation?: number | null; aide?: string; bon?: 'hausse' | 'baisse' }) {
  const v = variation;
  const positif = v != null && v > 0.005; const negatif = v != null && v < -0.005;
  const favorable = (bon === 'hausse' && positif) || (bon === 'baisse' && negatif);
  const defavorable = (bon === 'hausse' && negatif) || (bon === 'baisse' && positif);
  return (
    <div className="carte kpi">
      <div className="lib">{libelle}</div>
      <div className="val">{valeur}</div>
      <div className="var" title={aide}>
        {v == null ? <span className="doux">—</span> : <span className={favorable ? 'hausse' : defavorable ? 'baisse' : 'doux'}>{positif ? '▲' : negatif ? '▼' : '■'} {Math.abs(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</span>}
        {aide && <small className="doux"> {aide}</small>}
      </div>
    </div>
  );
}

/** Courbe de tendance avec aire ; la période précédente se superpose en pointillés. */
export function Courbe({ serie, precedente, etiquette }: { serie: { k: string; ca: number }[]; precedente?: { k: string; ca: number }[]; etiquette?: (k: string) => string }) {
  const L = 640; const H = 210; const g = 44; const d = 14; const b = 26;
  const toutes = [...serie.map((x) => x.ca), ...(precedente ?? []).map((x) => x.ca)];
  const max = Math.max(1, ...toutes);
  const n = Math.max(1, serie.length - 1);
  const x = (i: number) => g + ((L - g - d) * i) / n;
  const y = (v: number) => H - b - ((H - b - d) * v) / max;
  const ligne = (s: { ca: number }[]) => s.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.ca).toFixed(1)}`).join(' ');
  const aire = serie.length ? `${ligne(serie)} L${x(serie.length - 1).toFixed(1)},${H - b} L${x(0).toFixed(1)},${H - b} Z` : '';
  const pas = Math.max(1, Math.ceil(serie.length / 8));
  const graduations = [0, 0.25, 0.5, 0.75, 1];
  if (!serie.length) return <div className="doux">—</div>;
  return (
    <svg viewBox={`0 0 ${L} ${H}`} className="graphe-svg" role="img" preserveAspectRatio="xMidYMid meet">
      {graduations.map((t) => <g key={t}><line x1={g} x2={L - d} y1={y(max * t)} y2={y(max * t)} className="quadrillage" /><text x={g - 6} y={y(max * t) + 4} className="axe" textAnchor="end">{court(max * t)}</text></g>)}
      <path d={aire} className="aire" />
      {precedente && precedente.length > 0 && <path d={ligne(precedente.slice(0, serie.length))} className="ligne-prec" />}
      <path d={ligne(serie)} className="ligne" />
      {serie.map((p, i) => <g key={p.k}>
        <circle cx={x(i)} cy={y(p.ca)} r={serie.length > 40 ? 2 : 3.5} className="point"><title>{`${etiquette ? etiquette(p.k) : p.k} : ${fmt(p.ca)}`}</title></circle>
        {i % pas === 0 && <text x={x(i)} y={H - 8} className="axe" textAnchor="middle">{etiquette ? etiquette(p.k) : p.k}</text>}
      </g>)}
    </svg>
  );
}

/** Histogramme vertical (ex. ventes par heure). */
export function Histogramme({ donnees, etiquette }: { donnees: { k: string; v: number }[]; etiquette?: (v: number) => string }) {
  const L = 640; const H = 170; const g = 8; const b = 22;
  const max = Math.max(1, ...donnees.map((x) => x.v));
  const larg = (L - 2 * g) / Math.max(1, donnees.length);
  return (
    <svg viewBox={`0 0 ${L} ${H}`} className="graphe-svg" role="img" preserveAspectRatio="xMidYMid meet">
      {donnees.map((p, i) => {
        const h = ((H - b - 14) * p.v) / max; const top = p.v === max && max > 1;
        return <g key={p.k}><rect x={g + i * larg + 2} y={H - b - h} width={Math.max(2, larg - 4)} height={Math.max(h, p.v ? 2 : 0)} rx="3" className={top ? 'hbarre-max' : 'hbarre'}><title>{`${p.k} : ${etiquette ? etiquette(p.v) : fmt(p.v)}`}</title></rect>
          {(i % 2 === 0 || donnees.length < 13) && <text x={g + i * larg + larg / 2} y={H - 7} className="axe" textAnchor="middle">{p.k}</text>}</g>;
      })}
    </svg>
  );
}

/** Barres horizontales classées, avec valeur affichée au bout (classement de produits, clients, caissiers…). */
export function BarresH({ lignes, format = fmt, couleur = 0 }: { lignes: { id?: string | number; libelle: string; valeur: number; sous?: string }[]; format?: (n: number) => string; couleur?: number }) {
  const max = Math.max(1e-9, ...lignes.map((l) => Math.abs(l.valeur)));
  if (!lignes.length) return <div className="doux">—</div>;
  return (
    <div className="barres-h">
      {lignes.map((l, i) => (
        <div className="bh" key={l.id ?? i}>
          <div className="bh-tete"><span className="bh-nom" title={l.libelle}>{l.libelle}</span><strong>{format(l.valeur)}</strong></div>
          <div className="bh-piste"><i style={{ width: `${Math.max(2, (Math.abs(l.valeur) / max) * 100)}%`, background: l.valeur < 0 ? 'var(--alerte)' : COULEURS[(couleur + (i === 0 ? 0 : 0)) % COULEURS.length] }} /></div>
          {l.sous && <small className="doux">{l.sous}</small>}
        </div>
      ))}
    </div>
  );
}

/** Anneau de répartition avec légende (parts en %). */
export function Anneau({ parts }: { parts: { libelle: string; valeur: number }[] }) {
  const total = parts.reduce((t, p) => t + Math.max(0, p.valeur), 0);
  if (!total) return <div className="doux">—</div>;
  const R = 54; const C = 2 * Math.PI * R;
  let cumul = 0;
  return (
    <div className="anneau">
      <svg viewBox="0 0 140 140" role="img" className="anneau-svg">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--bord)" strokeWidth="20" />
        {parts.map((p, i) => {
          const part = Math.max(0, p.valeur) / total; const dash = part * C; const off = -cumul * C; cumul += part;
          return <circle key={p.libelle} cx="70" cy="70" r={R} fill="none" stroke={COULEURS[i % COULEURS.length]} strokeWidth="20" strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={off} transform="rotate(-90 70 70)"><title>{`${p.libelle} : ${(part * 100).toFixed(1)} %`}</title></circle>;
        })}
        <text x="70" y="76" textAnchor="middle" className="anneau-total">{court(total)}</text>
      </svg>
      <ul className="legende">
        {parts.map((p, i) => <li key={p.libelle}><i style={{ background: COULEURS[i % COULEURS.length] }} /><span>{p.libelle}</span><strong>{((Math.max(0, p.valeur) / total) * 100).toFixed(0)} %</strong></li>)}
      </ul>
    </div>
  );
}
