// Text formatting: money, dates, amount in words (Indian numbering), file names.
import { plainText } from './rich.js';
const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (n) => inr.format(Number(n) || 0);
export const rupee = (n) => '₹ ' + money(n);
/** ₹ 10,000 for whole rupees, ₹ 10,000.50 otherwise */
export const rupeeShort = (n) => {
  const v = Number(n) || 0;
  return '₹ ' + (Number.isInteger(v) ? v.toLocaleString('en-IN') : money(v));
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2025-09-09" -> "9-Sep-2025" (same style as the quotations)
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  return `${d}-${MONTHS[m - 1]}-${y}`;
}

// "2025-09-09" -> "09.09.2025" (for printed references)
export function dotDate(iso) {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}.${m}.${y}` : '';
}

/** "2026-11-11 09:05:00" (UTC from the database) -> "11-Nov-2026, 2:35 pm" in India time */
export function fmtDateTime(sqlUtc) {
  if (!sqlUtc) return '';
  const s = String(sqlUtc);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return s;
  const p = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d);
  const v = (t) => p.find((x) => x.type === t)?.value || '';
  return `${v('day')}-${v('month')}-${v('year')}, ${v('hour')}:${v('minute')} ${v('dayPeriod').toLowerCase()}`;
}

/** Today in India as YYYY-MM-DD (the phone may be set to another time zone) */
export function todayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

// ---- Amount in words, Indian numbering (Lakh / Crore)
const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function two(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}
function three(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? ONES[h] + ' Hundred' : '', r ? two(r) : ''].filter(Boolean).join(' ');
}
function intWords(n) {
  if (!(n > 0) || !Number.isFinite(n)) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 1e7);
  const lakh = Math.floor(n / 1e5) % 100;
  const thousand = Math.floor(n / 1000) % 100;
  const rest = n % 1000;
  if (crore) parts.push(intWords(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (rest) parts.push(three(rest));
  return parts.join(' ');
}

export function amountInWords(amount) {
  let a = Number(amount);
  if (!Number.isFinite(a) || a < 0) a = 0;
  const total = Math.round(a * 100);
  const rupees = Math.floor(total / 100);
  const paise = total % 100;
  return `Rupees ${intWords(rupees)}${paise ? ' and ' + two(paise) + ' Paise' : ''} Only`;
}

// Phone number for WhatsApp: digits only with country code (defaults to India).
export function waNumber(phone) {
  let d = String(phone || '').split(/[,;/]/)[0].replace(/\D/g, '');
  if (!d) return '';
  d = d.replace(/^0+/, '');
  if (d.length === 10) d = '91' + d;
  return d;
}

export function fileNameFor(dc, suffix = '') {
  const base = `DC ${dc.dc_no || 'draft'} ${dc.customer_name || ''}${suffix ? ' ' + suffix : ''}`
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return base.slice(0, 120) + '.pdf';
}

export function firstLine(text, max = 70) {
  const l = plainText(text).split('\n')[0].trim(); // without formatting marks such as [b]…[/b]
  return l.length > max ? l.slice(0, max - 1) + '…' : l;
}

/** "02 Nos" (padded) or "2 Nos" */
export function qtyText(qty, unit, pad = false) {
  const n = Number.isFinite(parseFloat(qty)) ? parseFloat(qty) : 0;
  const q = Number.isInteger(n) ? (pad && n < 10 && n >= 0 ? '0' + n : String(n)) : String(+n.toFixed(3));
  return `${q} ${unit || ''}`.trim();
}
