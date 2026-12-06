// Small number and date helpers shared by the web app and the server.

export function round2(n) {
  const x = Number(n) || 0;
  return Math.round((x + Math.sign(x) * Number.EPSILON) * 100) / 100;
}

/** a number from a form field or the database; anything else is 0 */
export function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** quantities: up to 3 decimals, no float noise (0.1 + 0.2 = 0.3) */
export const roundQty = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// Indian financial year label for a YYYY-MM-DD date, e.g. 2025-09-09 -> "25-26"
export function fyOf(dateStr) {
  const d = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1; // April = month 3
  const two = (n) => String(n % 100).padStart(2, '0');
  return `${two(start)}-${two(start + 1)}`;
}

/** YYYY-MM-DD plus n days */
export function addDays(iso, n) {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const t = new Date(Date.UTC(y, m - 1, d + Number(n || 0)));
  return t.toISOString().slice(0, 10);
}

/** whole days from a to b (b - a), both YYYY-MM-DD */
export function daysBetween(a, b) {
  const p = (s) => {
    const [y, m, d] = String(s || '').slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const v = Math.round((p(b) - p(a)) / 864e5);
  return Number.isFinite(v) ? v : 0;
}
