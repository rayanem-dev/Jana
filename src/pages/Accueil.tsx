import { useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Erreur, Onglets, Table, fmt, useCharge, useDroit, useModule } from '../ui';

type Tb = { ca_mois: number; achats_mois: number; creances: number; dettes: number; valeur_stock: number; tresorerie: number; articles_en_alerte: number; factures_impayees: number; ventes_par_mois: { mois: string; ca: number }[] };
type Groupe = { tiers_id: number; nom: string; tel?: string; total: number; nb: number; retard_max: number; prochaine_echeance: string | null };
type Balance = { periodes: number[]; lignes: { tiers_id: number; nom: string; courant: number; t1: number; t2: number; t3: number; total: number }[]; total: { courant: number; t1: number; t2: number; t3: number; total: number } };
type Perime = { id: number; numero: string; dlc: string; code: string; designation_fr: string; stock: number; valeur: number; perime: boolean };

export default function Accueil() {
  const t = useT();
  const ech = useModule('echeancier'); const lots = useModule('lots');
  const [onglet, setOnglet] = useState('tb');
  const onglets = [{ cle: 'tb', titre: t('accueil') }, ...(ech ? [{ cle: 'appeler', titre: t('a_appeler') }, { cle: 'ordres', titre: t('ordres_paiement') }, { cle: 'balance', titre: t('balance_agee') }] : []), ...(lots ? [{ cle: 'perime', titre: t('peremptions') }] : [])];
  return (
    <>
      <div className="entete"><h1>{t('accueil')}</h1></div>
      {onglets.length > 1 && <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />}
      {onglet === 'tb' && <TableauDeBord />}
      {onglet === 'appeler' && <ClientsAAppeler />}
      {onglet === 'ordres' && <Ordres />}
      {onglet === 'balance' && <BalanceAgee />}
      {onglet === 'perime' && <Peremptions />}
    </>
  );
}

function TableauDeBord() {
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

function listeGroupes(titreRetard: string, lignes: Groupe[], t: (k: string) => string) {
  return (
    <Table<Groupe & { id: number }> lignes={lignes.map((l) => ({ ...l, id: l.tiers_id }))} cols={[
      { titre: t('tiers'), rendu: (g) => g.nom }, { titre: t('tel'), rendu: (g) => g.tel ?? '' }, { titre: t('nb_docs'), num: true, rendu: (g) => g.nb },
      { titre: t('echeance'), rendu: (g) => g.prochaine_echeance ?? '' }, { titre: titreRetard, num: true, rendu: (g) => <span className={g.retard_max > 0 ? 'neg' : ''}>{g.retard_max > 0 ? g.retard_max : `${g.retard_max} ${t('jours')}`}</span> },
      { titre: t('montant'), num: true, rendu: (g) => fmt(g.total) },
    ]} />
  );
}
function ClientsAAppeler() { const t = useT(); const [l, , err] = useCharge<Groupe[]>(() => appel('clients_a_appeler'), [], []); return <><Erreur texte={err} />{listeGroupes(t('retard'), l, t)}</>; }
function Ordres() { const t = useT(); const [l, , err] = useCharge<Groupe[]>(() => appel('ordres_paiement', { jours: 7 }), [], []); return <><Erreur texte={err} />{listeGroupes(t('retard'), l, t)}</>; }

function BalanceAgee() {
  const t = useT();
  const [dom, setDom] = useState<'V' | 'A'>('V');
  const [b, , err] = useCharge<Balance | null>(() => appel('balance_agee', { domaine: dom }), [dom], null);
  if (!b) return <Erreur texte={err} />;
  const [p1, p2, p3] = b.periodes;
  return (
    <>
      <Onglets liste={[{ cle: 'V', titre: t('clients') }, { cle: 'A', titre: t('fournisseurs') }]} actif={dom} onChange={(c) => setDom(c as 'V' | 'A')} />
      <Table<Balance['lignes'][0] & { id: number }> lignes={b.lignes.map((l) => ({ ...l, id: l.tiers_id }))} cols={[
        { titre: t('tiers'), rendu: (l) => l.nom }, { titre: `${t('courant')} (≤ ${p1})`, num: true, rendu: (l) => fmt(l.courant) }, { titre: `${p1}-${p2}`, num: true, rendu: (l) => fmt(l.t1) },
        { titre: `${p2}-${p3}`, num: true, rendu: (l) => fmt(l.t2) }, { titre: `${t('plus_de')} ${p3}`, num: true, rendu: (l) => <span className={l.t3 > 0 ? 'neg' : ''}>{fmt(l.t3)}</span> }, { titre: t('montant'), num: true, rendu: (l) => <strong>{fmt(l.total)}</strong> },
      ]} />
      <div className="totaux" style={{ marginTop: 10 }}><div className="fort"><span>{t('montant')}</span><span>{fmt(b.total.total)}</span></div></div>
    </>
  );
}

function Peremptions() {
  const t = useT();
  const [jours, setJours] = useState(30);
  const [l, , err] = useCharge<Perime[]>(() => appel('peremptions', { jours }), [jours], []);
  return (
    <>
      <div className="entete"><label>{t('jours')} <input type="number" style={{ width: 90 }} value={jours} onChange={(ev) => setJours(Number(ev.target.value) || 0)} /></label></div>
      <Erreur texte={err} />
      <Table<Perime> lignes={l} cols={[
        { titre: t('code'), rendu: (x) => x.code }, { titre: t('designation'), rendu: (x) => x.designation_fr }, { titre: t('lot'), rendu: (x) => x.numero },
        { titre: t('dlc'), rendu: (x) => <span className={x.perime ? 'neg' : ''}>{x.dlc}{x.perime ? ` · ${t('perime')}` : ''}</span> }, { titre: t('qte_stock'), num: true, rendu: (x) => x.stock }, { titre: t('valeur'), num: true, rendu: (x) => fmt(x.valeur) },
      ]} />
    </>
  );
}
void useDroit;
