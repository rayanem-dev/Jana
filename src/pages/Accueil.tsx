import { appel } from '../api';
import { useT } from '../i18n';
import { Erreur, fmt, useCharge } from '../ui';

type Tb = { ca_mois: number; achats_mois: number; creances: number; dettes: number; valeur_stock: number; tresorerie: number; articles_en_alerte: number; factures_impayees: number; ventes_par_mois: { mois: string; ca: number }[] };

export default function Accueil() {
  const t = useT();
  const [d, , err] = useCharge<Tb | null>(() => appel('tableau_de_bord'), [], null);
  if (err) return <Erreur texte={err} />;
  if (!d) return null;
  const max = Math.max(1, ...d.ventes_par_mois.map((m) => m.ca));
  const cartes: [string, string][] = [
    [t('ca_mois'), fmt(d.ca_mois)], [t('achats_mois'), fmt(d.achats_mois)], [t('creances'), fmt(d.creances)], [t('dettes'), fmt(d.dettes)],
    [t('valeur_stock'), fmt(d.valeur_stock)], [t('tresorerie'), fmt(d.tresorerie)], [t('alertes'), String(d.articles_en_alerte)], [t('impayees'), String(d.factures_impayees)],
  ];
  return (
    <>
      <div className="entete"><h1>{t('accueil')}</h1></div>
      <div className="cartes">{cartes.map(([l, v]) => <div className="carte" key={l}><div className="lib">{l}</div><div className="val">{v}</div></div>)}</div>
      <div className="graphe">
        <h3>{t('ca_12')}</h3>
        <div className="barres">
          {d.ventes_par_mois.map((m) => (
            <div className="barre" key={m.mois} title={`${m.mois} : ${fmt(m.ca)}`}>
              <i style={{ height: `${Math.max(2, (m.ca / max) * 130)}px` }} />{m.mois.slice(5)}/{m.mois.slice(2, 4)}
            </div>
          ))}
          {!d.ventes_par_mois.length && <span style={{ color: 'var(--doux)' }}>{t('aucun')}</span>}
        </div>
      </div>
    </>
  );
}
