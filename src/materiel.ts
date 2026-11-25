// Aides d'impression et de matériel côté interface (application de bureau uniquement ; sans effet dans un navigateur).
import { type Materiel } from './api';

/** Règles CSS utiles à un ticket rendu hors écran (les règles « @media print » sont aplaties). */
export function cssImpression(): string {
  let css = '';
  for (const feuille of Array.from(document.styleSheets)) {
    try {
      for (const r of Array.from(feuille.cssRules)) {
        if (r instanceof CSSMediaRule) { if (r.media.mediaText.includes('print')) css += `${Array.from(r.cssRules).map((x) => x.cssText).join('\n')}\n`; } else css += `${r.cssText}\n`;
      }
    } catch { /* feuille inaccessible */ }
  }
  return css;
}

/** Imprime un ticket directement sur l'imprimante thermique réglée. Faux si aucune n'est réglée (repli : impression système). */
export async function imprimerTicket(el: Element | null, tiroir = false): Promise<boolean> {
  if (!window.gc || !el) return false;
  const filigrane = document.body.dataset.essai ? '<div style="text-align:center;font-weight:800;letter-spacing:.3em;border:2px solid #000;margin:4px">ESSAI</div>' : '';
  const r = await window.gc.materiel.ticket({ html: filigrane + el.outerHTML, css: cssImpression(), tiroir });
  if (r.erreur) throw new Error(r.erreur);
  return r.ok === true;
}

export const imprimerPage = async (type: 'a4' | 'etiquettes' | 'ticket' = 'a4') => { if (window.gc) await window.gc.imprimer(type); else window.print(); };
export const lireMateriel = (): Promise<Materiel | null> => (window.gc ? window.gc.materiel.lire().catch(() => null) : Promise.resolve(null));
export const afficher = (g1: string, d1 = '', g2 = '', d2 = '') => { void window.gc?.materiel.afficheur({ g1, d1, g2, d2 }).catch(() => undefined); };
export const ouvrirTiroir = () => { void window.gc?.materiel.tiroir().catch(() => undefined); };
