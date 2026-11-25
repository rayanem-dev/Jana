// Commandes ESC/POS pour imprimante ticket thermique (Xprinter, Epson TM-T20…).
// Le ticket est imprimé en image (trame bitmap) : français, arabe et logo s'impriment à l'identique de l'écran.

const ESC = 0x1b; const GS = 0x1d;

/** Convertit une image BGRA (octets Electron `toBitmap`) en points noirs/blancs, 1 bit par point, ligne par ligne. */
export function trameDepuisBGRA(largeur, hauteur, bgra, seuil = 160) {
  const oct = Math.ceil(largeur / 8);
  const bits = Buffer.alloc(oct * hauteur);
  for (let y = 0; y < hauteur; y++) {
    for (let x = 0; x < largeur; x++) {
      const i = (y * largeur + x) * 4;
      const a = bgra[i + 3] / 255;
      // gris pondéré, composé sur fond blanc
      const g = (0.114 * bgra[i] + 0.587 * bgra[i + 1] + 0.299 * bgra[i + 2]) * a + 255 * (1 - a);
      if (g < seuil) bits[y * oct + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { largeur, hauteur, oct, bits };
}

/** GS v 0 : impression d'une trame, par bandes (les petites imprimantes ont un tampon limité). */
export function commandeTrame({ hauteur, oct, bits }, bande = 128) {
  const parts = [];
  for (let y = 0; y < hauteur; y += bande) {
    const h = Math.min(bande, hauteur - y);
    parts.push(Buffer.from([GS, 0x76, 0x30, 0, oct & 255, oct >> 8, h & 255, h >> 8]), bits.subarray(y * oct, (y + h) * oct));
  }
  return Buffer.concat(parts);
}

/** Impulsion d'ouverture du tiroir-caisse (relié à l'imprimante), broche 2 par défaut. */
export const impulsionTiroir = (broche = 0) => Buffer.from([ESC, 0x70, broche ? 1 : 0, 50, 250]);

/** Ticket complet : initialisation, trame, avance du papier, coupe, tiroir. */
export function ticketEscpos({ trame, coupe = true, tiroir = false, avance = 4 }) {
  return Buffer.concat([
    Buffer.from([ESC, 0x40]),
    trame ? commandeTrame(trame) : Buffer.alloc(0),
    Buffer.from([ESC, 0x64, avance]),
    coupe ? Buffer.from([GS, 0x56, 66, 3]) : Buffer.alloc(0),
    tiroir ? impulsionTiroir() : Buffer.alloc(0),
  ]);
}
