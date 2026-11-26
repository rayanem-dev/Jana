import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Champ, Erreur, Modal, Onglets, Table, aujourdhui, fmt, msg, qfmt, demander } from '../ui';

const TYPES_CHARGE = ['loyer', 'electricite', 'salaire', 'transport', 'achat_divers', 'autre'];
const TYPES_PERTE = ['casse', 'perime', 'vol', 'autre'];
const debutMois = () => `${aujourdhui().slice(0, 8)}01`;

/** Dépense payée avec le tiroir (ou un compte). */
export function FormCharge({ onClose, onFait }: { onClose: () => void; onFait: () => void }) {
  const t = useT();
  const [f, setF] = useState({ designation: '', montant: '', type: 'autre', note: '' });
  const [e, setE] = useState('');
  const ok = async () => { try { await appel('charge_ajouter', { ...f, montant: Number(f.montant) }); onFait(); onClose(); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('jc_charge')} onClose={onClose}>
      <Erreur texte={e} />
      <Champ label={t('designation')}><input autoFocus value={f.designation} onChange={(ev) => setF({ ...f, designation: ev.target.value })} /></Champ>
      <Champ label={t('jc_montant')}><input type="number" inputMode="decimal" step="any" value={f.montant} onChange={(ev) => setF({ ...f, montant: ev.target.value })} /></Champ>
      <Champ label={t('jc_type')}><select value={f.type} onChange={(ev) => setF({ ...f, type: ev.target.value })}>{TYPES_CHARGE.map((x) => <option key={x} value={x}>{t(`jc_t_${x}`)}</option>)}</select></Champ>
      <Champ label={t('observation')}><input value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></Champ>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!f.designation.trim() || !(Number(f.montant) > 0)} onClick={ok}>{t('enregistrer')}</button></div>
    </Modal>
  );
}

/** Dépôt au coffre / reprise au coffre (avec ou sans le tiroir). */
export function FormCoffre({ onClose, onFait }: { onClose: () => void; onFait: () => void }) {
  const t = useT();
  const [f, setF] = useState({ sens: 'E', montant: '', contrepartie: 'caisse', note: '' });
  const [e, setE] = useState('');
  const ok = async () => { try { await appel('coffre_mouvement', { ...f, montant: Number(f.montant) }); onFait(); onClose(); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('jc_coffre')} onClose={onClose}>
      <Erreur texte={e} />
      <Champ label={t('jc_sens')}><select value={f.sens} onChange={(ev) => setF({ ...f, sens: ev.target.value })}><option value="E">{t('jc_vers_coffre')}</option><option value="S">{t('jc_depuis_coffre')}</option></select></Champ>
      <Champ label={t('jc_montant')}><input autoFocus type="number" inputMode="decimal" step="any" value={f.montant} onChange={(ev) => setF({ ...f, montant: ev.target.value })} /></Champ>
      <Champ label={t('jc_contrepartie')}><select value={f.contrepartie} onChange={(ev) => setF({ ...f, contrepartie: ev.target.value })}><option value="caisse">{t('jc_avec_tiroir')}</option><option value="autre">{t('jc_autre_source')}</option></select></Champ>
      <Champ label={t('observation')}><input value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></Champ>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!(Number(f.montant) > 0)} onClick={ok}>{t('enregistrer')}</button></div>
    </Modal>
  );
}

function FormPerte({ onClose, onFait }: { onClose: () => void; onFait: () => void }) {
  const t = useT();
  const [articles, setArticles] = useState<{ id: number; code: string; designation_fr: string }[]>([]);
  const [f, setF] = useState({ texte: '', qte: '1', type: 'casse', note: '' });
  const [e, setE] = useState('');
  useEffect(() => { appel<typeof articles>('articles_liste').then(setArticles).catch(() => undefined); }, []);
  const choisi = articles.find((a) => `${a.code} — ${a.designation_fr}` === f.texte);
  const ok = async () => { try { await appel('perte_declarer', { article_id: choisi!.id, qte: Number(f.qte), type: f.type, note: f.note }); onFait(); onClose(); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('jc_perte')} onClose={onClose}>
      <Erreur texte={e} />
      <Champ label={t('articles')}><input list="jc-articles" autoFocus value={f.texte} onChange={(ev) => setF({ ...f, texte: ev.target.value })} /></Champ>
      <datalist id="jc-articles">{articles.map((a) => <option key={a.id} value={`${a.code} — ${a.designation_fr}`} />)}</datalist>
      <Champ label={t('qte')}><input type="number" step="any" value={f.qte} onChange={(ev) => setF({ ...f, qte: ev.target.value })} /></Champ>
      <Champ label={t('jc_type')}><select value={f.type} onChange={(ev) => setF({ ...f, type: ev.target.value })}>{TYPES_PERTE.map((x) => <option key={x} value={x}>{t(`jc_p_${x}`)}</option>)}</select></Champ>
      <Champ label={t('observation')}><input value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></Champ>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!choisi || !(Number(f.qte) > 0)} onClick={ok}>{t('enregistrer')}</button></div>
    </Modal>
  );
}

type Charge = { id: number; date: string; designation: string; montant: number; type: string; auteur?: string; compte?: string };
type Perte = { id: number; date: string; code: string; designation_fr: string; qte: number; type: string; valeur: number; auteur?: string };
type Mouv = { id: number; date: string; heure: string; sens: 'E' | 'S'; montant: number; contrepartie: string; note?: string; auteur?: string };

/** Charges, pertes de marchandise et coffre : listes de la période, saisie, solde du coffre. */
export function ChargesPertesCoffre() {
  const t = useT();
  const [onglet, setOnglet] = useState('charges');
  const [p, setP] = useState({ du: debutMois(), au: aujourdhui() });
  const [charges, setCharges] = useState<Charge[]>([]);
  const [pertes, setPertes] = useState<Perte[]>([]);
  const [coffre, setCoffre] = useState<Mouv[]>([]);
  const [solde, setSolde] = useState<{ entrees: number; sorties: number; solde: number } | null>(null);
  const [form, setForm] = useState<'charge' | 'perte' | 'coffre' | null>(null);
  const [e, setE] = useState('');
  const charger = useCallback(() => {
    appel<Charge[]>('charges_liste', p).then(setCharges).catch((x) => setE(msg(x)));
    appel<Perte[]>('pertes_liste', p).then(setPertes).catch(() => undefined);
    appel<Mouv[]>('coffre_liste', p).then(setCoffre).catch(() => undefined);
    appel<typeof solde>('coffre_solde').then(setSolde).catch(() => undefined);
  }, [p]);
  useEffect(charger, [charger]);
  const supprimer = async (id: number) => { const m = await demander(t('motif_correction')); if (!m) return; try { await appel('charge_supprimer', { id, motif: m }); charger(); } catch (x) { setE(msg(x)); } };
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <Onglets liste={[{ cle: 'charges', titre: t('jc_charges') }, { cle: 'pertes', titre: t('jc_pertes') }, { cle: 'coffre', titre: t('jc_coffre_t') }]} actif={onglet} onChange={setOnglet} />
      <div className="actions-ligne">
        <label>{t('date_du')} <input type="date" value={p.du} onChange={(ev) => setP({ ...p, du: ev.target.value })} style={{ width: 150 }} /></label>
        <label>{t('date_au')} <input type="date" value={p.au} onChange={(ev) => setP({ ...p, au: ev.target.value })} style={{ width: 150 }} /></label>
        <button className="primaire" onClick={() => setForm(onglet === 'charges' ? 'charge' : onglet === 'pertes' ? 'perte' : 'coffre')}>+ {t('nouveau')}</button>
        {onglet === 'coffre' && solde && <strong>{t('jc_solde_coffre')} : {fmt(solde.solde)}</strong>}
      </div>
      {onglet === 'charges' && (
        <>
          <p><strong>{t('total')} : {fmt(charges.reduce((s, c) => s + c.montant, 0))}</strong></p>
          <Table<Charge> lignes={charges} cols={[
            { titre: t('date'), rendu: (c) => c.date }, { titre: t('designation'), rendu: (c) => c.designation }, { titre: t('jc_type'), rendu: (c) => t(`jc_t_${c.type}`) },
            { titre: t('jc_compte'), rendu: (c) => c.compte ?? '' }, { titre: t('login'), rendu: (c) => c.auteur ?? '' }, { titre: t('jc_montant'), rendu: (c) => fmt(c.montant), num: true },
            { titre: '', rendu: (c) => <button className="icone" aria-label={t('supprimer')} onClick={() => supprimer(c.id)}>✕</button> },
          ]} />
        </>
      )}
      {onglet === 'pertes' && (
        <>
          <p><strong>{t('jc_valeur_perdue')} : {fmt(pertes.reduce((s, x) => s + x.valeur, 0))}</strong></p>
          <Table<Perte> lignes={pertes} cols={[
            { titre: t('date'), rendu: (x) => x.date }, { titre: t('code'), rendu: (x) => x.code }, { titre: t('designation'), rendu: (x) => x.designation_fr },
            { titre: t('qte'), rendu: (x) => qfmt(x.qte), num: true }, { titre: t('jc_type'), rendu: (x) => t(`jc_p_${x.type}`) }, { titre: t('jc_valeur'), rendu: (x) => fmt(x.valeur), num: true }, { titre: t('login'), rendu: (x) => x.auteur ?? '' },
          ]} />
        </>
      )}
      {onglet === 'coffre' && (
        <Table<Mouv> lignes={coffre} cols={[
          { titre: t('date'), rendu: (m) => `${m.date} ${m.heure.slice(0, 5)}` }, { titre: t('jc_sens'), rendu: (m) => (m.sens === 'E' ? `⬇ ${t('jc_vers_coffre')}` : `⬆ ${t('jc_depuis_coffre')}`) },
          { titre: t('jc_contrepartie'), rendu: (m) => (m.contrepartie === 'caisse' ? t('jc_avec_tiroir') : t('jc_autre_source')) }, { titre: t('observation'), rendu: (m) => m.note ?? '' },
          { titre: t('login'), rendu: (m) => m.auteur ?? '' }, { titre: t('jc_montant'), rendu: (m) => fmt(m.montant), num: true },
        ]} />
      )}
      {form === 'charge' && <FormCharge onClose={() => setForm(null)} onFait={charger} />}
      {form === 'perte' && <FormPerte onClose={() => setForm(null)} onFait={charger} />}
      {form === 'coffre' && <FormCoffre onClose={() => setForm(null)} onFait={charger} />}
    </div>
  );
}

type Z = {
  date: string; sessions: { id: number; caissier: string; ouvert_le: string; clos_le?: string; fond: number; tickets: number; ca_ttc: number }[]; tickets: number; annulations: number;
  ventes_clients: number; ventes_anonymes: number; ventes_total: number; avoirs: number; ca_net: number; remises: number; par_mode: Record<string, number>; bons_vendus: number; credit_clients: number;
  tva: { taux: number; base_ht: number; tva: number }[]; achats: number; reglements_fournisseurs: number; encaissements_clients: number; charges: number; pertes: number;
  coffre_entrees: number; coffre_sorties: number; coffre_solde: number; ouverture: number; fermeture_prevue: number; fermeture_comptee: number | null; ecart: number | null;
};

/** État Z : récapitulatif complet de la journée de caisse, imprimable. */
export function EtatZ({ sessionId }: { sessionId?: number }) {
  const t = useT();
  const { langue } = useLangue();
  const [date, setDate] = useState(aujourdhui());
  const [z, setZ] = useState<Z | null>(null);
  const [e, setE] = useState('');
  useEffect(() => { appel<Z>('etat_z', sessionId ? { session_id: sessionId } : { date }).then((r) => { setZ(r); setE(''); }).catch((x) => setE(msg(x))); }, [date, sessionId]);
  const modes: Record<string, string> = { E: t('especes'), C: t('cheque'), V: t('virement'), B: t('carte'), F: t('mode_F'), A: t('echange') };
  const L = (lib: string, v: number | null, fort = false) => (v === null ? null : <div className={`recap${fort ? ' fort' : ''}${fort && v < 0 ? ' neg' : ''}`} key={lib}><span>{lib}</span><span>{fmt(v)}</span></div>);
  const contenu = z && (
    <div className="bilan">
      <div className="recap fort"><span>{t('jc_z_titre')} — {z.date}</span><span>{z.sessions.length} {t('jc_sessions')}</span></div>
      {L(t('jc_ouverture'), z.ouverture)}
      <h4>{t('ventes')}</h4>
      <div className="recap"><span>{t('tickets')}</span><span>{z.tickets}{z.annulations ? ` (−${z.annulations})` : ''}</span></div>
      {L(t('jc_ventes_anonymes'), z.ventes_anonymes)}{L(t('jc_ventes_clients'), z.ventes_clients)}{L(t('jc_avoirs'), -z.avoirs)}{L(t('jc_ca_net'), z.ca_net, true)}{L(t('remise'), z.remises)}
      <h4>{t('jc_encaisse')}</h4>
      {Object.entries(z.par_mode).map(([m, v]) => L(modes[m] ?? m, v))}
      {L(t('jc_credit'), z.credit_clients)}
      <h4>{t('total_tva')}</h4>
      {z.tva.map((x) => <div className="recap" key={x.taux}><span>{x.taux} % ({t('total_ht')} {fmt(x.base_ht)})</span><span>{fmt(x.tva)}</span></div>)}
      <h4>{t('jc_mouvements')}</h4>
      {L(t('jc_encaissements_clients'), z.encaissements_clients)}{L(t('achats'), z.achats)}{L(t('jc_reglements_fourn'), z.reglements_fournisseurs)}{L(t('jc_charges'), z.charges)}{L(t('jc_valeur_perdue'), z.pertes)}
      {L(t('jc_coffre_entrees'), z.coffre_entrees)}{L(t('jc_coffre_sorties'), z.coffre_sorties)}{L(t('jc_solde_coffre'), z.coffre_solde)}
      <h4>{t('jc_tiroir')}</h4>
      {L(t('jc_fermeture_prevue'), z.fermeture_prevue, true)}{L(t('especes_comptees'), z.fermeture_comptee)}{L(t('ecart'), z.ecart, true)}
    </div>
  );
  void langue;
  return (
    <div className="graphe">
      <Erreur texte={e} />
      {!sessionId && <div className="actions-ligne"><label>{t('date')} <input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} style={{ width: 160 }} /></label></div>}
      {contenu}
      {z && <div className="pied" style={{ justifyContent: 'flex-start' }}><button onClick={() => (window.gc ? window.gc.imprimer('a4') : window.print())}>{t('imprimer')}</button></div>}
      {z && createPortal(<div className="impression"><h1>{t('jc_z_titre')} — {z.date}</h1>{contenu}</div>, document.body)}
    </div>
  );
}
