// « À commander » (Achats) : tout ce qui est sous le seuil d'alerte, avec son fournisseur habituel et la quantité proposée.
// On coche, on ajuste le fournisseur et la quantité de chaque ligne, puis un seul bouton crée une commande (brouillon) par fournisseur.
// Remplace les anciens écrans Stock → Réapprovisionnement et Stock → Alertes de stock.
import { useCallback, useEffect, useMemo, useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Erreur, Table, demander, fmt, msg, qfmt } from '../ui';

type Art = { id: number; code: string; designation_fr: string; designation_ar?: string; qte: number; seuil_alerte: number; critique: boolean; manque: number; commandee: number; etat: string; jusqua?: string | null; fournisseur_id: number | null; fournisseur: string | null; qte_proposee: number; prix: number; derniere_qte: number | null; brouillon: boolean };
type Resume = { a_commander: number; sans_fournisseur: number; en_commande: number; reportes: number; desactives: number; provisoires: number };
type Fourn = { id: number; nom_fr: string; bloque?: number };
type Cree = { documents: { id: number; ref: string; fournisseur: string; nb_lignes: number; total_ht: number | null }[]; articles: number };
const FILTRES = ['a_traiter', 'en_commande', 'reporte', 'desactive', 'tout'] as const;
const plusJours = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export default function ACommander({ onOuvrirCommandes, onChange }: { onOuvrirCommandes: () => void; onChange?: () => void }) {
  const t = useT();
  const { langue } = useLangue();
  const [data, setData] = useState<{ articles: Art[]; resume: Resume } | null>(null);
  const [fourn, setFourn] = useState<Fourn[]>([]);
  const [filtre, setFiltre] = useState<(typeof FILTRES)[number]>('a_traiter');
  const [recherche, setRecherche] = useState('');
  const [coche, setCoche] = useState<Record<number, boolean>>({});
  const [qtes, setQtes] = useState<Record<number, number>>({});
  const [choix, setChoix] = useState<Record<number, number | ''>>({});
  const [e, setE] = useState('');
  const [cree, setCree] = useState<Cree | null>(null);
  const [attente, setAttente] = useState(false);

  const charger = useCallback(() => { appel<{ articles: Art[]; resume: Resume }>('reappro_instance').then(setData).catch((x) => setE(msg(x))); }, []);
  useEffect(() => { charger(); appel<Fourn[]>('tiers_liste', { type: 'F' }).then((l) => setFourn(l.filter((f) => !f.bloque))).catch(() => undefined); }, [charger]);

  const nom = (a: Art) => (langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr);
  const fournisseurDe = (a: Art): number | '' => choix[a.id] ?? a.fournisseur_id ?? '';
  const qteDe = (a: Art) => qtes[a.id] ?? a.qte_proposee;
  /** Cochée d'office : articles à commander qui ont un fournisseur et qui ne sont pas déjà en brouillon ; un article sans fournisseur se coche dès qu'on lui en choisit un. */
  const cocheDe = (a: Art) => coche[a.id] ?? ((a.etat === 'a_commander' && !a.brouillon) || (a.etat === 'sans_fournisseur' && choix[a.id] !== undefined && choix[a.id] !== ''));
  const aTraiter = (a: Art) => a.etat === 'a_commander' || a.etat === 'sans_fournisseur';

  const lignes = useMemo(() => (data?.articles ?? []).filter((a) => (filtre === 'tout' || (filtre === 'a_traiter' ? aTraiter(a) : a.etat === filtre))
    && (!recherche || `${a.code} ${a.designation_fr} ${a.designation_ar ?? ''}`.toLowerCase().includes(recherche.toLowerCase()))), [data, filtre, recherche]);
  const choisies = (data?.articles ?? []).filter((a) => cocheDe(a) && qteDe(a) > 0);
  const sansFourn = choisies.filter((a) => fournisseurDe(a) === '');
  const total = choisies.reduce((s, a) => s + qteDe(a) * a.prix, 0);
  const parFourn = new Map<number, number>(); choisies.forEach((a) => { const f = fournisseurDe(a); if (f !== '') parFourn.set(f, (parFourn.get(f) ?? 0) + 1); });
  const nomF = (id: number) => fourn.find((f) => f.id === id)?.nom_fr ?? `#${id}`;

  const creer = async () => {
    setAttente(true);
    try {
      const r = await appel<Cree>('reappro_commander', { lignes: choisies.map((a) => ({ article_id: a.id, qte: qteDe(a), fournisseur_id: fournisseurDe(a), prix: a.prix })) });
      setCree(r); setE(''); setCoche({}); setQtes({}); setChoix({}); charger(); onChange?.();
    } catch (x) { setE(msg(x)); setCree(null); } finally { setAttente(false); }
  };
  const agir = async (args: Record<string, unknown>) => { try { await appel('alerte_statut', args); setE(''); charger(); onChange?.(); } catch (x) { setE(msg(x)); } };
  const libEtat = (a: Art) => (a.brouillon && aTraiter(a) ? t('ac_brouillon') : t(`al_${a.etat}`)) + (a.etat === 'reporte' && a.jusqua ? ` → ${a.jusqua}` : '');

  const rap: Rapport | null = lignes.length ? {
    titre: t('ao_titre'), colonnes: [t('code'), t('designation'), t('stock'), t('seuil'), t('ac_deja'), t('fournisseur'), t('ac_qte'), t('ac_prix'), t('ac_total'), t('al_etat')], formats: [undefined, undefined, 'q', 'q', 'q', undefined, 'q'],
    lignes: lignes.map((a) => [a.code, nom(a), a.qte, a.seuil_alerte, a.commandee, fournisseurDe(a) === '' ? '' : nomF(Number(fournisseurDe(a))), qteDe(a), a.prix, qteDe(a) * a.prix, libEtat(a)]),
  } : null;
  const compte = (k: (typeof FILTRES)[number]) => (!data ? 0 : k === 'tout' ? data.articles.length : k === 'a_traiter' ? data.resume.a_commander + data.resume.sans_fournisseur : k === 'en_commande' ? data.resume.en_commande : k === 'reporte' ? data.resume.reportes : data.resume.desactives);

  if (!data) return <Erreur texte={e} />;
  return (
    <>
      <p className="doux">{t('ao_aide')}</p>
      <Erreur texte={e} />
      {cree && (
        <div className="succes carte" role="status" style={{ marginBottom: 12, textAlign: 'start' }}>
          <strong>✓ {t('ac_creees')}</strong>
          <ul style={{ margin: '6px 0' }}>{cree.documents.map((d) => <li key={d.id}>{d.ref || `#${d.id}`} — {d.fournisseur} ({d.nb_lignes} {t('ac_lignes')}{d.total_ht != null ? `, ${fmt(d.total_ht)} HT` : ''})</li>)}</ul>
          <button className="primaire" onClick={onOuvrirCommandes}>{t('ac_ouvrir')}</button>
        </div>
      )}
      <div className="periodes masque-impression">
        {FILTRES.map((k) => <button key={k} className={filtre === k ? 'actif' : ''} onClick={() => setFiltre(k)}>{t(k === 'a_traiter' ? 'al_a_commander' : k === 'tout' ? 'al_tout' : `al_${k === 'en_commande' ? 'en_commande' : k}`)} ({compte(k)})</button>)}
        <input placeholder={t('rechercher')} value={recherche} onChange={(ev) => setRecherche(ev.target.value)} aria-label={t('rechercher')} style={{ maxWidth: 220 }} />
        <div className="fin" style={{ marginInlineStart: 'auto' }}><BarreExport rapport={rap} /></div>
      </div>
      <Table<Art> lignes={lignes} vide={t('ac_rien')} cols={[
        { titre: '', rendu: (a) => aTraiter(a) ? <input type="checkbox" checked={cocheDe(a)} aria-label={`${t('ac_cocher')} ${a.code}`} onChange={(ev) => setCoche({ ...coche, [a.id]: ev.target.checked })} /> : '' },
        { titre: t('code'), rendu: (a) => a.code },
        { titre: t('designation'), rendu: (a) => <>{nom(a)}{a.critique ? ' 🔴' : ''}</> },
        { titre: t('stock'), num: true, rendu: (a) => `${qfmt(a.qte)} / ${qfmt(a.seuil_alerte)}` },
        { titre: t('ac_deja'), num: true, rendu: (a) => (a.commandee ? qfmt(a.commandee) : '') },
        { titre: t('fournisseur'), rendu: (a) => aTraiter(a) ? (
          <select value={fournisseurDe(a)} className={cocheDe(a) && fournisseurDe(a) === '' ? 'invalide' : ''} aria-label={`${t('fournisseur')} ${a.code}`}
            onChange={(ev) => { const v = ev.target.value ? Number(ev.target.value) : ''; setChoix({ ...choix, [a.id]: v }); if (v !== '') setCoche({ ...coche, [a.id]: coche[a.id] ?? true }); }}>
            <option value="">{t('al_choisir_fourn')}</option>{fourn.map((f) => <option key={f.id} value={f.id}>{f.nom_fr}</option>)}
          </select>) : (a.fournisseur ?? '') },
        { titre: t('ac_qte'), num: true, rendu: (a) => aTraiter(a) ? <input type="number" min="0" step="any" style={{ width: 90, textAlign: 'end' }} value={qteDe(a)} aria-label={`${t('ac_qte')} ${a.code}`} onChange={(ev) => setQtes({ ...qtes, [a.id]: Number(ev.target.value) })} /> : '' },
        { titre: t('ac_prix'), num: true, rendu: (a) => (aTraiter(a) ? fmt(a.prix) : '') },
        { titre: t('ac_total'), num: true, rendu: (a) => (aTraiter(a) && cocheDe(a) ? fmt(qteDe(a) * a.prix) : '') },
        { titre: t('al_etat'), rendu: (a) => <span className={`etiquette${a.etat === 'sans_fournisseur' ? ' alerte' : a.brouillon && aTraiter(a) ? ' ok' : ''}`}>{libEtat(a)}</span> },
        { titre: '', rendu: (a) => (
          <span className="actions-ligne">
            {a.etat !== 'desactive' && a.etat !== 'reporte' && <button onClick={async () => { const j = await demander(t('al_reporter_q'), '7'); if (j && Number(j) > 0) void agir({ article_id: a.id, statut: 'reporte', jusqua: plusJours(Number(j)) }); }}>{t('al_reporter')}</button>}
            {a.etat !== 'desactive' && <button onClick={() => agir({ article_id: a.id, statut: 'desactive' })}>{t('al_desactiver')}</button>}
            {(a.etat === 'desactive' || a.etat === 'reporte') && <button className="primaire" onClick={() => agir({ article_id: a.id, statut: 'actif' })}>{t('al_reactiver')}</button>}
          </span>) },
      ]} />
      <div className="pied" style={{ marginTop: 12, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong>{choisies.length}</strong> {t('ac_selection')} · {t('ac_total_estime')} <strong>{fmt(total)}</strong> HT
          {parFourn.size > 0 && <div className="doux petit">{[...parFourn].map(([id, n]) => `${nomF(id)} (${n})`).join(' · ')}</div>}
          {sansFourn.length > 0 && <div className="neg petit">{t('ac_choisir_fourn_pour').replace('{a}', sansFourn.slice(0, 3).map(nom).join(', ') + (sansFourn.length > 3 ? ` (+${sansFourn.length - 3})` : ''))}</div>}
        </div>
        <button className="primaire gros" disabled={!choisies.length || sansFourn.length > 0 || attente} onClick={creer}>{t('ac_creer')}{parFourn.size > 0 ? ` (${parFourn.size})` : ''}</button>
      </div>
      <p className="doux petit">{t('ac_memo')}</p>
    </>
  );
}
