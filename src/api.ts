// Appel de l'API : par IPC dans l'application de bureau (window.gc), par HTTP sinon (navigateur / version en ligne).
export type Reseau = { actif: boolean; port: number; urls: string[]; empreinte?: string; erreur?: string };

export type Serveur = { nom: string; version: string; url: string; empreinte: string };
export type EtatServeur = { joignable: boolean; nom?: string; versionServeur?: string; versionLocale: string; versionDifferente?: boolean; installateur?: { version: string } | null; erreur?: string };
export type Demarrage = { role: 'principal' | 'poste' | null; serveur: string; ordinateur: string; version: string; etat: EtatServeur | null };

export type Sauv = { fichier: string; date: string; taille: number; modifie: string };
export type ResSauv = { ok: boolean; quand: string; erreur?: string } | null;
export type EtatSauv = {
  dossier: string; extra: string; liste: Sauv[]; listeExtra: Sauv[]; erreur: string; enCours?: boolean;
  plan: { heure: string; garder: number; prochaine: string | null; derniere: string | null };
  ftp: { actif: boolean; protocole: 'ftp' | 'ftps'; hote: string; port: string | number; utilisateur: string; dossier: string; certificat_auto_signe: boolean; a_mdp: boolean };
  internet: { actif: boolean; licence: boolean }; phrase_definie: boolean; secrets_proteges: boolean;
  resultats: { local: ResSauv; dossier: ResSauv; ftp: ResSauv; internet: ResSauv };
};
export type ConfigSauv = { heure?: string; garder?: number; phrase?: string; ftp?: Partial<EtatSauv['ftp']> & { mdp?: string }; internet?: { actif: boolean } };

export type Materiel = {
  imprimante_ticket: string; imprimante_a4: string; imprimante_etiquettes: string; largeur_ticket: number; tiroir_auto: boolean; ticket_auto: boolean;
  afficheur: { actif: boolean; port: string; baud: number; protocole: 'cd5220' | 'simple'; largeur: number };
  balance: { actif: boolean; port: string; baud: number; requete: string };
};
export type Retour = { ok?: boolean | { poids_kg: number; stable: boolean }; raison?: string; erreur?: string };

export type Licence = { etat: string; places: number; bloquee: boolean; message: string; jours_restants?: number; expire?: string | null; client?: string; essai: boolean };

export type Conflit = { uid: string; ref_locale?: string; erreur?: string; net_a_payer?: number; quand: string };
export type EtatHorsLigne = { hors: boolean; retour: boolean; en_attente: number; conflits: Conflit[] };

export type EtatMaj = {
  version_actuelle: string; version: string | null; notes: string; disponible: boolean; prete: boolean; planifiee: string | null; verifie_le: string | null; erreur: string; taille: number;
  config: { auto_verif: boolean; auto_telecharger: boolean; heure: string; canal: 'stable' | 'pilote' }; role?: string; simule?: boolean;
  postes: { nom: string; version: string | null; statut: string; principal: number }[];
};

export type Poste = { id: string; login: string; nom?: string; role: string; poste: string; ip: string; debut: string; derniere: string; moi: boolean };

declare global {
  interface Window {
    gc?: {
      appel: (m: string, a?: unknown) => Promise<{ ok?: any; erreur?: string }>;
      sauvegarder: () => Promise<{ ok?: boolean; fichier?: string; erreur?: string }>;
      imprimer: (type?: 'a4' | 'etiquettes' | 'ticket') => Promise<boolean>;
      pdf: (nom: string) => Promise<{ ok?: boolean; fichier?: string }>;
      demarrage: () => Promise<Demarrage>;
      configurer: (o: { role: 'principal' | 'poste'; serveur?: string; partage?: boolean; empreinte?: string }) => Promise<{ ok?: boolean; erreur?: string }>;
      changerServeur: () => Promise<{ ok?: boolean; erreur?: string }>;
      chercherServeurs: () => Promise<Serveur[]>;
      testerServeur: (url: string) => Promise<{ ok?: { nom: string; version: string; empreinte: string }; erreur?: string }>;
      installerMiseAJour: () => Promise<{ ok?: boolean; erreur?: string }>;
      publierInstallateur: () => Promise<{ ok?: boolean | { version: string }; erreur?: string }>;
      etatInstallateur: () => Promise<{ version: string; taille: number } | null>;
      horsLigne: { etat: () => Promise<EtatHorsLigne>; acquitter: () => Promise<boolean> };
      maj: {
        etat: () => Promise<EtatMaj>; verifier: () => Promise<EtatMaj & { erreur?: string }>; telecharger: () => Promise<EtatMaj & { erreur?: string }>;
        planifier: (o: { heure?: string; annuler?: boolean }) => Promise<EtatMaj & { erreur?: string }>; appliquer: () => Promise<EtatMaj & { erreur?: string }>;
        config: (c: Partial<EtatMaj['config']>) => Promise<EtatMaj & { erreur?: string }>;
      };
      essai: () => Promise<{ essai: boolean; fin: number; duree: number; licence_demo?: boolean }>;
      licence: { etat: () => Promise<{ etat: string; protegee: boolean }>; compte: (o: { identifiant: string; mdp: string }) => Promise<{ ok?: boolean; demo?: boolean; test?: boolean; erreur?: string; etat?: string; places?: number; expire?: string; client?: string }>; quitterDemo: () => Promise<{ ok?: boolean; erreur?: string }>; activer: (code: string) => Promise<{ ok?: Licence; erreur?: string }>; verifier: () => Promise<{ ok?: Licence; erreur?: string }>; machine: () => Promise<{ machine: string; protegee: boolean }> };
      materiel: {
        lire: () => Promise<Materiel>; ecrire: (m: Partial<Materiel>) => Promise<Materiel & { erreur?: string }>;
        imprimantes: () => Promise<{ nom: string; affiche: string; defaut: boolean }[]>;
        tester: (type: 'ticket' | 'a4' | 'etiquettes' | 'tiroir' | 'afficheur') => Promise<Retour>;
        ticket: (o: { html: string; css: string; tiroir?: boolean }) => Promise<Retour>; tiroir: () => Promise<Retour>;
        afficheur: (o: { g1?: string; d1?: string; g2?: string; d2?: string }) => Promise<Retour>; peser: () => Promise<Retour>;
      };
      sauvegarde: {
        etat: () => Promise<EtatSauv>; maintenant: () => Promise<EtatSauv>; dossier: (effacer?: boolean) => Promise<EtatSauv>; restaurer: (f: string, extra?: boolean) => Promise<{ ok?: boolean; erreur?: string }>;
        config: (c: ConfigSauv) => Promise<EtatSauv & { erreur?: string }>; testerFtp: (c?: Partial<EtatSauv['ftp']> & { mdp?: string }) => Promise<{ ok?: boolean; erreur?: string }>;
        etatInternet: () => Promise<{ ok?: { quota_mo: number; utilise_mo: number; copies_max: number; taille_max_mo: number }; erreur?: string }>;
        listeDistante: (source: 'ftp' | 'internet') => Promise<{ ok?: { nom: string; taille: number; date: string | null }[]; erreur?: string }>;
        restaurerDistante: (o: { source: 'ftp' | 'internet'; nom: string; phrase?: string }) => Promise<{ ok?: boolean; erreur?: string }>;
        supprimer: (f: string, extra?: boolean) => Promise<EtatSauv & { erreur?: string }>; internetTelecharger: () => Promise<{ ok?: boolean; fichier?: string; erreur?: string }>;
        internetDepart: () => Promise<{ ok: { quand: string; taille: number } | null }>; restaurerDepart: () => Promise<{ ok?: boolean; erreur?: string }>;
      };
      reseau: { etat: () => Promise<Reseau>; postes: () => Promise<Poste[]>; demarrer: (port?: number) => Promise<Reseau>; arreter: () => Promise<Reseau> };
      prixPleinEcran: () => Promise<{ ok?: boolean; erreur?: string }>;
    };
  }
}

let token = '';
try { token = sessionStorage.getItem('gc_token') || ''; } catch { /* stockage indisponible */ }

export async function appel<T = any>(methode: string, args: unknown = {}): Promise<T> {
  let r: { ok?: any; erreur?: string; token?: string };
  if (window.gc) {
    r = await window.gc.appel(methode, args);
  } else {
    const rep = await fetch(`/api/${methode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(args),
    });
    r = await rep.json();
    if (r.token) { token = r.token; try { sessionStorage.setItem('gc_token', token); } catch { /* ignoré */ } }
    if (methode === 'logout') { token = ''; try { sessionStorage.removeItem('gc_token'); } catch { /* ignoré */ } }
  }
  if (r.erreur) throw new Error(r.erreur);
  return r.ok as T;
}

export const estBureau = () => !!window.gc;
