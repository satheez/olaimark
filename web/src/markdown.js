// Reading and writing Markdown.
//
// Two promises:
//  1. A file that is opened and not edited is never changed, byte for byte.
//     An edit rewrites only the blocks it touched. Each block remembers its
//     source text in `o`, and is written back verbatim while it is unchanged.
//  2. Anything the editor has no control for (tables, HTML, math, footnotes)
//     becomes a `raw` block that shows its source and is written back as is.

import { MARKS, cleanRuns, isList, ordinals, para, plain, textOf, isLiteral } from './model.js';
import { isImageLine, parseImage, parseTable } from './table.js';

const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*)|[ \t]*)$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*([^`]*)$/;
const ANY_FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;
const HEAD = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/;
const HR = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const HTML = /^ {0,3}<(?:!--|\/?[a-zA-Z][a-zA-Z0-9-]*(?:[ \t>\/]|$)|[?!])/;
const INLINE_HTML = /^ {0,3}<\/?(?:u|b|i|s|em|strong|del|mark|br|code|span|a|kbd|sub|sup|small)\b/i;
const TABLE_RULE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const DEFINITION = /^ {0,3}\[[^\]]+\]:/;
const FRONT = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
const blank = (l) => /^[ \t]*$/.test(l);
const width = (ws) => [...ws].reduce((n, c) => n + (c === '\t' ? 4 - (n % 4) : 1), 0);
const isHtml = (l) => HTML.test(l) && !INLINE_HTML.test(l);

/** Does this line start something other than a paragraph? */
function startsBlock(line, next) {
  return HEAD.test(line) || FENCE.test(line) || HR.test(line) || QUOTE.test(line) || isHtml(line) ||
    /^[ \t]*[-*+][ \t]+\S/.test(line) || /^[ \t]*1[.)][ \t]+\S/.test(line) || /^[ \t]*\$\$/.test(line) ||
    (line.includes('|') && next !== undefined && next.includes('|') && TABLE_RULE.test(next));
}

// ---- Blocks --------------------------------------------------------------

let nextId = 1;
const signature = (b) => JSON.stringify([b.t, b.i || 0, !!b.c, b.n || 0, b.lang || '', b.runs]);

export function parse(source) {
  let text = source;
  const bom = text.startsWith('\ufeff');
  if (bom) text = text.slice(1);
  const crlf = /\r\n/.test(text) && !/[^\r]\n/.test(text);
  if (crlf) text = text.replace(/\r\n/g, '\n');

  let front = '';
  const fm = FRONT.exec(text);
  if (fm && /^[\w .-]+:/m.test(fm[1]) && fm[1].split('\n').every((l) => blank(l) || /^(?:[ \t]|-|#|[\w .-]+:)/.test(l))) {
    front = fm[0];
    text = text.slice(front.length);
    if (text.startsWith('\n')) {
      front += '\n';
      text = text.slice(1);
    }
  }

  const lines = text.split('\n');
  let end = '';
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
    end = '\n';
  }
  const chunks = chunk(lines);

  const blocks = [];
  let at = 0; // the first line not yet accounted for
  let prevId = 0;
  for (const c of chunks) {
    let sep = blocks.length ? '\n' : '';
    for (let k = at; k < c.s; k++) sep += lines[k] + '\n';
    const raw = lines.slice(c.s, c.e).join('\n');
    const b = c.b;
    b.o = { id: nextId++, raw, t: b.t, sep, prev: prevId };
    prevId = b.o.id;
    at = c.e;
    blocks.push(b);
  }
  let tail = end;
  if (at < lines.length) tail = (blocks.length ? '\n' : '') + lines.slice(at).join('\n') + end;
  if (!blocks.length) blocks.push(para());

  // Nesting is limited by the item above, the same as while editing.
  blocks.forEach((b, k) => {
    if (!isList(b)) return;
    const p = blocks[k - 1];
    b.i = Math.min(b.i, isList(p) ? p.i + 1 : 0);
  });
  let seen = null;
  blocks.forEach((b, k) => {
    // Only the first item of a list carries a starting number.
    if (b.t !== 'number') return;
    seen = null;
    for (let j = k - 1; j >= 0 && isList(blocks[j]) && blocks[j].i >= b.i; j--) {
      if (blocks[j].i === b.i) { seen = blocks[j]; break; }
    }
    if (seen?.t === 'number' || b.n === 1) delete b.n;
  });
  const ord = ordinals(blocks);
  blocks.forEach((b, k) => {
    if (!b.o) return;
    b.o.sig = signature(b);
    b.o.had = !!textOf(b);
    b.o.ord = ord[k];
  });
  return { front, blocks, tail: text ? tail : undefined, bom, crlf };
}

function chunk(lines) {
  const out = [];
  const push = (s, e, b) => out.push({ s, e, b });
  let stack = []; // open list levels: { indent, content }
  let inList = false;
  let k = 0;

  while (k < lines.length) {
    const line = lines[k];

    if (blank(line)) {
      let e = k;
      while (e < lines.length && blank(lines[e])) e++;
      // One blank line separates blocks. Any more are empty paragraphs.
      for (let j = out.length ? k + 1 : k; j < e; j++) {
        push(j, j + 1, para());
        stack = [];
        inList = false;
      }
      k = e;
      continue;
    }

    const ws = width(/^[ \t]*/.exec(line)[0]);
    const li = LIST.exec(line);

    if (li && !HR.test(line) && (inList || ws < 4)) {
      const indent = width(li[1]);
      while (stack.length && indent < stack[stack.length - 1].indent + 2 && stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
      if (stack.length && indent < stack[stack.length - 1].indent + 2) stack.pop();
      const level = stack.length;
      const gap = li[3] ? Math.min(width(li[3]), 4) : 1;
      stack.push({ indent, content: indent + li[2].length + gap });
      const num = /\d/.test(li[2]);
      const b = { t: num ? 'number' : 'bullet', i: level };
      let body = li[4] || '';
      if (num) {
        const n = parseInt(li[2], 10);
        b.n = n;
        if (li[2].endsWith(')')) b.d = ')';
      } else {
        if (li[2] !== '-') b.m = li[2];
        const todo = /^\[([ xX])\](?:[ \t]+|$)/.exec(body);
        if (todo) {
          b.t = 'todo';
          b.c = todo[1] !== ' ';
          body = body.slice(todo[0].length);
        }
      }
      let e = k + 1;
      const parts = [body];
      while (e < lines.length && body && !blank(lines[e]) && !LIST.test(lines[e]) && !ANY_FENCE.test(lines[e]) &&
             !startsBlock(lines[e].replace(/^[ \t]+/, ''), lines[e + 1])) {
        parts.push(lines[e].replace(/^[ \t]+/, ''));
        e++;
      }
      b.runs = inline(parts.join('\n'));
      push(k, e, b);
      if (parts.length > 1 && isSoft(parts)) b.soft = true;
      inList = true;
      k = e;
      continue;
    }

    // Anything else nested in a list item is kept as source.
    if (inList && ws >= 2 && stack.length && ws >= stack[0].content) {
      let e = k + 1;
      const fence = ANY_FENCE.exec(line);
      if (fence) {
        while (e < lines.length && !lines[e].trim().startsWith(fence[1])) e++;
        e = Math.min(e + 1, lines.length);
      } else {
        while (e < lines.length && !blank(lines[e]) && !LIST.test(lines[e]) && !ANY_FENCE.test(lines[e])) e++;
      }
      push(k, e, { t: 'raw', runs: plain(lines.slice(k, e).join('\n')) });
      k = e;
      continue;
    }
    stack = [];
    inList = false;

    const fence = FENCE.exec(line);
    if (fence) {
      let e = k + 1;
      const close = new RegExp(`^ {0,3}${fence[2][0]}{${fence[2].length},}[ \\t]*$`);
      while (e < lines.length && !close.test(lines[e])) e++;
      const strip = new RegExp(`^ {0,${fence[1].length}}`);
      const body = lines.slice(k + 1, e).map((l) => l.replace(strip, '')).join('\n');
      const b = { t: 'code', runs: plain(body) };
      if (fence[3].trim()) b.lang = fence[3].trim();
      if (e >= lines.length) b.unclosed = true;
      e = Math.min(e + 1, lines.length);
      push(k, e, b);
      k = e;
      continue;
    }

    const raw = (e) => {
      push(k, e, { t: 'raw', runs: plain(lines.slice(k, e).join('\n')) });
      k = e;
    };
    const toBlank = () => {
      let e = k + 1;
      while (e < lines.length && !blank(lines[e])) e++;
      return e;
    };

    if (ws >= 4) {
      let e = k + 1;
      while (e < lines.length && !blank(lines[e]) && width(/^[ \t]*/.exec(lines[e])[0]) >= 4) e++;
      raw(e);
      continue;
    }
    if (/^ {0,3}\$\$/.test(line)) {
      let e = k + 1;
      if (!/\$\$[ \t]*$/.test(line.trim().slice(2))) while (e < lines.length && !/\$\$[ \t]*$/.test(lines[e])) e++;
      else e--;
      raw(Math.min(e + 1, lines.length));
      continue;
    }
    if (/^ {0,3}<!--/.test(line)) {
      let e = k;
      while (e < lines.length && !lines[e].includes('-->')) e++;
      raw(Math.min(e + 1, lines.length));
      continue;
    }
    if (isHtml(line) || DEFINITION.test(line)) {
      raw(toBlank());
      continue;
    }
    if (line.includes('|') && k + 1 < lines.length && lines[k + 1].includes('|') && TABLE_RULE.test(lines[k + 1])) {
      // A table: shown as a grid, kept as written until it is edited.
      const e = toBlank();
      push(k, e, { t: 'raw', w: 'table', src: lines.slice(k, e).join('\n'), runs: [] });
      k = e;
      continue;
    }
    if (isImageLine(line) && (k + 1 >= lines.length || blank(lines[k + 1]))) {
      // A picture on a line of its own.
      push(k, k + 1, { t: 'raw', w: 'img', src: line.trim(), runs: [] });
      k++;
      continue;
    }

    const head = HEAD.exec(line);
    if (head) {
      push(k, k + 1, { t: 'h' + head[1].length, runs: inline(head[2] || '') });
      k++;
      continue;
    }
    if (HR.test(line)) {
      push(k, k + 1, { t: 'hr', runs: [] });
      k++;
      continue;
    }

    if (QUOTE.test(line)) {
      let e = k + 1;
      while (e < lines.length && (QUOTE.test(lines[e]) ||
        (!blank(lines[e]) && !blank(lines[e - 1].replace(QUOTE, '')) && !startsBlock(lines[e], lines[e + 1]) && !LIST.test(lines[e])))) e++;
      const inner = lines.slice(k, e).map((l) => l.replace(QUOTE, ''));
      const complex = inner.some((l, j) => !blank(l) && (startsBlock(l, inner[j + 1]) || LIST.test(l) || /^(?: {4}|\t)/.test(l) ||
        DEFINITION.test(l) || (/^ {0,3}(?:=+|-+)[ \t]*$/.test(l) && j > 0 && !blank(inner[j - 1]))));
      if (complex) {
        raw(e);
        continue;
      }
      let any = false;
      for (let j = 0; j < inner.length;) {
        if (blank(inner[j])) { j++; continue; }
        let q = j;
        while (q < inner.length && !blank(inner[q])) q++;
        const parts = inner.slice(j, q).map((l) => l.replace(/^[ \t]+/, ''));
        const b = { t: 'quote', runs: inline(parts.join('\n')) };
        if (parts.length > 1 && isSoft(parts)) b.soft = true;
        push(k + j, k + q, b);
        any = true;
        j = q;
      }
      if (!any) push(k, e, { t: 'quote', runs: [] });
      k = e;
      continue;
    }

    // A paragraph, or an underlined heading.
    let e = k + 1;
    let under = null;
    while (e < lines.length && !blank(lines[e])) {
      under = /^ {0,3}(=+|-+)[ \t]*$/.exec(lines[e]);
      if (under || startsBlock(lines[e], lines[e + 1])) break;
      e++;
    }
    const parts = lines.slice(k, e).map((l) => l.replace(/^[ \t]+/, ''));
    if (under) {
      push(k, e + 1, { t: under[1][0] === '=' ? 'h1' : 'h2', runs: inline(parts.join(' ')) });
      k = e + 1;
      continue;
    }
    const b = { t: 'p', runs: inline(parts.join('\n')) };
    if (parts.length > 1 && isSoft(parts)) b.soft = true;
    push(k, e, b);
    k = e;
  }
  return out;
}

const isSoft = (parts) => !parts.slice(0, -1).some((l) => / {2}$|\\$/.test(l));

// ---- Inline --------------------------------------------------------------

const PUNCT = /[\p{P}\p{S}]/u;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const TAG = { u: 'u', b: 'b', strong: 'b', i: 'i', em: 'i', s: 's', del: 's', mark: 'h' };
const URL = /^https?:\/\/[^\s<>]+/i;

function bareUrl(src, at) {
  const prev = src[at - 1];
  if (prev && /[\p{L}\p{N}_/]/u.test(prev)) return null;
  const m = URL.exec(src.slice(at));
  if (!m) return null;
  let u = m[0];
  for (;;) {
    const t = u.replace(/[.,;:!?'"*_~=`\]\\|]+$/, '');
    const open = (t.match(/\(/g) || []).length;
    const close = (t.match(/\)/g) || []).length;
    const v = t.endsWith(')') && close > open ? t.slice(0, -1) : t;
    if (v === u) break;
    u = v;
  }
  return /^https?:\/\/[^/]/i.test(u) ? u : null;
}

function linkAt(src, at) {
  // src[at] is "[". Find the matching "]" and a "(destination)".
  let depth = 0;
  let k = at;
  for (; k < src.length; k++) {
    const c = src[k];
    if (c === '\\') { k++; continue; }
    if (c === '`') {
      const run = /^`+/.exec(src.slice(k))[0];
      const close = src.indexOf(run, k + run.length);
      k = close > 0 ? close + run.length - 1 : k + run.length - 1;
      continue;
    }
    if (c === '[') depth++;
    if (c === ']' && --depth === 0) break;
  }
  if (k >= src.length || src[k + 1] !== '(') return null;
  const m = /^\([ \t]*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:[ \t]+"((?:[^"\\]|\\.)*)")?[ \t]*\)/.exec(src.slice(k + 1));
  if (!m) return null;
  const un = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  return { text: src.slice(at + 1, k), href: un(m[1] ?? m[2] ?? ''), title: m[3] ? un(m[3]) : '', end: k + 1 + m[0].length };
}

/** Indents are kept in the file as fixed spaces, which Markdown doesn't strip. Here they are ordinary ones. */
const unpad = (runs) => {
  let start = true;
  return runs.map((r) => {
    let x = '';
    for (const c of r.x) {
      x += start && c === '\u00a0' ? ' ' : c;
      start = c === '\n' || (start && (c === '\u00a0' || c === ' '));
    }
    return { x, m: r.m };
  });
};

export const NOTE = 'note:';
const WIKI = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/;

export const inline = (src) => unpad(inlineRuns(src));

function inlineRuns(src, inLink = false) {
  src = src.replace(/[ \t]+$/, '');
  const nodes = [];
  let buf = '';
  const flush = () => { if (buf) nodes.push({ x: buf, m: {} }); buf = ''; };
  let k = 0;
  while (k < src.length) {
    const c = src[k];
    if (c === '\\' && k + 1 < src.length) {
      if (src[k + 1] === '\n') { buf += '\n'; k += 2; continue; }
      if (ESCAPABLE.test(src[k + 1])) { buf += src[k + 1]; k += 2; continue; }
    }
    if (c === ' ' || c === '\t') {
      const m = /^[ \t]+\n/.exec(src.slice(k));
      if (m) { buf += '\n'; k += m[0].length; continue; }
    }
    if (c === '`') {
      const run = /^`+/.exec(src.slice(k))[0];
      const re = new RegExp('(?<!`)' + run + '(?!`)', 'g');
      re.lastIndex = k + run.length;
      const m = re.exec(src);
      if (m) {
        let code = src.slice(k + run.length, m.index).replace(/\n/g, ' ');
        if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
        flush();
        nodes.push({ x: code, m: { c: true } });
        k = m.index + run.length;
      } else { buf += run; k += run.length; }
      continue;
    }
    if (c === '<') {
      const auto = /^<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+)>/i.exec(src.slice(k));
      if (auto && !inLink) {
        flush();
        nodes.push({ x: auto[1], m: { a: auto[1] } });
        k += auto[0].length;
        continue;
      }
      const tag = /^<(\/?)(u|b|strong|i|em|s|del|mark)>/i.exec(src.slice(k));
      if (tag) {
        flush();
        nodes.push({ x: tag[0], m: {}, tag: TAG[tag[2].toLowerCase()], close: !!tag[1] });
        k += tag[0].length;
        continue;
      }
    }
    if (c === '!' && src[k + 1] === '[') {
      const w = WIKI.exec(src.slice(k + 1));
      if (w) { buf += `!${w[0]}`; k += w[0].length + 1; continue; }
      const l = linkAt(src, k + 1);
      if (l) { buf += src.slice(k, l.end); k = l.end; continue; }
    }
    if (c === '[' && src[k + 1] === '[' && !inLink) {
      const w = WIKI.exec(src.slice(k));
      if (w && w[1].trim() === w[1]) {
        flush();
        const a = NOTE + w[1];
        nodes.push({ kids: (w[2] ? inlineRuns(w[2], true) : [{ x: w[1], m: {} }]).map((r) => ({ x: r.x, m: { ...r.m, a } })), m: {} });
        k += w[0].length;
        continue;
      }
    }
    if (c === '[' && !inLink) {
      const l = linkAt(src, k);
      if (l && l.text && l.href && !/!\[/.test(l.text.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, ''))) {
        flush();
        const a = l.title ? `${l.href}\n${l.title}` : l.href;
        nodes.push({ kids: inlineRuns(l.text, true).map((r) => ({ x: r.x, m: { ...r.m, a } })), m: {} });
        k = l.end;
        continue;
      }
    }
    if ((c === 'h' || c === 'H') && !inLink) {
      const u = bareUrl(src, k);
      if (u) {
        flush();
        nodes.push({ x: u, m: { a: u } });
        k += u.length;
        continue;
      }
    }
    if (c === '*' || c === '_' || c === '~' || c === '=') {
      let n = 1;
      while (src[k + n] === c) n++;
      if ((c === '~' || c === '=') && n !== 2) { buf += c.repeat(n); k += n; continue; }
      const prev = k ? String.fromCodePoint(src.codePointAt(k - 1 - (/[\udc00-\udfff]/.test(src[k - 1]) ? 1 : 0))) : ' ';
      const next = k + n < src.length ? String.fromCodePoint(src.codePointAt(k + n)) : ' ';
      const ws = (x) => /\s/.test(x);
      const left = !ws(next) && (!PUNCT.test(next) || ws(prev) || PUNCT.test(prev));
      const right = !ws(prev) && (!PUNCT.test(prev) || ws(next) || PUNCT.test(next));
      flush();
      nodes.push({
        ch: c, n, len: n, m: {},
        open: c === '_' ? left && (!right || PUNCT.test(prev)) : left,
        shut: c === '_' ? right && (!left || PUNCT.test(next)) : right,
      });
      k += n;
      continue;
    }
    buf += c;
    k++;
  }
  flush();

  const mark = (from, to, key) => {
    for (let j = from + 1; j < to; j++) {
      nodes[j].m = { ...nodes[j].m, [key]: true };
      if (nodes[j].kids) nodes[j].kids.forEach((r) => { r.m = { ...r.m, [key]: true }; });
    }
  };

  // HTML style tags pair up first, then emphasis between them.
  nodes.forEach((nd, j) => {
    if (!nd.tag || nd.close || nd.used) return;
    let depth = 0;
    for (let q = j + 1; q < nodes.length; q++) {
      if (nodes[q].tag !== nd.tag) continue;
      if (!nodes[q].close) depth++;
      else if (depth-- === 0) {
        mark(j, q, nd.tag);
        nd.used = nodes[q].used = true;
        break;
      }
    }
  });

  // The CommonMark delimiter algorithm.
  const open = [];
  for (let j = 0; j < nodes.length; j++) {
    const c = nodes[j];
    if (!c.ch) continue;
    if (c.shut) {
      while (c.n > 0) {
        let o = open.length - 1;
        for (; o >= 0; o--) {
          const d = nodes[open[o]];
          if (d.ch !== c.ch) continue;
          if ((c.ch === '*' || c.ch === '_') && (d.shut || c.open) && (d.len + c.len) % 3 === 0 && (d.len % 3 || c.len % 3)) continue;
          break;
        }
        if (o < 0) break;
        const d = nodes[open[o]];
        const use = c.ch === '~' || c.ch === '=' ? 2 : d.n >= 2 && c.n >= 2 ? 2 : 1;
        mark(open[o], j, c.ch === '~' ? 's' : c.ch === '=' ? 'h' : use === 2 ? 'b' : 'i');
        d.n -= use;
        c.n -= use;
        open.length = d.n ? o + 1 : o;
      }
    }
    if (c.n > 0 && c.open) open.push(j);
  }

  const runs = [];
  for (const nd of nodes) {
    if (nd.kids) runs.push(...nd.kids);
    else if (nd.ch) { if (nd.n) runs.push({ x: nd.ch.repeat(nd.n), m: nd.m }); } else if (!nd.used) runs.push({ x: nd.x, m: nd.m });
  }
  return cleanRuns(runs);
}

/** Text as the file can hold it: no styled edges of white space, no stray indents. */
export function canonRuns(runs, oneLine = false) {
  let rs = cleanRuns(runs.map((r) => ({ x: r.x.replace(/\r/g, ''), m: r.m })));
  const text = rs.map((r) => r.x).join('');
  const marks = [];
  rs.forEach((r) => { for (const _ of r.x.split('')) marks.push(r.m); });
  let chars = text.split('');
  if (oneLine) chars = chars.map((c) => (c === '\n' ? ' ' : c));

  const keep = chars.map(() => true);
  for (let s = 0; s <= chars.length;) {
    let e = s;
    while (e < chars.length && chars[e] !== '\n') e++;
    let q = e;
    while (q > s && /[ \t]/.test(chars[q - 1]) && !marks[q - 1].c) keep[--q] = false;
    for (let p = s; p < q && /[ \t]/.test(chars[p]) && !marks[p].c; p++) chars[p] = '\u00a0';
    s = e + 1;
  }
  let out = [];
  chars.forEach((c, j) => { if (keep[j]) out.push({ c, m: marks[j] }); });
  out = out.filter((q, j) => q.c !== '\n' || j === 0 || out[j - 1].c !== '\n');
  while (out.length && out[out.length - 1].c === '\n') out.pop();
  while (out.length && out[0].c === '\n') out.shift();
  for (const k of MARKS) {
    if (k === 'c') continue;
    for (let s = 0; s < out.length;) {
      const v = out[s].m[k];
      let e = s + 1;
      while (e < out.length && out[e].m[k] === v) e++;
      if (v) {
        const drop = (j) => { out[j] = { c: out[j].c, m: { ...out[j].m, [k]: undefined } }; };
        let a = s;
        let z = e;
        while (a < z && /\s/.test(out[a].c) && !out[a].m.c) drop(a++);
        while (z > a && /\s/.test(out[z - 1].c) && !out[z - 1].m.c) drop(--z);
      }
      s = e;
    }
  }
  return cleanRuns(out.map(({ c, m }) => ({ x: m.c && c === '\n' ? ' ' : c, m })));
}

const FENCES = [{ b: ['**', '**'], i: ['*', '*'], u: ['<u>', '</u>'], s: ['~~', '~~'], h: ['==', '=='] },
  { b: ['<strong>', '</strong>'], i: ['<em>', '</em>'], u: ['<u>', '</u>'], s: ['<del>', '</del>'], h: ['<mark>', '</mark>'] }];

/** level 0: as readable as possible. 1: escaped. 2: escaped, with HTML tags for styles. */
export function inlineSource(runs, level, hard = true) {
  const tags = FENCES[level === 2 ? 1 : 0];
  const esc = (x) => {
    if (!level) return x;
    const safe = x.replace(/[\\`*_~=[\]<]/g, '\\$&').replace(/(https?):/gi, '$1\\:').replace(/!$/, '\\!');
    return safe.split('\n').map((l, j) => (j || !out || out.endsWith('\n') ? guardLine(l) : l)).join('\n');
  };
  let out = '';
  const stack = [];
  const shut = () => {
    const k = stack.pop();
    if (k.k === 'a') {
      const [href, title] = k.v.split('\n');
      const body = out.slice(k.at);
      if (href.startsWith(NOTE) && !/[[\]|\n]/.test(body) && !/[[\]|]/.test(href)) {
        const name = href.slice(NOTE.length);
        out = `${out.slice(0, k.at)}[[${name}${body === name ? '' : `|${body}`}]]`;
        return;
      }
      if (body === href && bareUrl(href, 0) === href && k.bare) return;
      const dest = /[\s()<>\\]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
      out = `${out.slice(0, k.at)}[${body}](${dest}${title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : ''})`;
    } else out += tags[k.k][1];
  };
  runs.forEach((r, idx) => {
    while (stack.some((s) => (r.m[s.k] || '') !== s.v)) shut();
    const reach = (k) => {
      let n = idx;
      while (n < runs.length && (runs[n].m[k] || '') === (r.m[k] || '')) n++;
      return n;
    };
    const add = MARKS.filter((k) => k !== 'c' && r.m[k] && !stack.some((s) => s.k === k)).sort((a, b) => reach(b) - reach(a));
    for (const k of add) {
      if (k === 'a') stack.push({ k, v: r.m.a, at: out.length, bare: level === 0 || r.x === r.m.a });
      else {
        stack.push({ k, v: r.m[k], at: out.length });
        out += tags[k][0];
      }
    }
    if (r.m.c) {
      const longest = Math.max(0, ...(r.x.match(/`+/g) || []).map((s) => s.length));
      const f = '`'.repeat(longest + 1);
      const pad = /^`|`$/.test(r.x) || (/^ .* $/.test(r.x) && r.x.trim()) ? ' ' : '';
      out += f + pad + r.x + pad + f;
    } else if (r.m.a && r.x === r.m.a && bareUrl(r.x, 0) === r.x) out += r.x;
    else out += esc(r.x);
  });
  while (stack.length) shut();
  return hard ? out.replace(/\n/g, '  \n') : out;
}

const LINE_START = /^(?:#{1,6}(?:[ \t]|$)|[-+*](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|>|`{3}|~{3}|=+[ \t]*$|-+[ \t]*$|\||<|\$\$|\[[^\]]+\]:)/;
const guardLine = (l) => {
  if (/^\d{1,9}[.)](?:[ \t]|$)/.test(l)) return l.replace(/^(\d+)/, '$1\\');
  return /^[#\-+>|$]/.test(l) ? '\\' + l : l;
};

/** The source of one block, without list indentation. */
export function blockSource(b, opts = {}) {
  const { ord = 1, indent = '' } = opts;
  if (b.t === 'hr') return '---';
  if (b.src !== undefined) return b.src;
  if (b.t === 'raw') return textOf(b);
  if (b.t === 'code') {
    const text = textOf(b);
    const longest = Math.max(2, ...(text.match(/`+/g) || []).map((s) => s.length));
    const f = '`'.repeat(longest + 1);
    return `${f}${(b.lang || '').replace(/`/g, '')}\n${text ? text + '\n' : ''}${f}`;
  }
  const heading = /^h[1-6]$/.test(b.t);
  const runs = canonRuns(b.runs, heading);
  const want = JSON.stringify(unpad(runs));

  const wrap = (body) => {
    if (heading) return (`${'#'.repeat(+b.t[1])} ${body}`).trimEnd();
    if (b.t === 'quote') return body.split('\n').map((l) => `> ${l}`.trimEnd() + (/ {2}$/.test(l) ? '  ' : '')).join('\n');
    if (!isList(b)) return body;
    const marker = b.t === 'number' ? `${ord}${b.d || '.'} ` : `${b.m || '-'} `;
    const box = b.t === 'todo' ? (b.c ? '[x] ' : '[ ] ') : '';
    const pad = indent + ' '.repeat(marker.length);
    return indent + marker + box + body.split('\n').map((l, j) => (j ? pad + l : l)).join('\n');
  };

  for (const level of [0, 1, 2]) {
    let body = inlineSource(runs, level, !b.soft);
    if (level === 0 && (isList(b) || b.t === 'quote') && LINE_START.test(body)) continue;
    if (level && heading) body = body.replace(/(^|[^\\])#$/, '$1\\#');
    const src = wrap(body);
    if (!runs.length || level === 2) return src;
    // Read it back: keep the most readable form that means the same thing.
    const back = chunk(src.slice(indent.length).split('\n'));
    if (back.length === 1 && back[0].b.t === b.t && JSON.stringify(back[0].b.runs) === want) return src;
  }
}

const family = (b) => (b.t === 'number' ? 'n' + (b.d || '.') : 'b' + (b.m || '-'));
const isEmpty = (b) => (b.t === 'p' || b.t === 'raw') && !textOf(b);

export function serialize(doc) {
  const { blocks } = doc;
  const ord = ordinals(blocks);
  let out = '';
  let prev = null;
  let prevRaw = true;
  let cols = []; // open list levels as written: { indent, content, fam }

  blocks.forEach((b, k) => {
    const o = b.o;
    if (!isList(b)) { if (b.t !== 'raw') cols = []; } else cols.length = Math.min(cols.length, b.i + 1);

    const follows = o && (prev ? prev.o && o.prev === prev.o.id : o.prev === 0);
    let useRaw = o && o.t === b.t && o.sig === signature(b) && (o.ord ?? null) === (ord[k] ?? null) &&
      !(b.unclosed && k < blocks.length - 1);
    let indent = '';
    if (isList(b)) {
      const parent = b.i ? cols[b.i - 1] : null;
      const beside = cols[b.i];
      if (useRaw && !(follows && prevRaw)) {
        const ws = width(/^[ \t]*/.exec(o.raw)[0]);
        const ok = (parent ? ws >= parent.content && ws < parent.content + 4 : ws < 2) && !(beside && ws > beside.indent + 1);
        if (!ok) useRaw = false;
      }
      indent = ' '.repeat(parent ? parent.content : 0);
    }
    const src = useRaw ? o.raw : blockSource(b, { ord: ord[k], indent });

    if (k === 0) out = follows ? o.sep : '';
    else {
      const sibling = isList(b) ? cols[b.i] : null;
      let sep;
      if (isEmpty(prev)) sep = '\n';
      else if (isEmpty(b)) sep = '\n\n';
      else if (isList(b) && isList(prev)) sep = sibling && sibling.fam !== family(b) ? '\n\n' : '\n';
      else if (b.t === 'quote' && prev.t === 'quote') sep = '\n>\n';
      else sep = '\n\n';
      const intact = follows && prev.o.t === prev.t && o.t === b.t && !!textOf(prev) === prev.o.had;
      if (intact && !!textOf(b) === o.had) sep = o.sep;
      out += sep;
    }
    out += src;

    if (isList(b)) {
      const m = LIST.exec(src.split('\n')[0]);
      const ind = width(m[1]);
      cols[b.i] = { indent: ind, content: ind + m[2].length + (m[3] ? Math.min(width(m[3]), 4) : 1), fam: family(b) };
    }
    prev = b;
    prevRaw = useRaw;
  });

  // A note that begins with a divider must not be mistaken for front matter.
  let text = !doc.front && !(blocks[0].o && blocks.every((b) => b.o)) && FRONT.test(out) ? out.replace(/^---/, '***') : out;
  const empty = blocks.length === 1 && isEmpty(blocks[0]);
  text += doc.tail ?? (empty ? '' : '\n');
  text = (doc.front || '') + text;
  if (doc.crlf) text = text.replace(/\n/g, '\r\n');
  return (doc.bom ? '\ufeff' : '') + text;
}

// ---- Plain text files ----------------------------------------------------

export function parsePlain(source) {
  const bom = source.startsWith('\ufeff');
  let text = bom ? source.slice(1) : source;
  const crlf = /\r\n/.test(text) && !/[^\r]\n/.test(text);
  if (crlf) text = text.replace(/\r\n/g, '\n');
  const tail = text.endsWith('\n') ? '\n' : '';
  const none = !text;
  if (tail) text = text.slice(0, -1);
  return { plain: true, front: '', blocks: text.split('\n').map((l) => para(l)), tail: none ? undefined : tail, bom, crlf };
}

export function serializePlain(doc) {
  let text = doc.blocks.map(textOf).join('\n');
  text += doc.tail ?? (text ? '\n' : '');
  if (doc.crlf) text = text.replace(/\n/g, '\r\n');
  return (doc.bom ? '\ufeff' : '') + text;
}

export const read = (source, plainText) => (plainText ? parsePlain(source) : parse(source));
export const write = (doc) => (doc.plain ? serializePlain(doc) : serialize(doc));

// ---- Other text forms ----------------------------------------------------

/** Lines of plain text to blocks: list markers are understood, styles are not. */
export function fromPlainText(text, literal = false) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  if (literal || lines.length === 1) return lines.map((l) => para(l));
  const stack = [];
  return lines.map((l) => {
    const m = LIST.exec(l) || /^([ \t]*)([•◦▪‣·–])(?:([ \t]+)(.*))$/.exec(l);
    if (!m || HR.test(l)) {
      stack.length = 0;
      const h = /^(#{1,3})[ \t]+(.+)$/.exec(l);
      return h ? { t: 'h' + h[1].length, runs: plain(h[2]) } : para(l);
    }
    const ind = width(m[1]);
    while (stack.length && ind <= stack[stack.length - 1]) stack.pop();
    const i = stack.length;
    stack.push(ind);
    let body = m[4] || '';
    if (/\d/.test(m[2])) {
      const n = parseInt(m[2], 10);
      return { t: 'number', i, ...(n > 1 ? { n } : {}), runs: plain(body) };
    }
    const td = /^\[([ xX]?)\][ \t]+/.exec(body);
    if (td) return { t: 'todo', i, c: /x/i.test(td[1]), runs: plain(body.slice(td[0].length)) };
    return { t: 'bullet', i, runs: plain(body) };
  }).map((b, k, all) => {
    if (b.t === 'number' && b.n && all[k - 1]?.t === 'number' && all[k - 1].i === b.i) delete b.n;
    return b;
  });
}

export function toPlainText(blocks) {
  if (blocks.length === 1) return textOf(blocks[0]);
  const ord = ordinals(blocks);
  return blocks.map((b, k) => {
    const pad = '  '.repeat(b.i || 0);
    if (b.t === 'hr') return '---';
    if (b.src !== undefined) return b.w === 'img' ? (parseImage(b.src)?.alt || '') : b.src;
    if (b.t === 'bullet') return `${pad}- ${textOf(b)}`;
    if (b.t === 'number') return `${pad}${ord[k]}. ${textOf(b)}`;
    if (b.t === 'todo') return `${pad}- [${b.c ? 'x' : ' '}] ${textOf(b)}`;
    return textOf(b);
  }).join('\n');
}

const h = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const safeHref = (a) => {
  const u = a.split('\n')[0];
  return /^(https?:|mailto:)/i.test(u) ? u : '';
};
const runHtml = (r) => {
  let s = h(r.x).replace(/\n/g, '<br>');
  if (r.m.c) s = `<code>${s}</code>`;
  if (r.m.h) s = `<mark>${s}</mark>`;
  if (r.m.s) s = `<s>${s}</s>`;
  if (r.m.u) s = `<u>${s}</u>`;
  if (r.m.i) s = `<em>${s}</em>`;
  if (r.m.b) s = `<strong>${s}</strong>`;
  if (r.m.a && safeHref(r.m.a)) s = `<a href="${h(safeHref(r.m.a))}">${s}</a>`;
  return s;
};

/** Semantic HTML, for the clipboard and for printing. */
export function toHtml(blocks) {
  let out = '';
  const open = [];
  const shut = (n) => { while (open.length > n) out += `</li></${open.pop()}>`; };
  const ord = ordinals(blocks);
  blocks.forEach((b, k) => {
    const body = b.runs.map(runHtml).join('');
    if (!isList(b)) {
      shut(0);
      if (b.t === 'hr') out += '<hr>';
      else if (b.w === 'table') out += tableHtml(b.src);
      else if (b.w === 'img') out += h(parseImage(b.src)?.alt || '');
      else if (isLiteral(b)) out += `<pre>${h(textOf(b))}</pre>`;
      else if (b.t === 'quote') out += `<blockquote><p>${body}</p></blockquote>`;
      else out += `<${b.t}>${body || '<br>'}</${b.t}>`;
      return;
    }
    const tag = b.t === 'number' ? 'ol' : 'ul';
    if (open.length > b.i + 1) shut(b.i + 1);
    if (open.length === b.i + 1) {
      if (open[b.i] === tag) out += '</li>';
      else shut(b.i);
    }
    if (open.length < b.i + 1) {
      out += tag === 'ol' && ord[k] !== 1 ? `<ol start="${ord[k]}">` : `<${tag}>`;
      open.push(tag);
    }
    out += `<li>${b.t === 'todo' ? (b.c ? '☑ ' : '☐ ') : ''}${body}`;
  });
  shut(0);
  return out;
}

function tableHtml(src) {
  const t = parseTable(src);
  const row = (cells, tag) => `<tr>${cells.map((c, k) => `<${tag}${t.align[k] ? ` style="text-align:${t.align[k]}"` : ''}>${h(c)}</${tag}>`).join('')}</tr>`;
  return `<table><thead>${row(t.head, 'th')}</thead><tbody>${t.rows.map((r) => row(r, 'td')).join('')}</tbody></table>`;
}
