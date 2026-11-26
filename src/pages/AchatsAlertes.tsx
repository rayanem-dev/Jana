import { useCallback, useEffect, useState } from 'react';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Erreur, Modal, Table, msg, qfmt } from '../ui';

type Alerte = { id: number; code: string; designation_fr: string; designation_ar?: string; qte: number; seuil_alerte: number; critique: boolean; manque: number; commandee: number; fournisseur_id: number | null; fournisseur: string | null; origine_fournisseur: string | null; etat: string; jusqua?: string | null };
type Resume = { a_commander: number; sans_fournisseur: number; en_commande: number; reportes: number; desactives: number; provisoires: number };
type Prov = { id: number; code: string; code_barre?: string; designation_fr: string; designation_ar?: string; prix_vente: number; provisoire_le: string; provisoire_par: string; vendu: number; stock: number; famille_id?: number | null; prix_achat: number };
type Fourn = { id: number; nom_fr: string };

const plusJours = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** Alertes de stock : tout ce qui est sous le seuil reste visible jusqu'à ce qu'il soit commandé, reporté ou désactivé. */
export function AlertesStock() {
  const t = useT();
  const { langue } = useLangue();
  const [data, setData] = useState<{ articles: Alerte[]; resume: Resume } | null>(null);
  const [fourn, setFourn] = useState<Fourn[]>([]);
  const [e, setE] = useState('');
  const [filtre, setFiltre] = useState('tout');
  const charger = useCallback(() => { appel<{ articles: Alerte[]; resume: Resume }>('reappro_instance').then(setData).catch((x) => setE(msg(x))); }, []);
  useEffect(() => { charger(); appel<Fourn[]>('tiers_liste', { type: 'F' }).then(setFourn).catch(() => undefined); }, [charger]);
  const agir = async (args: Record<string, unknown>) => { try { await appel('alerte_statut', args); setE(''); charger(); } catch (x) { setE(msg(x)); } };
  if (!data) return <Erreur texte={e} />;
  const lignes = data.articles.filter((a) => filtre === 'tout' || a.etat === filtre);
  const libEtat = (a: Alerte) => t(`al_${a.etat}`) + (a.etat === 'reporte' && a.jusqua ? ` → ${a.jusqua}` : '');
  const filtres: [string, number][] = [['tout', data.articles.length], ['a_commander', data.resume.a_commander], ['sans_fournisseur', data.resume.sans_fournisseur], ['en_commande', data.resume.en_commande], ['reporte', data.resume.reportes], ['desactive', data.resume.desactives]];
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <p className="doux">{t('al_aide')}</p>
      <div className="actions-ligne">{filtres.map(([k, n]) => <button key={k} className={filtre === k ? 'primaire' : ''} onClick={() => setFiltre(k)}>{t(k === 'tout' ? 'al_tout' : `al_${k}`)} ({n})</button>)}</div>
      <Table<Alerte> lignes={lignes} cols={[
        { titre: t('code'), rendu: (a) => a.code },
        { titre: t('designation'), rendu: (a) => <>{langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr}{a.critique ? ' 🔴' : ''}</> },
        { titre: t('stock'), rendu: (a) => `${qfmt(a.qte)} / ${qfmt(a.seuil_alerte)}`, num: true },
        { titre: t('al_etat'), rendu: libEtat },
        { titre: t('fournisseur'), rendu: (a) => (
          <select value={a.fournisseur_id ?? ''} onChange={(ev) => ev.target.value && agir({ article_id: a.id, statut: 'actif', fournisseur_id: Number(ev.target.value) })}>
            <option value="">{t('al_choisir_fourn')}</option>{fourn.map((f) => <option key={f.id} value={f.id}>{f.nom_fr}</option>)}
          </select>) },
        { titre: '', rendu: (a) => (
          <span className="actions-ligne">
            {a.etat !== 'desactive' && a.etat !== 'reporte' && <button onClick={() => { const j = prompt(t('al_reporter_q'), '7'); if (j && Number(j) > 0) void agir({ article_id: a.id, statut: 'reporte', jusqua: plusJours(Number(j)) }); }}>{t('al_reporter')}</button>}
            {a.etat !== 'desactive' && <button onClick={() => agir({ article_id: a.id, statut: 'desactive' })}>{t('al_desactiver')}</button>}
            {(a.etat === 'desactive' || a.etat === 'reporte') && <button className="primaire" onClick={() => agir({ article_id: a.id, statut: 'actif' })}>{t('al_reactiver')}</button>}
          </span>) },
      ]} />
    </div>
  );
}

/** Produits créés en caisse (code-barres inconnu) : l'acheteur les complète pour en faire des articles normaux. */
export function Provisoires({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [liste, setListe] = useState<Prov[]>([]);
  const [familles, setFamilles] = useState<{ id: number; nom_fr: string }[]>([]);
  const [edit, setEdit] = useState<Record<number, Partial<Prov>>>({});
  const [e, setE] = useState('');
  const charger = useCallback(() => { appel<Prov[]>('articles_provisoires').then(setListe).catch((x) => setE(msg(x))); }, []);
  useEffect(() => { charger(); appel<{ id: number; nom_fr: string }[]>('familles_liste').then(setFamilles).catch(() => undefined); }, [charger]);
  const maj = (id: number, p: Partial<Prov>) => setEdit({ ...edit, [id]: { ...edit[id], ...p } });
  const valider = async (a: Prov) => {
    try { await appel('article_completer', { id: a.id, ...edit[a.id] }); setE(''); charger(); } catch (x) { setE(msg(x)); }
  };
  return (
    <Modal large titre={t('pv_titre')} onClose={onClose}>
      <Erreur texte={e} />
      <p className="doux">{t('pv_aide')}</p>
      {!liste.length && <div className="vide-ticket">{t('pv_aucun')}</div>}
      {liste.map((a) => {
        const v = { ...a, ...edit[a.id] };
        return (
          <div className="carte provisoire" key={a.id}>
            <div className="doux">{a.code_barre || a.code} · {t('pv_cree')} {a.provisoire_le} ({a.provisoire_par}) · {t('pv_vendu')} {qfmt(a.vendu)} · {t('stock')} {qfmt(a.stock)} · {t('prix_vente')} {a.prix_vente.toFixed(2)} HT</div>
            <div className="mapping">
              <label className="champ"><span>{t('designation')}</span><input value={v.designation_fr} onChange={(ev) => maj(a.id, { designation_fr: ev.target.value })} /></label>
              <label className="champ"><span>{t('designation_ar')}</span><input dir="rtl" value={v.designation_ar ?? ''} onChange={(ev) => maj(a.id, { designation_ar: ev.target.value })} /></label>
              <label className="champ"><span>{t('famille')}</span><select value={v.famille_id ?? ''} onChange={(ev) => maj(a.id, { famille_id: ev.target.value ? Number(ev.target.value) : null })}><option value="" />{familles.map((f) => <option key={f.id} value={f.id}>{f.nom_fr}</option>)}</select></label>
              <label className="champ"><span>{t('prix_achat')}</span><input type="number" step="any" value={v.prix_achat} onChange={(ev) => maj(a.id, { prix_achat: Number(ev.target.value) })} /></label>
            </div>
            <div className="actions"><button className="primaire" onClick={() => valider(a)}>{t('pv_valider')}</button></div>
          </div>
        );
      })}
    </Modal>
  );
}

/** Bandeau de la page Achats : alertes à traiter et produits à compléter. */
export function BandeauAchats() {
  const t = useT();
  const [r, setR] = useState<Resume | null>(null);
  const [ouvert, setOuvert] = useState<'alertes' | 'prov' | null>(null);
  const charger = useCallback(() => { appel<{ resume: Resume }>('reappro_instance').then((x) => setR(x.resume)).catch(() => undefined); }, []);
  useEffect(charger, [charger]);
  if (!r || (r.a_commander + r.sans_fournisseur + r.provisoires === 0)) return null;
  return (
    <>
      <div className="bandeau info bandeau-achats" role="status">
        {r.a_commander + r.sans_fournisseur > 0 && <span>📦 {r.a_commander + r.sans_fournisseur} {t('al_bandeau')}{r.sans_fournisseur ? ` (${r.sans_fournisseur} ${t('al_sans_fourn_court')})` : ''} <button onClick={() => setOuvert('alertes')}>{t('al_voir')}</button></span>}
        {r.provisoires > 0 && <span>🆕 {r.provisoires} {t('pv_bandeau')} <button className="primaire" onClick={() => setOuvert('prov')}>{t('pv_completer')}</button></span>}
      </div>
      {ouvert === 'alertes' && <Modal large titre={t('al_titre')} onClose={() => { setOuvert(null); charger(); }}><AlertesStock /></Modal>}
      {ouvert === 'prov' && <Provisoires onClose={() => { setOuvert(null); charger(); }} />}
    </>
  );
}
