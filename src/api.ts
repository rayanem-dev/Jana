// Appel de l'API : par IPC dans l'application de bureau (window.gc), par HTTP sinon (navigateur / version en ligne).
declare global {
  interface Window {
    gc?: {
      appel: (m: string, a?: unknown) => Promise<{ ok?: any; erreur?: string }>;
      sauvegarder: () => Promise<{ ok?: boolean; fichier?: string; erreur?: string }>;
      imprimer: () => Promise<boolean>;
      pdf: (nom: string) => Promise<{ ok?: boolean; fichier?: string }>;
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
