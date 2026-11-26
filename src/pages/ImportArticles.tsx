import { useEffect, useRef, useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import CatalogueDemarrage from '../CatalogueDemarrage';
import { Case, Erreur, Modal, msg } from '../ui';

type Rapport = {
  colonnes: string[]; mapping: Record<string, number>; total: number; crees: number; mis_a_jour: number; ignores: number; familles_creees: number;
  erreurs: { ligne: number; message: string }[]; exemples: Record<string, unknown>[];
};
const CHAMPS_ART = ['code', 'code_barre', 'designation_fr', 'designation_ar', 'famille', 'unite', 'tva', 'prix_achat', 'prix_vente', 'prix_vente_gros', 'seuil_alerte'];
const CHAMPS_TIERS = ['code', 'nom_fr', 'nom_ar', 'tel', 'adresse', 'ville', 'email', 'responsable', 'mf', 'rc', 'ai', 'nis', 'solde_initial', 'solde_max', 'remise', 'categorie_prix', 'observation'];
const MODELE_TIERS = 'code;nom;nom_ar;telephone;adresse;ville;nif;solde\nC0001;Supérette Nour;سوبرات النور;0550 11 22 33;12 rue Didouche;Alger;001234567890123;15000\n';
const MODELE = 'code_barre;designation_fr;designation_ar;famille;prix_achat;prix_vente_ttc;tva\n6130000000011;Lait UHT 1 L;حليب 1 ل;Produits laitiers;85;110;0\n';

/** Import d'articles : fichier CSV ou tableau collé depuis Excel, correspondance des colonnes, aperçu, import. */
export default function ImportArticles({ onClose, onFait, mode = 'articles', type = 'C' }: { onClose: () => void; onFait: () => void; mode?: 'articles' | 'tiers'; type?: 'C' | 'F' }) {
  const t = useT();
  const articles = mode === 'articles';
  const methode = articles ? 'articles_importer' : 'tiers_importer';
  const CHAMPS = articles ? CHAMPS_ART : CHAMPS_TIERS;
  const [texte, setTexte] = useState('');
  const [nom, setNom] = useState('');
  const [mapping, setMapping] = useState<Record<string, number | ''>>({});
  const [opts, setOpts] = useState({ prix_ttc: true, maj: false, appliquer_prix: true, tva_defaut: 19 });
  const [rap, setRap] = useState<Rapport | null>(null);
  const [e, setE] = useState('');
  const [fait, setFait] = useState<Rapport | null>(null);
  const [attente, setAttente] = useState(false);
  const auto = useRef(true);                              // la correspondance vient de l'analyse tant que l'utilisateur n'y touche pas
  const options = () => (articles ? { prix_ttc: opts.prix_ttc, appliquer_prix: opts.appliquer_prix, tva_defaut: opts.tva_defaut, maj: opts.maj ? 'mettre_a_jour' : 'ignorer' } : { type, maj: opts.maj ? 'mettre_a_jour' : 'ignorer' });
  const correspondance = () => (auto.current ? null : Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== '')));

  const analyser = async () => {
    if (!texte.trim()) { setRap(null); return; }
    try {
      const r = await appel<Rapport>(methode, { texte, mapping: correspondance(), options: options(), simulation: true });
      setRap(r); setE('');
      if (auto.current) setMapping(r.mapping);
    } catch (x) { setRap(null); setE(msg(x)); }
  };
  useEffect(() => { void analyser(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [texte, mapping, opts]);

  const lireFichier = async (f: File | undefined) => { if (!f) return; auto.current = true; setNom(f.name); setTexte(await f.text()); };
  const importer = async () => {
    setAttente(true);
    try { setFait(await appel<Rapport>(methode, { texte, mapping: correspondance(), options: options() })); onFait(); } catch (x) { setE(msg(x)); }
    setAttente(false);
  };
  const modele = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + MODELE], { type: 'text/csv;charset=utf-8' })); a.download = 'modele-import-articles.csv'; a.click(); };

  if (fait) {
    return (
      <Modal titre={t(articles ? 'imp_titre' : 'imp_titre_tiers')} onClose={onClose}>
        <div className="succes"><strong>{t('imp_termine')}</strong>
          <div>{fait.crees} {t('imp_crees')} · {fait.mis_a_jour} {t('imp_maj')} · {fait.ignores} {t('imp_ignores')}{fait.familles_creees ? ` · ${fait.familles_creees} ${t('imp_familles')}` : ''}</div>
          {fait.erreurs.length > 0 && <div className="erreur">{fait.erreurs.length} {t('imp_erreurs')}</div>}
        </div>
        <div className="pied"><button className="primaire" onClick={onClose}>{t('fermer')}</button></div>
      </Modal>
    );
  }
  return (
    <Modal titre={t(articles ? 'imp_titre' : 'imp_titre_tiers')} onClose={onClose} large>
      <Erreur texte={e} />
      {articles && <CatalogueDemarrage onFait={(n) => { setFait({ colonnes: [], mapping: {}, total: n, crees: n, mis_a_jour: 0, ignores: 0, familles_creees: 0, erreurs: [], exemples: [] }); onFait(); }} />}
      <p className="doux">{t(articles ? 'imp_aide' : 'imp_aide_tiers')}</p>
      <div className="actions-ligne">
        <label className="bouton"><input type="file" accept=".csv,.txt,.tsv" hidden onChange={(ev) => void lireFichier(ev.target.files?.[0])} />{t('imp_fichier')}</label>
        <button onClick={modele}>{t('imp_modele')}</button>
        {nom && <span className="doux">{nom}</span>}
      </div>
      <textarea className="zone-collage" rows={5} dir="ltr" placeholder={t('imp_coller')} value={texte} onChange={(ev) => { auto.current = true; setTexte(ev.target.value); setNom(''); }} />
      {rap && (
        <>
          <h3>{t('imp_correspondance')}</h3>
          <div className="mapping">
            {CHAMPS.map((c) => (
              <label className="champ" key={c}><span>{t(!articles && c === 'code' ? 'imp_c_code_t' : `imp_c_${c}`)}</span>
                <select value={mapping[c] ?? ''} onChange={(ev) => { auto.current = false; setMapping({ ...mapping, [c]: ev.target.value === '' ? '' : Number(ev.target.value) }); }}>
                  <option value="">—</option>
                  {rap.colonnes.map((col, i) => <option key={i} value={i}>{col || `#${i + 1}`}</option>)}
                </select></label>
            ))}
          </div>
          <div className="options-import">
            {articles && <Case label={t('imp_ttc')} valeur={opts.prix_ttc} onChange={(v) => setOpts({ ...opts, prix_ttc: !!v })} />}
            <Case label={t('imp_maj_exist')} valeur={opts.maj} onChange={(v) => setOpts({ ...opts, maj: !!v })} />
          </div>
          <div className="succes" style={{ textAlign: 'start' }}>
            <strong>{t('imp_apercu')}</strong> : {rap.total} {t('imp_lignes')} → {rap.crees} {t('imp_crees')} · {rap.mis_a_jour} {t('imp_maj')} · {rap.ignores} {t('imp_ignores')}{rap.familles_creees ? ` · ${rap.familles_creees} ${t('imp_familles')}` : ''}
          </div>
          {rap.erreurs.length > 0 && <div className="erreur">{rap.erreurs.slice(0, 6).map((x) => <div key={x.ligne}>{t('imp_ligne')} {x.ligne} : {x.message}</div>)}{rap.erreurs.length > 6 && <div>… +{rap.erreurs.length - 6}</div>}</div>}
        </>
      )}
      <div className="pied"><button onClick={onClose}>{t('annuler')}</button><button className="primaire" disabled={!rap || attente || (rap.crees + rap.mis_a_jour === 0)} onClick={importer}>{t('imp_importer')}</button></div>
    </Modal>
  );
}
