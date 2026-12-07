// Shared PDF helpers, copied from the Quotation app (src/pdf/common.js) so challans print text, bullets and
// formatted descriptions exactly like quotations (jsPDF, A4, millimetres).
import { jsPDF } from 'jspdf';
import { NOTO_REGULAR, NOTO_BOLD, NOTO_ITALIC, NOTO_BOLD_ITALIC, NOTO_SYMBOLS } from './fonts.js';
import { num } from '../lib/calc.js';
import { parseRich, COLORS, SIZES, pdfText, SYMBOL_CHARS } from '../lib/rich.js';

export const RS = '₹ ';

/** New A4 document with the Noto Sans fonts (they include the ₹ sign). */
export function newDoc(q, company) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.addFileToVFS('NotoSans-Regular.ttf', NOTO_REGULAR);
  doc.addFont('NotoSans-Regular.ttf', 'Noto', 'normal');
  doc.addFileToVFS('NotoSans-Bold.ttf', NOTO_BOLD);
  doc.addFont('NotoSans-Bold.ttf', 'Noto', 'bold');
  doc.addFileToVFS('NotoSans-Italic.ttf', NOTO_ITALIC);
  doc.addFont('NotoSans-Italic.ttf', 'Noto', 'italic');
  doc.addFileToVFS('NotoSans-BoldItalic.ttf', NOTO_BOLD_ITALIC);
  doc.addFont('NotoSans-BoldItalic.ttf', 'Noto', 'bolditalic');
  doc.addFileToVFS('NotoSansSymbols2.ttf', NOTO_SYMBOLS); // bullets and symbols (● ○ ■ ❖ ➢ ✓ …)
  doc.addFont('NotoSansSymbols2.ttf', 'NotoSym', 'normal');
  doc.setProperties({
    title: `Quotation ${q.quote_no || ''}`,
    subject: q.subject || '',
    author: company.name,
    creator: `${company.name} Quotation App`,
  });
  return doc;
}

/**
 * Text helpers bound to one document. Colours are [r, g, b].
 * family: 'Noto' (default, has the ₹ sign) or 'times' (Times Roman, used for the company name).
 */
export function tools(doc) {
  const font = (style = 'normal', size = 9.5, color = [0, 0, 0], family = 'Noto') => {
    doc.setFont(family, style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  // draw text on one line, shrinking the font until it fits maxW
  const fitText = (text, x, y, maxW, style, size, color, align = 'left', family = 'Noto') => {
    let s = size;
    font(style, s, color, family);
    while (doc.getTextWidth(pdfText(text)) > maxW && s > 6) {
      s -= 0.25;
      doc.setFontSize(s);
    }
    doc.text(pdfText(text), x, y, { align });
  };
  // a sequence of [text, style, color, family?] drawn one after another on a line
  const runs = (x, y, parts, size = 9.5) => {
    for (const [text, style, color, family] of parts) {
      font(style, size, color, family);
      doc.text(pdfText(text), x, y);
      x += doc.getTextWidth(pdfText(text));
    }
    return x;
  };
  // total width of runs (to centre or right-align them)
  const runsWidth = (parts, size = 9.5) =>
    parts.reduce((w, [text, style, color, family]) => (font(style, size, color, family), w + doc.getTextWidth(pdfText(text))), 0);
  // split text (keeping its own line breaks) into lines that fit width
  const wrap = (text, width, style = 'normal', size = 9.5) => {
    font(style, size);
    return pdfText(text || '')
      .split('\n')
      .flatMap((line) => (line.trim() ? doc.splitTextToSize(line, width) : ['']));
  };
  return { font, fitText, runs, runsWidth, wrap };
}

/** Our company name is always printed in Times Roman, on one line. */
export const NAME_FONT = 'times';

/** The company address exactly as typed in Settings: one printed line per typed line. */
export const addressLines = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export { qtyText } from '../lib/format.js';

const PT = 0.3528; // mm per point
const SYM_SPLIT = new RegExp('([' + SYMBOL_CHARS + ']+)', 'u');
const hexRgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Lays out a formatted description (see src/lib/rich.js) to a width.
 * Returns printed lines: { h (line height, mm), base (baseline offset from the line top), segs: [{ x, text, style, size, color, u }] }.
 * Draw one with drawRichLine(doc, line, x, top).
 */
export function layoutRich(doc, text, width, { size = 9.5, color = [0, 0, 0], leading = 1.3 } = {}) {
  const out = [];
  const indentOf = (level, numbered) => (level === 2 ? (numbered ? 10.6 : 9.2) : level === 1 ? (numbered ? 5.6 : 4.6) : 0);
  for (const para of parseRich(text)) {
    const indent = indentOf(para.level, para.bullet === 'num' || para.bullet === 'alpha');
    const maxW = width - indent;
    let line = null;
    const start = (first) => {
      line = { segs: [], w: 0, maxSize: 0, indent, bullet: first && para.level ? para.bullet || 'dot' : 0, marker: first ? para.marker || '' : '', first };
      out.push(line);
    };
    start(true);
    for (const run of para.runs) {
      const style = run.b && run.i ? 'bolditalic' : run.b ? 'bold' : run.i ? 'italic' : 'normal';
      const sz = size * (SIZES[run.size] || 1);
      const col = run.color ? hexRgb(COLORS[run.color]) : color;
      // width of text that may mix letters (Noto) and symbols (the symbol font)
      const pieces = (t) => t.split(SYM_SPLIT).filter(Boolean).map((p) => [p, SYMBOL_CHARS.includes(p[0]) ? 'NotoSym' : 'Noto']);
      const widthOf = (t) =>
        pieces(t).reduce((w, [p, fam]) => {
          doc.setFont(fam, fam === 'Noto' ? style : 'normal');
          doc.setFontSize(sz);
          return w + doc.getTextWidth(p);
        }, 0);
      const add = (t) => {
        if (!t) return;
        for (const [p, family] of pieces(t)) {
          const w = widthOf(p);
          const prev = line.segs[line.segs.length - 1];
          if (prev && prev.family === family && prev.style === style && prev.size === sz && prev.color === col && prev.u === run.u) prev.text += p;
          else line.segs.push({ x: line.w, text: p, family, style, size: sz, color: col, u: run.u });
          line.w += w;
        }
        line.maxSize = Math.max(line.maxSize, sz);
      };
      for (const tok of pdfText(run.text, true).split(/(\s+)/)) {
        if (!tok) continue;
        const w = widthOf(tok);
        if (/^\s+$/.test(tok)) {
          if (line.w > 0) add(tok); // no spaces at the start of a wrapped line
          continue;
        }
        if (line.w + w > maxW && line.w > 0) start(false);
        if (w <= maxW) add(tok);
        else {
          // a word longer than the whole width: break it
          let part = '';
          for (const ch of tok) {
            if (line.w + widthOf(part + ch) > maxW && (part || line.w > 0)) {
              add(part);
              part = '';
              start(false);
            }
            part += ch;
          }
          add(part);
        }
      }
    }
  }
  return out.map((l) => {
    // trailing spaces do not count; an empty line is a smaller gap
    const last = l.segs[l.segs.length - 1];
    if (last) last.text = last.text.replace(/\s+$/, '');
    const sz = l.maxSize || size;
    const h = l.segs.length ? sz * PT * leading + 0.35 : size * PT * 0.8;
    return { h, base: sz * PT * 0.95 + 0.2, indent: l.indent, bullet: l.bullet, marker: l.marker, first: l.first, segs: l.segs.filter((s) => s.text), size };
  });
}

/** Draws one line from layoutRich with its top at y. */
// bullet kinds → symbol and its size against the text (like the bullets in Word)
const BULLET_GLYPH = {
  dot: ['●', 0.62], circle: ['○', 0.7], square: ['■', 0.58], diamonds: ['❖', 0.82], arrow: ['➢', 1.02],
  check: ['✔', 0.86], triangle: ['▶', 0.74], diamond: ['◆', 0.72], star: ['★', 0.78],
};
/** A bullet printed with the symbol font, centred at x, sitting on the text baseline y. */
export function drawBullet(doc, kind, x, y, size, color) {
  doc.setTextColor(...color);
  if (kind === 'dash') {
    doc.setFont('Noto', 'normal');
    doc.setFontSize(size);
    doc.text('–', x, y, { align: 'center' });
    return;
  }
  const [ch, k] = BULLET_GLYPH[kind] || BULLET_GLYPH.dot;
  doc.setFont('NotoSym', 'normal');
  doc.setFontSize(size * k);
  doc.text(ch, x, y - size * (1 - k) * PT * 0.36, { align: 'center' }); // smaller symbols are lifted to the middle of the letters
}

export function drawRichLine(doc, line, x, top, bulletColor = [90, 90, 90]) {
  const y = top + line.base;
  if (line.bullet === 'num' || line.bullet === 'alpha') {
    // "1." / "a)" right-aligned just before the text, so 9. and 10. line up
    doc.setFont('Noto', 'normal');
    doc.setFontSize(line.size);
    doc.setTextColor(...bulletColor);
    doc.text(line.marker || '', x + line.indent - 1, y, { align: 'right' });
  } else if (line.bullet) drawBullet(doc, line.bullet, x + line.indent - 2.55, y, line.size, bulletColor);
  for (const s of line.segs) {
    if (s.family === 'NotoSym') doc.setFont('NotoSym', 'normal');
    else doc.setFont('Noto', s.style);
    doc.setFontSize(s.size);
    doc.setTextColor(...s.color);
    doc.text(s.text, x + line.indent + s.x, y);
    if (s.u) {
      doc.setDrawColor(...s.color);
      doc.setLineWidth(0.2);
      doc.line(x + line.indent + s.x, y + 0.7, x + line.indent + s.x + doc.getTextWidth(s.text), y + 0.7);
    }
  }
}

/**
 * How many of `lines` to put on this page: all that fit, but never fewer than 3 (unless the row is shorter)
 * and never leave a single line for the next page. 0 means move the whole row to the next page.
 */
export function linesThatFit(lines, from, space, freshPage) {
  let k = 0;
  let h = 0;
  while (from + k < lines.length && h + lines[from + k].h <= space) h += lines[from + k++].h;
  const rest = lines.length - from;
  if (k >= rest) return rest;
  if (rest - k < 2 && k > 2) k = rest - 2; // keep two lines together on the next page
  // break between paragraphs / sub-items rather than inside a wrapped one, when that costs at most 3 lines
  for (let b = k; b >= Math.max(3, k - 3); b--) {
    if (lines[from + b]?.first !== false) {
      k = b;
      break;
    }
  }
  if (k < Math.min(3, rest)) return freshPage ? Math.max(k, 1) : 0;
  return k;
}

/** The signature image scaled to a height (or narrower when very wide, keeping its shape), or null. */
export function signatureOf(doc, settings, height = 16, maxW = 50) {
  if (!settings.signature) return null;
  try {
    const p = doc.getImageProperties(settings.signature);
    const ratio = p.width / p.height;
    const w = Math.min(maxW, ratio * height);
    return { h: w / ratio, w, fmt: p.fileType || 'PNG', data: settings.signature };
  } catch {
    return null;
  }
}

/** "Page x of y" on every page when there is more than one. */
export function pageNumbers(doc, q, t, color, left, right, y = 290) {
  const pages = doc.getNumberOfPages();
  if (pages < 2) return;
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    t.font('normal', 8, color);
    doc.text(`${q.quote_no || ''}`, left, y);
    doc.text(`Page ${p} of ${pages}`, right, y, { align: 'right' });
  }
}

/**
 * Corner mark: tells a quotation, a delivery challan and a service report apart at a glance, in colour and in black &
 * white. A small triangle over the top-right corner of the page in the document's colour, and under it:
 *   quotation         nothing           (red)
 *   delivery challan  one solid line    (navy)
 *   service report    one dashed line   (green)
 * The same in the Quotation, Delivery Challan and Service Report apps: keep the three copies alike.
 */
export const DOC_MARKS = {
  quotation: { color: [227, 30, 36], line: null },
  dc: { color: [31, 56, 100], line: 'solid' },
  sr: { color: [30, 123, 79], line: 'dashed' },
};
export function docMark(doc, kind) {
  const m = DOC_MARKS[kind];
  if (!m) return;
  const PW = doc.internal.pageSize.getWidth();
  const S = 13; // the triangle covers 13 mm of the top and right edges
  doc.setFillColor(...m.color);
  doc.triangle(PW - S, 0, PW, 0, PW, S, 'F');
  if (!m.line) return;
  const G = 4; // the line runs parallel to the triangle's edge, a little below it
  doc.setDrawColor(...m.color);
  doc.setLineWidth(1.1);
  doc.setLineCap('butt');
  if (m.line === 'dashed') doc.setLineDashPattern([1.8, 1.3], 0);
  doc.line(PW - S - G, 0, PW, S + G);
  doc.setLineDashPattern([], 0);
}
