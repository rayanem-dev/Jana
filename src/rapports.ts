// Types et export communs à tous les rapports (centre de rapports, Analyses, marges, export comptable...).
// Un rapport est toujours ramené à cette forme simple avant affichage ou export : un tableau de colonnes/lignes,
// avec en plus, selon le rapport, un graphique, une courbe dans le temps et/ou des cartes de synthèse (resume).
// ExcelJS (~1 Mo) est chargé à la demande (import dynamique), pas au démarrage de l'application.

export type Cell = string | number | null | undefined;
/** Format d'affichage d'une colonne : 'n' = nombre entier (ex. quantité sans décimale forcée), 'q' = quantité,
 *  'pct' = pourcentage (valeur numérique déjà en base 100, affichée avec « % », jamais totalisée). */
export type FormatColonne = 'n' | 'q' | 'pct' | undefined;
export type Rapport = {
  titre: string;
  colonnes: string[];
  lignes: Cell[][];
  formats?: FormatColonne[];
  graphe?: { libelle: string; valeur: number }[];
  serie?: { k: string; ca: number }[];
  resume?: [string, string][];
};

/** Export Excel (CSV) : séparateur « ; » et BOM UTF-8 (s'ouvre directement dans Excel, accents et arabe compris). */
export function exporterCsv(nom: string, colonnes: string[], lignes: Cell[][]) {
  const esc = (c: Cell) => { const s = c == null ? '' : String(c); return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const texte = `﻿${[colonnes, ...lignes].map((l) => l.map(esc).join(';')).join('\r\n')}`;
  telecharger(`${nomFichier(nom)}.csv`, new Blob([texte], { type: 'text/csv;charset=utf-8' }));
}

function nomFichier(nom: string) {
  return nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w؀-ۿ-]+/g, '_');
}

function telecharger(nom: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Export Excel natif (.xlsx) : en-tête en gras, colonnes dimensionnées, ligne de totaux pour les colonnes numériques
 *  (quantités et montants, jamais les pourcentages), feuille nommée d'après le titre du rapport. */
export async function exporterXlsx(rap: Rapport) {
  const { default: ExcelJS } = await import('exceljs');
  const classeur = new ExcelJS.Workbook();
  classeur.creator = 'Jana';
  const feuille = classeur.addWorksheet((rap.titre || 'Rapport').slice(0, 31).replace(/[*?:/\\[\]]/g, ' '));
  feuille.addRow(rap.colonnes);
  feuille.getRow(1).font = { bold: true };
  const totaux: (number | string)[] = rap.colonnes.map(() => '');
  let aUnTotal = false;
  rap.lignes.forEach((ligne) => {
    feuille.addRow(ligne.map((v) => v ?? ''));
    ligne.forEach((v, j) => {
      const f = rap.formats?.[j];
      if (typeof v === 'number' && f !== 'pct') { totaux[j] = (typeof totaux[j] === 'number' ? (totaux[j] as number) : 0) + v; aUnTotal = true; }
    });
  });
  if (aUnTotal) {
    const ligneTot = feuille.addRow(totaux);
    ligneTot.font = { bold: true };
  }
  feuille.columns.forEach((col) => {
    let max = 10;
    col.eachCell?.({ includeEmpty: true }, (cell) => { max = Math.max(max, String(cell.value ?? '').length + 2); });
    col.width = Math.min(max, 40);
  });
  const buffer = await classeur.xlsx.writeBuffer();
  telecharger(`${nomFichier(rap.titre)}.xlsx`, new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
