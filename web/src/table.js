// Markdown tables, as the editor shows them: a grid of plain-text cells with a header row.
//
//   | Item  | Price |
//   | :---- | ----: |
//   | Rice  |   450 |
//
// Cells keep their own Markdown (**bold**, links) as written. A | inside a cell is written \|.

const splitRow = (line) => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
};

const alignOf = (cell) => {
  const c = cell.trim();
  const l = c.startsWith(':');
  const r = c.endsWith(':');
  return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
};

/** { head: [..], align: [..], rows: [[..], ..] }, all rows as wide as the widest. */
export function parseTable(src) {
  const lines = src.split('\n').filter((l) => l.trim());
  const head = splitRow(lines[0] || '');
  const align = splitRow(lines[1] || '').map(alignOf);
  const rows = lines.slice(2).map(splitRow);
  const width = Math.max(head.length, align.length, ...rows.map((r) => r.length), 1);
  const fit = (r, fill = '') => [...r, ...Array(Math.max(0, width - r.length)).fill(fill)].slice(0, width);
  return { head: fit(head), align: fit(align), rows: rows.map((r) => fit(r)) };
}

/** Width as it looks in a monospaced editor: Tamil vowel signs and other marks take no room. */
const shown = (s) => [...s.normalize('NFC')].filter((ch) => !/\p{M}/u.test(ch)).length;
const cellText = (c) => c.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/** The table as Markdown, with columns lined up so it reads well in any text editor too. */
export function tableSource(t) {
  const cols = t.head.length;
  const all = [t.head, ...t.rows].map((r) => r.map(cellText));
  const w = Array.from({ length: cols }, (_, k) => Math.max(3, ...all.map((r) => shown(r[k] || ''))));
  const pad = (s, k) => {
    const room = w[k] - shown(s);
    if (t.align[k] === 'right') return ' '.repeat(room) + s;
    if (t.align[k] === 'center') return ' '.repeat(Math.floor(room / 2)) + s + ' '.repeat(Math.ceil(room / 2));
    return s + ' '.repeat(room);
  };
  const line = (r) => `| ${r.map((c, k) => pad(c || '', k)).join(' | ')} |`;
  const rule = `| ${w.map((n, k) => {
    const a = t.align[k];
    const dashes = '-'.repeat(Math.max(1, n - (a === 'center' ? 2 : a ? 1 : 0)));
    return a === 'center' ? `:${dashes}:` : a === 'right' ? `${dashes}:` : a === 'left' ? `:${dashes}` : dashes;
  }).join(' | ')} |`;
  return [line(all[0]), rule, ...all.slice(1).map(line)].join('\n');
}

export const newTable = (cols = 3, rows = 2) => ({ head: Array(cols).fill(''), align: Array(cols).fill(''), rows: Array.from({ length: rows }, () => Array(cols).fill('')) });

/** The changes the table's menu offers. r is the row (0 = header), c the column. */
export function editTable(t, op, r, c) {
  const width = t.head.length;
  const copy = { head: [...t.head], align: [...t.align], rows: t.rows.map((x) => [...x]) };
  switch (op) {
    case 'rowAbove': copy.rows.splice(Math.max(0, r - 1), 0, Array(width).fill('')); break;
    case 'rowBelow': copy.rows.splice(r, 0, Array(width).fill('')); break;
    case 'colLeft': case 'colRight': {
      const at = op === 'colLeft' ? c : c + 1;
      copy.head.splice(at, 0, ''); copy.align.splice(at, 0, '');
      copy.rows.forEach((x) => x.splice(at, 0, ''));
      break;
    }
    case 'deleteRow': if (r > 0) copy.rows.splice(r - 1, 1); break;
    case 'deleteCol':
      if (width > 1) { copy.head.splice(c, 1); copy.align.splice(c, 1); copy.rows.forEach((x) => x.splice(c, 1)); }
      break;
    case 'left': case 'center': case 'right': copy.align[c] = copy.align[c] === op ? '' : op; break;
    default: return t;
  }
  return copy;
}

export const isTable = (src) => {
  const lines = src.split('\n');
  return lines.length >= 2 && lines[0].includes('|') && /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(lines[1]);
};

// ---- Images on a line of their own: ![description](path "title") ----

const IMAGE = /^ {0,3}!\[((?:[^\]\\]|\\.)*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)\s*$/;
export const parseImage = (src) => { const m = IMAGE.exec(src); return m && { alt: m[1].replace(/\\(.)/g, '$1'), path: m[2], title: m[3] || '' }; };
export const imageSource = ({ alt, path, title }) => `![${(alt || '').replace(/[[\]\\]/g, '\\$&')}](${path}${title ? ` "${title.replace(/"/g, '')}"` : ''})`;
export const isImageLine = (line) => IMAGE.test(line);
