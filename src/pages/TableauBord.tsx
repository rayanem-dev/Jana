import { useMemo, useState } from 'react';
import { appel } from '../api';
import { Anneau, BarresH, Courbe, Histogramme, Kpi, court } from '../graphiques';
import { useLangue, useT } from '../i18n';
import { Erreur, Table, fmt, useCharge } from '../ui';

type Serie = { k: string; ca: number }[];
type Ind = { ca: number; tickets: number; panier: number; retours: number; achats: number; marge: number | null; taux_marge: number | null };
type Produit = { id: number; code: string; designation_fr: string; designation_ar?: string; famille: string; qte: number; ca: number; marge: number | null; taux_marge: number | null };
type Caissier = { id: number; nom: string; tickets: number; ca: number; panier: number; marge: number | null; remises: number; annulations: number; montant_annul: number; ecart_caisse: number; sessions_ecart: number };
type Tiers = { id: number; nom_fr: string; nom_ar?: string; solde?: number; ca?: number; nb?: number; plafond?: number };
type Analyse = {
  periode: { du: string; au: string; nb: number }; marges: boolean;
  kpi: Ind & { var_ca: number | null; var_tickets: number | null; var_panier: number | null; var_achats: number | null; var_marge: number | null };
  jours: { aujourdhui: Ind; hier: Ind; semaine: Ind; semaine_prec: Ind };
  courbe: Serie; courbe_prec: Serie; heures: { h: number; ca: number; n: number }[]; produits: Produit[];
  familles: { nom_fr: string; nom_ar: string; ca: number; marge: number | null }[]; caissiers: Caissier[]; clients: Tiers[]; creances: Tiers[]; dettes: Tiers[];
  finances: { creances: number; dettes: number; tresorerie: number; valeur_stock: number | null; factures_impayees: number } | null;
  alertes: { stock_bas: { id: number; code: string; designation_fr: string; designation_ar?: string; stock: number; seuil_alerte: number }[]; nb_ruptures: number; stock_negatif: number;
    dormants: { id: number; designation_fr: string; designation_ar?: string; stock: number; valeur: number | null }[]; commandes_retard: { id: number; ref: string; fournisseur: string; jours: number }[]; ecarts_caisse: { id: number; date: string; caissier: string; ecart: number }[]; controle: { echecs: number; repetees: number; responsable_refuses: number; acces_refuses: number } | null; cheques: { echus: { nb: number; montant: number }; impayes: { nb: number; montant: number }; a_encaisser: { nb: number; montant: number } } | null };
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const PERIODES = ['aujourdhui', '7j', 'mois', 'mois_prec', 'annee', 'perso'] as const;
type Per = (typeof PERIODES)[number];
function bornes(p: Per): { du: string; au: string } {
  const j = new Date();
  if (p === 'aujourdhui') return { du: iso(j), au: iso(j) };
  if (p === '7j') return { du: iso(plus(j, -6)), au: iso(j) };
  if (p === 'mois_prec') { const d = new Date(j.getFullYear(), j.getMonth() - 1, 1); return { du: iso(d), au: iso(new Date(j.getFullYear(), j.getMonth(), 0)) }; }
  if (p === 'annee') return { du: `${j.getFullYear()}-01-01`, au: iso(j) };
  return { du: `${iso(j).slice(0, 7)}-01`, au: iso(j) };
}

export default function TableauBord() {
  const t = useT();
  const { langue } = useLangue();
  const [per, setPer] = useState<Per>('mois');
  const [perso, setPerso] = useState(bornes('mois'));
  const b = per === 'perso' ? perso : bornes(per);
  const [d, , err] = useCharge<Analyse | null>(() => appel<Analyse>('analyse_tableau', b), [b.du, b.au], null);
  const nomA = (x: { nom_fr?: string; nom_ar?: string; designation_fr?: string; designation_ar?: string }) => (langue === 'ar' ? (x.designation_ar || x.nom_ar || x.designation_fr || x.nom_fr) : (x.designation_fr || x.nom_fr)) ?? '';
  const etiqDate = (k: string) => (k.length === 7 ? `${k.slice(5)}/${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`);
  const classes = useMemo(() => {
    if (!d) return { rentables: [], vendus: [] };
    const avecMarge = d.marges;
    return {
      rentables: avecMarge ? [...d.produits].sort((x, y) => (y.marge ?? 0) - (x.marge ?? 0)).slice(0, 8) : [],
      vendus: [...d.produits].sort((x, y) => y.ca - x.ca).slice(0, 8),
    };
  }, [d]);
  if (err) return <Erreur texte={err} />;

  return (
    <>
      <div className="periodes masque-impression">
        {PERIODES.filter((p) => p !== 'perso').map((p) => <button key={p} className={per === p ? 'actif' : ''} onClick={() => setPer(p)}>{t(`ta_${p}`)}</button>)}
        <button className={per === 'perso' ? 'actif' : ''} onClick={() => setPer('perso')}>{t('ta_perso')}</button>
        {per === 'perso' && <><input type="date" value={perso.du} onChange={(e) => setPerso({ ...perso, du: e.target.value })} aria-label={t('ta_du')} /><span>→</span><input type="date" value={perso.au} onChange={(e) => setPerso({ ...perso, au: e.target.value })} aria-label={t('ta_au')} /></>}
      </div>
      {!d ? null : (
        <>
          <div className="cartes">
            <Kpi libelle={t('ta_ca')} valeur={fmt(d.kpi.ca)} variation={d.kpi.var_ca} aide={t('ta_vs')} />
            <Kpi libelle={t('ta_tickets')} valeur={d.kpi.tickets} variation={d.kpi.var_tickets} aide={t('ta_vs')} />
            <Kpi libelle={t('ta_panier')} valeur={fmt(d.kpi.panier)} variation={d.kpi.var_panier} aide={t('ta_vs')} />
            {d.marges && <Kpi libelle={t('ta_marge')} valeur={fmt(d.kpi.marge)} variation={d.kpi.var_marge} aide={`${d.kpi.taux_marge ?? 0} % ${t('ta_taux_marge')}`} />}
            <Kpi libelle={t('ta_achats')} valeur={fmt(d.kpi.achats)} variation={d.kpi.var_achats} bon="baisse" aide={t('ta_vs')} />
            {d.finances && <>
              <div className="carte"><div className="lib">{t('ta_tresorerie')}</div><div className="val">{fmt(d.finances.tresorerie)}</div></div>
              <div className="carte"><div className="lib">{t('ta_creances_tot')}</div><div className="val">{fmt(d.finances.creances)}</div><div className="var doux">{d.finances.factures_impayees} {t('ta_impayees').toLowerCase()}</div></div>
              <div className="carte"><div className="lib">{t('ta_dettes_tot')}</div><div className="val">{fmt(d.finances.dettes)}</div></div>
              {d.finances.valeur_stock != null && <div className="carte"><div className="lib">{t('ta_valeur_stock')}</div><div className="val">{fmt(d.finances.valeur_stock)}</div></div>}
            </>}
          </div>

          <div className="resume-jours">
            <div className="panneau"><h3>{t('ta_aujourdhui')}<small>{t('ta_vs_hier')} : {fmt(d.jours.hier.ca)}</small></h3><div className="val" style={{ fontSize: 22, fontWeight: 600 }}>{fmt(d.jours.aujourdhui.ca)}</div><small className="doux">{d.jours.aujourdhui.tickets} {t('ta_tickets').toLowerCase()}</small></div>
            <div className="panneau"><h3>{t('ta_semaine')}<small>{t('ta_vs_sem')} : {fmt(d.jours.semaine_prec.ca)}</small></h3><div className="val" style={{ fontSize: 22, fontWeight: 600 }}>{fmt(d.jours.semaine.ca)}</div><small className="doux">{d.jours.semaine.tickets} {t('ta_tickets').toLowerCase()}</small></div>
          </div>

          <div className="panneau" style={{ marginBottom: 14 }}>
            <h3>{t('ta_courbe')}<small><span style={{ color: 'var(--c1)' }}>━</span> {t('ta_actuelle')} · <span>┅</span> {t('ta_precedente')}</small></h3>
            <Courbe serie={d.courbe} precedente={d.courbe_prec} etiquette={etiqDate} />
          </div>

          <div className="grille-2">
            <div className="panneau"><h3>{t('ta_heures')}</h3><Histogramme donnees={d.heures.map((x) => ({ k: `${x.h}h`, v: x.ca }))} etiquette={(v) => fmt(v)} /></div>
            <div className="panneau"><h3>{t('ta_familles')}</h3><Anneau parts={d.familles.slice(0, 6).map((f) => ({ libelle: langue === 'ar' ? f.nom_ar : f.nom_fr, valeur: f.ca }))} /></div>
          </div>

          <div className="grille-2">
            {d.marges && <div className="panneau"><h3>{t('ta_rentables')}<small>{t('ta_marge')}</small></h3>
              <BarresH couleur={1} lignes={classes.rentables.map((p) => ({ id: p.id, libelle: nomA(p), valeur: p.marge ?? 0, sous: `${p.taux_marge ?? 0} % · ${p.qte} ${t('ta_vendues')}` }))} format={(n) => fmt(n)} /></div>}
            <div className="panneau"><h3>{t('ta_vendus')}<small>{t('ta_ca')}</small></h3>
              <BarresH lignes={classes.vendus.map((p) => ({ id: p.id, libelle: nomA(p), valeur: p.ca, sous: `${p.qte} ${t('ta_vendues')}` }))} format={(n) => fmt(n)} /></div>
          </div>

          <div className="panneau" style={{ marginBottom: 14 }}>
            <h3>{t('ta_caissiers')}</h3>
            {!d.caissiers.length ? <span className="doux">{t('ta_aucune')}</span> : (
              <Table<Caissier> lignes={d.caissiers} cols={[
                { titre: t('nom'), rendu: (c) => c.nom },
                { titre: t('ta_ca'), num: true, rendu: (c) => fmt(c.ca) },
                { titre: t('ta_tickets'), num: true, rendu: (c) => c.tickets },
                { titre: t('ta_panier'), num: true, rendu: (c) => fmt(c.panier) },
                ...(d.marges ? [{ titre: t('ta_marge'), num: true, rendu: (c: Caissier) => fmt(c.marge) }] : []),
                { titre: t('ta_remises'), num: true, rendu: (c) => fmt(c.remises) },
                { titre: t('ta_annul'), num: true, rendu: (c) => (c.annulations ? <span className="neg">{c.annulations} ({fmt(c.montant_annul)})</span> : 0) },
                { titre: t('ta_ecart'), num: true, rendu: (c) => <span className={Math.abs(c.ecart_caisse) > 0.005 ? 'neg' : ''}>{fmt(c.ecart_caisse)}</span> },
              ]} />
            )}
          </div>

          <div className="grille-2">
            <div className="panneau"><h3>{t('ta_clients')}</h3><BarresH couleur={3} lignes={d.clients.map((c) => ({ id: c.id, libelle: nomA(c), valeur: c.ca ?? 0, sous: `${c.nb ?? 0} ${t('ta_documents').toLowerCase()}` }))} format={(n) => fmt(n)} /></div>
            {d.finances && <div className="panneau"><h3>{t('ta_creances')}</h3><BarresH couleur={2} lignes={d.creances.map((c) => ({ id: c.id, libelle: nomA(c), valeur: c.solde ?? 0, sous: c.plafond && (c.solde ?? 0) > c.plafond ? `⚠ ${fmt(c.plafond)}` : undefined }))} format={(n) => fmt(n)} /></div>}
            {d.finances && <div className="panneau"><h3>{t('ta_dettes')}</h3><BarresH couleur={4} lignes={d.dettes.map((c) => ({ id: c.id, libelle: nomA(c), valeur: c.solde ?? 0 }))} format={(n) => fmt(n)} /></div>}
          </div>

          <div className="panneau">
            <h3>{t('ta_alertes')}</h3>
            <Alertes d={d} nomA={nomA} />
          </div>
        </>
      )}
    </>
  );
}

function Alertes({ d, nomA }: { d: Analyse; nomA: (x: { designation_fr?: string; designation_ar?: string }) => string }) {
  const t = useT();
  const a = d.alertes;
  const chq = a.cheques && (a.cheques.echus.nb > 0 || a.cheques.impayes.nb > 0) ? a.cheques : null;
  const ctl = a.controle && (a.controle.echecs > 0 || a.controle.repetees > 0 || a.controle.responsable_refuses > 0) ? a.controle : null;
  const rien = !ctl && !chq && !a.stock_bas.length && !a.nb_ruptures && !a.stock_negatif && !a.dormants.length && !a.commandes_retard.length && !a.ecarts_caisse.length;
  if (rien) return <span className="doux">{t('ta_rien')}</span>;
  return (
    <div className="alertes">
      {(a.nb_ruptures > 0 || a.stock_negatif > 0) && <div className="alerte-bloc"><h4>{a.nb_ruptures > 0 && `${a.nb_ruptures} ${t('ta_ruptures')}`}{a.nb_ruptures > 0 && a.stock_negatif > 0 && ' · '}{a.stock_negatif > 0 && `${a.stock_negatif} ${t('ta_stock_neg')}`}</h4></div>}
      {ctl && <div className="alerte-bloc"><h4>{t('ct_alerte_dashboard')}</h4><ul>{ctl.echecs > 0 && <li>{ctl.echecs} {t('ct_dash_echecs')}{ctl.repetees > 0 ? ` — ${ctl.repetees} ${t('ct_dash_repetees')}` : ''}</li>}{ctl.responsable_refuses > 0 && <li><span className="neg">{ctl.responsable_refuses} {t('ct_alerte_responsable')}</span></li>}</ul></div>}
      {chq && <div className="alerte-bloc"><h4>{t('ch_alerte')}</h4><ul>{chq.echus.nb > 0 && <li>{chq.echus.nb} {t('ch_alerte_echus')} — {fmt(chq.echus.montant)}</li>}{chq.impayes.nb > 0 && <li><span className="neg">{chq.impayes.nb} {t('ch_alerte_impayes')} — {fmt(chq.impayes.montant)}</span></li>}</ul></div>}
      {a.stock_bas.length > 0 && <div className="alerte-bloc"><h4>{t('ta_stock_bas')}</h4><ul>{a.stock_bas.map((x) => <li key={x.id}>{nomA(x)} — {x.stock} / {x.seuil_alerte}</li>)}</ul></div>}
      {a.commandes_retard.length > 0 && <div className="alerte-bloc"><h4>{t('ta_cmd_retard')}</h4><ul>{a.commandes_retard.map((x) => <li key={x.id}>{x.ref} — {x.fournisseur} ({x.jours} {t('ta_jours')})</li>)}</ul></div>}
      {a.ecarts_caisse.length > 0 && <div className="alerte-bloc"><h4>{t('ta_ecarts')}</h4><ul>{a.ecarts_caisse.map((x) => <li key={x.id}>{x.date} — {x.caissier} : <span className="neg">{fmt(x.ecart)}</span></li>)}</ul></div>}
      {a.dormants.length > 0 && <div className="alerte-bloc info"><h4>{t('ta_dormants')}</h4><ul>{a.dormants.map((x) => <li key={x.id}>{nomA(x)} — {x.stock}{x.valeur != null ? ` (${court(x.valeur)})` : ''}</li>)}</ul></div>}
    </div>
  );
}
