// Rich text from other apps, reduced to what a note can hold.
import { cleanRuns, textOf } from './model.js';
import { safeHref } from './markdown.js';

const BLOCK = /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE|HR|TABLE|THEAD|TBODY|TFOOT|TR|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|FIGURE|FIGCAPTION|DL|DT|DD|ADDRESS|FORM|BODY)$/;
const SKIP = /^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|TEMPLATE|NOSCRIPT|SVG|IFRAME|OBJECT|BUTTON|SELECT|TEXTAREA|IMG|VIDEO|AUDIO|CANVAS)$/i;

export function blocksFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    trim(cur);
    if (cur.runs.length || cur.keep) { delete cur.keep; out.push(cur); }
    cur = null;
  };
  const open = (b) => { close(); cur = { runs: [], ...b }; };

  const walk = (node, ctx) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        let x = c.nodeValue;
        if (!ctx.pre) x = x.replace(/[ \t\r\n\f]+/g, ' ');
        if (!cur) {
          if (!x.trim()) continue;
          open(ctx.block);
        }
        cur.runs.push({ x, m: ctx.m });
        continue;
      }
      if (c.nodeType !== 1 || SKIP.test(c.nodeName)) continue;
      const n = c.nodeName;
      if (n === 'BR') {
        if (cur) cur.runs.push({ x: '\n', m: {} });
        continue;
      }
      if (n === 'HR') { close(); out.push({ t: 'hr', runs: [] }); continue; }
      if (n === 'INPUT') {
        if (c.type === 'checkbox') {
          if (!cur) open(ctx.block);
          if (cur.t === 'bullet') Object.assign(cur, { t: 'todo', c: c.hasAttribute('checked') });
        }
        continue;
      }
      if (n === 'TR') {
        const cells = [...c.children].map((x) => x.textContent.replace(/\s+/g, ' ').trim());
        close();
        out.push({ t: 'p', runs: cleanRuns([{ x: cells.join('  |  '), m: {} }]) });
        continue;
      }
      const next = { ...ctx, m: marksOf(c, ctx.m) };
      if (n === 'UL' || n === 'OL') { close(); walk(c, { ...next, list: n, depth: ctx.list ? ctx.depth + 1 : 0, start: +c.getAttribute('start') || 1 }); close(); continue; }
      if (BLOCK.test(n)) {
        let block = ctx.block;
        if (/^H[1-6]$/.test(n)) block = { t: 'h' + Math.min(3, +n[1]) };
        else if (n === 'LI') {
          const first = !c.previousElementSibling;
          block = { t: ctx.list === 'OL' ? 'number' : 'bullet', i: ctx.depth || 0 };
          if (block.t === 'number' && first && ctx.start > 1) block.n = ctx.start;
        } else if (n === 'BLOCKQUOTE') block = { t: 'quote' };
        else if (n === 'PRE') { close(); out.push({ t: 'code', runs: cleanRuns([{ x: c.textContent.replace(/\n$/, ''), m: {} }]) }); continue; }
        // A paragraph inside a list item is that item's text.
        const inItem = ctx.block.t !== 'p' && (n === 'P' || n === 'DIV') && cur && !cur.runs.some((r) => r.x.trim());
        if (!inItem) close();
        if (n === 'LI') open({ ...block, keep: true });
        const pre = /pre/.test(c.style?.whiteSpace || '');
        walk(c, { ...next, block, pre: ctx.pre || pre, m: /^H/.test(n) ? { ...next.m, b: undefined } : next.m });
        if (!inItem) close();
        continue;
      }
      walk(c, next);
    }
  };
  walk(doc.body, { block: { t: 'p' }, m: {} });
  close();
  return out.map((b) => {
    const box = /^([☐☑☒✓✔])\s*/.exec(textOf(b));
    if (box && b.t === 'bullet') return { ...b, t: 'todo', c: box[1] !== '☐', runs: cleanRuns([{ ...b.runs[0], x: b.runs[0].x.slice(box[0].length) }, ...b.runs.slice(1)]) };
    return b;
  });
}

function marksOf(el, m) {
  const next = { ...m };
  const n = el.nodeName;
  const st = el.style || {};
  if (n === 'B' || n === 'STRONG') next.b = true;
  if (n === 'I' || n === 'EM') next.i = true;
  if (n === 'U' || n === 'INS') next.u = true;
  if (n === 'S' || n === 'DEL' || n === 'STRIKE') next.s = true;
  if (n === 'MARK') next.h = true;
  if (n === 'CODE' || n === 'KBD' || n === 'SAMP') next.c = true;
  if (st.fontWeight) next.b = st.fontWeight === 'bold' || +st.fontWeight >= 600 ? true : undefined;
  if (st.fontStyle) next.i = st.fontStyle === 'italic' ? true : undefined;
  const deco = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`;
  if (/underline/.test(deco)) next.u = true;
  if (/line-through/.test(deco)) next.s = true;
  if (n === 'A') {
    const href = safeHref(el.getAttribute('href') || '');
    if (href) { next.a = href; next.u = undefined; }
  }
  return next;
}

function trim(b) {
  // Collapse runs of spaces across elements, then trim both ends.
  let space = true;
  b.runs = b.runs.map((r) => {
    let x = '';
    for (const ch of r.x.replace(/\u00a0/g, ' ')) {
      const sp = ch === ' ';
      if (sp && space) continue;
      x += ch;
      space = sp || ch === '\n';
    }
    return { x, m: r.m };
  });
  b.runs = cleanRuns(b.runs);
  while (b.runs.length) {
    const last = b.runs[b.runs.length - 1];
    last.x = last.x.replace(/[ \n]+$/, '');
    if (last.x) break;
    b.runs.pop();
  }
  while (b.runs.length) {
    b.runs[0].x = b.runs[0].x.replace(/^[ \n]+/, '');
    if (b.runs[0].x) break;
    b.runs.shift();
  }
}
