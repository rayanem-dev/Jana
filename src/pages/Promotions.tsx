import { useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Champ, Erreur, Modal, Table, aujourdhui, msg, qfmt, useCharge } from '../ui';

type Promo = { id?: number; libelle?: string; debut: string; fin: string; categorie: string; article_vendu_id: number | ''; qte_vendue: number; article_offert_id: number | ''; qte_offerte: number; vendu?: string; offert?: string };

export default function Promotions() {
  const t = useT();
  const [liste, recharger, err] = useCharge<(Promo & { id: number })[]>(() => appel('promotions_liste'), [], []);
  const [articles] = useCharge<{ id: number; code: string; designation_fr: string }[]>(() => appel('articles_liste'), [], []);
  const [edit, setEdit] = useState<Promo | null>(null);
  const [e, setE] = useState('');
  const nouveau = (): Promo => ({ debut: aujourdhui(), fin: aujourdhui(), categorie: '*', article_vendu_id: '', qte_vendue: 2, article_offert_id: '', qte_offerte: 1 });
  const sauver = async () => { try { await appel('promotions_enregistrer', edit); setEdit(null); setE(''); recharger(); } catch (x) { setE(msg(x)); } };
  const supprimer = async () => { if (edit?.id && confirm(t('confirmer_sup'))) { await appel('promotions_supprimer', { id: edit.id }); setEdit(null); recharger(); } };
  const choix = (k: 'article_vendu_id' | 'article_offert_id') => (
    <select value={edit?.[k] ?? ''} onChange={(ev) => setEdit({ ...edit!, [k]: ev.target.value ? Number(ev.target.value) : '' })}>
      <option value="" />{articles.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.designation_fr}</option>)}
    </select>
  );
  return (
    <>
      <div className="entete"><h1 style={{ fontSize: 16 }}>{t('promotions')}</h1><div className="fin"><button className="primaire" onClick={() => { setE(''); setEdit(nouveau()); }}>+ {t('nouveau')}</button></div></div>
      <Erreur texte={err} />
      <Table<Promo & { id: number }> lignes={liste} onClick={(p) => { setE(''); setEdit(p); }} cols={[
        { titre: t('periode'), rendu: (p) => `${p.debut} → ${p.fin}` },
        { titre: t('achetes'), rendu: (p) => `${qfmt(p.qte_vendue)} × ${p.vendu}` },
        { titre: t('offerts'), rendu: (p) => `${qfmt(p.qte_offerte)} × ${p.offert}` },
        { titre: t('prix_vente'), rendu: (p) => (p.categorie === '*' ? t('tout') : p.categorie === 'G' ? t('prix_gros') : t('prix_vente')) },
      ]} />
      {edit && (
        <Modal titre={t('promotions')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('libelle')} large><input value={edit.libelle ?? ''} onChange={(ev) => setEdit({ ...edit, libelle: ev.target.value })} /></Champ>
            <Champ label={t('debut')}><input type="date" value={edit.debut} onChange={(ev) => setEdit({ ...edit, debut: ev.target.value })} /></Champ>
            <Champ label={t('fin')}><input type="date" value={edit.fin} onChange={(ev) => setEdit({ ...edit, fin: ev.target.value })} /></Champ>
            <Champ label={t('prix_vente')}><select value={edit.categorie} onChange={(ev) => setEdit({ ...edit, categorie: ev.target.value })}><option value="*">{t('tout')}</option><option value="D">{t('prix_vente')}</option><option value="G">{t('prix_gros')}</option></select></Champ>
            <Champ label={t('achetes')} large>{choix('article_vendu_id')}</Champ>
            <Champ label={`${t('qte')} (${t('achetes')})`}><input type="number" step="any" value={edit.qte_vendue} onChange={(ev) => setEdit({ ...edit, qte_vendue: Number(ev.target.value) })} /></Champ>
            <Champ label={t('offerts')} large>{choix('article_offert_id')}</Champ>
            <Champ label={`${t('qte')} (${t('offerts')})`}><input type="number" step="any" value={edit.qte_offerte} onChange={(ev) => setEdit({ ...edit, qte_offerte: Number(ev.target.value) })} /></Champ>
          </div>
          <div className="pied">
            {edit.id && <button className="danger" onClick={supprimer}>{t('supprimer')}</button>}
            <button onClick={() => setEdit(null)}>{t('annuler')}</button>
            <button className="primaire" onClick={sauver}>{t('enregistrer')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
