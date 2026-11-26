import { useCallback, useEffect, useRef, useState } from 'react';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Case, Erreur, Table, fmt, msg, qfmt, demander } from '../ui';

type Inv = { id: number; ref: string; date: string; statut: 'ouvert' | 'clos'; note?: string | null; auteur?: string; lignes: number; resume?: Resume | null };
type Resume = { articles_corriges: number; non_comptes_remis_a_zero: number; valeur_surplus: number; valeur_manquant: number; ecart_net: number };
type Ligne = { article_id: number; code: string; designation_fr: string; designation_ar?: string; qte_comptee: number; qte_theorique: number; ecart: number; valeur_ecart: number };
type Detail = Inv & { lignes: Ligne[]; ecart_total: number };

/** Inventaires par sessions : comptage au lecteur (ou depuis un téléphone), import d'un fichier, écarts valorisés, clôture qui corrige le stock. */
export default function Inventaire() {
  const t = useT();
  const { langue } = useLangue();
  const [liste, setListe] = useState<Inv[]>([]);
  const [id, setId] = useState<number | null>(null);
  const [d, setD] = useState<Detail | null>(null);
  const [scan, setScan] = useState('');
  const [mult, setMult] = useState('1');
  const [dernier, setDernier] = useState('');
  const [fichier, setFichier] = useState('');
  const [zero, setZero] = useState(false);
  const [e, setE] = useState('');
  const champ = useRef<HTMLInputElement>(null);
  const charger = useCallback(() => { appel<Inv[]>('inventaires_liste').then(setListe).catch((x) => setE(msg(x))); }, []);
  const ouvrirDetail = useCallback((i: number) => { appel<Detail>('inventaire_lire', { id: i }).then((r) => { setD(r); setId(i); }).catch((x) => setE(msg(x))); }, []);
  useEffect(charger, [charger]);
  const ouvert = d?.statut === 'ouvert';
  const nouveau = async () => { try { const r = await appel<Inv>('inventaire_ouvrir', { note: (await demander(t('inv_note'))) || undefined }); charger(); ouvrirDetail(r.id); } catch (x) { setE(msg(x)); } };
  const compter = async () => {
    const code = scan.trim(); if (!code || !id) return;
    try {
      const r = await appel<{ designation_fr: string; designation_ar?: string; qte_comptee: number; qte_theorique: number }>('inventaire_compter', { id, code, qte: Number(mult) || 1 });
      setDernier(`${langue === 'ar' && r.designation_ar ? r.designation_ar : r.designation_fr} : ${qfmt(r.qte_comptee)} (${t('inv_theorique')} ${qfmt(r.qte_theorique)})`);
      setE(''); setScan(''); setMult('1'); ouvrirDetail(id);
    } catch (x) { setE(msg(x)); setScan(''); }
    champ.current?.focus();
  };
  const corriger = async (l: Ligne) => { const v = await demander(t('inv_corriger_q'), String(l.qte_comptee)); if (v === null || !id) return; try { await appel('inventaire_compter', { id, article_id: l.article_id, qte: Number(v.replace(',', '.')), remplacer: true }); ouvrirDetail(id); } catch (x) { setE(msg(x)); } };
  const importer = async () => {
    if (!id || !fichier.trim()) return;
    try { const r = await appel<{ comptes: number; erreurs: { ligne: number; message: string }[] }>('inventaire_importer', { id, texte: fichier }); setE(r.erreurs.length ? `${r.comptes} ${t('inv_importees')} · ${r.erreurs.slice(0, 3).map((x) => `${t('imp_ligne')} ${x.ligne} : ${x.message}`).join(' · ')}` : ''); setFichier(''); ouvrirDetail(id); } catch (x) { setE(msg(x)); }
  };
  const cloturer = async () => {
    if (!id || !confirm(t('inv_cloturer_q'))) return;
    try { await appel('inventaire_cloturer', { id, non_comptes_zero: zero }); setE(''); charger(); ouvrirDetail(id); } catch (x) { setE(msg(x)); }
  };

  if (!d || !id) {
    return (
      <div className="graphe">
        <Erreur texte={e} />
        <p className="doux">{t('inv_aide')}</p>
        <div className="actions-ligne"><button className="primaire" onClick={nouveau}>+ {t('inv_ouvrir')}</button></div>
        <Table<Inv> lignes={liste} onClick={(x) => ouvrirDetail(x.id)} cols={[
          { titre: t('ref'), rendu: (x) => x.ref }, { titre: t('date'), rendu: (x) => x.date }, { titre: t('login'), rendu: (x) => x.auteur ?? '' },
          { titre: t('inv_lignes'), rendu: (x) => x.lignes, num: true }, { titre: t('statut'), rendu: (x) => <span className={`etiquette ${x.statut === 'clos' ? 'ok' : ''}`}>{x.statut === 'clos' ? t('inv_clos') : t('inv_ouvert')}</span> },
          { titre: t('ecart'), rendu: (x) => (x.resume ? fmt(x.resume.ecart_net) : ''), num: true },
        ]} />
      </div>
    );
  }
  return (
    <div className="graphe">
      <Erreur texte={e} />
      <div className="actions-ligne"><button onClick={() => { setD(null); setId(null); charger(); }}>← {t('as_retour')}</button><strong>{d.ref}</strong><span className="doux">{d.date}{d.note ? ` · ${d.note}` : ''}</span><span className={`etiquette ${ouvert ? '' : 'ok'}`}>{ouvert ? t('inv_ouvert') : t('inv_clos')}</span></div>
      {ouvert && (
        <>
          <div className="actions-ligne">
            <input ref={champ} autoFocus style={{ maxWidth: 360, fontSize: 18 }} value={scan} placeholder={t('inv_scanner')} onChange={(ev) => setScan(ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && compter()} dir="ltr" />
            <label>{t('qte')} <input type="number" style={{ width: 90 }} value={mult} onChange={(ev) => setMult(ev.target.value)} /></label>
            <button className="primaire" onClick={compter}>{t('inv_compter')}</button>
          </div>
          {dernier && <p className="doux">✓ {dernier}</p>}
          <details><summary>{t('inv_import')}</summary>
            <textarea className="zone-collage" rows={4} dir="ltr" placeholder={t('inv_import_aide')} value={fichier} onChange={(ev) => setFichier(ev.target.value)} />
            <div className="actions-ligne"><button onClick={importer} disabled={!fichier.trim()}>{t('inv_importer')}</button></div>
          </details>
        </>
      )}
      {d.resume && <div className="succes" style={{ textAlign: 'start' }}>{d.resume.articles_corriges} {t('inv_corriges')} · {t('inv_manquant')} {fmt(d.resume.valeur_manquant)} · {t('inv_surplus')} {fmt(d.resume.valeur_surplus)} · <strong>{t('ecart')} {fmt(d.resume.ecart_net)}</strong></div>}
      <Table<Ligne & { id: number }> lignes={d.lignes.map((l) => ({ ...l, id: l.article_id }))} cols={[
        { titre: t('code'), rendu: (l) => l.code }, { titre: t('designation'), rendu: (l) => (langue === 'ar' && l.designation_ar ? l.designation_ar : l.designation_fr) },
        { titre: t('inv_comptee'), rendu: (l) => (ouvert ? <button className="lien" onClick={() => corriger(l)}>{qfmt(l.qte_comptee)} ✎</button> : qfmt(l.qte_comptee)), num: true },
        { titre: t('inv_theorique'), rendu: (l) => qfmt(l.qte_theorique), num: true },
        { titre: t('ecart'), rendu: (l) => <strong style={{ color: l.ecart < 0 ? 'var(--alerte)' : l.ecart > 0 ? 'var(--ok)' : undefined }}>{l.ecart > 0 ? '+' : ''}{qfmt(l.ecart)}</strong>, num: true },
        { titre: t('inv_valeur'), rendu: (l) => fmt(l.valeur_ecart), num: true },
      ]} />
      <p><strong>{t('inv_ecart_total')} : {fmt(d.ecart_total)}</strong></p>
      {ouvert && (
        <div className="pied" style={{ justifyContent: 'flex-start' }}>
          <Case label={t('inv_zero')} valeur={zero} onChange={(v) => setZero(!!v)} />
          <button className="danger" onClick={cloturer}>{t('inv_cloturer')}</button>
        </div>
      )}
    </div>
  );
}
