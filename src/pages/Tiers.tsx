import { useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Champ, Erreur, Modal, Table, fmt, msg, useCharge } from '../ui';

export type Tiers = { id?: number; code: string; type: string; nom_fr: string; nom_ar?: string; adresse?: string; ville?: string; tel?: string; email?: string; responsable?: string; mf?: string; rc?: string; ai?: string; nis?: string; categorie_prix: string; remise: number; solde_max: number; solde_initial: number; exonere_tva: number; bloque: number; observation?: string; solde?: number };
type Ligne = { date: string; libelle: string; debit: number; credit: number; solde: number };

export default function TiersPage({ genre }: { genre: 'C' | 'F' }) {
  const t = useT();
  const [rech, setRech] = useState('');
  const [liste, recharger, err] = useCharge<Tiers[]>(() => appel('tiers_liste', { recherche: rech, type: genre }), [rech, genre], []);
  const [edit, setEdit] = useState<Tiers | null>(null);
  const [releve, setReleve] = useState<Ligne[] | null>(null);
  const [e, setE] = useState('');
  const vide = (): Tiers => ({ code: '', type: genre, nom_fr: '', categorie_prix: 'D', remise: 0, solde_max: 0, solde_initial: 0, exonere_tva: 0, bloque: 0 });
  const set = (k: keyof Tiers, v: unknown) => setEdit((a) => a && { ...a, [k]: v });
  const txt = (k: keyof Tiers, dir?: string) => <input dir={dir} value={String(edit?.[k] ?? '')} onChange={(ev) => set(k, ev.target.value)} />;
  const nb = (k: keyof Tiers) => <input type="number" step="any" value={String(edit?.[k] ?? 0)} onChange={(ev) => set(k, ev.target.value)} />;

  const sauver = async () => { try { await appel('tiers_enregistrer', edit); setEdit(null); setE(''); recharger(); } catch (x) { setE(msg(x)); } };
  const supprimer = async () => {
    if (!edit?.id || !confirm(t('confirmer_sup'))) return;
    try { await appel('tiers_supprimer', { id: edit.id }); setEdit(null); recharger(); } catch (x) { setE(msg(x)); }
  };
  const ouvrirReleve = async () => { if (edit?.id) setReleve(await appel('releve_tiers', { id: edit.id })); };

  return (
    <>
      <div className="entete">
        <h1>{genre === 'C' ? t('clients') : t('fournisseurs')}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin"><button className="primaire" onClick={() => { setE(''); setEdit(vide()); }}>+ {t('nouveau')}</button></div>
      </div>
      <Erreur texte={err} />
      <Table<Tiers> lignes={liste} onClick={(x) => { setE(''); setEdit(x); }} cols={[
        { titre: t('code'), rendu: (x) => x.code }, { titre: t('nom'), rendu: (x) => x.nom_fr }, { titre: t('tel'), rendu: (x) => x.tel ?? '' }, { titre: t('ville'), rendu: (x) => x.ville ?? '' },
        { titre: t('solde'), num: true, rendu: (x) => <span className={(x.solde ?? 0) > 0 ? 'neg' : ''}>{fmt(x.solde)}</span> },
        { titre: t('statut'), rendu: (x) => (x.bloque ? <span className="etiquette alerte">{t('bloque')}</span> : '') },
      ]} />
      {edit && (
        <Modal titre={edit.id ? edit.nom_fr : t('nouveau')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <div className="grille">
            <Champ label={t('code')}>{txt('code')}</Champ>
            <Champ label={t('type')}>
              <select value={edit.type} onChange={(ev) => set('type', ev.target.value)}><option value="C">{t('clients')}</option><option value="F">{t('fournisseurs')}</option><option value="CF">{t('clients')} + {t('fournisseurs')}</option></select>
            </Champ>
            <Champ label={t('nom')} large>{txt('nom_fr')}</Champ>
            <Champ label={t('nom_ar')} large>{txt('nom_ar', 'rtl')}</Champ>
            <Champ label={t('adresse')} large>{txt('adresse')}</Champ>
            <Champ label={t('ville')}>{txt('ville')}</Champ>
            <Champ label={t('tel')}>{txt('tel')}</Champ>
            <Champ label={t('email')}>{txt('email')}</Champ>
            <Champ label={t('responsable')}>{txt('responsable')}</Champ>
            <Champ label={t('nif')}>{txt('mf')}</Champ>
            <Champ label={t('rc')}>{txt('rc')}</Champ>
            <Champ label={t('ai')}>{txt('ai')}</Champ>
            <Champ label={t('nis')}>{txt('nis')}</Champ>
            <Champ label={t('prix_vente')}><select value={edit.categorie_prix} onChange={(ev) => set('categorie_prix', ev.target.value)}><option value="D">{t('prix_vente')}</option><option value="G">{t('prix_gros')}</option></select></Champ>
            <Champ label={t('remise')}>{nb('remise')}</Champ>
            <Champ label={t('solde_max')}>{nb('solde_max')}</Champ>
            <Champ label={t('solde_initial')}>{nb('solde_initial')}</Champ>
            <Champ label={t('exonere')}><input type="checkbox" checked={!!edit.exonere_tva} onChange={(ev) => set('exonere_tva', ev.target.checked ? 1 : 0)} /></Champ>
            <Champ label={t('bloque')}><input type="checkbox" checked={!!edit.bloque} onChange={(ev) => set('bloque', ev.target.checked ? 1 : 0)} /></Champ>
            <Champ label={t('observation')} large><textarea rows={2} value={edit.observation ?? ''} onChange={(ev) => set('observation', ev.target.value)} /></Champ>
          </div>
          <div className="pied">
            {edit.id && <button onClick={ouvrirReleve}>{t('releve')}</button>}
            {edit.id && <button className="danger" onClick={supprimer}>{t('supprimer')}</button>}
            <button onClick={() => setEdit(null)}>{t('annuler')}</button>
            <button className="primaire" onClick={sauver}>{t('enregistrer')}</button>
          </div>
        </Modal>
      )}
      {releve && edit && (
        <Modal titre={`${t('releve')} — ${edit.nom_fr}`} onClose={() => setReleve(null)} large>
          <Table<Ligne & { id?: number }> lignes={releve} cols={[
            { titre: t('date'), rendu: (l) => (l.date.startsWith('0000') ? '' : l.date) }, { titre: t('libelle'), rendu: (l) => l.libelle },
            { titre: t('debit'), num: true, rendu: (l) => (l.debit ? fmt(l.debit) : '') }, { titre: t('credit'), num: true, rendu: (l) => (l.credit ? fmt(l.credit) : '') },
            { titre: t('solde'), num: true, rendu: (l) => fmt(l.solde) },
          ]} />
        </Modal>
      )}
    </>
  );
}
