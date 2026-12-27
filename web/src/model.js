// The note as data: a flat list of blocks, each holding runs of styled text.
// Everything here is pure, so it can be tested without a browser.
//
// Block: { t, i?, c?, n?, d?, m?, lang?, runs, o? }
//   t     type (see TYPES)
//   i     list nesting level, 0 is the outermost
//   c     checked (todo)
//   n     first number of a numbered list, when it isn't 1
//   d, m  list delimiter ("." or ")") and bullet character, kept from the file
//   runs  [{ x: text, m: { b, i, u, s, h, c, a } }]
//   o     where the block came from in the file (see markdown.js)

export const LISTS = new Set(['bullet', 'number', 'todo']);
export const LITERAL = new Set(['code', 'raw']);
export const isList = (b) => !!b && LISTS.has(b.t);
export const isLiteral = (b) => !!b && LITERAL.has(b.t);
export const isHeading = (b) => !!b && /^h[1-6]$/.test(b.t);
/** A block with no text to edit: a divider, or a table or picture kept as Markdown in `src`. */
export const isAtom = (b) => !!b && (b.t === 'hr' || b.src !== undefined);

export const MARKS = ['a', 'b', 'i', 'u', 's', 'h', 'c'];

export const sameMarks = (a, b) => MARKS.every((k) => (a[k] || '') === (b[k] || ''));

export function cleanRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.x) continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last.m, r.m)) last.x += r.x;
    else {
      const m = {};
      for (const k of MARKS) if (r.m[k]) m[k] = r.m[k];
      out.push({ x: r.x, m });
    }
  }
  return out;
}

export const textOf = (b) => b.runs.map((r) => r.x).join('');
export const lengthOf = (b) => b.runs.reduce((n, r) => n + r.x.length, 0);
export const plain = (x, m = {}) => (x ? [{ x, m }] : []);
export const para = (x = '') => ({ t: 'p', runs: plain(x) });

export function sliceRuns(runs, from, to = Infinity) {
  const out = [];
  let at = 0;
  for (const r of runs) {
    const s = Math.max(from - at, 0);
    const e = Math.min(to - at, r.x.length);
    if (e > s) out.push({ x: r.x.slice(s, e), m: r.m });
    at += r.x.length;
  }
  return out;
}

export function insertRuns(runs, at, add) {
  return cleanRuns([...sliceRuns(runs, 0, at), ...add, ...sliceRuns(runs, at)]);
}

/** Marks that newly typed text at `at` should take on. */
export function marksAt(runs, at) {
  let pos = 0;
  let found = runs[0]?.m || {};
  for (const r of runs) {
    if (at > pos) found = r.m;
    pos += r.x.length;
  }
  if (!found.a) return found;
  // Text typed after a link is not part of the link.
  const { a, ...rest } = found;
  return rest;
}

export const withRuns = (b, runs) => ({ ...b, runs: cleanRuns(runs) });

/** Change the type of a block, dropping whatever the new type can't hold. */
export function retype(b, t, extra = {}) {
  if (b.src !== undefined) return b;
  const next = { t, runs: b.runs, o: b.o };
  if (LISTS.has(t)) {
    next.i = b.i || 0;
    if (t === 'todo') next.c = !!b.c;
    if (t === 'number' && b.t === 'number') Object.assign(next, b.n ? { n: b.n } : {}, b.d ? { d: b.d } : {});
    if (t !== 'number' && b.m) next.m = b.m;
  }
  if (LITERAL.has(t)) next.runs = plain(textOf(b));
  if (t === 'hr') next.runs = [];
  return Object.assign(next, extra);
}

/** Enforce the rules every document follows. Returns the same objects when nothing changes. */
export function normalize(blocks) {
  const out = [];
  const open = []; // the type of the last item at each open level
  let prev = null;
  for (let b of blocks) {
    if (!isList(b)) open.length = 0;
    if (isList(b)) {
      const max = isList(prev) ? (prev.i || 0) + 1 : 0;
      if ((b.i || 0) > max) b = { ...b, i: max };
      open.length = Math.min(open.length, b.i + 1);
      if (b.n && open[b.i] === 'number') (({ n, ...rest }) => { b = rest; })(b);
      open[b.i] = b.t;
    }
    if (!isLiteral(b) && b.runs.length && /\n\n/.test(textOf(b))) {
      b = withRuns(b, collapseBlankLines(b.runs));
    }
    out.push(b);
    prev = b;
  }
  if (!out.length) out.push(para());
  return out;
}

function collapseBlankLines(runs) {
  let lastNl = false;
  return runs.map((r) => {
    let x = '';
    for (const ch of r.x) {
      if (ch === '\n' && lastNl) continue;
      lastNl = ch === '\n';
      x += ch;
    }
    return { x, m: r.m };
  });
}

/** The number shown next to each numbered item (null for everything else). */
export function ordinals(blocks) {
  const counters = [];
  return blocks.map((b) => {
    if (!isList(b)) {
      counters.length = 0;
      return null;
    }
    const i = b.i || 0;
    counters.length = Math.min(counters.length, i + 1);
    if (b.t !== 'number') {
      counters[i] = undefined;
      return null;
    }
    counters[i] = counters[i] === undefined ? (b.n ?? 1) : counters[i] + 1;
    return counters[i];
  });
}

const alpha = (n) => {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  return s || '0';
};
const roman = (n) => {
  if (n <= 0 || n > 3999) return String(n);
  const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
};
const TAMIL = ['', '௧', '௨', '௩', '௪', '௫', '௬', '௭', '௮', '௯'];
/** Traditional Tamil numerals, e.g. 12 is ௰௨. */
export const tamilNumber = (n) => {
  if (n <= 0 || n > 9999) return String(n);
  let s = '';
  for (const [v, sign] of [[1000, '௲'], [100, '௱'], [10, '௰']]) {
    const q = Math.floor(n / v);
    if (q) s += (q > 1 ? TAMIL[q] : '') + sign;
    n %= v;
  }
  return s + TAMIL[n];
};

export const NUMBER_STYLES = {
  outline: (n, i) => [String(n), alpha(n), roman(n)][i % 3],
  decimal: (n) => String(n),
  alpha: (n) => alpha(n),
  roman: (n) => roman(n),
  tamil: (n) => tamilNumber(n),
};

// ---- Positions and edits ------------------------------------------------
// A position is { b: block index, o: offset in its text }.

export const before = (p, q) => p.b < q.b || (p.b === q.b && p.o <= q.o);
export const ordered = (sel) => (before(sel.a, sel.f) ? [sel.a, sel.f] : [sel.f, sel.a]);
export const caret = (b, o) => ({ a: { b, o }, f: { b, o } });
export const collapsed = (sel) => sel.a.b === sel.f.b && sel.a.o === sel.f.o;

export function deleteRange(blocks, from, to) {
  const A = blocks[from.b];
  const B = blocks[to.b];
  const runs = [...sliceRuns(A.runs, 0, from.o), ...sliceRuns(B.runs, to.o)];
  let joined;
  if (isAtom(A)) joined = isAtom(B) ? para() : withRuns(B, sliceRuns(B.runs, to.o));
  else joined = withRuns(A, isLiteral(A) ? plain(runs.map((r) => r.x).join('')) : runs);
  return { blocks: [...blocks.slice(0, from.b), joined, ...blocks.slice(to.b + 1)], sel: caret(from.b, isAtom(A) ? 0 : from.o) };
}

export function insertText(blocks, pos, text, marks) {
  const b = blocks[pos.b];
  const m = isLiteral(b) ? {} : marks || marksAt(b.runs, pos.o);
  const next = blocks.slice();
  if (isAtom(b)) {
    next.splice(pos.b + 1, 0, para(text));
    return { blocks: next, sel: caret(pos.b + 1, text.length) };
  }
  next[pos.b] = withRuns(b, insertRuns(b.runs, pos.o, plain(text, m)));
  return { blocks: next, sel: caret(pos.b, pos.o + text.length) };
}

/** Enter. */
export function splitBlock(blocks, pos) {
  const b = blocks[pos.b];
  const next = blocks.slice();
  const text = textOf(b);
  if (isAtom(b)) {
    next.splice(pos.b + 1, 0, para());
    return { blocks: next, sel: caret(pos.b + 1, 0) };
  }
  if (isLiteral(b)) {
    // Enter on an empty last line leaves the block.
    if (pos.o === text.length && /(^|\n)$/.test(text) && text.length) {
      next[pos.b] = withRuns(b, plain(text.replace(/\n$/, '')));
      next.splice(pos.b + 1, 0, para());
      return { blocks: next, sel: caret(pos.b + 1, 0) };
    }
    return insertText(blocks, pos, '\n', {});
  }
  if (!text) {
    if (isList(b)) {
      next[pos.b] = b.i ? { ...b, i: b.i - 1 } : retype(b, 'p');
      return { blocks: next, sel: caret(pos.b, 0) };
    }
    if (b.t === 'quote' || isHeading(b)) {
      next[pos.b] = retype(b, 'p');
      return { blocks: next, sel: caret(pos.b, 0) };
    }
  }
  const left = cleanRuns(sliceRuns(b.runs, 0, pos.o));
  const right = cleanRuns(sliceRuns(b.runs, pos.o));
  if (pos.o === 0 && text) {
    // Enter at the start pushes the block down and leaves an empty one above.
    const above = { ...b, runs: [], o: undefined };
    if (isHeading(b)) Object.assign(above, { t: 'p' });
    if (above.t === 'todo') above.c = false;
    const below = { ...b };
    delete below.n;
    next.splice(pos.b, 1, above, below);
    return { blocks: next, sel: caret(pos.b + 1, 0) };
  }
  const tail = { ...b, runs: right, o: undefined };
  if (isHeading(b)) tail.t = 'p';
  if (b.t === 'todo') tail.c = false;
  delete tail.n;
  next.splice(pos.b, 1, { ...b, runs: left }, tail);
  return { blocks: next, sel: caret(pos.b + 1, 0) };
}

/** Backspace with the caret at the start of a block. */
export function backspaceAtStart(blocks, idx) {
  const b = blocks[idx];
  const prev = blocks[idx - 1];
  const next = blocks.slice();
  if (isList(b)) {
    next[idx] = b.i ? { ...b, i: b.i - 1 } : retype(b, 'p');
    return { blocks: next, sel: caret(idx, 0) };
  }
  if (b.t !== 'p' && !isAtom(b) && !(isLiteral(b) && lengthOf(b))) {
    next[idx] = retype(b, 'p');
    return { blocks: next, sel: caret(idx, 0) };
  }
  if (!prev) return null;
  if (prev.t === 'hr') {
    next.splice(idx - 1, 1);
    return { blocks: next, sel: caret(idx - 1, 0) };
  }
  if (isAtom(prev)) {
    // Before a table or picture, Backspace takes away an empty line, never the table itself.
    if (lengthOf(b)) return { blocks, sel: caret(idx, 0) };
    next.splice(idx, 1);
    return { blocks: next.length ? next : [para()], sel: caret(Math.max(0, idx - 1), 0) };
  }
  if (isLiteral(b) || (isLiteral(prev) && lengthOf(b))) return { blocks, sel: caret(idx - 1, lengthOf(prev)) };
  const at = lengthOf(prev);
  next.splice(idx - 1, 2, withRuns(prev, [...prev.runs, ...b.runs]));
  return { blocks: next, sel: caret(idx - 1, at) };
}

/** Forward delete with the caret at the end of a block. */
export function deleteAtEnd(blocks, idx) {
  const b = blocks[idx];
  const after = blocks[idx + 1];
  if (!after) return null;
  const next = blocks.slice();
  if (after.t === 'hr') {
    next.splice(idx + 1, 1);
    return { blocks: next, sel: caret(idx, lengthOf(b)) };
  }
  if (isAtom(after)) {
    if (lengthOf(b) || b.t !== 'p') return { blocks, sel: caret(idx, lengthOf(b)) };
    next.splice(idx, 1);
    return { blocks: next, sel: caret(idx, 0) };
  }
  if (!lengthOf(b) && b.t === 'p') {
    next.splice(idx, 1);
    return { blocks: next, sel: caret(idx, 0) };
  }
  if (isLiteral(b) !== isLiteral(after) && lengthOf(after)) return null;
  const at = lengthOf(b);
  next.splice(idx, 2, withRuns(b, [...b.runs, ...after.runs]));
  return { blocks: next, sel: caret(idx, at) };
}

const textBlocks = (blocks, from, to) => {
  const out = [];
  for (let k = from.b; k <= to.b; k++) if (!isAtom(blocks[k])) out.push(k);
  return out;
};

export function hasMark(blocks, from, to, k) {
  let any = false;
  for (const idx of textBlocks(blocks, from, to)) {
    const b = blocks[idx];
    if (isLiteral(b)) continue;
    const s = idx === from.b ? from.o : 0;
    const e = idx === to.b ? to.o : Infinity;
    for (const r of sliceRuns(b.runs, s, e)) {
      if (!r.x.trim()) continue;
      if (!r.m[k]) return false;
      any = true;
    }
  }
  return any;
}

export function setMark(blocks, from, to, k, value) {
  const next = blocks.slice();
  for (const idx of textBlocks(blocks, from, to)) {
    const b = blocks[idx];
    if (isLiteral(b)) continue;
    const s = idx === from.b ? from.o : 0;
    const e = idx === to.b ? to.o : lengthOf(b);
    if (e <= s) continue;
    next[idx] = withRuns(b, [
      ...sliceRuns(b.runs, 0, s),
      ...sliceRuns(b.runs, s, e).map((r) => ({ x: r.x, m: { ...r.m, [k]: value } })),
      ...sliceRuns(b.runs, e),
    ]);
  }
  return next;
}

export function clearFormatting(blocks, from, to) {
  let next = blocks;
  for (const k of MARKS) next = setMark(next, from, to, k, undefined);
  return next.map((b, k) => (k >= from.b && k <= to.b && b.t !== 'hr' && b.t !== 'raw' && b.t !== 'p' ? retype(b, 'p') : b));
}

/** Give the selected blocks a type; choosing the current type turns it off. */
export function setType(blocks, from, to, t) {
  const idx = textBlocks(blocks, from, to).filter((k) => blocks[k].t !== 'raw');
  const all = idx.length && idx.every((k) => blocks[k].t === t);
  const target = all ? 'p' : t;
  const next = blocks.slice();
  if (target === 'code' && idx.length > 1) {
    const text = idx.map((k) => textOf(blocks[k])).join('\n');
    next.splice(from.b, to.b - from.b + 1, { t: 'code', runs: plain(text) });
    return next;
  }
  for (const k of idx) next[k] = retype(blocks[k], target);
  if (all && t === 'code') {
    return next.flatMap((b, k) => (idx.includes(k) && /\n/.test(textOf(b)) ? textOf(b).split('\n').map((x) => para(x)) : [b]));
  }
  return next;
}

export function indentBlocks(blocks, from, to, by) {
  const next = blocks.slice();
  for (let k = from.b; k <= to.b; k++) {
    const b = next[k];
    if (!isList(b)) continue;
    const prev = next[k - 1];
    const max = isList(prev) ? (prev.i || 0) + 1 : 0;
    next[k] = { ...b, i: Math.max(0, Math.min(max, (b.i || 0) + by)) };
  }
  // Children of an outdented item come along.
  if (by < 0) {
    const base = blocks[to.b];
    for (let k = to.b + 1; k < next.length && isList(base) && isList(blocks[k]) && blocks[k].i > base.i; k++) {
      if (base.i > 0) next[k] = { ...blocks[k], i: blocks[k].i - 1 };
    }
  }
  return next;
}

/** An item and everything nested under it. */
export function subtreeEnd(blocks, k) {
  let e = k + 1;
  if (isList(blocks[k])) while (e < blocks.length && isList(blocks[e]) && blocks[e].i > blocks[k].i) e++;
  return e;
}

export function moveBlocks(blocks, from, to, dir) {
  const s = from.b;
  const e = subtreeEnd(blocks, to.b);
  const group = blocks.slice(s, e);
  if (dir < 0) {
    if (s === 0) return null;
    let p = s - 1;
    if (isList(blocks[s])) while (p > 0 && isList(blocks[p]) && blocks[p].i > blocks[s].i) p--;
    return { blocks: [...blocks.slice(0, p), ...group, ...blocks.slice(p, s), ...blocks.slice(e)], shift: p - s };
  }
  if (e >= blocks.length) return null;
  const n = subtreeEnd(blocks, e);
  return { blocks: [...blocks.slice(0, s), ...blocks.slice(e, n), ...group, ...blocks.slice(n)], shift: n - e };
}

/** The list around `idx`: siblings at the same level, each with its children. */
export function listAround(blocks, idx) {
  if (!isList(blocks[idx])) return null;
  const lv = blocks[idx].i || 0;
  let s = idx;
  while (s > 0 && isList(blocks[s - 1]) && (blocks[s - 1].i || 0) >= lv) s--;
  let e = idx + 1;
  while (e < blocks.length && isList(blocks[e]) && (blocks[e].i || 0) >= lv) e++;
  const items = [];
  for (let k = s; k < e;) {
    const n = Math.max(k + 1, subtreeEnd(blocks, k));
    items.push(blocks.slice(k, n));
    k = n;
  }
  return { s, e, items };
}

/** Order the list around `idx`. how: 'az' | 'za' | 'done' | 'reverse' */
export function sortList(blocks, idx, how) {
  const list = listAround(blocks, idx);
  if (!list || list.items.length < 2) return null;
  const first = list.items[0][0];
  const coll = new Intl.Collator(['en', 'ta'], { numeric: true, sensitivity: 'base' });
  const key = (it) => textOf(it[0]).trim();
  const items = list.items.slice();
  if (how === 'az') items.sort((a, b) => coll.compare(key(a), key(b)));
  if (how === 'za') items.sort((a, b) => coll.compare(key(b), key(a)));
  if (how === 'reverse') items.reverse();
  if (how === 'done') items.sort((a, b) => (a[0].c ? 1 : 0) - (b[0].c ? 1 : 0));
  // The starting number belongs to the list, not to whichever item was first.
  const flat = items.flat().map((b) => (b.n && b.t === 'number' && b.i === first.i ? (({ n, ...r }) => r)(b) : b));
  if (first.n && flat[0].t === 'number') flat[0] = { ...flat[0], n: first.n };
  return [...blocks.slice(0, list.s), ...flat, ...blocks.slice(list.e)];
}

export function insertBlocks(blocks, pos, add) {
  if (!add.length) return { blocks, sel: caret(pos.b, pos.o) };
  const b = blocks[pos.b];
  if (isLiteral(b) && !isAtom(b)) return insertText(blocks, pos, add.map(textOf).join('\n'), {});
  if (add.length === 1 && add[0].t === 'p' && !isAtom(b)) {
    const next = blocks.slice();
    next[pos.b] = withRuns(b, insertRuns(b.runs, pos.o, add[0].runs));
    return { blocks: next, sel: caret(pos.b, pos.o + lengthOf(add[0])) };
  }
  if (isAtom(b)) {
    const next = [...blocks.slice(0, pos.b + 1), ...add, ...blocks.slice(pos.b + 1)];
    return { blocks: next, sel: caret(pos.b + add.length, lengthOf(add[add.length - 1])) };
  }
  const left = cleanRuns(sliceRuns(b.runs, 0, pos.o));
  const right = cleanRuns(sliceRuns(b.runs, pos.o));
  const mid = add.map((x) => (isList(x) && isList(b) ? { ...x, i: (x.i || 0) + (b.i || 0) } : x));
  if (mid[0].t === 'p' && left.length) mid[0] = { ...b, runs: cleanRuns([...left, ...mid[0].runs]) };
  else if (left.length) mid.unshift({ ...b, runs: left });
  const last = mid[mid.length - 1];
  let end = lengthOf(last);
  if (right.length) {
    if (isAtom(last) || isLiteral(last)) {
      mid.push({ ...b, runs: right, o: undefined });
      end = 0;
    } else mid[mid.length - 1] = withRuns(last, [...last.runs, ...right]);
  }
  return { blocks: [...blocks.slice(0, pos.b), ...mid, ...blocks.slice(pos.b + 1)], sel: caret(pos.b + mid.length - 1, end) };
}

export function sliceBlocks(blocks, from, to) {
  return blocks.slice(from.b, to.b + 1).map((b, k) => {
    const s = k === 0 ? from.o : 0;
    const e = from.b + k === to.b ? to.o : Infinity;
    return { ...b, runs: cleanRuns(sliceRuns(b.runs, s, e)), o: undefined };
  });
}

export function countWords(blocks) {
  let words = 0;
  let chars = 0;
  for (const b of blocks) {
    const t = textOf(b);
    chars += t.replace(/\n/g, '').length;
    words += (t.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’\-\u200c\u200d]*/gu) || []).length;
  }
  return { words, chars };
}
