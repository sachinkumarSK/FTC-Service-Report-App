// The printed SERVICE REPORT (jsPDF, A4, millimetres), in the same design as the DC app's challan and the
// Quotation app's "Letterhead" quotation: the logo with "Fluidtec Controls" in red Times bold, the address and
// GSTIN under it, a red line, the title in spaced capitals, and phone / mail / website in the footer.
//
// This file is SHARED: the same copy is in the Quotation app (src/pdf/servicePdf.js), which adds the service
// report to the end of a quotation made from it. It only needs ./fonts.js, ./common.js (tools, NAME_FONT,
// addressLines) and ../lib/rich.js (plainText), which are the same in both apps. Change it here, then copy it
// there (a test checks they match).
//   buildServicePdf(r, settings, { logo })            a PDF of its own
//   appendServiceReport(doc, r, settings, { logo })   new pages at the end of another PDF (e.g. the quotation)
import { jsPDF } from 'jspdf';
import { NOTO_REGULAR, NOTO_BOLD, NOTO_ITALIC, NOTO_BOLD_ITALIC, NOTO_SYMBOLS } from './fonts.js';
import { tools, NAME_FONT, addressLines, docMark } from './common.js';
import { plainText } from '../lib/rich.js';

export const NAME_RED = [227, 30, 36]; // the logo red, as on quotations and challans
export const RED = NAME_RED;
export const CHAR = [38, 42, 48];
export const INK = [33, 37, 41];
export const MUTED = [108, 117, 125];
export const STRIPE = [245, 246, 248];
export const RULE = [214, 218, 224];
export const LABEL_BG = [241, 243, 246];
export const OK = [4, 120, 87];
export const OK_BG = [224, 244, 234];
export const WARN = [146, 98, 0];
export const WARN_BG = [255, 243, 205];
export const SUN_BG = [226, 230, 236];

export const str = (v) => (v == null ? '' : String(v).trim());
/** "FLUIDTEC CONTROLS" -> "Fluidtec Controls" (as on the quotation and challan) */
const displayName = (name) => {
  const n = str(name);
  return /[a-z]/.test(n) ? n : n.replace(/[A-Z]{4,}/g, (w) => w[0] + w.slice(1).toLowerCase());
};

export function newDoc(orientation, title, company) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation, compress: true });
  doc.addFileToVFS('NotoSans-Regular.ttf', NOTO_REGULAR);
  doc.addFont('NotoSans-Regular.ttf', 'Noto', 'normal');
  doc.addFileToVFS('NotoSans-Bold.ttf', NOTO_BOLD);
  doc.addFont('NotoSans-Bold.ttf', 'Noto', 'bold');
  doc.addFileToVFS('NotoSans-Italic.ttf', NOTO_ITALIC);
  doc.addFont('NotoSans-Italic.ttf', 'Noto', 'italic');
  doc.addFileToVFS('NotoSans-BoldItalic.ttf', NOTO_BOLD_ITALIC);
  doc.addFont('NotoSans-BoldItalic.ttf', 'Noto', 'bolditalic');
  doc.addFileToVFS('NotoSansSymbols2.ttf', NOTO_SYMBOLS);
  doc.addFont('NotoSansSymbols2.ttf', 'NotoSym', 'normal');
  doc.setProperties({ title, author: company.name || '', creator: `${company.name || ''} Service Report App` });
  return doc;
}

/**
 * Page frame shared by the three documents: sizes, letterhead, continuation header, footer, helpers.
 * docLabel: printed in the footer and on continuation pages.
 */
export function frame(doc, settings, { logo, docLabel, startPage = 1 }) {
  const c = settings.company || {};
  const PW = doc.internal.pageSize.getWidth();
  const PH = doc.internal.pageSize.getHeight();
  const L = 14;
  const R = PW - 14;
  const W = R - L;
  const BOTTOM = PH - 21; // the footer starts below this
  const t = tools(doc);
  const { font, fitText, runs, runsWidth } = t;
  const ourName = displayName(c.name);
  const f = { doc, t, PW, PH, L, R, W, BOTTOM, y: 0, ourName };

  f.spaced = (text, x, yy, size, color, style = 'bold', cs = 1.2, align = 'left') => {
    font(style, size, color);
    const w = doc.getTextWidth(text) + cs * (text.length - 1);
    doc.text(text, align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, yy, { charSpace: cs });
    return w;
  };
  f.hline = (y1, color, width, x1 = L, x2 = R) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    doc.line(x1, y1, x2, y1);
  };
  f.box = (x, yy, w, h, fill, stroke = RULE) => {
    if (fill) doc.setFillColor(...fill);
    doc.setDrawColor(...stroke);
    doc.setLineWidth(0.25);
    doc.rect(x, yy, w, h, fill ? 'FD' : 'S');
  };
  const nameText = (x, yy, maxW, size) => fitText(ourName, x, yy, maxW, 'bold', size, NAME_RED, 'left', NAME_FONT);

  /** The letterhead and the title. compact: smaller (landscape reports). Returns y under the title. */
  f.letterhead = (title, { compact = false } = {}) => {
    // portrait: the same sizes as the quotation's letterhead (Quotation app, modern.js 'letterhead'): a 19 mm logo,
    // the name in 25 pt, the address at 3.9 mm a line, a red line under it and the title in 16 pt bold centred
    // under that. Landscape (staff reports) keeps its compact letterhead with the title at the right.
    const LOGO = compact ? 21.6 : 19;
    const LOGO_Y = compact ? 10.7 : 9;
    const NX = compact ? L + 24.8 : L + LOGO + 3.8;
    if (logo) doc.addImage(logo, 'PNG', L, LOGO_Y, LOGO, LOGO);
    nameText(NX, compact ? 18.5 : 16.6, compact ? 120 : 100, compact ? 27.2 : 25);
    const AX = NX + 0.4;
    const AW = R - AX - (compact ? 90 : 0);
    const SIZE = compact ? 7.04 : 8.8;
    const STEP = compact ? 3.28 : 3.9;
    const typed = addressLines(c.address);
    const addr = typed.length > 2 ? [typed.slice(0, -1).join(' '), typed[typed.length - 1]] : typed;
    const gstin = str(c.gstin).toUpperCase();
    const gstParts = [['GSTIN: ', 'normal', MUTED], [gstin, 'bold', INK]];
    const top = compact ? 23.3 : 21.6;
    addr.forEach((line, i) => {
      const yy = top + i * STEP;
      if (i < addr.length - 1 || !gstin) return fitText(line, AX, yy, AW, 'normal', SIZE, MUTED);
      const room = AW - runsWidth(gstParts, SIZE) - 9;
      fitText(line, AX, yy, room, 'normal', SIZE, MUTED);
      font('normal', SIZE);
      const sx = AX + Math.min(doc.getTextWidth(line), room) + 4.5;
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.35);
      doc.line(sx, yy - 2.9, sx, yy + 0.7);
      runs(sx + 4.5, yy, gstParts, SIZE);
    });
    const addrEnd = top + Math.max(0, addr.length - 1) * STEP;
    if (compact) {
      // landscape: the title sits at the right of the letterhead, above the red line
      const lineY = Math.max(addrEnd, 33) + 4.6;
      f.hline(lineY, RED, 0.8);
      f.spaced(title, R, lineY - 6, 15, CHAR, 'bold', 0.8, 'right');
      f.y = lineY + 7;
    } else {
      const lineY = Math.max(addrEnd + 1.2, LOGO_Y + LOGO) + 2.4;
      f.hline(lineY, RED, 0.8);
      f.spaced(title, PW / 2, lineY + 7.2, 16, CHAR, 'bold', 0, 'center');
      f.y = lineY + 13;
    }
    return f.y;
  };

  /** a new page with a small header ("Fluidtec Controls" + what this is) */
  f.newPage = (onNew) => {
    font('italic', 8.5, MUTED);
    doc.text('(Continued on next page)', R, BOTTOM + 3, { align: 'right' });
    doc.addPage();
    if (logo) doc.addImage(logo, 'PNG', L, 9, 9.5, 9.5);
    nameText(L + 12.5, 16.2, 90, 18);
    fitText(docLabel, R, 15.8, W - 110, 'normal', 9, MUTED, 'right');
    f.hline(20.5, RED, 0.35);
    f.y = 27;
    onNew?.();
  };
  f.ensure = (h, onNew) => {
    if (f.y + h > BOTTOM) f.newPage(onNew);
  };

  /** footer on every page: red line, phone / mail / web, what this is and the page number */
  f.footer = () => {
    const contact = [c.phone && ['Phone: ', c.phone], c.email && ['Mail: ', c.email], c.website && ['Web: ', c.website]].filter(Boolean);
    const parts = contact.flatMap(([k, v], i) => [[(i ? '      ' : '') + k, 'normal', MUTED], [v, 'bold', INK]]);
    const last = doc.getNumberOfPages();
    const pages = last - startPage + 1; // pages of this document only (it may follow a quotation in the same PDF)
    for (let p = startPage; p <= last; p++) {
      doc.setPage(p);
      docMark(doc, 'sr'); // green triangle + one dashed line (see common.js)
      f.hline(PH - 16, RED, 0.5);
      if (parts.length) {
        let size = 8.8;
        while (runsWidth(parts, size) > W && size > 6.5) size -= 0.2;
        runs((PW - runsWidth(parts, size)) / 2, PH - 10.7, parts, size);
      }
      font('normal', 7.8, MUTED);
      doc.text(`${docLabel}  ·  Page ${p - startPage + 1} / ${pages}`, PW / 2, PH - 6, { align: 'center' });
    }
  };

  /** "For Fluidtec Controls", the signature, Authorised Signatory, centred at cx with the signing line at lineY */
  f.ourSignature = (cx, top, lineY, cw) => {
    const forName = [['For ', 'bold', INK], [ourName, 'bold', NAME_RED, NAME_FONT]];
    let fs = 11;
    while (runsWidth(forName, fs) > cw - 2 && fs > 8) fs -= 0.25;
    runs(cx - runsWidth(forName, fs) / 2, top, forName, fs);
    if (settings.signature) {
      try {
        const p = doc.getImageProperties(settings.signature);
        const ratio = p.width / p.height;
        let h = 14;
        let w = ratio * h;
        if (w > cw - 6) {
          w = cw - 6;
          h = w / ratio;
        }
        doc.addImage(settings.signature, p.fileType || 'PNG', cx - w / 2, lineY - h - 0.8, w, h);
      } catch {
        /* a broken picture: the line is left for signing by hand */
      }
    }
    font('normal', 9, INK);
    doc.text(str(settings.signatory).replace(/\.$/, '') || 'Authorised Signatory', cx, lineY + 4.4, { align: 'center' });
  };

  /**
   * A table row whose cells may wrap over several lines. cols: [{ w, text, style?, color?, size?, align?, fill? }].
   * Rows taller than the space left continue on the next page (onNew redraws the table head there).
   */
  f.row = (cols, { size = 8.6, pad = 1.6, lh = 3.75, fill, onNew, minH = 0 } = {}) => {
    const cells = cols.map((col) => ({ ...col, lines: t.wrap(str(col.text), col.w - pad * 2, col.style || 'normal', col.size || size) }));
    let from = 0;
    const total = Math.max(...cells.map((x) => x.lines.length));
    while (from < total || (total === 0 && from === 0)) {
      const room = Math.floor((BOTTOM - f.y - pad * 2) / lh);
      const left = total - from;
      if (room < Math.min(left, 2) || room < 1) {
        f.newPage(onNew);
        continue;
      }
      const n = Math.min(left, room) || 1;
      const h = Math.max(n * lh + pad * 2 - 0.6, minH);
      let x = L;
      for (const col of cells) {
        const bg = col.fill || fill;
        if (bg) {
          doc.setFillColor(...bg);
          doc.rect(x, f.y, col.w, h, 'F');
        }
        font(col.style || 'normal', col.size || size, col.color || INK);
        col.lines.slice(from, from + n).forEach((ln, i) => {
          const yy = f.y + pad + 2.75 + i * lh;
          const tx = col.align === 'center' ? x + col.w / 2 : col.align === 'right' ? x + col.w - pad : x + pad;
          doc.text(ln, tx, yy, { align: col.align || 'left' });
        });
        x += col.w;
      }
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.2);
      doc.line(L, f.y + h, L + cols.reduce((s, col) => s + col.w, 0), f.y + h);
      f.y += h;
      from += n;
      if (total === 0) break;
    }
  };

  /** column headings of a table (dark band, white text) */
  f.head = (cols, size = 8) => {
    const h = 6.6;
    doc.setFillColor(...CHAR);
    doc.rect(L, f.y, cols.reduce((s, col) => s + col.w, 0), h, 'F');
    let x = L;
    font('bold', size, [255, 255, 255]);
    for (const col of cols) {
      const tx = col.align === 'center' ? x + col.w / 2 : col.align === 'right' ? x + col.w - 1.6 : x + 1.6;
      doc.text(col.text, tx, f.y + 4.5, { align: col.align || 'left' });
      x += col.w;
    }
    f.y += h;
  };

  /** a small section heading: red bar + spaced capitals */
  f.section = (text, onNew) => {
    f.ensure(14, onNew);
    doc.setFillColor(...RED);
    doc.rect(L, f.y - 3.3, 1.2, 4.2, 'F');
    f.spaced(text.toUpperCase(), L + 3, f.y, 9, CHAR, 'bold', 0.6);
    f.y += 3.4;
  };
  return f;
}


// ------------------------------------------------------------------ small helpers (kept here so the file stands alone)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const fmtDate = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  return y && m && d ? `${d}-${MONTHS[m - 1]}-${y}` : str(iso);
};
const dayOf = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  return y && m && d ? DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : '';
};
const qty = (q, unit) => {
  const n = Number.isFinite(parseFloat(q)) ? parseFloat(q) : 0;
  return `${Number.isInteger(n) ? n : +n.toFixed(3)} ${unit || ''}`.trim();
};
const KIND = { spare: 'Spare', tool: 'Our tool (returnable)', trial: 'For trial (returnable)' };
const timeText = (a, b) => (a || b ? `${a || '--:--'} to ${b || '--:--'}` : '');
/** day 1 (the report itself) and the later days of the same job */
const daysOf = (r) => [
  { date: r.service_date, service_person: r.service_person, assistants: r.assistants || [], time_in: r.time_in, time_out: r.time_out, work_done: r.work_done },
  ...(Array.isArray(r.days) ? r.days : []),
];

// =================================================================== one service visit / job
function drawService(doc, r, settings, f) {
  const { t, L, R, W, BOTTOM } = f;
  const { font, fitText, runs, runsWidth, wrap } = t;
  const days = daysOf(r);
  const multi = days.length > 1;
  const pending = r.status === 'pending';
  f.letterhead('SERVICE REPORT');

  // ---------------------------------------------------------------- customer (left), number / date / status box (right)
  const top = f.y;
  const BOX_W = 66;
  const bx = R - BOX_W;
  const last = days[days.length - 1].date;
  const boxLines = [
    multi
      ? [['Dates  ', 'normal', MUTED], [`${fmtDate(r.service_date)} to ${fmtDate(last)}`, 'bold', INK]]
      : [['Date  ', 'normal', MUTED], [`${fmtDate(r.service_date)} (${dayOf(r.service_date)})`, 'bold', INK]],
    ...(multi ? [[['Days on site  ', 'normal', MUTED], [String(days.length), 'bold', INK]]] : []),
    ...(!multi && (r.time_in || r.time_out) ? [[['Time  ', 'normal', MUTED], [timeText(r.time_in, r.time_out), 'bold', INK]]] : []),
    [['Status  ', 'normal', MUTED], [pending ? 'WORK PENDING' : 'COMPLETED', 'bold', pending ? WARN : OK]],
  ];
  const boxTop = top - 3.4;
  const boxH = 6.4 + boxLines.length * 4.6 + 1.8;
  doc.setDrawColor(...CHAR);
  doc.setLineWidth(0.35);
  doc.rect(bx, boxTop, BOX_W, boxH);
  fitText(`No. ${r.sr_no || '(not saved)'}`, R - 3, boxTop + 4.9, BOX_W - 6, 'bold', 10.5, RED, 'right');
  boxLines.forEach((parts, i) => {
    let s = 9;
    while (runsWidth(parts, s) > BOX_W - 6 && s > 6.5) s -= 0.25;
    runs(R - 3 - runsWidth(parts, s), boxTop + 4.9 + (i + 1) * 4.6, parts, s);
  });

  const CW = W - BOX_W - 8;
  let ly = top;
  font('normal', 9, MUTED);
  doc.text('Customer', L, ly);
  ly += 5;
  const person = /^(Mr|Mrs|Ms|Dr)\.?\s/i.test(r.customer_name || '');
  wrap(`${person ? '' : 'M/s. '}${r.customer_name || ''}${r.address_label ? ' - ' + r.address_label : ''}`, CW, 'bold', 10.5).forEach((line) => {
    font('bold', 10.5, INK);
    doc.text(line, L, ly);
    ly += 4.8;
  });
  const addr = str(r.address_text);
  if (addr) {
    wrap(addr.split('\n').map((x) => x.trim().replace(/[,\s]+$/, '')).filter(Boolean).join(', '), CW, 'normal', 9)
      .slice(0, 3)
      .forEach((line) => {
        font('normal', 9, INK);
        doc.text(line, L, ly);
        ly += 4.2;
      });
  }
  if (r.gstin) {
    runs(L, ly, [['GSTIN: ', 'normal', MUTED], [r.gstin, 'bold', INK]], 8.8);
    ly += 4.2;
  }
  if (r.incharge_name) {
    ly += 1.2;
    const who = [r.incharge_name, r.incharge_designation].filter(str).join(' - ');
    const parts = [['Kind Attn: ', 'normal', MUTED], [who, 'bold', INK], ...(r.incharge_phone ? [[',  ' + r.incharge_phone, 'normal', INK]] : [])];
    let s = 9.2;
    while (runsWidth(parts, s) > CW && s > 7) s -= 0.25;
    runs(L, ly, parts, s);
    ly += 4.4;
  }
  f.y = Math.max(ly, boxTop + boxH + 2) + 4;

  // ---------------------------------------------------------------- machine and team
  const LW = 44;
  const team = [...new Set(days.flatMap((d) => d.assistants || []))];
  const engineers = [...new Set(days.map((d) => d.service_person).filter(Boolean))];
  const rows = [
    ['Machine details', r.machine, true],
    ['Type of work', r.work_type],
    ['Service engineer', engineers.join(', '), true],
    ['Assisted by', team.map((a, i) => `${i + 1}. ${a}`).join('     ')],
  ].filter(([, v]) => str(v));
  f.hline(f.y, CHAR, 0.4);
  for (const [label, value, bold] of rows)
    f.row(
      [
        { w: LW, text: label, style: 'bold', color: CHAR, fill: LABEL_BG, size: 8.6 },
        { w: W - LW, text: value, style: bold ? 'bold' : 'normal', size: 9.4 },
      ],
      { lh: 4.15, pad: 2, minH: 8 }
    );

  // ---------------------------------------------------------------- complaint, cause, solution (side by side)
  f.y += 7;
  f.section('Complaint, cause and solution');
  const c3 = [
    { w: W * 0.3, text: 'Complaint reported' },
    { w: W * 0.3, text: 'Cause found' },
    { w: W * 0.4, text: 'Solution / work done' },
  ];
  const head3 = () => f.head(c3, 8.2);
  head3();
  f.row(
    [
      { ...c3[0], text: str(r.complaint) || '-' },
      { ...c3[1], text: str(r.cause) || '-' },
      { ...c3[2], text: (multi ? days.map((d, i) => `Day ${i + 1}: ${str(d.work_done) || '-'}`).join('\n') : str(r.work_done)) || '-' },
    ],
    { size: 9, lh: 4.05, pad: 2.2, minH: 16, onNew: head3 }
  );

  // ---------------------------------------------------------------- the job over several days
  if (multi) {
    f.y += 7;
    f.section(`Days on site (${days.length})`);
    const cd = [
      { w: 14, text: 'Day', align: 'center' },
      { w: 40, text: 'Date' },
      { w: W - 14 - 40 - 40, text: 'Team' },
      { w: 40, text: 'Time' },
    ];
    const headD = () => f.head(cd, 8);
    headD();
    days.forEach((d, i) =>
      f.row(
        [
          { ...cd[0], text: String(i + 1) },
          { ...cd[1], text: `${fmtDate(d.date)} ${dayOf(d.date)}` },
          { ...cd[2], text: [d.service_person, ...(d.assistants || [])].filter(Boolean).join(', ') },
          { ...cd[3], text: timeText(d.time_in, d.time_out) },
        ],
        { fill: i % 2 ? STRIPE : null, onNew: headD, size: 8.6, lh: 3.8 }
      )
    );
  }

  if (pending && str(r.pending_work)) {
    f.y += 5;
    f.row(
      [
        { w: LW, text: 'Pending work', style: 'bold', color: WARN, fill: WARN_BG, size: 8.6 },
        { w: W - LW, text: r.pending_work, style: 'bold', color: WARN, fill: WARN_BG, size: 9.4 },
      ],
      { lh: 4.15, pad: 2, minH: 8 }
    );
  }

  // ---------------------------------------------------------------- materials
  const materials = (r.materials || []).filter((m) => str(m.description));
  if (materials.length) {
    f.y += 7;
    f.section('Materials / spares');
    const cols = [
      { w: 10, text: 'S.No', align: 'center' },
      { w: W - 10 - 42 - 26, text: 'Description' },
      { w: 42, text: 'Type' },
      { w: 26, text: 'Qty', align: 'right' },
    ];
    const head = () => f.head(cols);
    head();
    materials.forEach((m, i) =>
      f.row(
        [
          { ...cols[0], text: String(i + 1) },
          // catalogue descriptions carry formatting marks ([b]…[/b], bullets, numbers): printed as clean text
          { ...cols[1], text: plainText(m.description) },
          { ...cols[2], text: KIND[m.kind] || KIND.spare, color: MUTED },
          { ...cols[3], text: qty(m.qty, m.unit), style: 'bold' },
        ],
        { fill: i % 2 ? STRIPE : null, onNew: head, size: 9, lh: 4 }
      )
    );
  }
  if (str(r.remarks)) {
    f.y += 5;
    f.row(
      [
        { w: LW, text: 'Remarks', style: 'bold', color: CHAR, fill: LABEL_BG, size: 8.6 },
        { w: W - LW, text: r.remarks, size: 9.4 },
      ],
      { lh: 4.15, pad: 2, minH: 8 }
    );
  }

  // ---------------------------------------------------------------- at the bottom of the page: customer feedback and signatures
  const BLOCK = 64;
  if (f.y + BLOCK + 4 > BOTTOM) f.newPage();
  let y = BOTTOM - BLOCK;
  f.hline(y - 3, RULE, 0.3);
  const tick = (x, yy, label) => {
    doc.setDrawColor(...CHAR);
    doc.setLineWidth(0.3);
    doc.rect(x, yy - 3, 3.2, 3.2);
    font('normal', 8.8, INK);
    doc.text(label, x + 4.6, yy);
    return x + 4.6 + doc.getTextWidth(label) + 7;
  };
  font('bold', 9, CHAR);
  doc.text('Customer feedback:', L, y + 2);
  let x = L + 38;
  for (const k of ['Excellent', 'Good', 'Satisfactory', 'Poor']) x = tick(x, y + 2, k);
  y += 7.5;
  font('bold', 9, CHAR);
  doc.text('Work completed to our satisfaction:', L, y);
  x = L + 63;
  for (const k of ['Yes', 'No']) x = tick(x, y, k);
  y += 7.5;
  font('bold', 9, CHAR);
  doc.text('Customer remarks:', L, y);
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.setLineDashPattern([0.8, 0.8], 0);
  doc.line(L + 34, y + 0.6, R, y + 0.6);
  doc.line(L, y + 6.6, R, y + 6.6);
  doc.setLineDashPattern([], 0);

  const cw = W / 3;
  const cx = [L + cw / 2, L + cw * 1.5, L + cw * 2.5];
  const sTop = y + 13.5;
  const lineY = BOTTOM - 9;
  font('bold', 9.5, INK);
  doc.text('Customer', cx[0], sTop, { align: 'center' });
  doc.text('Service Engineer', cx[1], sTop, { align: 'center' });
  // room for the company seal
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([1.2, 1], 0);
  doc.roundedRect(cx[0] - 22, sTop + 2.5, 44, lineY - sTop - 4.5, 2, 2);
  doc.setLineDashPattern([], 0);
  font('normal', 7.5, RULE);
  doc.text('SEAL', cx[0], (sTop + lineY) / 2 + 1.5, { align: 'center' });
  doc.setDrawColor(...CHAR);
  doc.setLineWidth(0.3);
  cx.forEach((c) => doc.line(c - cw / 2 + 5, lineY, c + cw / 2 - 5, lineY));
  font('normal', 9, INK);
  doc.text('Signature & Seal', cx[0], lineY + 4.4, { align: 'center' });
  fitText(r.incharge_name ? `Name: ${r.incharge_name}` : 'Name: ____________________', cx[0], lineY + 8.4, cw - 6, 'normal', 8, MUTED, 'center');
  font('normal', 9, INK);
  doc.text('Signature', cx[1], lineY + 4.4, { align: 'center' });
  fitText(engineers.join(', '), cx[1], lineY + 8.4, cw - 6, 'bold', 8.5, INK, 'center');
  f.ourSignature(cx[2], sTop, lineY, cw);
  f.y = BOTTOM;
}

/**
 * @param r         the report (as loaded from the server)
 * @param settings  { company, signature, signatory }
 * @param opts      { logo: PNG data URL }
 */
export function buildServicePdf(r, settings, { logo } = {}) {
  const doc = newDoc('portrait', `Service Report ${r.sr_no || ''}`.trim(), settings.company || {});
  const f = frame(doc, settings, { logo, docLabel: `Service Report ${r.sr_no || ''}` });
  drawService(doc, r, settings, f);
  f.footer();
  return doc;
}

/** The service report as new pages at the end of another PDF made with the same fonts (the quotation). */
export function appendServiceReport(doc, r, settings, { logo } = {}) {
  doc.addPage('a4', 'portrait');
  const f = frame(doc, settings, { logo, docLabel: `Service Report ${r.sr_no || ''}`, startPage: doc.getNumberOfPages() });
  drawService(doc, r, settings, f);
  f.footer();
  return doc;
}
