import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Erreur, Modal, fmt, msg, qfmt, useCharge } from '../ui';

type Art = { id: number; code: string; designation_fr: string; designation_ar?: string; famille_id: number | null; unite: string; prix_ht: number; tva_taux: number; stock: number };
type Panier = { article_id: number; qte: number; prix_ht?: number };
type LCalc = { article_id: number; article_code: string; designation: string; designation_ar?: string; qte: number; prix_ht: number; prix_ref: number; remise_pct: number; tva_taux: number; offert: boolean };
type Calc = { lignes: LCalc[]; total_ht: number; total_remise: number; total_tva: number; net_a_payer: number; exonere: boolean; points_gagnes: number; points_solde: number; client: string };
type Tiers = { id: number; code: string; nom_fr: string; points?: number };
type Bilan = { id: number; caissier: string; compte: string; ouvert_le: string; clos_le?: string; fond: number; tickets: number; annulations: number; ca_ttc: number; par_mode: Record<string, number>; especes_attendues: number; especes_comptees?: number; ecart?: number; ouverte: boolean };
type Paiement = { mode: 'E' | 'C' | 'V' | 'B'; montant: number };
type Recu = { document: any; rendu: number; credit: number; points_gagnes: number; points_solde: number };
type Pub = Record<string, string>;

const ttcLigne = (l: LCalc, exo: boolean) => l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 + (exo ? 0 : l.tva_taux) / 100);
const MODES: Record<string, string> = { E: 'especes', C: 'cheque', V: 'virement', B: 'carte' };

export default function Caisse({ role }: { role: string }) {
  const t = useT();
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
  const peutModifierPrix = role === 'admin' || pub.pos_modif_prix === '1';
  const peutAnnuler = role === 'admin' || role === 'ventes';
  const [panier, setPanier] = useState<Panier[]>([]);
  const [client, setClient] = useState<Tiers | null>(null);
  const [remise, setRemise] = useState(0);
  const [calc, setCalc] = useState<Calc | null>(null);
  const [erreur, setErreur] = useState('');
  const [terme, setTerme] = useState('');
  const [famille, setFamille] = useState<number | ''>('');
  const [editRacc, setEditRacc] = useState(false);
  const [dlg, setDlg] = useState<'paiement' | 'clients' | 'attente' | 'tickets' | 'cloture' | 'remise' | 'prix' | 'bilan' | null>(null);
  const [prixLigne, setPrixLigne] = useState<number | null>(null);
  const [recu, setRecu] = useState<Recu | null>(null);
  const [aImprimer, setAImprimer] = useState<any>(null);
  const champRecherche = useRef<HTMLInputElement>(null);
  const refocus = () => setTimeout(() => champRecherche.current?.focus(), 30);

  const [articles] = useCharge<Art[]>(() => appel('pos_rechercher', { terme: terme.trim(), famille_id: famille || undefined, tiers_id: client?.id }), [terme, famille, client?.id], []);
  const [familles] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('familles_liste').catch(() => []), [], []);
  const [raccs, rechRaccs] = useCharge<{ id: number; texte: string; article_id: number }[]>(() => appel('pos_raccourcis_liste'), [], []);
  const [attentes, rechAttentes] = useCharge<any[]>(() => appel('pos_attente_liste'), [], []);

  // Recalcul du ticket (promotions, totaux, points) par le noyau à chaque changement.
  useEffect(() => {
    if (!panier.length) { setCalc(null); return; }
    let vivant = true;
    appel<Calc>('pos_calculer', { lignes: panier, tiers_id: client?.id, remise_pct: remise })
      .then((c) => { if (vivant) { setCalc(c); setErreur(''); } })
      .catch((x) => vivant && setErreur(msg(x)));
    return () => { vivant = false; };
  }, [panier, client, remise]);

  const ajouter = useCallback((a: { id: number }, qte = 1) => {
    setPanier((p) => {
      const i = p.findIndex((l) => l.article_id === a.id && l.prix_ht === undefined);
      return i >= 0 ? p.map((l, j) => (j === i ? { ...l, qte: l.qte + qte } : l)) : [...p, { article_id: a.id, qte }];
    });
    refocus();
  }, []);

  const rechercher = async () => {
    const v = terme.trim();
    if (!v) return;
    try {
      const r = await appel<Art[]>('pos_rechercher', { terme: v, tiers_id: client?.id });
      if (r.length === 1) { ajouter(r[0]); setTerme(''); } else if (!r.length) setErreur(`${v} : ${t('aucun')}`);
    } catch (x) { setErreur(msg(x)); }
  };

  const total = calc?.net_a_payer ?? 0;
  const nouvelleVente = () => { setPanier([]); setClient(null); setRemise(0); setCalc(null); setRecu(null); setErreur(''); onChange(); rechAttentes(); refocus(); };
  const vider = () => { if (panier.length && !confirm(t('vider') + ' ?')) return; nouvelleVente(); };

  const mettreEnAttente = async () => {
    if (!panier.length) return;
    const repere = prompt(t('repere')) ?? '';
    try { await appel('pos_attente_mettre', { lignes: panier, tiers_id: client?.id, repere, remise_pct: remise }); nouvelleVente(); } catch (x) { setErreur(msg(x)); }
  };
  const reprendre = async (id: number) => {
    if (panier.length) { setErreur('Terminez ou mettez en attente la vente en cours'); return; }
    try {
      const v = await appel<{ lignes: Panier[]; tiers_id: number | null; remise_pct: number }>('pos_attente_reprendre', { id });
      setRemise(v.remise_pct || 0);
      setPanier(v.lignes.map((l: any) => ({ article_id: l.article_id, qte: l.qte, prix_ht: l.prix_ht }))); setClient(null); setDlg(null); rechAttentes();
      if (v.tiers_id) { const c = (await appel<Tiers[]>('tiers_liste', { type: 'C' })).find((x) => x.id === v.tiers_id); if (c) setClient(c); }
    } catch (x) { setErreur(msg(x)); }
  };
  const imprimer = async (doc: any) => { setAImprimer(doc); setTimeout(() => (window.gc ? window.gc.imprimer() : window.print()), 150); };

  // Raccourcis clavier : F2 = payer, F4 = attente.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (dlg || recu) return;
      if (e.key === 'F2' && panier.length && calc) { e.preventDefault(); setDlg('paiement'); }
      if (e.key === 'F4') { e.preventDefault(); mettreEnAttente(); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  const familleNom = (id: number | null) => familles.find((f) => f.id === id)?.nom_fr;
  const nomArt = (a: Art) => (langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr);
  const ttcArt = (a: Art) => a.prix_ht * (1 + (calc?.exonere ? 0 : a.tva_taux) / 100);
  const parId = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles]);

  const ajouterRaccourci = async (a: Art) => {
    const texte = prompt(t('raccourcis'), a.designation_fr.slice(0, 15));
    if (!texte) return;
    try { await appel('pos_raccourcis_enregistrer', { texte, article_id: a.id, indice: raccs.length }); rechRaccs(); } catch (x) { setErreur(msg(x)); }
  };

  return (
    <div className="caisse">
      <header className="caisse-barre">
        <strong>{t('caisse_pos')}</strong>
        <span>{session.caissier} · {t('tickets')} : {session.tickets} · {t('ca')} : {fmt(session.ca_ttc)}</span>
        <div className="fin">
          <button onClick={() => setDlg('tickets')}>{t('tickets_recents')}</button>
          <button onClick={() => setDlg('bilan')}>{t('bilan')}</button>
          <button className="danger" onClick={() => setDlg('cloture')}>{t('cloturer')}</button>
        </div>
      </header>

      <section className="caisse-ticket" aria-label={t('ticket_caisse')}>
        <button className="client-btn" onClick={() => setDlg('clients')}>{t('client')} : <strong>{client?.nom_fr ?? t('comptoir')}</strong>{client && (client.points ?? 0) > 0 ? ` · ${client.points} ${t('points')}` : ''}</button>
        <div className="ticket-lignes">
          {!calc && <div className="vide-ticket">{t('scanner')}</div>}
          {calc?.lignes.map((l, i) => {
            const idx = panier.findIndex((p) => p.article_id === l.article_id);
            return (
              <div className={`ticket-ligne${l.offert ? ' offert' : ''}`} key={`${l.article_id}-${i}-${l.offert}`}>
                <div className="nom">{langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation}
                  <small>{l.offert ? t('offert') : `${fmt(l.prix_ht * (1 + (calc.exonere ? 0 : l.tva_taux) / 100))}${l.remise_pct ? ` −${l.remise_pct}%` : ''}`}</small></div>
                {l.offert ? <div className="qte-fixe">× {qfmt(l.qte)}</div> : (
                  <div className="qte">
                    <button aria-label="−" onClick={() => setPanier((p) => p.flatMap((x, j) => (j === idx ? (x.qte > 1 ? [{ ...x, qte: x.qte - 1 }] : []) : [x])))}>−</button>
                    <button className="valeur" onClick={() => { const v = prompt(t('qte'), String(l.qte)); if (v && Number(v) > 0) setPanier((p) => p.map((x, j) => (j === idx ? { ...x, qte: Number(v) } : x))); }}>{qfmt(l.qte)}</button>
                    <button aria-label="+" onClick={() => setPanier((p) => p.map((x, j) => (j === idx ? { ...x, qte: x.qte + 1 } : x)))}>+</button>
                  </div>
                )}
                <div className="montant">{fmt(ttcLigne(l, calc.exonere))}</div>
                {!l.offert && <div className="actions">
                  {peutModifierPrix && <button className="icone" aria-label={t('prix_modifie')} onClick={() => { setPrixLigne(idx); setDlg('prix'); }}>✎</button>}
                  <button className="icone" aria-label={t('supprimer')} onClick={() => setPanier((p) => p.filter((_, j) => j !== idx))}>✕</button>
                </div>}
              </div>
            );
          })}
        </div>
        <Erreur texte={erreur} />
        <div className="ticket-total">
          {calc && calc.total_remise > 0 && <div className="sous"><span>{t('remise')}</span><span>−{fmt(calc.total_remise)}</span></div>}
          <div className="grand"><span>{t('total_ttc')}</span><span>{fmt(total)}</span></div>
          {calc && calc.points_gagnes > 0 && <div className="sous"><span>{t('points_gagnes')}</span><span>+{calc.points_gagnes}</span></div>}
        </div>
        <div className="ticket-actions">
          <button onClick={mettreEnAttente} disabled={!panier.length}>{t('attente')}</button>
          <button onClick={() => setDlg('attente')}>{t('reprendre')}{attentes.length ? ` (${attentes.length})` : ''}</button>
          <button onClick={() => setDlg('remise')} disabled={!panier.length}>{t('remise')}{remise ? ` ${remise}%` : ''}</button>
          <button className="danger" onClick={vider} disabled={!panier.length}>{t('vider')}</button>
          <button className="primaire payer" onClick={() => setDlg('paiement')} disabled={!calc}>{t('payer')} <small>F2</small></button>
        </div>
      </section>

      <section className="caisse-catalogue">
        <div className="recherche-pos">
          <input ref={champRecherche} autoFocus value={terme} placeholder={t('scanner')} aria-label={t('rechercher')} onChange={(ev) => setTerme(ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && rechercher()} />
          <button onClick={rechercher}>↵</button>
        </div>
        <div className="raccourcis">
          {raccs.map((r) => (
            <button key={r.id} className="raccourci" onClick={() => (editRacc ? appel('pos_raccourcis_supprimer', { id: r.id }).then(rechRaccs) : ajouter({ id: r.article_id }))}>{r.texte}{editRacc ? ' ✕' : ''}</button>
          ))}
          <button className={`raccourci edition${editRacc ? ' actif' : ''}`} onClick={() => setEditRacc(!editRacc)} title={t('editer_raccourcis')}>{editRacc ? '✓' : '★'}</button>
        </div>
        <div className="onglets">
          <button className={famille === '' ? 'actif' : ''} onClick={() => setFamille('')}>{t('tous')}</button>
          {familles.map((f) => <button key={f.id} className={famille === f.id ? 'actif' : ''} onClick={() => setFamille(f.id)}>{f.nom_fr}</button>)}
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
        const l = calc.lignes.find((x) => x.article_id === panier[prixLigne]?.article_id && !x.offert)!;
        const k = 1 + (calc.exonere ? 0 : l.tva_taux) / 100;
        return <Pave titre={`${t('prix_modifie')} — ${l.designation}`} initial={Number((l.prix_ht * k).toFixed(2))} onClose={() => setDlg(null)} onOk={(v) => { setPanier((p) => p.map((x, j) => (j === prixLigne ? { ...x, prix_ht: v / k } : x))); setDlg(null); }} />;
      })()}
      {dlg === 'paiement' && calc && !recu && (
        <Paiement total={total} calc={calc} client={client} peutCredit={!!client} onClose={() => setDlg(null)}
          onValider={async (paiements, points) => {
            const r = await appel<Recu>('pos_valider_ticket', { lignes: panier, tiers_id: client?.id, remise_pct: remise, paiements, points_utilises: points });
            setRecu(r); setDlg(null);
          }} />
      )}
      {recu && (
        <Modal titre={recu.document.ref} onClose={nouvelleVente}>
          <div className="succes">
            <div className="rendu-label">{t('rendu')}</div><div className="rendu-valeur">{fmt(recu.rendu)}</div>
            {recu.credit > 0 && <div className="erreur">{t('reste_a_payer')} : {fmt(recu.credit)}</div>}
            {recu.points_gagnes > 0 && <div>{t('points_gagnes')} : <strong>+{recu.points_gagnes}</strong> ({recu.points_solde})</div>}
          </div>
          <div className="pied"><button className="gros" onClick={() => imprimer({ ...recu.document, rendu: recu.rendu })}>{t('imprimer')}</button><button className="primaire gros" onClick={nouvelleVente} autoFocus>{t('nouvelle_vente')}</button></div>
        </Modal>
      )}
      {dlg === 'tickets' && <Tickets peutAnnuler={peutAnnuler} onClose={() => { setDlg(null); onChange(); }} onImprimer={imprimer} />}
      {dlg === 'bilan' && <RapportCaisse bilan={session} onClose={() => setDlg(null)} onImprimer={(b) => imprimer({ rapport: b })} />}
      {dlg === 'cloture' && <Cloture session={session} onClose={() => setDlg(null)} onFait={onChange} onImprimer={(b) => imprimer({ rapport: b })} />}
      {aImprimer && createPortal(<Ticket doc={aImprimer} pub={pub} />, document.body)}
    </div>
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

function Paiement({ total, calc, client, peutCredit, onClose, onValider }: { total: number; calc: Calc; client: Tiers | null; peutCredit: boolean; onClose: () => void; onValider: (p: Paiement[], points: number) => Promise<void> }) {
  const t = useT();
  const [mode, setMode] = useState<Paiement['mode']>('E');
  const [saisie, setSaisie] = useState('');
  const [liste, setListe] = useState<Paiement[]>([]);
  const [points, setPoints] = useState(0);
  const [e, setE] = useState('');
  const [encours, setEncours] = useState(false);
  const [vp] = useCharge<Pub>(() => appel('parametres_publics'), [], {});
  const vpt = Number(vp.fidelite_valeur_point || 1);
  const montantPoints = points * vpt;
  // Le montant en cours de saisie compte tout de suite dans le reste à payer et le rendu.
  const pendant = saisie !== '' ? Number(saisie) || 0 : 0;
  const eff: Paiement[] = pendant > 0 ? [...liste, { mode, montant: pendant }] : liste;
  const horsEsp = eff.filter((p) => p.mode !== 'E').reduce((s, p) => s + p.montant, 0);
  const especes = eff.filter((p) => p.mode === 'E').reduce((s, p) => s + p.montant, 0);
  const restant = Math.round((total - montantPoints - horsEsp - especes) * 100) / 100;
  const dejaEsp = Math.max(0, Math.round((total - montantPoints - horsEsp) * 100) / 100);
  const rendu = Math.max(0, Math.round((especes - dejaEsp) * 100) / 100);
  const manque = Math.max(0, restant);
  const aSaisir = saisie === '' ? Math.max(0, Math.round((total - montantPoints - horsEsp - especes) * 100) / 100) : pendant;
  const touche = (c: string) => setSaisie((x) => (c === '⌫' ? x.slice(0, -1) : c === 'C' ? '' : c === '.' && x.includes('.') ? x : x + c));
  const ajouter = (m = mode, montant = aSaisir) => { if (montant > 0) { setListe((l) => [...l, { mode: m, montant }]); setSaisie(''); } };
  const valider = async () => {
    setEncours(true);
    try {
      await onValider(eff, points);
    } catch (x) { setE(msg(x)); setEncours(false); }
  };
  const peutValider = manque < 0.005 || peutCredit;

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
          {client && (client.points ?? 0) > 0 && (
            <div className="recap"><span>{t('points_utiliser')} ({client.points})</span>
              <span><button className="icone" onClick={() => setPoints(Math.max(0, points - 1))}>−</button> {points} <button className="icone" onClick={() => setPoints(Math.min(client.points ?? 0, points + 1, Math.floor(total / vpt)))}>+</button></span></div>
          )}
          {points > 0 && <div className="recap"><span>{t('points')}</span><span>−{fmt(montantPoints)}</span></div>}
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
  const [liste, recharger] = useCharge<any[]>(() => appel('pos_tickets_recents'), [], []);
  const [e, setE] = useState('');
  const annuler = async (id: number) => { if (!confirm(t('annuler_ticket') + ' ?')) return; try { await appel('pos_annuler_ticket', { id }); setE(''); recharger(); } catch (x) { setE(msg(x)); } };
  return (
    <Modal titre={t('tickets_recents')} onClose={onClose}>
      <Erreur texte={e} />
      {!liste.length && <div className="vide-ticket">{t('aucun')}</div>}
      {liste.map((d) => (
        <div className="ligne-liste" key={d.id}>
          <span>{d.ref} — {fmt(d.net_a_payer)} {d.annule ? <span className="etiquette alerte">{t('ticket_annule')}</span> : null}</span>
          <span>
            <button onClick={async () => onImprimer(await appel('documents_lire', { id: d.id }))}>{t('imprimer')}</button>
            {peutAnnuler && !d.annule && <button className="danger" onClick={() => annuler(d.id)}>{t('annuler_ticket')}</button>}
          </span>
        </div>
      ))}
    </Modal>
  );
}

function LignesBilan({ b }: { b: Bilan }) {
  const t = useT();
  const modes: Record<string, string> = { E: t('especes'), C: t('cheque'), V: t('virement'), B: t('carte'), P: t('points') };
  return (
    <div className="bilan">
      <div className="recap"><span>{t('fond_caisse')}</span><span>{fmt(b.fond)}</span></div>
      <div className="recap"><span>{t('tickets')}</span><span>{b.tickets}{b.annulations ? ` (−${b.annulations})` : ''}</span></div>
      <div className="recap"><span>{t('ca')} {t('total_ttc').replace('TOTAL ', '')}</span><span>{fmt(b.ca_ttc)}</span></div>
      {Object.entries(b.par_mode).map(([m, v]) => <div className="recap" key={m}><span>{modes[m] ?? m}</span><span>{fmt(v)}</span></div>)}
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
        <div key={i}><div>{l.designation}</div><div className="lg"><span>{qfmt(l.qte)} × {fmt(l.prix_ht * (1 + l.tva_taux / 100))}</span><span>{fmt(l.qte * l.prix_ht * (1 - l.remise_pct / 100) * (1 + l.tva_taux / 100))}</span></div></div>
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

