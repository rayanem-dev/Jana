// Appel de l'API : par IPC dans l'application de bureau (window.gc), par HTTP sinon (navigateur / version en ligne).
export type Reseau = { actif: boolean; port: number; urls: string[]; erreur?: string };

export type Serveur = { nom: string; version: string; url: string };
export type Demarrage = { role: 'principal' | 'poste' | null; serveur: string; ordinateur: string };

export type Poste = { id: string; login: string; nom?: string; role: string; poste: string; ip: string; debut: string; derniere: string; moi: boolean };

declare global {
  interface Window {
    gc?: {
      appel: (m: string, a?: unknown) => Promise<{ ok?: any; erreur?: string }>;
      sauvegarder: () => Promise<{ ok?: boolean; fichier?: string; erreur?: string }>;
      imprimer: () => Promise<boolean>;
      pdf: (nom: string) => Promise<{ ok?: boolean; fichier?: string }>;
      demarrage: () => Promise<Demarrage>;
      configurer: (o: { role: 'principal' | 'poste'; serveur?: string; partage?: boolean }) => Promise<{ ok?: boolean; erreur?: string }>;
      changerServeur: () => Promise<{ ok?: boolean; erreur?: string }>;
      chercherServeurs: () => Promise<Serveur[]>;
      testerServeur: (url: string) => Promise<{ ok?: { nom: string; version: string }; erreur?: string }>;
      reseau: { etat: () => Promise<Reseau>; postes: () => Promise<Poste[]>; demarrer: (port?: number) => Promise<Reseau>; arreter: () => Promise<Reseau> };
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
