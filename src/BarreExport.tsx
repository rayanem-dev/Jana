// Barre d'export commune à tous les rapports : Excel (.xlsx natif), PDF et impression, plus l'en-tête imprimable.
import { createPortal } from 'react-dom';
import { appel } from './api';
import { useT } from './i18n';
import { exporterXlsx, type Cell, type Rapport } from './rapports';
import { aujourdhui, fmt, qfmt, useCharge, useUtilisateur } from './ui';

type Societe = { societe_nom?: string; societe_adresse?: string };

/** Table imprimable d'un rapport, avec en-tête société + titre + période + utilisateur + date d'édition, et pied de page. */
function ImpressionRapport({ rapport, periode }: { rapport: Rapport; periode?: string }) {
  const t = useT();
  const user = useUtilisateur();
  const [p] = useCharge<Societe>(() => appel('parametres_publics'), [], {});
  return (
    <div className="impression rapport">
      <div className="tete">
        <div><h1>{p.societe_nom}</h1>{p.societe_adresse && <div>{p.societe_adresse}</div>}</div>
        <div className="droite">
          <div className="titre-rapport">{rapport.titre}</div>
          {periode && <div>{periode}</div>}
        </div>
      </div>
      {rapport.resume && <div className="cartes">{rapport.resume.map(([l, v]) => <div className="carte" key={l}><div className="lib">{l}</div><div className="val">{v}</div></div>)}</div>}
      <table>
        <thead><tr>{rapport.colonnes.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>
          {rapport.lignes.map((ligne, i) => (
            <tr key={i}>{ligne.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : ''}>{formater(v, rapport.formats?.[j])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="pied">{t('ta_edite_le')} {aujourdhui()}{user && ` — ${user.nom || user.login}`}</div>
    </div>
  );
}

function formater(v: Cell, f?: 'n' | 'q' | 'pct') {
  if (typeof v !== 'number') return v ?? '';
  if (f === 'pct') return `${v.toLocaleString('fr-DZ', { maximumFractionDigits: 1 })} %`;
  if (f === 'n') return String(v);
  if (f === 'q') return qfmt(v);
  return fmt(v);
}

/** Boutons Excel / PDF communs à tous les rapports, plus le gabarit d'impression caché associé. */
export default function BarreExport({ rapport, periode }: { rapport: Rapport | null; periode?: string }) {
  const t = useT();
  const pdf = async () => { if (window.gc) await window.gc.pdf(rapport?.titre ?? 'rapport'); else window.print(); };
  return (
    <>
      <button disabled={!rapport} onClick={() => rapport && exporterXlsx(rapport)}>{t('ta_exporter')}</button>
      <button disabled={!rapport} onClick={pdf}>{t('ta_pdf')}</button>
      {rapport && createPortal(<ImpressionRapport rapport={rapport} periode={periode} />, document.body)}
    </>
  );
}
