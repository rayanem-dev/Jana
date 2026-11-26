// Lecteur de code-barres (clavier virtuel) : tolère les réglages qui faussent les chiffres.
// Cas traités : clavier Windows AZERTY avec lecteur réglé QWERTY (les chiffres arrivent en « &é"'(-è_çà »),
// clavier arabe actif (chiffres arabes-indiens), terminaison par Tab au lieu d'Entrée.
const AZERTY: Record<string, string> = { '&': '1', 'é': '2', '"': '3', "'": '4', '(': '5', '-': '6', 'è': '7', '_': '8', 'ç': '9', 'à': '0' };

export function normaliserCode(brut: string): string {
  let s = (brut ?? '').trim()
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
  const sym = [...s].filter((c) => c in AZERTY).length;
  if (s.length >= 6 && sym >= s.length / 2 && /^[0-9&é"'(\-è_çà]+$/.test(s)) s = s.replace(/[&é"'(\-è_çà]/g, (c) => AZERTY[c]);
  return s;
}

/** Vrai si la touche pressée doit être reprise par le champ de lecture (caractère imprimable, hors raccourci). */
export const toucheImprimable = (e: KeyboardEvent) => e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
