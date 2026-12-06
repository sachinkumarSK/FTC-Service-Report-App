// Formatting inside item and product descriptions (used by the editor, the PDF and the server).
//
//   [b]bold[/b]  [i]italic[/i]  [u]underline[/u]  [small]smaller[/small]  [big]bigger[/big]
//   [red]…[/red]  [blue]  [green]  [grey]  [orange]
//   A line starting with a bullet is a sub-item; indented by two spaces it is one level deeper:
//     "- " (dot, or a dash one level deeper)  ● dot  ○ circle  ■ square  ❖ diamonds  ➢ arrow  ✓ tick
//     ► triangle  ◆ diamond  ★ star  – dash   (pasted bullets such as • ➤ ▶ ✔ → are recognised too)
//   The PDF prints them with a symbol font (Noto Sans Symbols 2), like the bullets in Word.
//
// Marks are plain text, so descriptions stay searchable and old quotations are unchanged.

export const COLORS = { red: '#D32F2F', blue: '#1F4FD8', green: '#2E7D32', grey: '#6B7280', orange: '#E67700' };
export const SIZES = { small: 0.82, big: 1.2 };
const NAMES = ['b', 'i', 'u', 'small', 'big', ...Object.keys(COLORS)];
const tagRe = () => new RegExp(`\\[(\\/?)(${NAMES.join('|')})\\]`, 'gi');
// bullet styles: the character the toolbar writes, and its name
export const BULLETS = [
  { id: 'dot', ch: '●', name: 'Dot' },
  { id: 'circle', ch: '○', name: 'Circle' },
  { id: 'square', ch: '■', name: 'Square' },
  { id: 'diamonds', ch: '❖', name: 'Diamonds' },
  { id: 'arrow', ch: '➢', name: 'Arrow' },
  { id: 'check', ch: '✔', name: 'Tick' },
  { id: 'triangle', ch: '▶', name: 'Triangle' },
  { id: 'diamond', ch: '◆', name: 'Diamond' },
  { id: 'star', ch: '★', name: 'Star' },
  { id: 'dash', ch: '–', name: 'Dash' },
  { id: 'num', ch: '1.', name: 'Numbers 1. 2. 3.' },
  { id: 'alpha', ch: 'a)', name: 'Letters a) b) c)' },
];
// every bullet character recognised at the start of a line
const KIND = {
  '•': 'dot', '●': 'dot', '·': 'dot', '◦': 'circle', '○': 'circle', '➢': 'arrow', '➤': 'arrow', '➣': 'arrow', '➔': 'arrow',
  '→': 'arrow', '⇒': 'arrow', '►': 'triangle', '▶': 'triangle', '▸': 'triangle', '■': 'square', '▪': 'square',
  '◆': 'diamond', '♦': 'diamond', '❖': 'diamonds', '⬤': 'dot', '✓': 'check', '✔': 'check', '☑': 'check', '–': 'dash', '—': 'dash', '★': 'star', '☆': 'star',
};
// "- " and "* " need a space after them (so "-5°C" stays text); the symbols may touch the text ("➢Bore Dia")
const BULLET = new RegExp('^( *)(?:([-*])\\s+|([' + Object.keys(KIND).join('') + '])\\s*)(?=\\S)', 'u');
// numbered items: "1. " "2) " (numbers) or "a. " "b) " (small letters), followed by a space
const NUMBERED = /^( *)(?:(\d{1,3})|([a-z]))([.)])\s+(?=\S)/;
/** The bullet at the start of a line: { indent, kind, length, deep, marker? } or null. */
function bulletOf(line) {
  const n = NUMBERED.exec(line);
  if (n) return { indent: n[1], kind: n[2] ? 'num' : 'alpha', length: n[0].length, deep: n[1].length >= 2, marker: (n[2] || n[3]) + n[4] };
  const m = BULLET.exec(line);
  if (!m) return null;
  const deep = m[1].length >= 2;
  const kind = m[3] ? KIND[m[3]] : deep && m[2] === '-' ? 'dash' : 'dot';
  return { indent: m[1], kind, length: m[0].length, deep };
}
const isNumbered = (kind) => kind === 'num' || kind === 'alpha';

/** Style of a run of text from the marks open around it. */
function styleOf(stack) {
  const last = (names) => [...stack].reverse().find((t) => names.includes(t)) || null;
  return {
    b: stack.includes('b'),
    i: stack.includes('i'),
    u: stack.includes('u'),
    size: last(Object.keys(SIZES)),
    color: last(Object.keys(COLORS)),
  };
}
const sameStyle = (a, b) => a.b === b.b && a.i === b.i && a.u === b.u && a.size === b.size && a.color === b.color;

/**
 * Description text → lines of styled runs.
 * @returns {{ level: 0|1|2, bullet: string|null, runs: { text: string, b: boolean, i: boolean, u: boolean, size: string|null, color: string|null }[] }[]}
 */
export function parseRich(text) {
  const stack = []; // marks stay open across line breaks until closed
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => {
      const m = bulletOf(raw);
      const level = m ? (m.deep ? 2 : 1) : 0;
      const bullet = m ? m.kind : null;
      const marker = m?.marker || '';
      const body = m ? raw.slice(m.length) : raw;
      const runs = [];
      const push = (t) => {
        if (!t) return;
        const st = styleOf(stack);
        const prev = runs[runs.length - 1];
        if (prev && sameStyle(prev, st)) prev.text += t;
        else runs.push({ text: t, ...st });
      };
      const re = tagRe();
      let at = 0;
      for (let x; (x = re.exec(body)); ) {
        push(body.slice(at, x.index));
        at = re.lastIndex;
        const name = x[2].toLowerCase();
        if (!x[1]) stack.push(name);
        else {
          const i = stack.lastIndexOf(name);
          if (i >= 0) stack.splice(i, 1); // a closing mark with nothing open is ignored
        }
      }
      push(body.slice(at));
      return { level, bullet, marker, runs };
    });
}

/** The text without formatting marks (for names, lists and matching). */
export const plainText = (text) => String(text ?? '').replace(tagRe(), '');

export const hasMarks = (text) => tagRe().test(String(text ?? ''));

// ------------------------------------------------------------------ toolbar actions on a text box
// Each takes the text and the selection, and returns { value, start, end } for the new text and selection.

const lineBounds = (v, start, end) => {
  const a = v.lastIndexOf('\n', start - 1) + 1;
  let b = v.indexOf('\n', end);
  if (b < 0) b = v.length;
  return [a, b];
};

/** Wraps the selection (or, with nothing selected, the current line) in [tag]…[/tag]; again removes it. */
export function toggleMark(value, start, end, tag) {
  const v = String(value ?? '');
  const open = `[${tag}]`;
  const close = `[/${tag}]`;
  let s = start;
  let e = end;
  if (s === e) {
    [s, e] = lineBounds(v, s, e);
    const m = bulletOf(v.slice(s, e));
    if (m) s += m.length; // keep the bullet outside the marks
  }
  // already wrapped: unwrap
  if (v.slice(s - open.length, s).toLowerCase() === open && v.slice(e, e + close.length).toLowerCase() === close) {
    const nv = v.slice(0, s - open.length) + v.slice(s, e) + v.slice(e + close.length);
    return { value: nv, start: s - open.length, end: e - open.length };
  }
  const inner = v.slice(s, e);
  if (inner.toLowerCase().startsWith(open) && inner.toLowerCase().endsWith(close) && inner.length >= open.length + close.length) {
    const nv = v.slice(0, s) + inner.slice(open.length, inner.length - close.length) + v.slice(e);
    return { value: nv, start: s, end: e - open.length - close.length };
  }
  if (s === e) return { value: v, start, end }; // an empty line: nothing to format
  const nv = v.slice(0, s) + open + inner + close + v.slice(e);
  return { value: nv, start: s + open.length, end: e + open.length };
}

// applies fn(lines) to the selected lines and returns the new text with those lines selected
function eachLine(value, start, end, fn) {
  const v = String(value ?? '');
  const [a, b] = lineBounds(v, start, end);
  const block = fn(v.slice(a, b).split('\n')).join('\n');
  return { value: v.slice(0, a) + block + v.slice(b), start: a, end: a + block.length };
}
const unindent = (indent) => indent.replace(/ {2,}/, '');

/** Makes the selected lines sub-items ("- "), or plain lines again when they all are. */
export function toggleSubItem(value, start, end) {
  return eachLine(value, start, end, (lines) => {
    const all = lines.every((l) => bulletOf(l) || !l.trim());
    return lines.map((l) => {
      if (!l.trim()) return l;
      const m = bulletOf(l);
      if (all) return m ? unindent(m.indent) + l.slice(m.length) : l;
      return m ? l : '- ' + l;
    });
  });
}

/** Gives the selected lines this bullet (a BULLETS id); when they all have it already, takes it away. */
export function setBullet(value, start, end, kind) {
  const ch = (BULLETS.find((x) => x.id === kind) || BULLETS[0]).ch;
  return eachLine(value, start, end, (lines) => {
    const all = lines.every((l) => !l.trim() || bulletOf(l)?.kind === kind);
    const count = {}; // numbered lists count separately at each level: 1. 2. 3. / a) b) c)
    return lines.map((l) => {
      if (!l.trim()) return l;
      const m = bulletOf(l);
      const indent = m ? m.indent : l.match(/^ */)[0];
      const body = m ? l.slice(m.length) : l.slice(indent.length);
      if (all) return unindent(indent) + body;
      if (!isNumbered(kind)) return indent + ch + ' ' + body;
      const lv = indent.length >= 2 ? 2 : 1;
      count[lv] = (count[lv] || 0) + 1;
      const mark = kind === 'num' ? `${count[lv]}.` : `${String.fromCharCode(96 + (((count[lv] - 1) % 26) + 1))})`;
      return indent + mark + ' ' + body;
    });
  });
}

/** Moves the selected bullet lines one level deeper, or back when they all are deeper already. */
export function indentBullet(value, start, end) {
  return eachLine(value, start, end, (lines) => {
    const items = lines.filter((l) => bulletOf(l));
    if (!items.length) return lines.map((l) => (l.trim() ? '  • ' + l.trim() : l)); // plain lines become deeper bullets
    const allDeep = items.every((l) => bulletOf(l).deep);
    return lines.map((l) => (!bulletOf(l) ? l : allDeep ? l.replace(/^ +/, '') : '  ' + l.replace(/^ +/, '')));
  });
}

/** Symbols printed with the symbol font in the PDF (Noto Sans Symbols 2 subset in src/pdf/fonts.js). */
export const SYMBOL_CHARS = '●•○◦■▪□◆♦❖➢➤➣►▶▸✓✔☑★☆✕✗➔➜➥⬤';
// Other symbols the PDF fonts cannot print, written so they still read.
const PDF_STANDIN = {
  '➢': '>', '➤': '>', '➣': '>', '➔': '->', '→': '->', '⇒': '=>', '►': '>', '▶': '>', '▸': '>', '●': '•', '■': '•', '▪': '•',
  '◆': '•', '♦': '•', '○': 'o', '◦': 'o', '✓': '(OK)', '✔': '(OK)', '☑': '(OK)', '✕': 'x', '✗': 'x', '★': '*', '☆': '*',
  '≤': '<=', '≥': '>=', '≈': '~', '€': 'EUR ', '“': '"', '”': '"', '‘': "'", '’': "'",
};
const STANDIN_RE = new RegExp('[' + Object.keys(PDF_STANDIN).join('') + ']', 'gu');
/** Text for the PDF; keepSymbols leaves the symbol-font characters for the caller to print with that font. */
export const pdfText = (t, keepSymbols = false) =>
  String(t ?? '').replace(STANDIN_RE, (c) => (keepSymbols && SYMBOL_CHARS.includes(c) ? c : PDF_STANDIN[c]));

/** Removes every formatting mark. */
export function clearMarks(value) {
  const v = plainText(value);
  return { value: v, start: v.length, end: v.length };
}
