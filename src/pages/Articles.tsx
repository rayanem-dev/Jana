import { useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Champ, Erreur, Modal, Table, fmt, msg, qfmt, useCharge } from '../ui';

export type Article = { id?: number; code: string; reference?: string; code_barre?: string; designation_fr: string; designation_ar?: string; famille_id?: number | null; tva_id?: number | null; unite?: string; prix_achat: number; prix_vente: number; prix_vente_gros: number; seuil_alerte: number; actif: number; famille?: string; stock?: number; tva_taux?: number };

const vide = (): Article => ({ code: '', designation_fr: '', prix_achat: 0, prix_vente: 0, prix_vente_gros: 0, seuil_alerte: 0, actif: 1, unite: 'U' });

export default function Articles() {
  const t = useT();
  const [rech, setRech] = useState('');
  const [liste, recharger, err] = useCharge<Article[]>(() => appel('articles_liste', { recherche: rech }), [rech], []);
  const [familles, rechF] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('familles_liste'), [], []);
  const [tvas] = useCharge<{ id: number; libelle: string }[]>(() => appel('tva_liste'), [], []);
  const [edit, setEdit] = useState<Article | null>(null);
  const [e, setE] = useState('');

  const sauver = async () => {
    try { await appel('articles_enregistrer', edit); setEdit(null); setE(''); recharger(); } catch (x) { setE(msg(x)); }
  };
  const supprimer = async () => {
    if (!edit?.id || !confirm(t('confirmer_sup'))) return;
    try { await appel('articles_supprimer', { id: edit.id }); setEdit(null); recharger(); } catch (x) { setE(msg(x)); }
  };
  const nouvelleFamille = async () => {
    const nom = prompt(t('famille'));
    if (nom) { const f = await appel('familles_enregistrer', { nom_fr: nom }); rechF(); setEdit((a) => a && { ...a, famille_id: f.id }); }
  };
  const set = (k: keyof Article, v: unknown) => setEdit((a) => a && { ...a, [k]: v });
  const num = (k: keyof Article) => <input type="number" step="any" value={String(edit?.[k] ?? 0)} onChange={(ev) => set(k, ev.target.value)} />;

  return (
    <>
      <div className="entete">
        <h1>{t('articles')}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin"><button className="primaire" onClick={() => { setE(''); setEdit(vide()); }}>+ {t('nouveau')}</button></div>
      </div>
      <Erreur texte={err} />
      <Table<Article> lignes={liste} onClick={(a) => { setE(''); setEdit(a); }} cols={[
        { titre: t('code'), rendu: (a) => a.code }, { titre: t('designation'), rendu: (a) => a.designation_fr }, { titre: t('famille'), rendu: (a) => a.famille ?? '' },
        { titre: t('prix_achat'), num: true, rendu: (a) => fmt(a.prix_achat) }, { titre: t('prix_vente'), num: true, rendu: (a) => fmt(a.prix_vente) },
        { titre: t('qte_stock'), num: true, rendu: (a) => <span className={(a.stock ?? 0) <= (a.seuil_alerte || -1) ? 'neg' : ''}>{qfmt(a.stock ?? 0)}</span> },
        { titre: t('statut'), rendu: (a) => <span className={`etiquette ${a.actif ? 'ok' : 'alerte'}`}>{a.actif ? t('actif') : t('bloque')}</span> },
      ]} />
      {edit && (
        <Modal titre={edit.id ? edit.designation_fr : t('nouveau')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('code')}><input value={edit.code} onChange={(ev) => set('code', ev.target.value)} autoFocus /></Champ>
            <Champ label={t('reference')}><input value={edit.reference ?? ''} onChange={(ev) => set('reference', ev.target.value)} /></Champ>
            <Champ label={t('code_barre')}><input value={edit.code_barre ?? ''} onChange={(ev) => set('code_barre', ev.target.value)} /></Champ>
            <Champ label={t('designation')} large><input value={edit.designation_fr} onChange={(ev) => set('designation_fr', ev.target.value)} /></Champ>
            <Champ label={t('designation_ar')} large><input dir="rtl" value={edit.designation_ar ?? ''} onChange={(ev) => set('designation_ar', ev.target.value)} /></Champ>
            <Champ label={t('famille')}>
              <div style={{ display: 'flex', gap: 6 }}>
                <select value={edit.famille_id ?? ''} onChange={(ev) => set('famille_id', ev.target.value ? Number(ev.target.value) : null)}>
                  <option value="" />{familles.map((f) => <option key={f.id} value={f.id}>{f.nom_fr}</option>)}
                </select>
                <button type="button" onClick={nouvelleFamille} aria-label={t('nouveau')}>+</button>
              </div>
            </Champ>
            <Champ label={t('tva')}><select value={edit.tva_id ?? ''} onChange={(ev) => set('tva_id', ev.target.value ? Number(ev.target.value) : null)}><option value="" />{tvas.map((v) => <option key={v.id} value={v.id}>{v.libelle}</option>)}</select></Champ>
            <Champ label={t('unite')}><input value={edit.unite ?? ''} onChange={(ev) => set('unite', ev.target.value)} /></Champ>
            <Champ label={t('prix_achat')}>{num('prix_achat')}</Champ>
            <Champ label={t('prix_vente')}>{num('prix_vente')}</Champ>
            <Champ label={t('prix_gros')}>{num('prix_vente_gros')}</Champ>
            <Champ label={t('seuil')}>{num('seuil_alerte')}</Champ>
            <Champ label={t('actif')}><input type="checkbox" checked={!!edit.actif} onChange={(ev) => set('actif', ev.target.checked ? 1 : 0)} /></Champ>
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
