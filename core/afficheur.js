// Afficheur client (2 lignes de 20 caractères) : mise en forme et commandes selon le protocole.
const ESC = 0x1b;

/** Texte sans accents ni caractères hors ASCII (les afficheurs à tubes ne connaissent pas l'arabe). */
export const asciiSimple = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?');

/** Une ligne de `largeur` caractères : texte à gauche, valeur à droite (ex. « TOTAL        1 250,00 »). */
export function ligneAfficheur(gauche, droite = '', largeur = 20) {
  const g = asciiSimple(gauche); const d = asciiSimple(droite);
  if (!d) return g.slice(0, largeur).padEnd(largeur);
  return `${g.slice(0, Math.max(0, largeur - d.length - 1)).padEnd(largeur - d.length)}${d}`.slice(0, largeur);
}

/** Octets à envoyer : protocole « cd5220 » (le plus répandu) ou « simple » (texte brut, 2 lignes). */
export function commandeAfficheur({ ligne1 = '', ligne2 = '' }, protocole = 'cd5220', largeur = 20) {
  const a = Buffer.from(ligneAfficheur(ligne1, '', largeur), 'latin1'); const b = Buffer.from(ligneAfficheur(ligne2, '', largeur), 'latin1');
  if (protocole === 'simple') return Buffer.concat([Buffer.from([0x0c]), a, Buffer.from('\r\n'), b]);
  return Buffer.concat([
    Buffer.from([ESC, 0x40]),                                   // initialisation
    Buffer.from([ESC, 0x51, 0x41]), a, Buffer.from([0x0d]),      // ligne du haut
    Buffer.from([ESC, 0x51, 0x42]), b, Buffer.from([0x0d]),      // ligne du bas
  ]);
}
