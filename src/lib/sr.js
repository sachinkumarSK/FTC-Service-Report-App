// Service reports: numbers, names and lists shared by the app, the server and the Excel import.
import { fyOf } from './calc.js';

export { fyOf };

/** "FTC/SR/" + 7 + "26-27" -> "FTC/SR/007/26-27" (same style as the DC numbers) */
export function formatSrNo(prefix, seq, fy, pad = 3) {
  const p = Math.min(Math.max(Math.floor(Number(pad)) || 0, 1), 6);
  return `${prefix || ''}${String(Math.max(1, Math.floor(Number(seq)) || 1)).padStart(p, '0')}/${fy}`;
}

const DAYS = ['SUN', 'MON', 'TUES', 'WED', 'THURS', 'FRI', 'SAT']; // as written in the Excel sheet
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const parts = (iso) => String(iso || '').slice(0, 10).split('-').map(Number);
export function dayName(iso) {
  const [y, m, d] = parts(iso);
  return y && m && d ? DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : '';
}
export const monthName = (iso) => MONTHS[parts(iso)[1] - 1] || '';

/** Names in the dropdown lists: one space between words, capitals, no "Mr." in front of our own staff. */
export const cleanText = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
export const staffName = (v) =>
  cleanText(v)
    .replace(/^(mr|mrs|ms|dr)\.?\s+/i, '')
    .toUpperCase();
/** for comparing names: "Mr. Baskar" = "MR BASKAR" = "baskar" */
export const nameKey = (v) =>
  cleanText(v)
    .toLowerCase()
    .replace(/^(m\/s|mr|mrs|ms|dr)\.?\s+/, '')
    .replace(/[^a-z0-9]+/g, '');

/** Kinds of work, offered first in the "Type of work" list (more are learned as they are typed). */
export const WORK_TYPES = [
  'Breakdown',
  'Oil leak arresting',
  'Installation',
  'Commissioning',
  'Preventive maintenance',
  'Inspection / assessment',
  'Dismantling',
  'Fitment / refitting',
  'Pressure setting',
  'Electrical / PLC work',
  'Project work',
];

export const STATUSES = [
  { id: 'done', label: 'Completed', tone: 'ok' },
  { id: 'pending', label: 'Work pending', tone: 'warn' },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];

/** Assistants as a clean list: names tidied, empty and repeated ones (or the service person) dropped. */
export function cleanAssistants(list, lead = '') {
  const seen = new Set([nameKey(lead)]);
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const n = staffName(raw);
    const k = nameKey(n);
    if (!k || k === 'nil' || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  return out;
}

export function parseJsonList(text) {
  try {
    const v = JSON.parse(text || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Material lines: description required; quantity a positive number. */
export function cleanMaterials(list) {
  return (Array.isArray(list) ? list : [])
    .map((m) => ({
      product_id: Number.isInteger(Number(m?.product_id)) && Number(m.product_id) > 0 ? Number(m.product_id) : null,
      description: String(m?.description ?? '').replace(/\r\n?/g, '\n').trim(),
      code_type: m?.code_type === 'SAC' ? 'SAC' : 'HSN',
      code: cleanText(m?.code),
      qty: Number(m?.qty) > 0 ? Math.round(Number(m.qty) * 1000) / 1000 : 1,
      unit: cleanText(m?.unit) || 'No',
      kind: MATERIAL_KINDS.some((k) => k.id === m?.kind) ? m.kind : 'spare',
    }))
    .filter((m) => m.description);
}

/** What a material is: a spare to supply (quotation / billed DC), our tool (comes back), or sizes taken for a trial. */
export const MATERIAL_KINDS = [
  { id: 'spare', label: 'Spare / material', short: 'Spare' },
  { id: 'tool', label: 'Our tool (comes back)', short: 'Tool' },
  { id: 'trial', label: 'Trial (keep what fits)', short: 'Trial' },
];
export const materialKind = (id) => MATERIAL_KINDS.find((k) => k.id === id) || MATERIAL_KINDS[0];

export const validTime = (v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v));

/** The later days of a job, tidied (sorted by date). */
export function cleanDays(list) {
  return (Array.isArray(list) ? list : [])
    .map((d) => ({
      date: String(d?.date || '').slice(0, 10),
      service_person: staffName(d?.service_person),
      assistants: cleanAssistants(d?.assistants, d?.service_person),
      time_in: validTime(d?.time_in) ? String(d?.time_in || '') : '',
      time_out: validTime(d?.time_out) ? String(d?.time_out || '') : '',
      work_done: String(d?.work_done ?? '').trim(),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Every day of a report as { day, date, service_person, assistants, time_in, time_out, work_done } (day 1 first). */
export function allDays(r) {
  return [
    { date: r.service_date, service_person: r.service_person, assistants: r.assistants || [], time_in: r.time_in || '', time_out: r.time_out || '', work_done: r.work_done || '' },
    ...(Array.isArray(r.days) ? r.days : []),
  ].map((d, i) => ({ ...d, day: i + 1 }));
}
