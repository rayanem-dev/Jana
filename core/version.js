// Comparaison de versions « majeure.mineure.correctif ».
const morceaux = (v) => String(v ?? '').replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
export function comparer(a, b) {
  const x = morceaux(a); const y = morceaux(b);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
export const plusRecente = (candidate, actuelle) => comparer(candidate, actuelle) > 0;
