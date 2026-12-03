// Page Achats : les documents d'achat (demandes, commandes, réceptions, factures, avoirs) et l'écran « À commander ».
import { useCallback, useEffect, useState } from 'react';
import { appel } from '../api';
import { useT } from '../i18n';
import { Onglets } from '../ui';
import ACommander from './ACommander';
import Documents from './Documents';

export default function Achats({ commande, onCommandeOuverte, ongletDepart, onOngletDepart }: { commande: number | null; onCommandeOuverte: () => void; ongletDepart?: 'documents' | 'acommander' | null; onOngletDepart?: () => void }) {
  const t = useT();
  const [onglet, setOnglet] = useState<'documents' | 'acommander'>(ongletDepart ?? 'documents');
  const [typeDepart, setTypeDepart] = useState<string | null>(null);
  const [nb, setNb] = useState(0);
  const compter = useCallback(() => { appel<{ resume: { a_commander: number; sans_fournisseur: number } }>('reappro_instance').then((r) => setNb(r.resume.a_commander + r.resume.sans_fournisseur)).catch(() => undefined); }, []);
  useEffect(compter, [compter, onglet]);
  useEffect(() => { if (ongletDepart) { setOnglet(ongletDepart); onOngletDepart?.(); } }, [ongletDepart]); // eslint-disable-line react-hooks/exhaustive-deps
  // une commande lancée depuis un fournisseur s'ouvre toujours sur l'onglet des documents
  useEffect(() => { if (commande) setOnglet('documents'); }, [commande]);
  return (
    <>
      <Onglets liste={[{ cle: 'documents', titre: t('ac_onglet_docs') }, { cle: 'acommander', titre: `${t('ac_onglet_commander')}${nb ? ` (${nb})` : ''}` }]} actif={onglet} onChange={(c) => setOnglet(c as 'documents' | 'acommander')} />
      {onglet === 'documents' && <Documents domaine="A" commande={commande} onCommandeOuverte={onCommandeOuverte} onACommander={() => setOnglet('acommander')} typeDemarrage={typeDepart} onTypeDemarrage={() => setTypeDepart(null)} />}
      {onglet === 'acommander' && <ACommander onChange={compter} onOuvrirCommandes={() => { setTypeDepart('CA'); setOnglet('documents'); }} />}
    </>
  );
}
