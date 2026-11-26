import { FormCharge, FormCoffre } from './JourneeCaisse';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appel, type Materiel } from '../api';
import { afficher, imprimerPage, imprimerTicket, lireMateriel, ouvrirTiroir } from '../materiel';
import { useLangue, useT } from '../i18n';
import { normaliserCode, toucheImprimable } from '../scanner';
import { Erreur, Modal, fmt, msg, nomL, nomLigne, qfmt, useCharge, useModule, demander } from '../ui';

type Art = { vente_vrac?: number; id: number; code: string; designation_fr: string; designation_ar?: string; famille_id: number | null; unite: string; prix_ht: number; tva_taux: number; stock: number; suivi_serie?: number; qte_defaut?: number };
type Panier = { article_id: number; qte: number; prix_ht?: number; series?: string; manuel?: { designation: string; prix_ttc: number; tva_taux: number } };
type LCalc = { article_id: number; article_code: string; designation: string; designation_ar?: string; qte: number; prix_ht: number; remise_pct: number; tva_taux: number; offert: boolean };
type Bon = { id: number; montant: number; points: number; date_fin: string | null };
type Calc = { lignes: LCalc[]; total_ht: number; total_remise: number; total_tva: number; net_a_payer: number; exonere: boolean; points_gagnes: number; points_solde: number; client: string; bons: Bon[] };
type Tiers = { id: number; code: string; nom_fr: string; points?: number };
type Bilan = { charges?: number; coffre_vers?: number; coffre_depuis?: number; id: number; caissier: string; compte: string; ouvert_le: string; clos_le?: string; fond: number; tickets: number; annulations: number; ca_ttc: number; par_mode: Record<string, number>; especes_attendues: number; especes_comptees?: number; ecart?: number; ouverte: boolean };
type Paiement = { mode: 'E' | 'C' | 'V' | 'B'; montant: number };
type Recu = { document: any; rendu: number; credit: number; points_gagnes: number; points_solde: number; bons_crees: { montant: number }[]; remboursement?: number };
type Echange = { ticket: any; retours: { article_id: number; qte: number }[]; credit: number };
type Sup = { login: string; mdp: string };
type Pub = Record<string, string>;

const ttcLigne = (l: LCalc, exo: boolean) => l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 + (exo ? 0 : l.tva_taux) / 100);
const MODES: Record<string, string> = { E: 'especes', C: 'cheque', V: 'virement', B: 'carte' };
const REFUS = /réservé|non autorisée|supérieure au maximum/;

/** Demande le mot de passe d'un responsable quand l'action dépasse les droits du caissier, puis relance l'action. */
const SupCtx = createContext<<T>(f: (sup?: Sup) => Promise<T>) => Promise<T>>(async (f) => f());
const useSup = () => useContext(SupCtx);

export default function Caisse({ role }: { role: string }) {
  const [session, rechSession] = useCharge<Bilan | null>(() => appel('pos_session'), [], null);
  const [chargee, setChargee] = useState(false);
  useEffect(() => { setChargee(true); }, [session]);
  const [pub] = useCharge<Pub>(() => appel('parametres_publics'), [], {});
  if (!chargee) return null;
  if (!session) return <Ouverture onOuverte={rechSession} />;
  return <Vente session={session} pub={pub} role={role} onChange={rechSession} />;
}

function Ouverture({ onOuverte }: { onOuverte: () => void }) {
  const t = useT();
  const [comptes] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('pos_comptes_caisse'), [], []);
  const [fond, setFond] = useState('0');
  const [compte, setCompte] = useState<number | ''>('');
  const [e, setE] = useState('');
  const ouvrir = async () => { try { await appel('pos_ouvrir', { fond: Number(fond), compte_id: compte || undefined }); onOuverte(); } catch (x) { setE(msg(x)); } };
  return (
    <div className="caisse-ouverture">
      <h1>{t('caisse_pos')}</h1>
      <Erreur texte={e} />
      {comptes.length > 1 && (
        <label className="champ"><span>{t('compte')}</span>
          <select value={compte} onChange={(ev) => setCompte(ev.target.value ? Number(ev.target.value) : '')}><option value="" />{comptes.map((c) => <option key={c.id} value={c.id}>{c.nom_fr}</option>)}</select>
        </label>
      )}
      <label className="champ"><span>{t('fond_caisse')}</span><input type="number" inputMode="decimal" step="any" value={fond} onChange={(ev) => setFond(ev.target.value)} autoFocus onKeyDown={(ev) => ev.key === 'Enter' && ouvrir()} /></label>
      <button className="primaire gros" onClick={ouvrir}>{t('ouvrir_caisse')}</button>
    </div>
  );
}

function Vente({ session, pub, role, onChange }: { session: Bilan; pub: Pub; role: string; onChange: () => void }) {
  const t = useT();
  const { langue } = useLangue();
  const fidelite = useModule('fidelite');
  const peutModifierPrix = role === 'admin' || pub.pos_modif_prix === '1';
  const peutAnnuler = role === 'admin' || role === 'ventes';
  const manuelOk = role === 'admin' || pub.pos_manuel !== '0';
  const inconnuOk = role === 'admin' || pub.pos_produit_inconnu !== '0';
  const [panier, setPanier] = useState<Panier[]>([]);
  const [client, setClient] = useState<Tiers | null>(null);
  const [remise, setRemise] = useState(0);
  const [calc, setCalc] = useState<Calc | null>(null);
  const [erreur, setErreur] = useState('');
  const [terme, setTerme] = useState('');
  const [famille, setFamille] = useState<number | ''>('');
  const [editRacc, setEditRacc] = useState(false);
  const [dlg, setDlg] = useState<'paiement' | 'clients' | 'attente' | 'tickets' | 'cloture' | 'remise' | 'prix' | 'bilan' | 'manuel' | 'echange' | 'inconnu' | 'charge' | 'coffre' | null>(null);
  const [inconnu, setInconnu] = useState('');
  const [prixLigne, setPrixLigne] = useState<number | null>(null);
  const [recu, setRecu] = useState<Recu | null>(null);
  const [echange, setEchange] = useState<Echange | null>(null);
  const [aImprimer, setAImprimer] = useState<any>(null);
  const [supDemande, setSupDemande] = useState<{ ok: (s: Sup | null) => void } | null>(null);
  const champRecherche = useRef<HTMLInputElement>(null);
  const [mat, setMat] = useState<Materiel | null>(null);
  const [poids, setPoids] = useState<number | null>(null);
  const poidsRef = useRef<number | null>(null);
  useEffect(() => { void lireMateriel().then(setMat); }, []);
  const peser = async () => {
    const r = await window.gc!.materiel.peser();
    if (r.erreur || typeof r.ok !== 'object') { setErreur(r.erreur || ''); return; }
    if (!r.ok.stable) { setErreur(t('poids_instable')); return; }
    setErreur(''); poidsRef.current = r.ok.poids_kg; setPoids(r.ok.poids_kg); refocus();
  };
  const refocus = () => setTimeout(() => champRecherche.current?.focus(), 30);

  const [articles] = useCharge<Art[]>(() => appel('pos_rechercher', { terme: terme.trim(), famille_id: famille || undefined, tiers_id: client?.id }), [terme, famille, client?.id], []);
  const [familles] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('familles_liste').catch(() => []), [], []);
  const [raccs, rechRaccs] = useCharge<{ id: number; texte: string; article_id: number }[]>(() => appel('pos_raccourcis_liste'), [], []);
  const [attentes, rechAttentes] = useCharge<any[]>(() => appel('pos_attente_liste'), [], []);

  const avecSup = useCallback(async <T,>(f: (sup?: Sup) => Promise<T>): Promise<T> => {
    try { return await f(); } catch (x) {
      if (!REFUS.test(msg(x))) throw x;
      const s = await new Promise<Sup | null>((ok) => setSupDemande({ ok }));
      setSupDemande(null);
      if (!s) throw x;
      return f(s);
    }
  }, []);

  // Recalcul du ticket (promotions, totaux, points, bons) par le noyau à chaque changement.
  useEffect(() => {
    if (!panier.length) { setCalc(null); return; }
    let vivant = true;
    appel<Calc>('pos_calculer', { lignes: panier, tiers_id: client?.id, remise_pct: remise })
      .then((c) => { if (vivant) { setCalc(c); setErreur(''); } })
      .catch((x) => vivant && setErreur(msg(x)));
    return () => { vivant = false; };
  }, [panier, client, remise]);

  const matRef = useRef(mat); matRef.current = mat;
  const [vrac, setVrac] = useState<Art | null>(null);
  const ajouter = useCallback((a: Art, qte = 1) => {
    if (poidsRef.current) { qte = poidsRef.current; poidsRef.current = null; setPoids(null); }   // poids lu sur la balance
    else if (a.vente_vrac && !a.suivi_serie && qte === 1 && (!a.qte_defaut || a.qte_defaut === 1)) {
      // Article vendu au poids / au montant : pesée automatique si une balance est reliée, sinon fenêtre poids ou montant.
      void (async () => {
        if (matRef.current?.balance.actif && window.gc) { const r = await window.gc.materiel.peser(); if (typeof r.ok === 'object' && r.ok.stable && r.ok.poids_kg > 0) { poser(a, r.ok.poids_kg); return; } }
        setVrac(a);
      })();
      return;
    }
    poser(a, qte);
  }, [t]);
  async function poser(a: Art, qte: number) {
    if (a.suivi_serie) {
      const s = await demander(t('series'));
      if (!s) return;
      setPanier((p) => [...p, { article_id: a.id, qte: 1, series: s }]);
    } else {
      setPanier((p) => {
        const i = p.findIndex((l) => l.article_id === a.id && l.prix_ht === undefined && !l.manuel);
        return i >= 0 ? p.map((l, j) => (j === i ? { ...l, qte: Math.round((l.qte + qte) * 1000) / 1000 } : l)) : [...p, { article_id: a.id, qte }];
      });
    }
    refocus();
  }

  /** Une carte de fidélité lue au lecteur sélectionne le client (nom, points). */
  const carteLue = async (v: string) => {
    try { const c = await appel<Tiers | null>('pos_client_par_carte', { carte: v }); if (c) { setClient(c); setErreur(''); return true; } } catch { /* pas une carte */ }
    return false;
  };
  const rechercher = async () => {
    const v = normaliserCode(terme);
    if (v !== terme.trim()) setTerme(v);
    if (!v) return;
    try {
      const r = await appel<Art[]>('pos_rechercher', { terme: v, tiers_id: client?.id });
      if (r.length === 1) { ajouter(r[0], r[0].qte_defaut || 1); setTerme(''); } else if (!r.length && /^\d{8,14}$/.test(v) && await carteLue(v)) { setTerme(''); } else if (!r.length) { setErreur(`${v} : ${t('aucun')}`); if (inconnuOk) { setInconnu(/^\d{6,14}$/.test(v) ? v : ''); setDlg('inconnu'); } }
    } catch (x) { setErreur(msg(x)); }
  };

  // Ticket en cours : sauvegardé à chaque changement ; retrouvé après une coupure de courant ou une fermeture accidentelle.
  const [reprise, setReprise] = useState<{ lignes: Panier[]; tiers_id: number | null; remise_pct: number; maj: string } | null>(null);
  useEffect(() => { appel<typeof reprise>('pos_brouillon_lire').then((b) => { if (b?.lignes?.length) setReprise(b); }).catch(() => undefined); }, []);
  useEffect(() => {
    if (reprise) return;                              // on ne touche pas au ticket sauvegardé tant que l'agent n'a pas choisi
    const i = setTimeout(() => { void appel('pos_brouillon_ecrire', { lignes: panier, tiers_id: client?.id ?? null, remise_pct: remise }).catch(() => undefined); }, 500);
    return () => clearTimeout(i);
  }, [panier, client, remise, reprise]);
  const reprendreBrouillon = async () => {
    if (!reprise) return;
    setPanier(reprise.lignes); setRemise(reprise.remise_pct || 0);
    if (reprise.tiers_id) { try { const c = (await appel<Tiers[]>('tiers_liste', { type: 'C' })).find((x) => x.id === reprise.tiers_id); if (c) setClient(c); } catch { /* client introuvable */ } }
    setReprise(null); refocus();
  };
  const total = calc?.net_a_payer ?? 0;
  const nouvelleVente = () => { setPanier([]); setClient(null); setRemise(0); setCalc(null); setRecu(null); setEchange(null); setErreur(''); onChange(); rechAttentes(); refocus(); };
  const vider = () => { if (panier.length && !confirm(t('vider') + ' ?')) return; nouvelleVente(); };

  const mettreEnAttente = async () => {
    if (!panier.length) return;
    const repere = (await demander(t('repere'))) ?? '';
    try { await appel('pos_attente_mettre', { lignes: panier, tiers_id: client?.id, repere, remise_pct: remise }); nouvelleVente(); } catch (x) { setErreur(msg(x)); }
  };
  const reprendre = async (id: number) => {
    if (panier.length) { setErreur('Terminez ou mettez en attente la vente en cours'); return; }
    try {
      const v = await appel<{ lignes: any[]; tiers_id: number | null; remise_pct: number }>('pos_attente_reprendre', { id });
      setRemise(v.remise_pct || 0);
      setPanier(v.lignes.map((l) => ({ article_id: l.article_id, qte: l.qte, prix_ht: l.prix_ht, series: l.series, manuel: l.manuel }))); setClient(null); setDlg(null); rechAttentes();
      if (v.tiers_id) { const c = (await appel<Tiers[]>('tiers_liste', { type: 'C' })).find((x) => x.id === v.tiers_id); if (c) setClient(c); }
    } catch (x) { setErreur(msg(x)); }
  };
  // Ticket : imprimante thermique directe si elle est réglée (Paramètres → Matériel), sinon impression système.
  const imprimer = async (doc: any, tiroir = false) => {
    setAImprimer(doc);
    setTimeout(async () => {
      try { if (await imprimerTicket(document.querySelector('.impression.ticket'), tiroir)) return; } catch (x) { setErreur(msg(x)); return; }
      await imprimerPage('ticket');
    }, 150);
  };
  // Après une vente : ticket automatique et/ou ouverture du tiroir-caisse (paiement en espèces).
  const apresVente = (r: Recu, paiements: { mode: string }[]) => {
    const especes = paiements.some((p) => p.mode === 'E');
    if (mat?.ticket_auto) void imprimer({ ...r.document, rendu: r.rendu }, especes);
    else if (especes && mat?.tiroir_auto) ouvrirTiroir();
  };
  // Afficheur client : dernier article et total en cours, puis rendu de monnaie.
  useEffect(() => {
    if (!mat?.afficheur.actif) return;
    if (recu) afficher('MERCI', '', 'RENDU', fmt(recu.rendu));
    else if (calc?.lignes.length) { const l = [...calc.lignes].reverse().find((x) => !x.offert) ?? calc.lignes[0]; afficher(l.designation, '', `${qfmt(l.qte)}x ${fmt(l.prix_ht * (1 + (calc.exonere ? 0 : l.tva_taux) / 100))}`, `T ${fmt(calc.net_a_payer)}`); }
    else afficher(pub.societe_nom || 'JANA', '', 'BIENVENUE');
  }, [calc, recu, mat, pub.societe_nom]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (dlg || recu || supDemande) return;
      // Lecteur de code-barres : si aucun champ de saisie n'a le focus, la lecture est reprise par le champ de recherche
      const a = document.activeElement as HTMLElement | null;
      const dansChamp = !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
      if (!dansChamp && toucheImprimable(e)) champRecherche.current?.focus();
      if (e.key === 'F2' && (calc || echange)) { e.preventDefault(); setDlg('paiement'); }
      if (e.key === 'F4') { e.preventDefault(); mettreEnAttente(); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  const familleNom = (id: number | null) => familles.find((f) => f.id === id)?.nom_fr;
  const nomArt = (a: Art) => (langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr);
  const ttcArt = (a: Art) => a.prix_ht * (1 + (calc?.exonere ? 0 : a.tva_taux) / 100);
  void useMemo;

  const ajouterRaccourci = async (a: Art) => {
    const texte = await demander(t('raccourcis'), a.designation_fr.slice(0, 15));
    if (!texte) return;
    try { await appel('pos_raccourcis_enregistrer', { texte, article_id: a.id, indice: raccs.length }); rechRaccs(); } catch (x) { setErreur(msg(x)); }
  };

  let k = -1; // les lignes non offertes du calcul suivent l'ordre du panier
  const creditEchange = echange?.credit ?? 0;
  const aPayer = Math.max(0, total - creditEchange);

  return (
    <SupCtx.Provider value={avecSup}>
      <div className="caisse">
        <header className="caisse-barre">
          <strong>{t('caisse_pos')}</strong>
          <span>{session.caissier} · {t('tickets')} : {session.tickets} · {t('ca')} : {fmt(session.ca_ttc)}</span>
          <div className="fin">
            <button onClick={() => setDlg('echange')}>{t('echange')}</button>
            <button onClick={() => setDlg('tickets')}>{t('tickets_recents')}</button>
            <button onClick={() => setDlg('charge')}>{t('jc_charge_court')}</button>
            <button onClick={() => setDlg('coffre')}>{t('jc_coffre_court')}</button>
            <button onClick={() => setDlg('bilan')}>{t('bilan')}</button>
            <button className="danger" onClick={() => setDlg('cloture')}>{t('cloturer')}</button>
          </div>
        </header>

        <section className="caisse-ticket" aria-label={t('ticket_caisse')}>
          <button className="client-btn" onClick={() => setDlg('clients')}>{t('client')} : <strong>{client?.nom_fr ?? t('comptoir')}</strong>{client && (client.points ?? 0) > 0 ? ` · ${client.points} ${t('points')}` : ''}</button>
          {echange && <div className="erreur" role="status">{t('echange')} : {echange.ticket.ref} — {echange.retours.length} · −{fmt(echange.credit)} <button className="icone" onClick={() => setEchange(null)} aria-label={t('annuler')}>✕</button></div>}
          <div className="ticket-lignes">
            {!calc && <div className="vide-ticket">{t('scanner')}</div>}
            {calc?.lignes.map((l, i) => {
              if (!l.offert) k++;
              const idx = k;
              return (
                <div className={`ticket-ligne${l.offert ? ' offert' : ''}`} key={`${i}-${l.article_id}-${l.offert}`}>
                  <div className="nom">{langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation}
                    <small>{l.offert ? t('offert') : `${fmt(l.prix_ht * (1 + (calc.exonere ? 0 : l.tva_taux) / 100))}${l.remise_pct ? ` −${l.remise_pct}%` : ''}${panier[idx]?.series ? ` · ${panier[idx].series}` : ''}`}</small></div>
                  {l.offert ? <div className="qte-fixe">× {qfmt(l.qte)}</div> : (
                    <div className="qte">
                      <button aria-label="−" onClick={() => setPanier((p) => p.flatMap((x, j) => (j === idx ? (x.qte > 1 ? [{ ...x, qte: x.qte - 1 }] : []) : [x])))}>−</button>
                      <button className="valeur" onClick={async () => { const v = await demander(t('qte'), String(l.qte)); if (v && Number(v) > 0) setPanier((p) => p.map((x, j) => (j === idx ? { ...x, qte: Number(v) } : x))); }}>{qfmt(l.qte)}</button>
                      <button aria-label="+" onClick={() => setPanier((p) => p.map((x, j) => (j === idx ? { ...x, qte: x.qte + 1 } : x)))}>+</button>
                    </div>
                  )}
                  <div className="montant">{fmt(ttcLigne(l, calc.exonere))}</div>
                  {!l.offert && <div className="actions">
                    {peutModifierPrix && !panier[idx]?.manuel && <button className="icone" aria-label={t('prix_modifie')} onClick={() => { setPrixLigne(idx); setDlg('prix'); }}>✎</button>}
                    <button className="icone" aria-label={t('supprimer')} onClick={() => setPanier((p) => p.filter((_, j) => j !== idx))}>✕</button>
                  </div>}
                </div>
              );
            })}
          </div>
          <Erreur texte={erreur} />
          {reprise && !panier.length && (
            <div className="bandeau info" role="status">↩ {t('reprise_ticket').replace('{n}', String(reprise.lignes.length)).replace('{h}', reprise.maj.slice(11, 16))}{' '}
              <button className="primaire" onClick={reprendreBrouillon}>{t('reprendre')}</button> <button onClick={() => { setReprise(null); }}>{t('reprise_ignorer')}</button></div>
          )}
          <div className="ticket-total">
            {calc && calc.total_remise > 0 && <div className="sous"><span>{t('remise')}</span><span>−{fmt(calc.total_remise)}</span></div>}
            {creditEchange > 0 && <div className="sous"><span>{t('echange')}</span><span>−{fmt(creditEchange)}</span></div>}
            <div className="grand"><span>{t('total_ttc')}</span><span>{fmt(aPayer)}</span></div>
            {fidelite && calc && calc.points_gagnes > 0 && <div className="sous"><span>{t('points_gagnes')}</span><span>+{calc.points_gagnes}</span></div>}
          </div>
          <div className="ticket-actions">
            <button onClick={mettreEnAttente} disabled={!panier.length}>{t('attente')}</button>
            <button onClick={() => setDlg('attente')}>{t('reprendre')}{attentes.length ? ` (${attentes.length})` : ''}</button>
            <button onClick={() => setDlg('remise')} disabled={!panier.length}>{t('remise')}{remise ? ` ${remise}%` : ''}</button>
            <button className="danger" onClick={vider} disabled={!panier.length && !echange}>{t('vider')}</button>
            {manuelOk && <button onClick={() => setDlg('manuel')}>{t('manuel')}</button>}
            <button className="primaire payer" onClick={() => setDlg('paiement')} disabled={!calc && !echange}>{echange && !calc ? t('valider') : t('payer')} <small>F2</small></button>
          </div>
        </section>

        <section className="caisse-catalogue">
          <div className="recherche-pos">
            {mat?.balance.actif && <button className="gros" onClick={peser} title={t('peser')}>⚖{poids !== null ? ` ${qfmt(poids)} kg` : ''}</button>}
            <input ref={champRecherche} autoFocus value={terme} placeholder={t('scanner')} aria-label={t('rechercher')} onChange={(ev) => setTerme(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === 'Tab') { if (ev.key === 'Tab' && !terme.trim()) return; ev.preventDefault(); void rechercher(); } }} />
            <button onClick={rechercher}>↵</button>
          </div>
          <div className="raccourcis">
            {raccs.map((r) => (
              <button key={r.id} className="raccourci" onClick={() => (editRacc ? appel('pos_raccourcis_supprimer', { id: r.id }).then(rechRaccs) : ajouter({ id: r.article_id } as Art))}>{r.texte}{editRacc ? ' ✕' : ''}</button>
            ))}
            <button className={`raccourci edition${editRacc ? ' actif' : ''}`} onClick={() => setEditRacc(!editRacc)} title={t('editer_raccourcis')}>{editRacc ? '✓' : '★'}</button>
          </div>
          <div className="onglets">
            <button className={famille === '' ? 'actif' : ''} onClick={() => setFamille('')}>{t('tous')}</button>
            {familles.map((f) => <button key={f.id} className={famille === f.id ? 'actif' : ''} onClick={() => setFamille(f.id)}>{nomL(f, langue)}</button>)}
          </div>
          <div className="grille-articles">
            {articles.map((a) => (
              <button key={a.id} className={`carte-article${a.stock <= 0 ? ' rupture' : ''}`} onClick={() => (editRacc ? ajouterRaccourci(a) : ajouter(a))}>
                <span className="nom">{nomArt(a)}</span>
                <span className="prix">{fmt(ttcArt(a))}</span>
                <small>{t('stock_court')} {qfmt(a.stock)}{familleNom(a.famille_id) ? ` · ${familleNom(a.famille_id)}` : ''}</small>
              </button>
            ))}
            {!articles.length && <div className="vide-ticket">{t('aucun')}</div>}
          </div>
        </section>

        {dlg === 'clients' && <ChoixClient onClose={() => setDlg(null)} onChoix={(c) => { setClient(c); setDlg(null); refocus(); }} />}
        {dlg === 'attente' && (
          <Modal titre={t('reprendre')} onClose={() => setDlg(null)}>
            {!attentes.length && <div className="vide-ticket">{t('aucun')}</div>}
            {attentes.map((v) => (
              <div className="ligne-liste" key={v.id}>
                <button className="gros" onClick={() => reprendre(v.id)}>{v.repere || `#${v.id}`} — {v.nb} · {v.cree_le.slice(11, 16)}</button>
                <button className="danger" onClick={async () => { await appel('pos_attente_supprimer', { id: v.id }); rechAttentes(); }}>{t('supprimer')}</button>
              </div>
            ))}
          </Modal>
        )}
        {dlg === 'remise' && <Pave titre={`${t('remise')} %`} initial={remise || ''} onClose={() => setDlg(null)} onOk={(v) => { setRemise(Math.min(100, Math.max(0, v))); setDlg(null); }} />}
        {dlg === 'prix' && prixLigne !== null && calc && (() => {
          const l = calc.lignes.filter((x) => !x.offert)[prixLigne];
          const kf = 1 + (calc.exonere ? 0 : l.tva_taux) / 100;
          return <Pave titre={`${t('prix_modifie')} — ${l.designation}`} initial={Number((l.prix_ht * kf).toFixed(2))} onClose={() => setDlg(null)} onOk={(v) => { setPanier((p) => p.map((x, j) => (j === prixLigne ? { ...x, prix_ht: v / kf } : x))); setDlg(null); }} />;
        })()}
        {dlg === 'manuel' && <Manuel onClose={() => setDlg(null)} onOk={(m, qte) => { setPanier((p) => [...p, { article_id: 0, qte, manuel: m }]); setDlg(null); refocus(); }} />}
        {dlg === 'echange' && <ChoixEchange onClose={() => setDlg(null)} onChoix={(ech) => { setEchange(ech); setDlg(null); refocus(); }} />}
        {dlg === 'paiement' && (calc || echange) && !recu && (
          <PaiementDlg total={aPayer} brut={total} calc={calc} client={client} peutCredit={!!client} onClose={() => setDlg(null)}
            onValider={async (paiements, bons) => {
              if (echange) {
                const r = await avecSup((sup) => appel<any>('pos_echange', { ticket_id: echange.ticket.id, retours: echange.retours, lignes: panier, tiers_id: client?.id, paiements, superviseur: sup }));
                const rec: Recu = r.vente ? { ...r.vente, remboursement: r.rembourse } : { document: r.avoir, rendu: 0, credit: 0, points_gagnes: 0, points_solde: 0, bons_crees: [], remboursement: r.rembourse };
                setRecu(rec); apresVente(rec, paiements);
              } else {
                const rec = await avecSup((sup) => appel<Recu>('pos_valider_ticket', { lignes: panier, tiers_id: client?.id, remise_pct: remise, paiements, bons, superviseur: sup }));
                setRecu(rec); apresVente(rec, paiements);
              }
              setDlg(null);
            }} />
        )}
        {recu && (
          <Modal titre={recu.document.ref} onClose={nouvelleVente}>
            <div className="succes">
              {recu.remboursement ? <><div className="rendu-label">{t('rendu')}</div><div className="rendu-valeur">{fmt(recu.remboursement)}</div></> : <><div className="rendu-label">{t('rendu')}</div><div className="rendu-valeur">{fmt(recu.rendu)}</div></>}
              {recu.credit > 0 && <div className="erreur">{t('reste_a_payer')} : {fmt(recu.credit)}</div>}
              {fidelite && recu.points_gagnes > 0 && <div>{t('points_gagnes')} : <strong>+{recu.points_gagnes}</strong> ({recu.points_solde})</div>}
              {recu.bons_crees?.map((b, i) => <div key={i} className="etiquette ok">🎁 {t('bons_fid')} : {fmt(b.montant)}</div>)}
            </div>
            <div className="pied"><button className="gros" onClick={() => imprimer({ ...recu.document, rendu: recu.rendu })}>{t('imprimer')}</button><button className="primaire gros" onClick={nouvelleVente} autoFocus>{t('nouvelle_vente')}</button></div>
          </Modal>
        )}
        {vrac && <Vrac art={vrac} onClose={() => { setVrac(null); refocus(); }} onOk={(q) => { poser(vrac, q); setVrac(null); setTerme(''); }} />}
        {dlg === 'charge' && <FormCharge onClose={() => setDlg(null)} onFait={onChange} />}
        {dlg === 'coffre' && <FormCoffre onClose={() => setDlg(null)} onFait={onChange} />}
        {dlg === 'inconnu' && <ProduitInconnu code={inconnu} onClose={() => { setDlg(null); refocus(); }} onCree={(a) => { ajouter(a as unknown as Art); setTerme(''); setDlg(null); }} />}
        {dlg === 'tickets' && <Tickets peutAnnuler={peutAnnuler} onClose={() => { setDlg(null); onChange(); }} onImprimer={imprimer} />}
        {dlg === 'bilan' && <RapportCaisse bilan={session} onClose={() => setDlg(null)} onImprimer={(b) => imprimer({ rapport: b })} />}
        {dlg === 'cloture' && <Cloture session={session} onClose={() => setDlg(null)} onFait={onChange} onImprimer={(b) => imprimer({ rapport: b })} />}
        {supDemande && <DemandeSup onOk={supDemande.ok} />}
        {aImprimer && createPortal(<Ticket doc={aImprimer} pub={pub} />, document.body)}
      </div>
    </SupCtx.Provider>
  );
}

function DemandeSup({ onOk }: { onOk: (s: Sup | null) => void }) {
  const t = useT();
  const [login, setLogin] = useState(''); const [mdp, setMdp] = useState('');
  return (
    <Modal titre={t('superviseur')} onClose={() => onOk(null)}>
      <div className="grille">
        <label className="champ"><span>{t('identifiant_resp')}</span><input value={login} onChange={(ev) => setLogin(ev.target.value)} autoFocus autoComplete="off" /></label>
        <label className="champ"><span>{t('mdp')}</span><input type="password" value={mdp} onChange={(ev) => setMdp(ev.target.value)} autoComplete="off" onKeyDown={(ev) => ev.key === 'Enter' && onOk({ login, mdp })} /></label>
      </div>
      <div className="pied"><button onClick={() => onOk(null)}>{t('annuler')}</button><button className="primaire gros" onClick={() => onOk({ login, mdp })}>{t('valider')}</button></div>
    </Modal>
  );
}

function Manuel({ onOk, onClose }: { onOk: (m: { designation: string; prix_ttc: number; tva_taux: number }, qte: number) => void; onClose: () => void }) {
  const t = useT();
  const [des, setDes] = useState(''); const [prix, setPrix] = useState(''); const [qte, setQte] = useState('1'); const [tva, setTva] = useState('19');
  return (
    <Modal titre={t('manuel')} onClose={onClose}>
      <div className="grille">
        <label className="champ large"><span>{t('designation_libre')}</span><input value={des} onChange={(ev) => setDes(ev.target.value)} autoFocus /></label>
        <label className="champ"><span>{t('prix_ttc_libre')}</span><input type="number" inputMode="decimal" step="any" value={prix} onChange={(ev) => setPrix(ev.target.value)} /></label>
        <label className="champ"><span>{t('qte')}</span><input type="number" inputMode="decimal" step="any" value={qte} onChange={(ev) => setQte(ev.target.value)} /></label>
        <label className="champ"><span>{t('tva')} %</span><input type="number" step="any" value={tva} onChange={(ev) => setTva(ev.target.value)} /></label>
      </div>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!des.trim() || !(Number(prix) >= 0) || prix === ''} onClick={() => onOk({ designation: des.trim(), prix_ttc: Number(prix), tva_taux: Number(tva) }, Number(qte) || 1)}>{t('valider')}</button></div>
    </Modal>
  );
}

function ChoixEchange({ onChoix, onClose }: { onChoix: (e: Echange) => void; onClose: () => void }) {
  const t = useT();
  const [tickets] = useCharge<any[]>(() => appel('pos_tickets_recents'), [], []);
  const [doc, setDoc] = useState<any>(null);
  const [q, setQ] = useState<Record<number, number>>({});
  const retours = Object.entries(q).filter(([, v]) => v > 0).map(([id, qte]) => ({ article_id: Number(id), qte }));
  const credit = doc ? retours.reduce((s, r) => { const l = doc.lignes.find((x: any) => x.article_id === r.article_id); return s + r.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 - doc.remise_pct / 100) * (1 + l.tva_taux / 100); }, 0) : 0;
  return (
    <Modal large titre={t('echange')} onClose={onClose}>
      {!doc ? (
        <>
          {!tickets.length && <div className="vide-ticket">{t('aucun')}</div>}
          {tickets.filter((x) => !x.annule).map((x) => <div className="ligne-liste" key={x.id}><span>{x.ref} — {fmt(x.net_a_payer)}</span><button className="gros" onClick={async () => setDoc(await appel('documents_lire', { id: x.id }))}>{t('ticket_origine')}</button></div>)}
        </>
      ) : (
        <>
          {doc.lignes.map((l: any) => (
            <div className="ligne-liste" key={l.id}><span>{l.designation} × {qfmt(l.qte)}</span>
              <label>{t('retourner')} <input type="number" min={0} max={l.qte} step="any" style={{ width: 90 }} value={q[l.article_id] ?? 0} onChange={(ev) => setQ({ ...q, [l.article_id]: Number(ev.target.value) })} /></label></div>
          ))}
          <div className="recap fort"><span>{t('echange')}</span><strong>−{fmt(credit)}</strong></div>
          <div className="pied"><button onClick={() => setDoc(null)}>{t('annuler')}</button><button className="primaire gros" disabled={!retours.length} onClick={() => onChoix({ ticket: doc, retours, credit })}>{t('valider')}</button></div>
        </>
      )}
    </Modal>
  );
}

function Pave({ titre, initial, onOk, onClose }: { titre: string; initial: number | ''; onOk: (v: number) => void; onClose: () => void }) {
  const t = useT();
  const [s, setS] = useState(initial === '' ? '' : String(initial));
  const touche = (c: string) => setS((x) => (c === '⌫' ? x.slice(0, -1) : c === 'C' ? '' : c === '.' && x.includes('.') ? x : x + c));
  return (
    <Modal titre={titre} onClose={onClose}>
      <div className="afficheur">{s || '0'}</div>
      <div className="pave">{['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map((c) => <button key={c} onClick={() => touche(c)}>{c}</button>)}</div>
      <div className="pied"><button className="gros" onClick={() => touche('C')}>C</button><button className="primaire gros" onClick={() => onOk(Number(s) || 0)}>{t('valider')}</button></div>
    </Modal>
  );
}

function ChoixClient({ onClose, onChoix }: { onClose: () => void; onChoix: (c: Tiers | null) => void }) {
  const t = useT();
  const [rech, setRech] = useState('');
  const [liste] = useCharge<Tiers[]>(() => appel('tiers_liste', { type: 'C', recherche: rech }), [rech], []);
  return (
    <Modal titre={t('client')} onClose={onClose}>
      <input autoFocus placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
      <button className="gros" onClick={() => onChoix(null)}>{t('comptoir')}</button>
      <div className="liste-clients">{liste.filter((c) => c.code !== 'COMPTOIR').map((c) => <button key={c.id} className="gros" onClick={() => onChoix(c)}>{c.nom_fr}{c.points ? ` · ${c.points} ${t('points')}` : ''}</button>)}</div>
    </Modal>
  );
}

function PaiementDlg({ total, brut, calc, client, peutCredit, onClose, onValider }: { total: number; brut: number; calc: Calc | null; client: Tiers | null; peutCredit: boolean; onClose: () => void; onValider: (p: Paiement[], bons: number[]) => Promise<void> }) {
  const t = useT();
  const [mode, setMode] = useState<Paiement['mode']>('E');
  const [saisie, setSaisie] = useState('');
  const [liste, setListe] = useState<Paiement[]>([]);
  const [bonsSel, setBonsSel] = useState<number[]>([]);
  const [e, setE] = useState('');
  const [encours, setEncours] = useState(false);
  const bonsDispo = calc?.bons ?? [];
  const montantBons = bonsDispo.filter((b) => bonsSel.includes(b.id)).reduce((s, b) => s + b.montant, 0);
  // Le montant en cours de saisie compte tout de suite dans le reste à payer et le rendu.
  const pendant = saisie !== '' ? Number(saisie) || 0 : 0;
  const eff: Paiement[] = pendant > 0 ? [...liste, { mode, montant: pendant }] : liste;
  const horsEsp = eff.filter((p) => p.mode !== 'E').reduce((s, p) => s + p.montant, 0);
  const especes = eff.filter((p) => p.mode === 'E').reduce((s, p) => s + p.montant, 0);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const restant = r2(total - montantBons - horsEsp - especes);
  const dejaEsp = Math.max(0, r2(total - montantBons - horsEsp));
  const rendu = Math.max(0, r2(especes - dejaEsp));
  const manque = Math.max(0, restant);
  const aSaisir = saisie === '' ? Math.max(0, restant) : pendant;
  const touche = (c: string) => setSaisie((x) => (c === '⌫' ? x.slice(0, -1) : c === 'C' ? '' : c === '.' && x.includes('.') ? x : x + c));
  const ajouter = (m = mode, montant = aSaisir) => { if (montant > 0) { setListe((l) => [...l, { mode: m, montant }]); setSaisie(''); } };
  const valider = async () => {
    setEncours(true);
    try { await onValider(eff, bonsSel); } catch (x) { setE(msg(x)); setEncours(false); }
  };
  const peutValider = manque < 0.005 || peutCredit;
  void brut;

  return (
    <Modal large titre={`${t('payer')} — ${fmt(total)}`} onClose={onClose}>
      <Erreur texte={e} />
      <div className="paiement">
        <div className="paiement-gauche">
          <div className="onglets">{(['E', 'B', 'C', 'V'] as const).map((m) => <button key={m} className={mode === m ? 'actif' : ''} onClick={() => setMode(m)}>{t(MODES[m])}</button>)}</div>
          <div className="afficheur">{saisie || fmt(aSaisir)}</div>
          <div className="pave">{['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map((c) => <button key={c} onClick={() => touche(c)}>{c}</button>)}</div>
          <div className="rapides">
            <button onClick={() => ajouter(mode, Math.max(0, restant))}>{t('exact')}</button>
            {[200, 500, 1000, 2000].map((v) => <button key={v} onClick={() => ajouter('E', v)}>{v}</button>)}
          </div>
          <button className="gros" onClick={() => ajouter()} disabled={aSaisir <= 0}>{t('ajouter_paiement')}</button>
        </div>
        <div className="paiement-droite">
          <div className="recap"><span>{t('total_ttc')}</span><strong>{fmt(total)}</strong></div>
          {liste.map((p, i) => <div className="recap" key={i}><span>{t(MODES[p.mode])}</span><span>{fmt(p.montant)} <button className="icone" aria-label={t('supprimer')} onClick={() => setListe(liste.filter((_, j) => j !== i))}>✕</button></span></div>)}
          {client && bonsDispo.length > 0 && (
            <div>
              <div className="lib" style={{ color: 'var(--doux)', fontSize: 12 }}>{t('bons_fid')}</div>
              {bonsDispo.map((b) => (
                <label className="recap" key={b.id}><span><input type="checkbox" checked={bonsSel.includes(b.id)} onChange={(ev) => setBonsSel(ev.target.checked ? [...bonsSel, b.id] : bonsSel.filter((x) => x !== b.id))} /> 🎁 {b.points} {t('points')}{b.date_fin ? ` · ${b.date_fin}` : ''}</span><span>−{fmt(b.montant)}</span></label>
              ))}
            </div>
          )}
          <div className={`recap fort${restant > 0.004 ? ' neg' : ''}`}><span>{t('reste_a_payer')}</span><strong>{fmt(Math.max(0, restant))}</strong></div>
          <div className="recap fort"><span>{t('rendu')}</span><strong>{fmt(rendu)}</strong></div>
          <button className="primaire payer" disabled={!peutValider || encours} onClick={valider}>{manque >= 0.005 ? t('credit_client') : t('valider_vente')}</button>
        </div>
      </div>
    </Modal>
  );
}

function Tickets({ peutAnnuler, onClose, onImprimer }: { peutAnnuler: boolean; onClose: () => void; onImprimer: (d: any) => void }) {
  const t = useT();
  const avecSup = useSup();
  const [liste, recharger] = useCharge<any[]>(() => appel('pos_tickets_recents'), [], []);
  const [e, setE] = useState('');
  const annuler = async (id: number) => { if (!confirm(t('annuler_ticket') + ' ?')) return; try { await avecSup((sup) => appel('pos_annuler_ticket', { id, superviseur: sup })); setE(''); recharger(); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('tickets_recents')} onClose={onClose}>
      <Erreur texte={e} />
      {!liste.length && <div className="vide-ticket">{t('aucun')}</div>}
      {liste.map((d) => (
        <div className="ligne-liste" key={d.id}>
          <span>{d.ref} — {fmt(d.net_a_payer)} {d.annule ? <span className="etiquette alerte">{t('ticket_annule')}</span> : null}</span>
          <span>
            <button onClick={async () => onImprimer(await appel('documents_lire', { id: d.id }))}>{t('imprimer')}</button>
            {!d.annule && <button className="danger" onClick={() => annuler(d.id)} title={peutAnnuler ? '' : t('superviseur')}>{t('annuler_ticket')}</button>}
          </span>
        </div>
      ))}
    </Modal>
  );
}

function LignesBilan({ b }: { b: Bilan }) {
  const t = useT();
  const modes: Record<string, string> = { E: t('especes'), C: t('cheque'), V: t('virement'), B: t('carte'), F: t('mode_F'), A: t('echange') };
  return (
    <div className="bilan">
      <div className="recap"><span>{t('fond_caisse')}</span><span>{fmt(b.fond)}</span></div>
      <div className="recap"><span>{t('tickets')}</span><span>{b.tickets}{b.annulations ? ` (−${b.annulations})` : ''}</span></div>
      <div className="recap"><span>{t('ca')} {t('total_ttc').replace('TOTAL ', '')}</span><span>{fmt(b.ca_ttc)}</span></div>
      {Object.entries(b.par_mode).map(([m, v]) => <div className="recap" key={m}><span>{modes[m] ?? m}</span><span>{fmt(v)}</span></div>)}
      {!!b.charges && <div className="recap"><span>{t('jc_charges')}</span><span>−{fmt(b.charges)}</span></div>}
      {!!b.coffre_vers && <div className="recap"><span>{t('jc_vers_coffre')}</span><span>−{fmt(b.coffre_vers)}</span></div>}
      {!!b.coffre_depuis && <div className="recap"><span>{t('jc_depuis_coffre')}</span><span>+{fmt(b.coffre_depuis)}</span></div>}
      <div className="recap fort"><span>{t('especes_attendues')}</span><strong>{fmt(b.especes_attendues)}</strong></div>
      {b.especes_comptees != null && <><div className="recap"><span>{t('especes_comptees')}</span><span>{fmt(b.especes_comptees)}</span></div>
        <div className={`recap fort${(b.ecart ?? 0) !== 0 ? ' neg' : ''}`}><span>{t('ecart')}</span><strong>{fmt(b.ecart)}</strong></div></>}
    </div>
  );
}

function RapportCaisse({ bilan, onClose, onImprimer }: { bilan: Bilan; onClose: () => void; onImprimer: (b: Bilan) => void }) {
  const t = useT();
  const [b] = useCharge<Bilan>(() => appel('pos_bilan', { id: bilan.id }), [], bilan);
  return <Modal titre={t('bilan')} onClose={onClose}><LignesBilan b={b} /><div className="pied"><button onClick={() => onImprimer(b)}>{t('imprimer')}</button><button className="primaire" onClick={onClose}>{t('fermer')}</button></div></Modal>;
}

function Cloture({ session, onClose, onFait, onImprimer }: { session: Bilan; onClose: () => void; onFait: () => void; onImprimer: (b: Bilan) => void }) {
  const t = useT();
  const [b] = useCharge<Bilan>(() => appel('pos_bilan', { id: session.id }), [], session);
  const [compte, setCompte] = useState('');
  const [final, setFinal] = useState<Bilan | null>(null);
  const [e, setE] = useState('');
  const cloturer = async () => { try { setFinal(await appel('pos_cloturer', { especes_comptees: Number(compte) })); setE(''); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('cloturer')} onClose={final ? onFait : onClose}>
      <Erreur texte={e} />
      <LignesBilan b={final ?? b} />
      {(final as (Bilan & { ecart_hors_tolerance?: boolean; ecart_max?: number | null }) | null)?.ecart_hors_tolerance && <Erreur texte={`${t('ecart_hors_tol')} (${(final as { ecart_max?: number | null }).ecart_max} DA)`} />}
      {!final && <label className="champ"><span>{t('especes_comptees')}</span><input type="number" inputMode="decimal" step="any" value={compte} onChange={(ev) => setCompte(ev.target.value)} autoFocus onKeyDown={(ev) => ev.key === 'Enter' && cloturer()} /></label>}
      <div className="pied">
        {final ? <><button onClick={() => onImprimer(final)}>{t('imprimer')}</button><button className="primaire gros" onClick={onFait}>{t('fermer')}</button></>
          : <><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" onClick={cloturer}>{t('cloturer')}</button></>}
      </div>
    </Modal>
  );
}

/** Ticket 80 mm (ou rapport de caisse). N'apparaît qu'à l'impression. */
function Ticket({ doc, pub }: { doc: any; pub: Pub }) {
  const t = useT();
  const { langue } = useLangue();
  if (doc.rapport) {
    const b: Bilan = doc.rapport;
    return (
      <div className="impression ticket">
        <h1>{pub.societe_nom}</h1><div>{t('bilan')} — {b.caissier}</div><div>{b.ouvert_le}{b.clos_le ? ` → ${b.clos_le}` : ''}</div><hr />
        <div className="lg"><span>{t('fond_caisse')}</span><span>{fmt(b.fond)}</span></div>
        <div className="lg"><span>{t('tickets')}</span><span>{b.tickets}</span></div>
        <div className="lg"><span>{t('ca')}</span><span>{fmt(b.ca_ttc)}</span></div>
        {Object.entries(b.par_mode).map(([m, v]) => <div className="lg" key={m}><span>{m}</span><span>{fmt(v)}</span></div>)}
        <div className="lg"><span>{t('especes_attendues')}</span><span>{fmt(b.especes_attendues)}</span></div>
        {b.especes_comptees != null && <><div className="lg"><span>{t('especes_comptees')}</span><span>{fmt(b.especes_comptees)}</span></div><div className="lg"><span>{t('ecart')}</span><span>{fmt(b.ecart)}</span></div></>}
      </div>
    );
  }
  return (
    <div className="impression ticket">
      <h1>{pub.societe_nom}</h1>
      {pub.societe_adresse && <div>{pub.societe_adresse}</div>}{pub.societe_tel && <div>{pub.societe_tel}</div>}
      {pub.societe_nis && <div>{t('nis')} : {pub.societe_nis}</div>}<hr />
      <div>{doc.ref} — {doc.date} {String(doc.cree_le ?? '').slice(11, 16)}</div><hr />
      {doc.lignes.map((l: any, i: number) => (
        <div key={i}><div>{nomLigne(l, langue)}</div><div className="lg"><span>{qfmt(l.qte)} × {fmt(l.prix_ht * (1 + l.tva_taux / 100))}</span><span>{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 + l.tva_taux / 100))}</span></div></div>
      ))}
      <hr />
      <div className="lg fort"><span>{t('total_ttc')}</span><span>{fmt(doc.net_a_payer)} {pub.devise}</span></div>
      <div className="lg"><span>{t('total_ht')}</span><span>{fmt(doc.total_ht)}</span></div>
      <div className="lg"><span>{t('total_tva')}</span><span>{fmt(doc.total_tva)}</span></div>
      {doc.rendu > 0 && <div className="lg"><span>{t('rendu')}</span><span>{fmt(doc.rendu)}</span></div>}
      <hr /><div className="centre">{pub.ticket_pied}</div>
    </div>
  );
}

type Sim = { id: number; code: string; designation_fr: string; designation_ar?: string; prix_vente: number; stock: number; ressemblance: number };

/** Produit absent de la base : d'abord on cherche s'il n'existe pas déjà (étiquette déchirée, nom mal écrit), sinon on le saisit pour continuer la vente. */
function ProduitInconnu({ code, onClose, onCree }: { code: string; onClose: () => void; onCree: (a: { id: number }) => void }) {
  const t = useT();
  const [f, setF] = useState({ code_barre: code, designation: '', prix_ttc: '', tva_taux: '19' });
  const [e, setE] = useState('');
  const [sim, setSim] = useState<Sim[]>([]);
  const [tvas] = useCharge<{ id: number; taux: number }[]>(() => appel('tva_liste'), [], []);
  // suggestions au fil de la frappe
  useEffect(() => {
    const d = f.designation.trim();
    if (d.length < 3) { setSim([]); return; }
    const i = setTimeout(() => { appel<Sim[]>('articles_similaires', { designation: d }).then(setSim).catch(() => undefined); }, 250);
    return () => clearTimeout(i);
  }, [f.designation]);
  const utiliser = async (x: Sim) => {
    try { const r = await appel<Art[]>('pos_rechercher', { terme: x.code }); onCree((r[0] ?? { id: x.id }) as { id: number }); } catch (err) { setE(msg(err)); }
  };
  const creer = async (forcer = false) => {
    try {
      const r = await appel<{ cree: boolean; id?: number; similaires?: Sim[] }>('pos_produit_inconnu', { ...f, prix_ttc: Number(f.prix_ttc), tva_taux: Number(f.tva_taux), forcer });
      if (r.cree && r.id) onCree({ id: r.id }); else setSim(r.similaires ?? []);
    } catch (x) { setE(msg(x)); }
  };
  return (
    <Modal titre={t('pi_titre')} onClose={onClose}>
      <Erreur texte={e} />
      <p className="doux">{t('pi_aide')}</p>
      <label className="champ"><span>{t('designation')}</span><input autoFocus value={f.designation} onChange={(ev) => setF({ ...f, designation: ev.target.value })} /></label>
      {sim.length > 0 && (
        <div className="erreur" role="status">
          <strong>{t('pi_similaires')}</strong>
          {sim.map((x) => (
            <div className="ligne-liste" key={x.id}><span>{x.designation_fr}{x.designation_ar ? ` · ${x.designation_ar}` : ''} — {fmt(x.prix_vente * 1.19)} <small>({t('stock')} {qfmt(x.stock)})</small></span><button className="primaire" onClick={() => utiliser(x)}>{t('pi_utiliser')}</button></div>
          ))}
        </div>
      )}
      <label className="champ"><span>{t('pi_code')}</span><input dir="ltr" value={f.code_barre} onChange={(ev) => setF({ ...f, code_barre: ev.target.value })} /></label>
      <label className="champ"><span>{t('pi_prix')}</span><input type="number" inputMode="decimal" step="any" value={f.prix_ttc} onChange={(ev) => setF({ ...f, prix_ttc: ev.target.value })} onKeyDown={(ev) => ev.key === 'Enter' && creer(sim.length > 0)} /></label>
      <label className="champ"><span>{t('tva')} %</span><select value={f.tva_taux} onChange={(ev) => setF({ ...f, tva_taux: ev.target.value })}>{(tvas.length ? tvas : [{ id: 0, taux: 19 }]).map((x) => <option key={x.id} value={x.taux}>{x.taux}</option>)}</select></label>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!f.designation.trim() || !(Number(f.prix_ttc) > 0)} onClick={() => creer(sim.length > 0)}>{sim.length > 0 ? t('pi_creer_quand_meme') : t('pi_ajouter')}</button></div>
    </Modal>
  );
}

/** Article vendu au poids : le client demande un poids ou un montant (« 200 DA de tomates »). */
function Vrac({ art, onClose, onOk }: { art: Art; onClose: () => void; onOk: (qte: number) => void }) {
  const t = useT();
  const pu = art.prix_ht * (1 + art.tva_taux / 100);
  const [kg, setKg] = useState(''); const [da, setDa] = useState('');
  const maj = (champ: 'kg' | 'da', v: string) => {
    if (champ === 'kg') { setKg(v); setDa(v && pu ? (Number(v) * pu).toFixed(2) : ''); } else { setDa(v); setKg(v && pu ? (Number(v) / pu).toFixed(3) : ''); }
  };
  const q = Math.round(Number(kg) * 1000) / 1000;
  return (
    <Modal titre={`${art.designation_fr} — ${fmt(pu)} / ${art.unite || 'kg'}`} onClose={onClose}>
      <p className="doux">{t('vrac_aide')}</p>
      <label className="champ"><span>{t('vrac_poids')}</span><input autoFocus type="number" inputMode="decimal" step="any" value={kg} onChange={(ev) => maj('kg', ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && q > 0 && onOk(q)} /></label>
      <label className="champ"><span>{t('vrac_montant')}</span><input type="number" inputMode="decimal" step="any" value={da} onChange={(ev) => maj('da', ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && q > 0 && onOk(q)} /></label>
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire gros" disabled={!(q > 0)} onClick={() => onOk(q)}>{t('pi_ajouter')}</button></div>
    </Modal>
  );
}
