import { useEffect, useState } from 'react';
import { appel } from './api';
import { useT } from './i18n';
import { Case, Erreur, msg } from './ui';

type Info = { disponible: boolean; produits: number; deja?: number };

/** Catalogue de démarrage : produits courants avec codes-barres, prix de vente indicatifs (TTC) facultatifs. */
export default function CatalogueDemarrage({ onFait, sous }: { onFait: (crees: number) => void; sous?: React.ReactNode }) {
  const t = useT();
  const [info, setInfo] = useState<Info | null>(null);
  const [prix, setPrix] = useState(true);
  const [e, setE] = useState('');
  const [attente, setAttente] = useState(false);
  useEffect(() => { appel<Info>('catalogue_demarrage_info').then(setInfo).catch((x) => setE(msg(x))); }, []);
  const importer = async () => {
    setAttente(true); setE('');
    try { const r = await appel<{ crees: number }>('catalogue_demarrage_importer', { appliquer_prix: prix }); onFait(r.crees); } catch (x) { setE(msg(x)); }
    setAttente(false);
  };
  if (!info?.disponible) return <Erreur texte={e} />;
  return (
    <div className="carte catalogue">
      <strong>{t('cat_titre').replace('{n}', String(info.produits))}</strong>
      <p className="doux">{t('cat_aide')}</p>
      <Case label={t('cat_prix_ind')} valeur={prix} onChange={(v) => setPrix(!!v)} />
      <Erreur texte={e} />
      <div className="actions">
        {sous}
        <button className="primaire" type="button" disabled={attente} onClick={importer}>{attente ? t('cat_encours') : t('cat_importer')}</button>
      </div>
    </div>
  );
}
