// Staff service report: what one person did in a period, worked out from the service reports.
// Used by the Staff report screen, its PDF and the tests, so the numbers are always the same.
import { addDays } from './calc.js';
import { dayName, nameKey, allDays } from './sr.js';

/** every date from `from` to `to` (YYYY-MM-DD), at most 400 */
export function datesBetween(from, to) {
  const out = [];
  for (let d = from; d && d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export const isSunday = (iso) => dayName(iso) === 'SUN';

/** The periods offered as one tap. Each: { id, label, from, to }. */
export function periods(today) {
  const [y, m] = today.split('-').map(Number);
  const first = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const lastOfPrev = addDays(first(y, m), -1);
  return [
    { id: '7', label: 'Last 7 days', from: addDays(today, -6), to: today },
    { id: '10', label: 'Last 10 days', from: addDays(today, -9), to: today },
    { id: '15', label: 'Last 15 days', from: addDays(today, -14), to: today },
    { id: '30', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { id: 'month', label: 'This month', from: first(y, m), to: today },
    { id: 'lastmonth', label: 'Last month', from: first(prevY, prevM), to: lastOfPrev },
  ];
}

/**
 * A job worked on over several days is one report; for counting days it becomes one entry per day,
 * with that day's date, team and work (complaint, machine, customer stay the report's).
 */
export function expandDays(reports) {
  return reports.flatMap((r) =>
    allDays(r).map((d) => ({
      ...r,
      service_date: d.date,
      day: dayName(d.date),
      service_person: d.service_person,
      assistants: d.assistants || [],
      work_done: d.work_done,
      time_in: d.time_in,
      time_out: d.time_out,
      day_no: d.day,
      day_count: allDays(r).length,
    }))
  );
}

/** role of a person on a report: 'lead' (service person), 'assist' (assistant) or '' */
export function roleOn(r, name) {
  const k = nameKey(name);
  if (nameKey(r.service_person) === k) return 'lead';
  if ((r.assistants || []).some((a) => nameKey(a) === k)) return 'assist';
  return '';
}

const countBy = (list, key) => {
  const m = new Map();
  for (const x of list) {
    const k = key(x);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
};

/**
 * One person in a period.
 * @param reports  all reports of the period (any person)
 * @returns { name, from, to, days: [{ date, day, sunday, visits: [report + role] }], visits, worked, sundaysWorked,
 *            noEntry: [dates without a report, Sundays left out], lead, assist, customers, colleagues, machines, pending }
 */
export function personSummary(reports, name, from, to) {
  const mine = expandDays(reports)
    .map((r) => ({ ...r, role: roleOn(r, name) }))
    .filter((r) => r.role && r.service_date >= from && r.service_date <= to)
    .sort((a, b) => a.service_date.localeCompare(b.service_date) || a.id - b.id || a.day_no - b.day_no);
  const byDate = new Map();
  for (const r of mine) byDate.set(r.service_date, [...(byDate.get(r.service_date) || []), r]);
  const days = datesBetween(from, to).map((date) => ({ date, day: dayName(date), sunday: isSunday(date), visits: byDate.get(date) || [] }));
  const worked = days.filter((d) => d.visits.length);
  const place = (r) => r.customer_name + (r.address_label ? ' - ' + r.address_label : '');
  return {
    name,
    from,
    to,
    days,
    visits: mine,
    totalDays: days.length,
    worked: worked.length,
    sundaysWorked: worked.filter((d) => d.sunday).length,
    sundays: days.filter((d) => d.sunday).length,
    noEntry: days.filter((d) => !d.visits.length && !d.sunday).map((d) => d.date),
    lead: mine.filter((r) => r.role === 'lead').length,
    assist: mine.filter((r) => r.role === 'assist').length,
    customers: countBy(mine, place),
    colleagues: countBy(
      mine.flatMap((r) => [r.service_person, ...(r.assistants || [])].filter((p) => nameKey(p) !== nameKey(name))),
      (p) => p
    ),
    machines: countBy(mine, (r) => r.machine),
    pending: new Set(mine.filter((r) => r.status === 'pending').map((r) => r.id)).size,
  };
}

/** Everyone who worked in the period: { name, worked, visits, lead, assist, sundaysWorked }, most days first. */
export function staffSummary(reports, from, to) {
  const names = new Map();
  for (const r of expandDays(reports)) for (const p of [r.service_person, ...(r.assistants || [])]) if (p && !names.has(nameKey(p))) names.set(nameKey(p), p);
  return [...names.values()]
    .map((n) => {
      const s = personSummary(reports, n, from, to);
      return { name: n, worked: s.worked, visits: s.visits.length, lead: s.lead, assist: s.assist, sundaysWorked: s.sundaysWorked, noEntry: s.noEntry.length };
    })
    .filter((x) => x.visits)
    .sort((a, b) => b.worked - a.worked || b.visits - a.visits || a.name.localeCompare(b.name));
}
