import { useEffect, useState } from 'react';
import BarreExport from '../BarreExport';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import ImportArticles from './ImportArticles';
import type { Rapport } from '../rapports';
import { Case, Champ, Erreur, Modal, Onglets, Table, fmt, msg, nomL, qfmt, useCharge, useDroit, useModule, demander } from '../ui';

export type Article = { id?: number; code: string; designation_fr: string; [k: string]: any };
type Famille = { id: number; nom_fr: string; nom_ar?: string; parent_id: number | null; commission: number };
type Det = { codes_barres: { code: string; qte: number; libelle?: string }[]; colisages: { nom: string; qte: number }[]; fournisseurs: { tiers_id: number | ''; reference?: string; prix_achat: number; principal: number }[] };
type Comp = { composant_id: number | ''; qte: number };

const vide = (): Article => ({ code: '', designation_fr: '', prix_achat: 0, prix_vente: 0, prix_vente_gros: 0, prix_p3: 0, prix_p4: 0, seuil_alerte: 0, stock_critique: 0, stock_max: 0, actif: 1, suivi_stock: 1, unite: 'U' });

export default function Articles() {
  const t = useT();
  const { langue } = useLangue();
  const lots = useModule('lots'); const series = useModule('series'); const kits = useModule('kits'); const imp = useModule('import');
  const voitAchat = useDroit('voir_prix_achat');   // prix d'achat et coût : réservés aux profils autorisés
  const [rech, setRech] = useState('');
  const [liste, recharger, err] = useCharge<Article[]>(() => appel('articles_liste', { recherche: rech }), [rech], []);
  const [importer, setImport] = useState(false);
  const [familles, rechF] = useCharge<Famille[]>(() => appel('familles_liste'), [], []);
  const [marques, rechM] = useCharge<{ id: number; nom: string }[]>(() => appel('marques_liste'), [], []);
  const [tvas] = useCharge<{ id: number; libelle: string }[]>(() => appel('tva_liste'), [], []);
  const [fournisseurs] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('tiers_liste', { type: 'F' }), [], []);
  const [tous] = useCharge<Article[]>(() => appel('articles_liste'), [], []);
  const [edit, setEdit] = useState<Article | null>(null);
  const [onglet, setOnglet] = useState('general');
  const [det, setDet] = useState<Det>({ codes_barres: [], colisages: [], fournisseurs: [] });
  const [comps, setComps] = useState<Comp[]>([]);
  const [e, setE] = useState('');
  const [gererFamilles, setGererFamilles] = useState(false);

  useEffect(() => {
    if (!edit?.id) { setDet({ codes_barres: [], colisages: [], fournisseurs: [] }); setComps([]); return; }
    appel<Det>('article_details', { id: edit.id }).then(setDet).catch(() => undefined);
    appel<Comp[]>('kit_composants', { id: edit.id }).then(setComps).catch(() => undefined);
  }, [edit?.id]);

  const set = (k: string, v: unknown) => setEdit((a) => a && { ...a, [k]: v });
  const txt = (k: string, dir?: string) => <input dir={dir} value={String(edit?.[k] ?? '')} onChange={(ev) => set(k, ev.target.value)} />;
  const nb = (k: string) => <input type="number" step="any" value={String(edit?.[k] ?? 0)} onChange={(ev) => set(k, ev.target.value)} />;
  const ouvrir = (a: Article) => { setE(''); setOnglet('general'); setEdit(a); };
  const rapArticles: Rapport | null = liste.length ? {
    titre: t('articles'),
    colonnes: [t('code'), t('designation'), t('famille'), ...(voitAchat ? [t('prix_achat')] : []), t('prix_vente'), t('qte_stock'), t('statut')],
    formats: [undefined, undefined, undefined, ...(voitAchat ? [undefined] : []), undefined, 'q' as const],
    lignes: liste.map((a) => [a.code, langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr, a.famille ?? '', ...(voitAchat ? [a.cmp > 0 ? a.cmp : a.prix_achat] : []), a.prix_vente, a.suivi_stock ? a.stock : null, a.actif ? t('actif') : t('bloque')]),
  } : null;

  const sauver = async (recalcul = false) => {
    try {
      const a = await appel<Article>('articles_enregistrer', edit);
      await appel('article_details_enregistrer', { id: a.id, ...det, fournisseurs: det.fournisseurs.filter((f) => f.tiers_id) });
      if (kits && (comps.length || edit!.est_kit)) await appel('kit_enregistrer', { id: a.id, composants: comps.filter((c) => c.composant_id) });
      if (recalcul) await appel('prix_recalculer', { article_ids: [a.id], forcer: true });
      setEdit(null); setE(''); recharger();
    } catch (x) { setE(msg(x)); }
  };
  const supprimer = async () => {
    if (!edit?.id || !confirm(t('confirmer_sup'))) return;
    try { await appel('articles_supprimer', { id: edit.id }); setEdit(null); recharger(); } catch (x) { setE(msg(x)); }
  };
  const nouveau = async (cle: 'famille' | 'marque') => {
    const nom = await demander(cle === 'famille' ? t('famille') : t('marque'));
    if (!nom) return;
    if (cle === 'famille') { const f = await appel('familles_enregistrer', { nom_fr: nom }); rechF(); set('famille_id', f.id); } else { const m = await appel('marques_enregistrer', { nom }); rechM(); set('marque_id', m.id); }
  };
  const nomFamille = (f: Famille) => { const p = familles.find((x) => x.id === f.parent_id); return p ? `${nomL(p, langue)} › ${nomL(f, langue)}` : nomL(f, langue); };
  const onglets = [{ cle: 'general', titre: t('onglet_general') }, { cle: 'prix', titre: t('onglet_prix') }, { cle: 'stock', titre: t('onglet_stock') }, { cle: 'codes', titre: t('onglet_codes') }, { cle: 'avance', titre: t('onglet_avance') }];

  return (
    <>
      <div className="entete">
        <h1>{t('articles')}</h1>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin">
          <BarreExport rapport={rapArticles} />
          <button onClick={() => setImport(true)}>{t('imp_titre')}</button><button onClick={() => setGererFamilles(true)}>{t('familles')}</button><button className="primaire" onClick={() => ouvrir(vide())}>+ {t('nouveau')}</button></div>
      </div>
      <Erreur texte={err} />
      <Table<Article> lignes={liste} onClick={ouvrir} cols={[
        { titre: t('code'), rendu: (a) => a.code }, { titre: t('designation'), rendu: (a) => (langue === 'ar' && a.designation_ar ? a.designation_ar : a.designation_fr) }, { titre: t('famille'), rendu: (a) => a.famille ?? '' },
        ...(voitAchat ? [{ titre: t('prix_achat'), num: true, rendu: (a: Article) => fmt(a.cmp > 0 ? a.cmp : a.prix_achat) }] : []), { titre: t('prix_vente'), num: true, rendu: (a) => fmt(a.prix_vente) },
        { titre: t('qte_stock'), num: true, rendu: (a) => (a.suivi_stock ? <span className={a.stock <= (a.seuil_alerte || -1) ? 'neg' : ''}>{qfmt(a.stock)}</span> : '—') },
        { titre: t('statut'), rendu: (a) => <span className={`etiquette ${a.actif ? 'ok' : 'alerte'}`}>{a.actif ? t('actif') : t('bloque')}</span> },
      ]} />
      {edit && (
        <Modal large titre={edit.id ? edit.designation_fr : t('nouveau')} onClose={() => setEdit(null)}>
          <Erreur texte={e} />
          <Onglets liste={onglets} actif={onglet} onChange={setOnglet} />
          {onglet === 'general' && (
            <div className="grille">
              <Champ label={t('code')}>{txt('code')}</Champ>
              <Champ label={t('reference')}>{txt('reference')}</Champ>
              <Champ label={t('ref2')}>{txt('reference2')}</Champ><Champ label={t('ref3')}>{txt('reference3')}</Champ><Champ label={t('ref4')}>{txt('reference4')}</Champ>
              <Champ label={t('code_barre')}>{txt('code_barre')}</Champ>
              <Champ label={t('designation')} large>{txt('designation_fr')}</Champ>
              <Champ label={t('designation_ar')} large>{txt('designation_ar', 'rtl')}</Champ>
              <Champ label={t('famille')}><div style={{ display: 'flex', gap: 6 }}><select value={edit.famille_id ?? ''} onChange={(ev) => set('famille_id', ev.target.value ? Number(ev.target.value) : null)}><option value="" />{familles.map((f) => <option key={f.id} value={f.id}>{nomFamille(f)}</option>)}</select><button type="button" onClick={() => nouveau('famille')} aria-label={t('nouveau')}>+</button></div></Champ>
              <Champ label={t('marque')}><div style={{ display: 'flex', gap: 6 }}><select value={edit.marque_id ?? ''} onChange={(ev) => set('marque_id', ev.target.value ? Number(ev.target.value) : null)}><option value="" />{marques.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select><button type="button" onClick={() => nouveau('marque')} aria-label={t('nouveau')}>+</button></div></Champ>
              <Champ label={t('unite')}>{txt('unite')}</Champ>
              <Champ label={t('poids')}>{nb('poids')}</Champ><Champ label={t('volume')}>{nb('volume')}</Champ>
              <Champ label={t('plu')}>{txt('plu')}</Champ>
              <Case label={t('vrac')} valeur={edit.vente_vrac} onChange={(v) => set('vente_vrac', v)} />
              <Case label={t('cartons_seul')} valeur={edit.cartons_seulement} onChange={(v) => set('cartons_seulement', v)} />
              <Case label={t('actif')} valeur={edit.actif} onChange={(v) => set('actif', v)} />
              <Case label={t('bloque')} valeur={edit.bloque_vente} onChange={(v) => set('bloque_vente', v)} />
              <Champ label={t('description')}><textarea rows={2} value={edit.description ?? ''} onChange={(ev) => set('description', ev.target.value)} /></Champ>
            </div>
          )}
          {onglet === 'prix' && (
            <div className="grille">
              <Champ label={t('tva')}><select value={edit.tva_id ?? ''} onChange={(ev) => set('tva_id', ev.target.value ? Number(ev.target.value) : null)}><option value="" />{tvas.map((v) => <option key={v.id} value={v.id}>{v.libelle}</option>)}</select></Champ>
              {voitAchat && <><Champ label={t('prix_achat')}>{nb('prix_achat')}</Champ>
              <Champ label={t('cmp')}><input readOnly value={fmt(edit.cmp)} /></Champ>
              <Champ label={t('dernier_achat')}><input readOnly value={fmt(edit.dernier_prix_achat)} /></Champ></>}
              <Champ label={t('prix_detail')}>{nb('prix_vente')}</Champ><Champ label={t('prix_gros_ht')}>{nb('prix_vente_gros')}</Champ>
              <Champ label={t('prix_p3')}>{nb('prix_p3')}</Champ><Champ label={t('prix_p4')}>{nb('prix_p4')}</Champ>
              <Case label={t('prix_auto')} valeur={edit.prix_auto} onChange={(v) => set('prix_auto', v)} />
              <Case label={t('prix_nego')} valeur={edit.prix_negociable} onChange={(v) => set('prix_negociable', v)} />
              <Case label={t('prix_var')} valeur={edit.prix_variables} onChange={(v) => set('prix_variables', v)} />
              {!!edit.prix_variables && <><Champ label={t('seuil_p3')}>{nb('seuil_p3')}</Champ><Champ label={t('seuil_detail')}>{nb('seuil_detail')}</Champ><Champ label={t('seuil_gros')}>{nb('seuil_gros')}</Champ></>}
            </div>
          )}
          {onglet === 'stock' && (
            <div className="grille">
              <Case label={t('suivi_stock')} valeur={edit.suivi_stock} onChange={(v) => set('suivi_stock', v)} />
              <Champ label={t('qte_stock')}><input readOnly value={qfmt(edit.stock ?? 0)} /></Champ>
              <Champ label={t('seuil')}>{nb('seuil_alerte')}</Champ><Champ label={t('stock_critique')}>{nb('stock_critique')}</Champ><Champ label={t('stock_max')}>{nb('stock_max')}</Champ>
            </div>
          )}
          {onglet === 'codes' && (
            <>
              <h3>{t('code_equiv')}</h3>
              {det.codes_barres.map((c, i) => (
                <div className="grille" key={i} style={{ alignItems: 'end' }}>
                  <Champ label={t('code_barre')}><input value={c.code} onChange={(ev) => setDet({ ...det, codes_barres: det.codes_barres.map((x, j) => (j === i ? { ...x, code: ev.target.value } : x)) })} /></Champ>
                  <Champ label={t('qte')}><input type="number" step="any" value={c.qte} onChange={(ev) => setDet({ ...det, codes_barres: det.codes_barres.map((x, j) => (j === i ? { ...x, qte: Number(ev.target.value) } : x)) })} /></Champ>
                  <Champ label={t('libelle')}><input value={c.libelle ?? ''} onChange={(ev) => setDet({ ...det, codes_barres: det.codes_barres.map((x, j) => (j === i ? { ...x, libelle: ev.target.value } : x)) })} /></Champ>
                  <button onClick={() => setDet({ ...det, codes_barres: det.codes_barres.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
              <div><button onClick={() => setDet({ ...det, codes_barres: [...det.codes_barres, { code: '', qte: 1 }] })}>+ {t('nouvelle_ligne')}</button></div>
              <h3>{t('colisages')}</h3>
              {det.colisages.map((c, i) => (
                <div className="grille" key={i} style={{ alignItems: 'end' }}>
                  <Champ label={t('nom')}><input value={c.nom} onChange={(ev) => setDet({ ...det, colisages: det.colisages.map((x, j) => (j === i ? { ...x, nom: ev.target.value } : x)) })} /></Champ>
                  <Champ label={t('qte')}><input type="number" step="any" value={c.qte} onChange={(ev) => setDet({ ...det, colisages: det.colisages.map((x, j) => (j === i ? { ...x, qte: Number(ev.target.value) } : x)) })} /></Champ>
                  <button onClick={() => setDet({ ...det, colisages: det.colisages.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
              <div><button onClick={() => setDet({ ...det, colisages: [...det.colisages, { nom: '', qte: 1 }] })}>+ {t('nouvelle_ligne')}</button></div>
              <h3>{t('fournisseurs_art')}</h3>
              {det.fournisseurs.map((f, i) => (
                <div className="grille" key={i} style={{ alignItems: 'end' }}>
                  <Champ label={t('fournisseur')}><select value={f.tiers_id} onChange={(ev) => setDet({ ...det, fournisseurs: det.fournisseurs.map((x, j) => (j === i ? { ...x, tiers_id: Number(ev.target.value) } : x)) })}><option value="" />{fournisseurs.map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}</select></Champ>
                  <Champ label={t('reference')}><input value={f.reference ?? ''} onChange={(ev) => setDet({ ...det, fournisseurs: det.fournisseurs.map((x, j) => (j === i ? { ...x, reference: ev.target.value } : x)) })} /></Champ>
                  {voitAchat && <Champ label={t('prix_achat')}><input type="number" step="any" value={f.prix_achat} onChange={(ev) => setDet({ ...det, fournisseurs: det.fournisseurs.map((x, j) => (j === i ? { ...x, prix_achat: Number(ev.target.value) } : x)) })} /></Champ>}
                  <Champ label={t('principal')}><input type="checkbox" checked={!!f.principal} onChange={(ev) => setDet({ ...det, fournisseurs: det.fournisseurs.map((x, j) => ({ ...x, principal: j === i && ev.target.checked ? 1 : 0 })) })} /></Champ>
                  <button onClick={() => setDet({ ...det, fournisseurs: det.fournisseurs.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
              <div><button onClick={() => setDet({ ...det, fournisseurs: [...det.fournisseurs, { tiers_id: '', prix_achat: 0, principal: 0 }] })}>+ {t('nouvelle_ligne')}</button></div>
            </>
          )}
          {onglet === 'avance' && (
            <div className="grille">
              {lots && <Case label={t('multi_lots')} valeur={edit.multi_lots} onChange={(v) => set('multi_lots', v)} />}
              {series && <><Case label={t('suivi_serie')} valeur={edit.suivi_serie} onChange={(v) => set('suivi_serie', v)} /><Champ label={t('garantie')}>{nb('garantie_mois')}</Champ></>}
              {imp && <>
                <Champ label={t('dd')}>{nb('taux_dd')}</Champ><Champ label={t('daps')}>{nb('taux_daps')}</Champ><Champ label={t('tsc')}>{nb('taux_tsc')}</Champ><Champ label={t('tee')}>{nb('taux_tee')}</Champ>
              </>}
              {kits && (
                <div className="large champ">
                  <span>{t('est_kit')} — {t('composants')}</span>
                  {comps.map((c, i) => (
                    <div style={{ display: 'flex', gap: 6, marginBottom: 6 }} key={i}>
                      <select value={c.composant_id} onChange={(ev) => setComps(comps.map((x, j) => (j === i ? { ...x, composant_id: Number(ev.target.value) } : x)))}><option value="" />{tous.filter((a) => a.id !== edit.id).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.designation_fr}</option>)}</select>
                      <input type="number" step="any" style={{ width: 90 }} value={c.qte} onChange={(ev) => setComps(comps.map((x, j) => (j === i ? { ...x, qte: Number(ev.target.value) } : x)))} aria-label={t('qte')} />
                      <button onClick={() => setComps(comps.filter((_, j) => j !== i))}>✕</button>
                    </div>
                  ))}
                  <div><button onClick={() => setComps([...comps, { composant_id: '', qte: 1 }])}>+ {t('nouvelle_ligne')}</button></div>
                </div>
              )}
              {!lots && !series && !kits && !imp && <div className="vide-ticket">—</div>}
            </div>
          )}
          <div className="pied">
            {edit.id && <button className="danger" onClick={supprimer}>{t('supprimer')}</button>}
            <button onClick={() => setEdit(null)}>{t('annuler')}</button>
            <button onClick={() => sauver(true)} title={t('calculer_prix')}>{t('enregistrer')} + {t('calculer_prix')}</button>
            <button className="primaire" onClick={() => sauver(false)}>{t('enregistrer')}</button>
          </div>
        </Modal>
      )}
      {importer && <ImportArticles onClose={() => setImport(false)} onFait={() => { recharger(); rechF(); }} />}
      {gererFamilles && <GestionFamilles familles={familles} onClose={() => { setGererFamilles(false); rechF(); }} />}
    </>
  );
}

function GestionFamilles({ familles, onClose }: { familles: Famille[]; onClose: () => void }) {
  const t = useT();
  const [liste, setListe] = useState(familles);
  const [e, setE] = useState('');
  const maj = (id: number, patch: Partial<Famille>) => setListe(liste.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const sauver = async (f: Famille) => { try { await appel('familles_enregistrer', f); setE(''); } catch (x) { setE(msg(x)); } };
  const ajouter = async () => { const nom = await demander(t('famille')); if (nom) { try { const f = await appel<Famille>('familles_enregistrer', { nom_fr: nom }); setListe([...liste, f]); } catch (x) { setE(msg(x)); } } };
  return (
    <Modal large titre={t('familles')} onClose={onClose}>
      <Erreur texte={e} />
      <Table<Famille> lignes={liste} cols={[
        { titre: t('nom'), rendu: (f) => <input value={f.nom_fr} onChange={(ev) => maj(f.id, { nom_fr: ev.target.value })} onBlur={() => sauver(f)} /> },
        { titre: t('famille_parent'), rendu: (f) => <select value={f.parent_id ?? ''} onChange={(ev) => { const p = ev.target.value ? Number(ev.target.value) : null; maj(f.id, { parent_id: p }); sauver({ ...f, parent_id: p }); }}><option value="" />{liste.filter((x) => x.id !== f.id).map((x) => <option key={x.id} value={x.id}>{x.nom_fr}</option>)}</select> },
        { titre: t('commission'), rendu: (f) => <input type="number" step="any" style={{ width: 90 }} value={f.commission} onChange={(ev) => maj(f.id, { commission: Number(ev.target.value) })} onBlur={() => sauver(f)} /> },
      ]} />
      <div className="pied"><button onClick={ajouter}>+ {t('nouveau')}</button><button className="primaire" onClick={onClose}>{t('fermer')}</button></div>
    </Modal>
  );
}
