// Lecture de fichiers CSV / TSV (séparateur détecté : « ; » « , » tabulation « | »), guillemets et BOM gérés.
// Un tableau copié depuis Excel (tabulations) se lit comme un CSV.
export function lireCsv(texte) {
  let t = String(texte ?? '').replace(/^﻿/, '');
  if (!t.trim()) return { separateur: ';', colonnes: [], lignes: [] };
  // séparateur : le plus fréquent dans la première ligne hors guillemets
  const premiere = (() => { let q = false; let s = ''; for (const c of t) { if (c === '"') q = !q; if (!q && (c === '\n' || c === '\r')) break; s += c; } return s; })();
  const sep = [';', '\t', ',', '|'].map((c) => [c, premiere.split(c).length - 1]).sort((a, b) => b[1] - a[1])[0];
  const separateur = sep[1] > 0 ? sep[0] : ';';
  const rows = []; let champ = ''; let row = []; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { champ += '"'; i++; } else q = false; } else champ += c;
    } else if (c === '"' && champ === '') q = true;
    else if (c === separateur) { row.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(champ); champ = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
    else champ += c;
  }
  row.push(champ); if (row.some((x) => x.trim() !== '')) rows.push(row);
  const colonnes = (rows.shift() || []).map((x) => x.trim());
  return { separateur, colonnes, lignes: rows };
}
