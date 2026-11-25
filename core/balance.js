// Balance reliée au PC : lecture du poids envoyé sur le port série (formats courants).

/**
 * Analyse une trame de balance : « ST,GS,   1.250 kg », « wn00.250kg », « 0.500 kg », « 1250 g »…
 * Retourne { poids_kg, stable } ou null si aucun poids n'est reconnu.
 */
export function analyserPoids(texte) {
  const lignes = String(texte || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  for (const l of lignes.reverse()) {   // la dernière trame complète est la plus récente
    const m = /(-?\d+(?:[.,]\d+)?)\s*(kg|g)\b/i.exec(l) || /^(?:ST|US|WN|WW)?[,\s]*(?:GS|NT)?[,\s]*(-?\d+(?:[.,]\d+)?)\s*$/i.exec(l);
    if (!m) continue;
    let v = Number(m[1].replace(',', '.'));
    if (/^g$/i.test(m[2] || '')) v /= 1000;
    return { poids_kg: Math.round(v * 1000) / 1000, stable: !/^(US|\?)|,\s*US\b|UNSTABLE/i.test(l) };
  }
  return null;
}
