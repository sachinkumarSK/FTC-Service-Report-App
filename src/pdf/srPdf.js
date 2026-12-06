// Staff documents of the service report app (jsPDF, A4 landscape): same letterhead and footer as the service
// report (servicePdf.js, whose page frame they use).
//   buildStaffPdf     staff service report: one person's work in a period: day register, every visit, summary
//   buildTeamPdf      everyone in a period: days worked per person and a date-by-date register
import { newDoc, frame, str, RED, CHAR, INK, MUTED, STRIPE, RULE, LABEL_BG, OK, OK_BG, WARN, WARN_BG, SUN_BG } from './servicePdf.js';
import { fmtDate } from '../lib/format.js';
import { dayName } from '../lib/sr.js';
import { personSummary, datesBetween, isSunday, expandDays } from '../lib/staffReport.js';

export { buildServicePdf } from './servicePdf.js';

// =================================================================== one person's work in a period

/** a row of small boxes: big number + label */
function statBoxes(f, stats) {
  const { doc, t, L, W } = f;
  const gap = 3;
  const bw = (W - gap * (stats.length - 1)) / stats.length;
  stats.forEach(([value, label, tone], i) => {
    const x = L + i * (bw + gap);
    const [bg, fg] = tone === 'ok' ? [OK_BG, OK] : tone === 'warn' ? [WARN_BG, WARN] : [LABEL_BG, CHAR];
    f.box(x, f.y, bw, 15, bg, bg);
    t.font('bold', 15, fg);
    doc.text(String(value), x + 3, f.y + 7.4);
    t.fitText(label, x + 3, f.y + 12, bw - 5, 'normal', 7.8, MUTED);
  });
  f.y += 20;
}

/** the day register: one cell per date (number of service visits; Sundays grey) */
function dayRegister(f, days) {
  const { doc, t, L, W } = f;
  const perRow = Math.min(days.length, 31);
  const cw = Math.min(W / perRow, 14);
  const ch = 13;
  for (let i = 0; i < days.length; i += perRow) {
    f.ensure(ch + 4);
    days.slice(i, i + perRow).forEach((d, j) => {
      const x = L + j * cw;
      const n = d.visits.length;
      const bg = n ? OK_BG : d.sunday ? SUN_BG : STRIPE;
      f.box(x, f.y, cw, ch, bg, [255, 255, 255]);
      t.font('normal', 6.3, MUTED);
      doc.text(`${Number(d.date.slice(8))} ${d.day.slice(0, 2)}`, x + cw / 2, f.y + 3.6, { align: 'center' });
      if (n || d.sunday) {
        t.font('bold', n ? 10 : 8, n ? OK : MUTED);
        doc.text(n ? String(n) : 'SUN', x + cw / 2, f.y + 9.6, { align: 'center' });
      }
    });
    f.y += ch + 2;
  }
  t.font('normal', 7.5, MUTED);
  doc.text('Number in a box = service visits that day.   Grey: Sunday.', L, f.y + 2);
  f.y += 7;
}

/**
 * @param name      the person
 * @param reports   every report of the period (any person)
 * @param period    { from, to }
 */
export function buildStaffPdf(name, reports, { from, to }, settings, { logo } = {}) {
  const s = personSummary(reports, name, from, to);
  const label = `Staff service report  ·  ${name}  ·  ${fmtDate(from)} to ${fmtDate(to)}`;
  const doc = newDoc('landscape', `Staff service report ${name} ${from} to ${to}`, settings.company || {});
  const f = frame(doc, settings, { logo, docLabel: label });
  const { t, L, R, W } = f;
  const { font, runs } = t;
  f.letterhead('STAFF SERVICE REPORT', { compact: true });

  // name and period
  runs(L, f.y, [['Name: ', 'normal', MUTED], [name, 'bold', INK]], 12);
  const period = [['Period: ', 'normal', MUTED], [`${fmtDate(from)} to ${fmtDate(to)}`, 'bold', INK], [`  (${s.totalDays} days)`, 'normal', MUTED]];
  runs(R - t.runsWidth(period, 11), f.y, period, 11);
  f.y += 6;

  statBoxes(f, [
    [s.worked, `Days with service work (of ${s.totalDays})`, 'ok'],
    [s.visits.length, 'Service visits'],
    [s.lead, 'As service person'],
    [s.assist, 'As assistant'],
    [s.sundaysWorked, 'Sundays worked'],
  ]);

  f.section('Day register');
  dayRegister(f, s.days);

  // where and with whom (two columns)
  if (s.visits.length) {
    f.ensure(30);
    const colW = (W - 10) / 2;
    const list = (title, items, x) => {
      let yy = f.y;
      font('bold', 8.5, CHAR);
      doc.text(title, x, yy);
      yy += 4.4;
      for (const it of items.slice(0, 8)) {
        t.fitText(it.name, x, yy, colW - 22, 'normal', 8.4, INK);
        font('bold', 8.4, CHAR);
        doc.text(`${it.n} visit${it.n > 1 ? 's' : ''}`, x + colW, yy, { align: 'right' });
        yy += 3.9;
      }
      if (items.length > 8) {
        font('italic', 7.8, MUTED);
        doc.text(`+ ${items.length - 8} more`, x, yy);
        yy += 3.9;
      }
      return yy;
    };
    const y1 = list(`Customers visited (${s.customers.length})`, s.customers, L);
    const y2 = list(`Worked with (${s.colleagues.length})`, s.colleagues, L + colW + 10);
    f.y = Math.max(y1, y2) + 5;
  }

  // every visit
  f.section(`Service visits (${s.visits.length})`);
  const cols = [
    { w: 8, text: '#', align: 'center' },
    { w: 22, text: 'Date' },
    { w: 31, text: 'Report No' },
    { w: 48, text: 'Customer / plant' },
    { w: 30, text: 'Machine' },
    { w: 14, text: 'Role' },
    { w: 28, text: 'Team' },
    { w: W - 8 - 22 - 31 - 48 - 30 - 14 - 28 - 17, text: 'Work done' },
    { w: 17, text: 'Status' },
  ];
  const head = () => f.head(cols, 7.8);
  f.ensure(20);
  head();
  if (!s.visits.length) f.row([{ w: W, text: 'No service reports for this person in the period.', style: 'italic', color: MUTED }]);
  s.visits.forEach((r, i) => {
    const team = [r.service_person, ...(r.assistants || [])].filter((p) => p && p !== name).join(', ');
    const work = [r.work_done || r.complaint, r.status === 'pending' && r.pending_work ? `Pending: ${r.pending_work}` : ''].filter(str).join('\n');
    f.row(
      [
        { ...cols[0], text: String(i + 1) },
        { ...cols[1], text: `${fmtDate(r.service_date)}\n${r.day || dayName(r.service_date)}` },
        { ...cols[2], text: r.day_count > 1 ? `${r.sr_no}\nDay ${r.day_no} of ${r.day_count}` : r.sr_no },
        { ...cols[3], text: r.customer_name + (r.address_label ? ` - ${r.address_label}` : ''), style: 'bold' },
        { ...cols[4], text: r.machine },
        { ...cols[5], text: r.role === 'lead' ? 'Lead' : 'Assist', color: r.role === 'lead' ? CHAR : MUTED, style: r.role === 'lead' ? 'bold' : 'normal' },
        { ...cols[6], text: team },
        { ...cols[7], text: work },
        { ...cols[8], text: r.status === 'pending' ? 'Pending' : 'Done', color: r.status === 'pending' ? WARN : OK, style: 'bold' },
      ],
      { fill: i % 2 ? STRIPE : null, onNew: head, size: 8, lh: 3.5 }
    );
  });
  t.font('normal', 7.5, MUTED);
  doc.text('Role: Lead = service person, Assist = assistant.', L, Math.min(f.y + 4, f.BOTTOM));
  f.y += 2;

  // summary of the period, in two columns
  f.y += 8;
  f.ensure(36);
  f.section('Summary');
  const boxTop = f.y;
  const half = (W - 8) / 2;
  const cols2 = [
    [
      ['Days with service work', `${s.worked} of ${s.totalDays} days`],
      ['Sundays worked', `${s.sundaysWorked}`],
      ['Service visits', `${s.visits.length}`],
    ],
    [
      ['As service person / as assistant', `${s.lead} / ${s.assist}`],
      ['Customers visited', `${s.customers.length}`],
      ['Visits with work pending', `${s.pending}`],
    ],
  ];
  cols2.forEach((lines, c) => {
    const x = L + c * (half + 8);
    f.box(x, boxTop, half, 25, LABEL_BG, LABEL_BG);
    let yy = boxTop + 6;
    for (const [k, v] of lines) {
      t.fitText(k, x + 3, yy, half * 0.6, 'normal', 8.8, MUTED);
      t.fitText(v, x + half - 3, yy, half * 0.36, 'bold', 9.4, INK, 'right');
      yy += 7;
    }
  });
  f.y = boxTop + 29;

  f.footer();
  return doc;
}

// =================================================================== everyone in a period
/** Days worked per person and a register of every date (visits per day), for the whole team. */
export function buildTeamPdf(reports, { from, to }, settings, { logo } = {}) {
  const label = `Team work register  ·  ${fmtDate(from)} to ${fmtDate(to)}`;
  const doc = newDoc('landscape', `Team work register ${from} to ${to}`, settings.company || {});
  const f = frame(doc, settings, { logo, docLabel: label });
  const { t, L, R, W } = f;
  f.letterhead('TEAM WORK REGISTER', { compact: true });
  const period = [['Period: ', 'normal', MUTED], [`${fmtDate(from)} to ${fmtDate(to)}`, 'bold', INK]];
  t.runs(L, f.y, period, 11);
  f.y += 6;

  const dates = datesBetween(from, to);
  const people = [];
  const seen = new Set();
  for (const r of expandDays(reports)) for (const p of [r.service_person, ...(r.assistants || [])]) if (p && !seen.has(p)) seen.add(p) && people.push(p);
  const sums = people
    .map((p) => personSummary(reports, p, from, to))
    .filter((s) => s.visits.length)
    .sort((a, b) => b.worked - a.worked || b.visits.length - a.visits.length || a.name.localeCompare(b.name));

  // the register, in blocks of at most 31 dates
  const NAME_W = 34;
  const SUM_W = [13, 13, 13, 13];
  const SUM_HEAD = ['Days', 'Visits', 'Lead', 'Sun'];
  for (let i = 0; i < dates.length; i += 31) {
    const part = dates.slice(i, i + 31);
    const dw = Math.min((W - NAME_W - SUM_W.reduce((a, b) => a + b, 0)) / part.length, 9);
    const head = () => {
      const h = 9;
      f.box(L, f.y, NAME_W + part.length * dw + SUM_W.reduce((a, b) => a + b, 0), h, CHAR, CHAR);
      t.font('bold', 7.6, [255, 255, 255]);
      f.doc.text('Name', L + 1.6, f.y + 5.6);
      part.forEach((d, j) => {
        const x = L + NAME_W + j * dw + dw / 2;
        t.font('bold', 7, [255, 255, 255]);
        f.doc.text(String(Number(d.slice(8))), x, f.y + 4, { align: 'center' });
        t.font('normal', 5.6, isSunday(d) ? [255, 190, 190] : [210, 214, 220]);
        f.doc.text(dayName(d).slice(0, 2), x, f.y + 7.4, { align: 'center' });
      });
      let x = L + NAME_W + part.length * dw;
      SUM_HEAD.forEach((h2, k) => {
        t.font('bold', 7, [255, 255, 255]);
        f.doc.text(h2, x + SUM_W[k] / 2, f.y + 5.6, { align: 'center' });
        x += SUM_W[k];
      });
      f.y += h;
    };
    f.ensure(30);
    head();
    sums.forEach((s, n) => {
      const h = 6.4;
      f.ensure(h, head);
      if (n % 2) f.box(L, f.y, NAME_W, h, STRIPE, STRIPE);
      t.fitText(s.name, L + 1.6, f.y + 4.3, NAME_W - 3, 'bold', 8, INK);
      part.forEach((d, j) => {
        const day = s.days.find((x) => x.date === d);
        const k = day?.visits.length || 0;
        const x = L + NAME_W + j * dw;
        f.box(x, f.y, dw, h, k ? OK_BG : isSunday(d) ? SUN_BG : [255, 255, 255], [255, 255, 255]);
        if (k) {
          t.font('bold', 7.6, OK);
          f.doc.text(String(k), x + dw / 2, f.y + 4.3, { align: 'center' });
        }
      });
      let x = L + NAME_W + part.length * dw;
      [s.worked, s.visits.length, s.lead, s.sundaysWorked].forEach((v, k) => {
        f.box(x, f.y, SUM_W[k], h, k === 0 ? OK_BG : LABEL_BG, [255, 255, 255]);
        t.font('bold', 8, k === 0 ? OK : CHAR);
        f.doc.text(String(v), x + SUM_W[k] / 2, f.y + 4.3, { align: 'center' });
        x += SUM_W[k];
      });
      f.y += h;
    });
    f.y += 6;
  }
  if (!sums.length) t.fitText('No service reports in this period.', L, f.y + 4, W, 'italic', 10, MUTED);
  t.font('normal', 7.5, MUTED);
  f.doc.text('Number in a box = service visits that day.  Days: days with service work.  Lead: visits as service person.  Sun: Sundays worked.  Grey: Sunday.', L, Math.min(f.y + 2, f.BOTTOM));
  f.footer();
  return doc;
}
