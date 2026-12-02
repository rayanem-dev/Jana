import ImportArticles from './ImportArticles';
import { useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useT } from '../i18n';
import type { Rapport } from '../rapports';
import { Case, Champ, Erreur, Modal, Onglets, Table, fmt, msg, useCharge, useModule, demander } from '../ui';

export type Tiers = { id?: number; code: string; type: string; nom_fr: string; [k: string]: any };
type Ligne = { date: string; libelle: string; debit: number; credit: number; solde: number };
const TYPES_X = ['E', 'R', 'K'];

export default function TiersPage({ genre, onCommander }: { genre: 'C' | 'F' | 'X'; onCommander?: (tiersId: number) => void }) {
  const t = useT();
  const ech = useModule('echeancier');
  const [rech, setRech] = useState('');
  const [liste, recharger, err] = useCharge<Tiers[]>(() => appel('tiers_liste', { recherche: rech, type: genre }), [rech, genre], []);
  const [groupes, rechG] = useCharge<{ id: number; nom: string }[]>(() => appel('groupes_liste'), [], []);
  const [specs, rechS] = useCharge<{ id: number; nom: string }[]>(() => appel('specialites_liste'), [], []);
  const [edit, setEdit] = useState<Tiers | null>(null);
  const [importer, setImporter] = useState(false);
  const [onglet, setOnglet] = useState('identite');
  const [releve, setReleve] = useState<Ligne[] | null>(null);
  const [e, setE] = useState('');
  const vide = (): Tiers => ({ code: '', type: genre === 'X' ? 'E' : genre, nom_fr: '', categorie_prix: 'D', remise: 0, solde_max: 0, solde_initial: 0, exonere_tva: 0, bloque: 0, remise_mode: 'N' });
  const set = (k: string, v: unknown) => setEdit((a) => a && { ...a, [k]: v });
  const txt = (k: string, dir?: string) => <input dir={dir} value={String(edit?.[k] ?? '')} onChange={(ev) => set(k, ev.target.value)} />;
  const nb = (k: string) => <input type="number" step="any" value={String(edit?.[k] ?? 0)} onChange={(ev) => set(k, ev.target.value)} />;
  const commercial = !!edit && !TYPES_X.includes(edit.type);
  const titres: Record<string, string> = { C: t('clients'), F: t('fournisseurs'), X: t('autres_tiers') };
  const nomType = (x: string) => ({ C: t('clients'), F: t('fournisseurs'), CF: `${t('clients')} + ${t('fournisseurs')}`, E: t('employe'), R: t('representant'), K: t('carte_fid') } as Record<string, string>)[x] ?? x;

  const sauver = async () => { try { await appel('tiers_enregistrer', edit); setEdit(null); setE(''); recharger(); } catch (x) { setE(msg(x)); } };
  const supprimer = async () => {
    if (!edit?.id || !confirm(t('confirmer_sup'))) return;
    try { await appel('tiers_supprimer', { id: edit.id }); setEdit(null); recharger(); } catch (x) { setE(msg(x)); }
  };
  const ajouterRef = async (methode: 'groupes_enregistrer' | 'specialites_enregistrer', cle: string) => {
    const nom = await demander(cle === 'groupe_id' ? t('groupe') : t('specialite'));
    if (nom) { const r = await appel(methode, { nom }); (methode === 'groupes_enregistrer' ? rechG : rechS)(); set(cle, r.id); }
  };
  const selectRef = (cle: string, items: { id: number; nom: string }[], methode: 'groupes_enregistrer' | 'specialites_enregistrer') => (
    <div style={{ display: 'flex', gap: 6 }}>
      <select value={edit?.[cle] ?? ''} onChange={(ev) => set(cle, ev.target.value ? Number(ev.target.value) : null)}><option value="" />{items.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}</select>
      <button type="button" onClick={() => ajouterRef(methode, cle)} aria-label={t('nouveau')}>+</button>
    </div>
  );
  const onglets = [{ cle: 'identite', titre: t('onglet_general') }, ...(commercial ? [{ cle: 'commercial', titre: t('onglet_prix') }, ...(ech ? [{ cle: 'echeancier', titre: t('echeance') }] : [])] : [])];
  const rap: Rapport | null = liste.length ? {
    titre: titres[genre],
    colonnes: [t('code'), t('nom'), ...(genre === 'X' ? [t('type')] : []), t('tel'), t('ville'), ...(genre === 'X' ? [t('points_tiers')] : [t('solde'), t('solde_max')]), t('statut')],
    lignes: liste.map((x) => [x.code, x.nom_fr, ...(genre === 'X' ? [nomType(x.type)] : []), x.tel ?? '', x.ville ?? '', ...(genre === 'X' ? [x.type === 'K' ? x.points : ''] : [x.solde ?? 0, x.solde_max || '']), x.bloque ? t('bloque') : '']),
  } : null;

  return (
    <>
      <div className="entete">
        <h1>{titres[genre]}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin">
          <BarreExport rapport={rap} />
          {genre !== 'X' && <button onClick={() => setImporter(true)}>{t('imp_titre_tiers')}</button>}<button className="primaire" onClick={() => { setE(''); setOnglet('identite'); setEdit(vide()); }}>+ {t('nouveau')}</button></div>
      </div>
      <Erreur texte={err} />
      <Table<Tiers> lignes={liste} onClick={(x) => { setE(''); setOnglet('identite'); setEdit(x); }} cols={[
        { titre: t('code'), rendu: (x) => x.code }, { titre: t('nom'), rendu: (x) => x.nom_fr }, ...(genre === 'X' ? [{ titre: t('type'), rendu: (x: Tiers) => nomType(x.type) }] : []),
        { titre: t('tel'), rendu: (x) => x.tel ?? '' }, { titre: t('ville'), rendu: (x) => x.ville ?? '' },
        ...(genre === 'X' ? [{ titre: t('points_tiers'), num: true, rendu: (x: Tiers) => (x.type === 'K' ? x.points : '') }] : [{ titre: t('solde'), num: true, rendu: (x: Tiers) => <span className={(x.solde ?? 0) > 0 ? 'neg' : ''}>{fmt(x.solde)}</span> }, { titre: t('solde_max'), num: true, rendu: (x: Tiers) => (x.solde_max ? <span className={(x.solde ?? 0) > x.solde_max ? 'neg' : ''}>{fmt(x.solde_max)}</span> : '') }]),
        { titre: t('statut'), rendu: (x) => (x.bloque ? <span className="etiquette alerte">{t('bloque')}</span> : '') },
        ...(genre === 'F' && onCommander ? [{ titre: '', rendu: (x: Tiers) => (x.id && !x.bloque ? <button onClick={(ev) => { ev.stopPropagation(); onCommander(x.id!); }}>{t('nouvelle_commande')}</button> : '') }] : []),
      ]} />
      {importer && genre !== 'X' && <ImportArticles mode="tiers" type={genre} onClose={() => setImporter(false)} onFait={() => recharger()} />}
      {edit && (
        <Modal large titre={edit.id ? edit.nom_fr : t('nouveau')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          {genre === 'F' && edit.id && onCommander && <p><button className="primaire" onClick={() => { const id = edit.id!; setEdit(null); onCommander(id); }}>{t('nouvelle_commande')}</button></p>}
          {onglets.length > 1 && <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />}
          {onglet === 'identite' && (
            <div className="grille">
              <Champ label={t('code')}>{txt('code')}</Champ>
              {genre === 'C' && (
                <Champ label={t('carte_fid_cb')}>
                  <div className="actions-ligne"><input dir="ltr" value={edit.carte ?? ''} onChange={(ev) => set('carte', ev.target.value)} placeholder={t('carte_fid_aide')} />
                    {edit.id && !edit.carte && <button type="button" onClick={async () => { try { const r = await appel<{ carte: string }>('tiers_carte_generer', { id: edit.id }); set('carte', r.carte); } catch (x) { setE(msg(x)); } }}>{t('carte_generer')}</button>}</div>
                </Champ>
              )}
              <Champ label={t('type')}>
                <select value={edit.type} onChange={(ev) => set('type', ev.target.value)}>
                  {(genre === 'X' ? TYPES_X : ['C', 'F', 'CF']).map((x) => <option key={x} value={x}>{nomType(x)}</option>)}
                </select>
              </Champ>
              <Champ label={t('nom')} large>{txt('nom_fr')}</Champ>
              <Champ label={t('nom_ar')} large>{txt('nom_ar', 'rtl')}</Champ>
              <Champ label={t('adresse')} large>{txt('adresse')}</Champ>
              <Champ label={t('ville')}>{txt('ville')}</Champ><Champ label={t('tel')}>{txt('tel')}</Champ><Champ label={t('email')}>{txt('email')}</Champ><Champ label={t('responsable')}>{txt('responsable')}</Champ>
              {commercial && <>
                <Champ label={t('nif')}>{txt('mf')}</Champ><Champ label={t('rc')}>{txt('rc')}</Champ><Champ label={t('ai')}>{txt('ai')}</Champ><Champ label={t('nis')}>{txt('nis')}</Champ>
                <Champ label={t('groupe')}>{selectRef('groupe_id', groupes, 'groupes_enregistrer')}</Champ>
                <Champ label={t('specialite')}>{selectRef('specialite_id', specs, 'specialites_enregistrer')}</Champ>
                <Case label={t('exonere')} valeur={edit.exonere_tva} onChange={(v) => set('exonere_tva', v)} />
                <Case label={t('resilie')} valeur={edit.resilie} onChange={(v) => set('resilie', v)} />
              </>}
              <Case label={t('bloque')} valeur={edit.bloque} onChange={(v) => set('bloque', v)} />
              <Champ label={t('observation')} large><textarea rows={2} value={edit.observation ?? ''} onChange={(ev) => set('observation', ev.target.value)} /></Champ>
            </div>
          )}
          {onglet === 'commercial' && (
            <div className="grille">
              <Champ label={t('cat_prix')}><select value={edit.categorie_prix} onChange={(ev) => set('categorie_prix', ev.target.value)}>{['D', 'G', '3', '4', 'R', 'A'].map((c) => <option key={c} value={c}>{t(`cat_${c}`)}</option>)}</select></Champ>
              <Champ label={t('majoration')}>{nb('majoration_marge')}</Champ>
              <Champ label={t('remise')}>{nb('remise')}</Champ>
              <Champ label={t('remise_mode')}><select value={edit.remise_mode ?? 'N'} onChange={(ev) => set('remise_mode', ev.target.value)}>{['A', 'P', 'N'].map((m) => <option key={m} value={m}>{t(`rm_${m}`)}</option>)}</select></Champ>
              <Champ label={t('remise_achat')}>{nb('remise_achat')}</Champ>
              <Champ label={t('solde_max')}>{nb('solde_max')}</Champ><Champ label={t('solde_initial')}>{nb('solde_initial')}</Champ><Champ label={t('objectif_ca')}>{nb('objectif_ca')}</Champ>
              <Champ label={t('modele')}><select value={edit.modele_facture ?? ''} onChange={(ev) => set('modele_facture', ev.target.value ? Number(ev.target.value) : null)}><option value="" />{[1, 2, 3].map((m) => <option key={m} value={m}>{t(`modele${m}`)}</option>)}</select></Champ>
              {edit.type !== 'F' && edit.id && <Champ label={t('points_tiers')}><input readOnly value={edit.points ?? 0} /></Champ>}
            </div>
          )}
          {onglet === 'echeancier' && (
            <div className="grille">
              <Champ label={t('delai_paiement')}>{nb('delai_paiement')}</Champ>
              <Champ label={t('bloquer_apres')}>{nb('bloquer_apres_jours')}</Champ>
              <Champ label={t('appeler_avant')}>{nb('appeler_avant_jours')}</Champ>
            </div>
          )}
          <div className="pied">
            {edit.id && commercial && <button onClick={async () => setReleve(await appel('releve_tiers', { id: edit.id }))}>{t('releve')}</button>}
            {edit.id && <button className="danger" onClick={supprimer}>{t('supprimer')}</button>}
            <button onClick={() => setEdit(null)}>{t('annuler')}</button>
            <button className="primaire" onClick={sauver}>{t('enregistrer')}</button>
          </div>
        </Modal>
      )}
      {releve && edit && (
        <Modal titre={`${t('releve')} — ${edit.nom_fr}`} onClose={() => setReleve(null)} large>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <BarreExport rapport={releve.length ? {
              titre: `${t('releve')} — ${edit.nom_fr}`,
              colonnes: [t('date'), t('libelle'), t('debit'), t('credit'), t('solde')],
              lignes: releve.map((l) => [l.date.startsWith('0000') ? '' : l.date, l.libelle, l.debit || null, l.credit || null, l.solde]),
            } : null} />
          </div>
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
