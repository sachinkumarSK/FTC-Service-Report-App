// Staff report numbers and the PDFs. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personSummary, staffSummary, periods, datesBetween, roleOn } from '../src/lib/staffReport.js';
import { jsPDF } from 'jspdf';
import { buildServicePdf, buildStaffPdf, buildTeamPdf } from '../src/pdf/srPdf.js';

// every text drawn on a PDF (jsPDF's own plugin hook), so the tests can check what is printed
let printed = [];
jsPDF.API.events.push(['preProcessText', (p) => printed.push(...[].concat(p.text))]);

const rep = (id, date, lead, assistants, customer, extra = {}) => ({
  id, sr_no: `FTC/SR/${String(id).padStart(3, '0')}/26-27`, service_date: date, service_person: lead, assistants, customer_name: customer,
  address_label: '', machine: 'PRESS', work_done: 'Work', status: 'done', materials: [], ...extra,
});
// 1-7 Nov 2026: Sun 1, Sun 8
const reports = [
  rep(1, '2026-11-01', 'SELVAM', ['AJAY'], 'DEVI'), // Sunday
  rep(2, '2026-11-02', 'SELVAM', [], 'VALEO'),
  rep(3, '2026-11-02', 'AMIT', ['SELVAM', 'AJAY'], 'DEVI'), // same day, as assistant
  rep(4, '2026-11-04', 'AMIT', ['AJAY'], 'BS&B', { status: 'pending', pending_work: 'PLC' }),
  rep(5, '2026-11-09', 'SELVAM', [], 'DEVI'), // outside the period
];

test('one person: days worked, Sundays, roles, days without a report', () => {
  const s = personSummary(reports, 'selvam', '2026-11-01', '2026-11-07');
  assert.equal(s.totalDays, 7);
  assert.equal(s.worked, 2); // 1st and 2nd (two visits on the 2nd count as one day)
  assert.equal(s.visits.length, 3);
  assert.equal(s.lead, 2);
  assert.equal(s.assist, 1);
  assert.equal(s.sundaysWorked, 1);
  assert.deepEqual(s.noEntry, ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']);
  assert.deepEqual(s.customers, [{ name: 'DEVI', n: 2 }, { name: 'VALEO', n: 1 }]);
  assert.deepEqual(s.colleagues.map((c) => c.name), ['AJAY', 'AMIT']);
  assert.equal(s.days.find((d) => d.date === '2026-11-02').visits.length, 2);
  assert.equal(roleOn(reports[2], 'Mr. Selvam'), 'assist');
});

test('everyone: most days first', () => {
  const t = staffSummary(reports, '2026-11-01', '2026-11-07');
  assert.deepEqual(t.map((p) => [p.name, p.worked, p.visits]), [['AJAY', 3, 3], ['SELVAM', 2, 3], ['AMIT', 2, 2]]);
});

test('periods: last 10 / 15 days end today; last month is the whole month', () => {
  const p = Object.fromEntries(periods('2026-03-05').map((x) => [x.id, x]));
  assert.equal(p['10'].from, '2026-02-24');
  assert.equal(datesBetween(p['15'].from, p['15'].to).length, 15);
  assert.deepEqual([p.lastmonth.from, p.lastmonth.to], ['2026-02-01', '2026-02-28']);
  assert.deepEqual([p.month.from, p.month.to], ['2026-03-01', '2026-03-05']);
});

const settings = { company: { name: 'FLUIDTEC CONTROLS', address: 'No SP 49 A, 8th Street,\nChennai – 600058.', gstin: '33AGJPM2294D1ZJ', phone: '044-26250854' }, signatory: 'Authorised Signatory' };
const draw = (make) => {
  printed = [];
  const doc = make();
  return { doc, text: printed.join(' | ') };
};

test('PDF: one service report on the letterhead', () => {
  const { doc, text } = draw(() =>
    buildServicePdf(
      { ...reports[3], day: 'WED', incharge_name: 'MR. BASKAR', complaint: 'Press down', materials: [{ description: 'Seal kit', qty: 2, unit: 'Set' }] },
      settings
    )
  );
  assert.equal(doc.getNumberOfPages(), 1);
  for (const s of ['SERVICE REPORT', 'No. FTC/SR/004/26-27', 'M/s. BS&B', 'MR. BASKAR', 'Seal kit', '2 Set', 'Pending work', 'PLC', 'Authorised Signatory']) assert.ok(text.includes(s), s);
  // a very long report continues on more pages
  const long = buildServicePdf({ ...reports[1], work_done: 'Long line of work done. '.repeat(400) }, settings);
  assert.ok(long.getNumberOfPages() >= 2);
});

test('PDF: staff report and team register', () => {
  const { text } = draw(() => buildStaffPdf('SELVAM', reports, { from: '2026-11-01', to: '2026-11-07' }, settings));
  for (const s of ['STAFF SERVICE REPORT', 'SELVAM', 'VALEO', 'FTC/SR/003/26-27', 'Assist', 'SUMMARY']) assert.ok(text.includes(s), s);
  for (const s of ['alary', 'payable', 'without a', 'WORK REPORT']) assert.ok(!text.includes(s), s); // a plain service summary
  assert.ok(!text.includes('FTC/SR/005/26-27')); // outside the period
  const team = draw(() => buildTeamPdf(reports, { from: '2026-11-01', to: '2026-11-30' }, settings));
  for (const s of ['TEAM WORK REGISTER', 'AJAY', 'AMIT', 'SELVAM']) assert.ok(team.text.includes(s), s);
});

test('the service report PDF code is the same in the Quotation app (it prints it after a quotation)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { ROOT } = await import('../server/db.js');
  const theirs = path.join(ROOT, '..', 'Quotation_App', 'src', 'pdf', 'servicePdf.js');
  if (!fs.existsSync(theirs)) return;
  assert.equal(fs.readFileSync(theirs, 'utf8'), fs.readFileSync(path.join(ROOT, 'src', 'pdf', 'servicePdf.js'), 'utf8'), 'copy src/pdf/servicePdf.js to the Quotation app');
});

test('a job over several days: each day counts for the people on it that day', () => {
  const job = rep(9, '2026-11-02', 'SELVAM', ['AJAY'], 'DEVI', { days: [{ date: '2026-11-03', service_person: 'AMIT', assistants: ['AJAY'], work_done: 'Day 2' }] });
  const ajay = personSummary([job], 'AJAY', '2026-11-01', '2026-11-07');
  assert.equal(ajay.worked, 2);
  assert.deepEqual(ajay.visits.map((v) => [v.service_date, v.day_no, v.work_done]), [['2026-11-02', 1, 'Work'], ['2026-11-03', 2, 'Day 2']]);
  assert.equal(personSummary([job], 'AMIT', '2026-11-01', '2026-11-07').lead, 1);
  assert.equal(personSummary([job], 'SELVAM', '2026-11-03', '2026-11-07').worked, 0);
});

test('materials from the product list print as clean text (no [b] marks)', () => {
  const { text } = draw(() => buildServicePdf({ ...reports[0], materials: [{ description: '[b]DELIVERY:[/b] Ex-stock\n➣ Operator pendant', qty: 1, unit: 'No' }] }, settings));
  assert.ok(text.includes('DELIVERY: Ex-stock'), text);
  assert.ok(!text.includes('[b]') && !text.includes('[/b]'));
});

test('quotation status shown on the report, by the Quotation app rules', async () => {
  const { quoteState } = await import('../api/master.js');
  assert.equal(quoteState({ status: '', dc_state: '' }).label, 'Awaiting order');
  assert.equal(quoteState({ status: 'due', dc_state: '' }).label, 'Awaiting order');
  assert.equal(quoteState({ status: '', dc_state: 'billed' }).label, 'Billed (SO pending)');
  assert.equal(quoteState({ status: 'ordered', dc_state: 'cleared' }).label, 'Cleared (SO + bill)');
  assert.equal(quoteState({ status: 'closed', revised: 1 }).label, 'Revised');
});
