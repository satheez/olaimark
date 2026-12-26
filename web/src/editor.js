// The editing surface. The document is the `blocks` array; the page shows it.
// Typing inside one block is left to the browser, so input methods (Tamil 99,
// Anjal, dictation, accents) behave as they do everywhere else on the Mac, and
// is then read back. Everything that changes structure goes through model.js.

import * as M from './model.js';
import { fromPlainText, inline, toHtml, toPlainText } from './markdown.js';
import { blocksFromHtml } from './paste.js';
import { editTable, imageSource, newTable, parseImage, parseTable, tableSource } from './table.js';

const { caret, collapsed, isAtom, isList, isLiteral, lengthOf, ordered, textOf } = M;
// Tables and pictures are drawn by the editor but edited by their own controls, not as text.
const inWidget = (n) => !!(n && (n.nodeType === 1 ? n : n.parentElement)?.closest?.('.widget'));
const WRAP = [['b', 'strong'], ['i', 'em'], ['u', 'u'], ['s', 's'], ['h', 'mark'], ['c', 'code']];
const READ = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', MARK: 'h', CODE: 'c' };
const isMac = /Mac/.test(navigator.platform);

export class Editor extends EventTarget {
  constructor(root, scroller) {
    super();
    this.root = root;
    this.scroller = scroller;
    this.options = { shortcuts: true, numberStyle: 'outline' };
    this.blocks = [M.para()];
    this.plain = false;
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.composing = null;
    this.copied = null;

    root.contentEditable = 'true';
    root.spellcheck = false;
    root.setAttribute('role', 'textbox');
    root.setAttribute('aria-multiline', 'true');
    root.setAttribute('aria-label', 'Note');
    root.setAttribute('autocorrect', 'off');
    root.setAttribute('autocapitalize', 'off');
    root.setAttribute('writingsuggestions', 'false');

    const on = (n, f) => root.addEventListener(n, (e) => { if (!inWidget(e.target) || n === 'dragstart') f.call(this, e); });
    on('beforeinput', this.onBeforeInput);
    on('input', this.onInput);
    on('keydown', this.onKey);
    on('compositionstart', this.onCompositionStart);
    on('compositionend', this.onCompositionEnd);
    on('copy', (e) => this.onCopy(e, false));
    on('cut', (e) => this.onCopy(e, true));
    on('paste', this.onPaste);
    on('dragstart', (e) => e.preventDefault());
    on('drop', (e) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length && !this.readOnly && !this.plain) this.emit('files', { files });
    });
    on('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    on('mousedown', this.onMouseDown);
    on('click', this.onClick);
    document.addEventListener('selectionchange', () => {
      if (this.busy || !this.hasFocus()) return;
      const s = this.sel();
      if (s && this.pendingAt && !this.composing && (s.f.b !== this.pendingAt.b || s.f.o !== this.pendingAt.o)) this.pending = this.pendingAt = null;
      this.emit('select');
    });
    this.draw(this.blocks);
  }

  emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }

  /** For reading only: text can be selected and copied, but nothing changes it. */
  setReadOnly(on) {
    this.readOnly = !!on;
    this.root.contentEditable = on ? 'false' : 'true';
    this.root.setAttribute('aria-readonly', String(!!on));
    if (on) this.root.tabIndex = 0; else this.root.removeAttribute('tabindex');
    this.pending = this.pendingAt = null;
    [...this.root.children].forEach((el, k) => { if (this.blocks[k]?.src !== undefined) this.fill(el, this.blocks[k]); });
  }
  hasFocus() { return document.activeElement === this.root; }

  load(doc, { keep = false } = {}) {
    const at = keep ? this.sel() : null;
    this.plain = !!doc.plain;
    this.root.classList.toggle('plain', this.plain);
    if (!keep) { this.undoStack = []; this.redoStack = []; }
    this.pending = null;
    this.composing = null;
    this.draw(this.plain ? doc.blocks : M.normalize(doc.blocks));
    if (at && this.hasFocus()) this.select(at, false);
  }

  setOptions(o) {
    Object.assign(this.options, o);
    this.label();
  }

  // ---- Drawing -----------------------------------------------------------

  fill(el, b) {
    el.dataset.t = b.t;
    if (isList(b)) { el.dataset.i = b.i || 0; el.style.setProperty('--i', b.i || 0); } else { delete el.dataset.i; el.removeAttribute('style'); }
    if (b.t === 'todo') el.dataset.c = b.c ? '1' : '0'; else delete el.dataset.c;
    if (isAtom(b)) el.contentEditable = 'false'; else el.removeAttribute('contenteditable');
    if (b.w) el.dataset.w = b.w; else delete el.dataset.w;
    el.block = b;
    if (/^h\d$/.test(b.t)) { el.setAttribute('role', 'heading'); el.setAttribute('aria-level', b.t[1]); } else { el.removeAttribute('role'); el.removeAttribute('aria-level'); }
    el.replaceChildren(...this.content(b));
  }

  content(b) {
    if (b.t === 'hr') return [document.createElement('hr')];
    if (b.src !== undefined) return [b.w === 'table' ? this.drawTable(b) : this.drawImage(b)];
    const out = b.runs.map((r) => {
      let node = document.createTextNode(r.x);
      for (let k = WRAP.length - 1; k >= 0; k--) {
        if (!r.m[WRAP[k][0]]) continue;
        const el = document.createElement(WRAP[k][1]);
        el.append(node);
        node = el;
      }
      if (r.m.a) {
        const a = document.createElement('span');
        a.className = 'lnk';
        a.dataset.a = r.m.a;
        a.append(node);
        node = a;
      }
      return node;
    });
    const t = textOf(b);
    if (!t || t.endsWith('\n')) out.push(document.createElement('br'));
    return out;
  }

  make(b) {
    const el = document.createElement('div');
    el.className = 'b';
    this.fill(el, b);
    return el;
  }

  /** Show `next`, touching only the blocks that differ. */
  draw(next) {
    const old = this.drawn || [];
    const kids = this.root.children;
    let s = 0;
    while (s < old.length && s < next.length && old[s] === next[s]) s++;
    let e = 0;
    while (e < old.length - s && e < next.length - s && old[old.length - 1 - e] === next[next.length - 1 - e]) e++;
    const oldEnd = old.length - e;
    const newEnd = next.length - e;
    let k = s;
    for (; k < Math.min(oldEnd, newEnd); k++) this.fill(kids[k], next[k]);
    for (let j = oldEnd - 1; j >= k; j--) kids[j].remove();
    if (k < newEnd) {
      const frag = document.createDocumentFragment();
      for (let j = k; j < newEnd; j++) frag.append(this.make(next[j]));
      this.root.insertBefore(frag, kids[k] || null);
    }
    this.blocks = next;
    this.drawn = next;
    this.label();
  }

  label() {
    const style = M.NUMBER_STYLES[this.options.numberStyle] || M.NUMBER_STYLES.outline;
    const ord = M.ordinals(this.blocks);
    const kids = this.root.children;
    ord.forEach((n, k) => {
      const v = n === null ? undefined : `${style(n, this.blocks[k].i || 0)}.`;
      const d = kids[k].dataset;
      if (d.n !== v) { if (v === undefined) delete d.n; else d.n = v; }
      const edge = isList(this.blocks[k]) && isList(this.blocks[k - 1]) ? undefined : '1';
      if (d.first !== edge) { if (edge) d.first = edge; else delete d.first; }
    });
    this.root.classList.toggle('empty', this.isEmpty());
  }

  isEmpty() { return this.blocks.length === 1 && this.blocks[0].t === 'p' && !lengthOf(this.blocks[0]); }

  // ---- Reading the page back ----------------------------------------------

  readRuns(el) {
    const runs = [];
    const walk = (node, m) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) runs.push({ x: c.nodeValue, m });
        else if (c.nodeName === 'BR') runs.push({ x: '\n', m });
        else if (c.nodeType === 1) {
          const k = READ[c.nodeName];
          const a = c.dataset?.a;
          walk(c, k || a ? { ...m, ...(k ? { [k]: true } : {}), ...(a ? { a } : {}) } : m);
        }
      }
    };
    walk(el, {});
    let last = el.lastChild;
    while (last && last.nodeType === 1 && last.nodeName !== 'BR') last = last.lastChild;
    if (last?.nodeName === 'BR') runs.pop();
    return M.cleanRuns(runs);
  }

  /** Bring `blocks` up to date after the browser edited the page. */
  readBack(canonical) {
    const kids = this.root.children;
    const strange = kids.length !== this.blocks.length || this.root.childNodes.length !== kids.length;
    if (strange) {
      const sel = this.sel();
      const next = [...this.root.childNodes].map((n) => {
        if (n.nodeType === 3) return M.para(n.nodeValue);
        if (n.block && isAtom(n.block)) return n.block;
        const t = n.dataset?.t || 'p';
        const b = { t, runs: t === 'hr' ? [] : this.readRuns(n) };
        if (isList(b)) b.i = +n.dataset.i || 0;
        if (t === 'todo') b.c = n.dataset.c === '1';
        return b;
      });
      this.root.replaceChildren();
      this.drawn = [];
      this.draw(M.normalize(next));
      if (sel) this.select(sel);
      return;
    }
    const s = this.sel();
    if (!s) return;
    const idx = s.f.b;
    const old = this.blocks[idx];
    if (isAtom(old)) return;
    const runs = this.readRuns(kids[idx]);
    const changed = JSON.stringify(runs) !== JSON.stringify(old.runs);
    const b = changed ? { ...old, runs: isLiteral(old) ? M.plain(runs.map((r) => r.x).join('')) : runs } : old;
    if (changed) {
      this.blocks = this.blocks.slice();
      this.blocks[idx] = b;
      this.drawn = this.blocks;
    }
    if (canonical) {
      const el = kids[idx];
      el.normalize();
      const want = document.createElement('div');
      want.append(...this.content(b));
      const same = want.childNodes.length === el.childNodes.length && [...want.childNodes].every((n, j) => n.isEqualNode(el.childNodes[j]));
      if (!same) {
        this.busy = true;
        el.replaceChildren(...want.childNodes);
        this.select(s, false);
        this.busy = false;
      }
    }
    this.root.classList.toggle('empty', this.isEmpty());
    return changed;
  }

  // ---- Selection -----------------------------------------------------------

  toPos(node, off) {
    const { root } = this;
    if (node === root) {
      if (off >= root.children.length) { const b = this.blocks.length - 1; return { b, o: lengthOf(this.blocks[b]) }; }
      return { b: off, o: 0 };
    }
    let el = node;
    while (el && el.parentNode !== root) el = el.parentNode;
    if (!el) return null;
    const b = [].indexOf.call(root.children, el);
    let o = 0;
    let done = false;
    const walk = (n) => {
      if (done) return;
      if (n === node && n.nodeType === 3) { o += off; done = true; return; }
      if (n.nodeType === 3) { o += n.nodeValue.length; return; }
      const kids = [...n.childNodes];
      for (let k = 0; k <= kids.length; k++) {
        if (n === node && k === off) { done = true; return; }
        if (k < kids.length) walk(kids[k]);
        if (done) return;
      }
      if (n.nodeName === 'BR') o += 1;
    };
    walk(el);
    return { b, o: Math.min(o, lengthOf(this.blocks[b] || M.para()) + 1e6 * !!this.composing) };
  }

  sel() {
    const s = getSelection();
    if (!s.rangeCount || !this.root.contains(s.anchorNode) || !this.root.contains(s.focusNode)) return null;
    if (inWidget(s.anchorNode) || inWidget(s.focusNode)) return null;
    const a = this.toPos(s.anchorNode, s.anchorOffset);
    const f = this.toPos(s.focusNode, s.focusOffset);
    return a && f ? { a, f } : null;
  }

  point({ b, o }) {
    const el = this.root.children[Math.min(b, this.root.children.length - 1)];
    if (isAtom(this.blocks[b])) return [el, 0];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    let last = null;
    let left = o;
    while ((n = tw.nextNode())) {
      if (left <= n.nodeValue.length) return [n, left];
      left -= n.nodeValue.length;
      last = n;
    }
    return last ? [last, last.nodeValue.length] : [el, 0];
  }

  range(b, s, e) {
    const r = document.createRange();
    r.setStart(...this.point({ b, o: s }));
    r.setEnd(...this.point({ b, o: e }));
    return r;
  }

  select(sel, scroll = true) {
    const clamp = (p) => {
      const b = Math.max(0, Math.min(p.b, this.blocks.length - 1));
      return { b, o: Math.max(0, Math.min(p.o, lengthOf(this.blocks[b]))) };
    };
    const a = this.point(clamp(sel.a));
    const f = collapsed(sel) ? a : this.point(clamp(sel.f));
    getSelection().setBaseAndExtent(...a, ...f);
    this.last = sel;
    if (scroll) this.reveal(clamp(sel.f));
  }

  rectAt(p) {
    const r = document.createRange();
    r.setStart(...this.point(p));
    r.collapse(true);
    const rects = r.getClientRects();
    if (rects.length) return rects[rects.length - 1];
    return this.root.children[p.b].getBoundingClientRect();
  }

  reveal(p) {
    const r = this.rectAt(p);
    const box = this.scroller.getBoundingClientRect();
    const pad = 48;
    if (r.top < box.top + pad) this.scroller.scrollTop -= box.top + pad - r.top;
    else if (r.bottom > box.bottom - pad) this.scroller.scrollTop += r.bottom - box.bottom + pad;
  }

  focus(where) {
    this.root.focus({ preventScroll: true });
    if (where === 'start') this.select(caret(0, 0));
    else if (where === 'end') { const b = this.blocks.length - 1; this.select(caret(b, lengthOf(this.blocks[b]))); } else if (this.last) this.select(this.last, false);
  }

  // ---- Changing --------------------------------------------------------------

  remember(kind) {
    const now = Date.now();
    const s = this.sel() || this.last || caret(0, 0);
    const same = kind && kind === this.lastKind && now - this.lastTime < 1200 && s.f.b === this.lastBlock;
    this.lastKind = kind;
    this.lastTime = now;
    this.lastBlock = s.f.b;
    if (same) return;
    this.undoStack.push({ blocks: this.blocks, sel: s });
    if (this.undoStack.length > 400) this.undoStack.shift();
    this.redoStack = [];
  }

  apply(res, kind) {
    if (!res || this.readOnly) return false;
    if (res.blocks !== this.blocks) this.remember(kind);
    this.busy = true;
    this.draw(this.plain ? res.blocks : M.normalize(res.blocks));
    if (res.sel) this.select(res.sel);
    this.busy = false;
    this.lastBlock = res.sel ? res.sel.f.b : this.lastBlock;
    this.emit('change');
    this.emit('select');
    return true;
  }

  time(from, to) {
    const step = from.pop();
    if (!step) return;
    to.push({ blocks: this.blocks, sel: this.sel() || caret(0, 0) });
    this.lastKind = null;
    this.draw(step.blocks);
    this.root.focus({ preventScroll: true });
    this.select(step.sel);
    this.emit('change');
    this.emit('select');
  }

  undo() { if (!this.readOnly) this.time(this.undoStack, this.redoStack); }
  redo() { if (!this.readOnly) this.time(this.redoStack, this.undoStack); }

  /** Remove the selected text, if any, and say where the caret is. */
  cleared(s = this.sel() || this.last || caret(0, 0)) {
    const [from, to] = ordered(s);
    return collapsed(s) ? { blocks: this.blocks, sel: s } : M.deleteRange(this.blocks, from, to);
  }

  insert(text, marks, kind) {
    const c = this.cleared();
    return this.apply(M.insertText(c.blocks, c.sel.f, text, marks), kind);
  }

  split() {
    const c = this.cleared();
    const p = c.sel.f;
    const b = c.blocks[p.b];
    if (!this.plain && this.options.shortcuts && b.t === 'p') {
      const t = textOf(b);
      if (/^(---|\*\*\*|___)$/.test(t)) {
        const blocks = c.blocks.slice();
        blocks.splice(p.b, 1, { t: 'hr', runs: [] }, M.para());
        return this.apply({ blocks, sel: caret(p.b + 1, 0) });
      }
      const code = /^```(\w*)$/.exec(t);
      if (code) {
        const blocks = c.blocks.slice();
        blocks[p.b] = { t: 'code', runs: [], ...(code[1] ? { lang: code[1] } : {}) };
        return this.apply({ blocks, sel: caret(p.b, 0) });
      }
    }
    return this.apply(M.splitBlock(c.blocks, p));
  }

  lineBreak() {
    const c = this.cleared();
    const p = c.sel.f;
    const b = c.blocks[p.b];
    if (this.plain || M.isHeading(b) || isAtom(b)) return this.split();
    const t = textOf(b);
    if (!isLiteral(b) && (t[p.o - 1] === '\n' || t[p.o] === '\n' || p.o === 0)) return this.split();
    return this.apply(M.insertText(c.blocks, p, '\n', {}));
  }

  remove(dir) {
    const s = this.sel();
    if (!s) return false;
    if (!collapsed(s)) {
      const [from, to] = ordered(s);
      if (from.b === to.b && !isAtom(this.blocks[from.b])) return false;
      return this.apply(M.deleteRange(this.blocks, from, to));
    }
    const { b, o } = s.f;
    if (isAtom(this.blocks[b])) {
      const blocks = this.blocks.filter((_, k) => k !== b);
      return this.apply({ blocks: blocks.length ? blocks : [M.para()], sel: caret(Math.max(0, dir < 0 ? b - 1 : b), dir < 0 && b ? lengthOf(this.blocks[b - 1]) : 0) });
    }
    if (dir < 0 && o === 0) { this.apply(M.backspaceAtStart(this.blocks, b)); return true; }
    if (dir > 0 && o === lengthOf(this.blocks[b])) { this.apply(M.deleteAtEnd(this.blocks, b)); return true; }
    return false;
  }

  // ---- Events ------------------------------------------------------------------

  onBeforeInput(e) {
    if (this.readOnly) { e.preventDefault(); return; }
    const t = e.inputType;
    if (this.composing || e.isComposing || t === 'insertCompositionText' || t === 'deleteCompositionText') return;
    const stop = () => e.preventDefault();
    if (t === 'historyUndo') { stop(); this.undo(); return; }
    if (t === 'historyRedo') { stop(); this.redo(); return; }
    if (t === 'insertParagraph') { stop(); this.split(); return; }
    if (t === 'insertLineBreak') { stop(); this.lineBreak(); return; }
    if (t.startsWith('format')) {
      stop();
      const k = { formatBold: 'b', formatItalic: 'i', formatUnderline: 'u', formatStrikeThrough: 's' }[t];
      if (k) this.toggle(k);
      return;
    }
    if (t.startsWith('delete')) {
      if (this.remove(/Forward/.test(t) ? 1 : -1)) stop();
      else this.remember('delete');
      return;
    }
    if (t === 'insertText' || t === 'insertReplacementText') {
      // A replacement (accent menu, text replacement) names the text it replaces.
      const target = e.getTargetRanges?.()[0];
      let s = this.sel();
      if (t === 'insertReplacementText' && target) {
        s = { a: this.toPos(target.startContainer, target.startOffset), f: this.toPos(target.endContainer, target.endOffset) };
        const data = e.data ?? e.dataTransfer?.getData('text/plain');
        if (data == null) return;
        stop();
        const c = this.cleared(s);
        this.apply(M.insertText(c.blocks, c.sel.f, data));
        return;
      }
      if (!s || e.data == null) return;
      const [from, to] = ordered(s);
      const b = this.blocks[from.b];
      const own = this.pending || from.b !== to.b || isAtom(b) ||
        (collapsed(s) && !isLiteral(b) && !M.sameMarks(M.marksAt(b.runs, from.o), leftMarks(b.runs, from.o)));
      if (own) {
        stop();
        const marks = this.pending;
        this.insert(e.data, marks, 'type');
        this.pending = this.pendingAt = null;
        this.shortcut(e.data);
      } else this.remember('type');
      return;
    }
    // Paste, drop and anything new are handled by us or not at all.
    stop();
  }

  onInput(e) {
    if (this.composing) { this.readBack(false); this.emit('change'); return; }
    this.readBack(true);
    const s = this.sel();
    if (s) this.last = s;
    this.emit('change');
    if (e.inputType === 'insertText') this.shortcut(e.data);
  }

  onCompositionStart() {
    const s = this.sel();
    if (s && s.a.b !== s.f.b) this.apply(this.cleared(s));
    else this.remember('type');
    this.composing = { at: this.sel()?.f, marks: this.pending };
  }

  onCompositionEnd() {
    const was = this.composing;
    setTimeout(() => {
      if (this.composing !== was) return;
      this.composing = null;
      this.readBack(true);
      const s = this.sel();
      if (was?.marks && s && was.at && s.f.b === was.at.b && s.f.o > was.at.o) {
        let { blocks } = this;
        for (const k of M.MARKS) blocks = M.setMark(blocks, was.at, s.f, k, was.marks[k]);
        this.draw(blocks);
        this.select(s);
      }
      this.pending = this.pendingAt = null;
      this.emit('change');
    });
  }

  /** "- ", "1. ", "# ", "[] ", "> " at the start of a line, and **bold** as it is closed. */
  shortcut(typed) {
    if (!this.options.shortcuts || this.plain || !typed) return;
    const s = this.sel();
    if (!s || !collapsed(s)) return;
    const { b, o } = s.f;
    const block = this.blocks[b];
    if (isLiteral(block) || isAtom(block)) return;
    const upto = textOf(block).slice(0, o);
    if (typed === ' ') {
      const rules = [
        [/^(#{1,3}) $/, (m) => ({ t: 'h' + m[1].length })],
        [/^[-*+•] $/, () => ({ t: 'bullet' })],
        [/^(\d{1,4})[.)] $/, (m) => ({ t: 'number', n: +m[1] })],
        [/^\[([ xX]?)\] $/, (m) => ({ t: 'todo', c: /x/i.test(m[1]) })],
        [/^> $/, () => ({ t: 'quote' })],
      ];
      for (const [re, make] of rules) {
        const m = re.exec(upto);
        if (!m || (block.t !== 'p' && !(block.t === 'bullet' && m[0][0] === '['))) continue;
        const { t, ...extra } = make(m);
        if (extra.n === 1) delete extra.n;
        const next = M.retype({ ...block, runs: M.sliceRuns(block.runs, o) }, t, extra);
        const blocks = this.blocks.slice();
        blocks[b] = M.withRuns(next, next.runs);
        this.apply({ blocks, sel: caret(b, 0) });
        return;
      }
    }
    if (/[*_`~=]/.test(typed)) {
      const line = upto.slice(upto.lastIndexOf('\n') + 1);
      const m = /(?:^|[\s(])((\*\*|__|~~|==|\*|_|`)(?![\s*_~=`])([^*_~=`]*[^\s*_~=`])\2)$/.exec(line);
      if (!m) return;
      const start = o - m[1].length;
      const d = m[2].length;
      const key = { '**': 'b', __: 'b', '~~': 's', '==': 'h', '*': 'i', _: 'i', '`': 'c' }[m[2]];
      const inner = M.sliceRuns(block.runs, start + d, o - d);
      const runs = [...M.sliceRuns(block.runs, 0, start), ...inner.map((r) => ({ x: r.x, m: { ...r.m, [key]: true } })), ...M.sliceRuns(block.runs, o)];
      const blocks = this.blocks.slice();
      blocks[b] = M.withRuns(block, runs);
      const end = o - 2 * d;
      this.apply({ blocks, sel: caret(b, end) });
      // Carry on in normal text.
      const { [key]: _, ...rest } = M.marksAt(blocks[b].runs, end);
      this.pending = rest;
      this.pendingAt = { b, o: end };
      this.emit('select');
    }
  }

  onKey(e) {
    if (e.isComposing || this.composing || e.keyCode === 229) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const go = (f) => { e.preventDefault(); f(); };
    if (mod && !e.altKey) {
      if (k === 'z') return go(() => (e.shiftKey ? this.redo() : this.undo()));
      if (k === 'y' && !isMac) return go(() => this.redo());
      if (!e.shiftKey) {
        if (k === 'b' || k === 'i' || k === 'u') return go(() => this.toggle(k));
        if (k === 'e') return go(() => this.toggle('c'));
        if (k === ']') return go(() => this.indent(1));
        if (k === '[') return go(() => this.indent(-1));
        if (k === 'Enter') return go(() => this.check());
      } else {
        if (k === 'x') return go(() => this.toggle('s'));
        if (k === 'h') return go(() => this.toggle('h'));
        const list = { Digit7: 'number', Digit8: 'bullet', Digit9: 'todo' }[e.code];
        if (list) return go(() => this.type(list));
      }
    }
    if (mod && e.altKey) {
      const h = { Digit0: 'p', Digit1: 'h1', Digit2: 'h2', Digit3: 'h3' }[e.code];
      if (h) return go(() => this.type(h));
    }
    if (e.altKey && !mod && (k === 'ArrowUp' || k === 'ArrowDown')) return go(() => this.move(k === 'ArrowUp' ? -1 : 1));
    if (k === 'Tab' && !mod && !e.altKey) return go(() => this.tab(e.shiftKey));
    if (k === 'ArrowUp' && !mod && !e.shiftKey && !e.altKey) {
      const s = this.sel();
      if (s && collapsed(s) && s.f.b === 0) {
        const top = this.root.children[0].getBoundingClientRect().top;
        const r = this.rectAt(s.f);
        if (r.top - top < r.height * 0.9 || !lengthOf(this.blocks[0])) return go(() => this.emit('leaveup'));
      }
    }
    return undefined;
  }

  onMouseDown(e) {
    const el = e.target.closest?.('.b');
    if (!el || e.button !== 0) return;
    if (el.dataset.t === 'todo') {
      const r = el.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(el).paddingLeft);
      if (e.clientX < r.left + pad - 2 && e.clientX > r.left + pad - 30) {
        e.preventDefault();
        this.check([].indexOf.call(this.root.children, el));
      }
    }
    if (el.dataset.t === 'hr') {
      e.preventDefault();
      const b = [].indexOf.call(this.root.children, el);
      const next = this.blocks[b + 1];
      this.root.focus({ preventScroll: true });
      if (next) this.select(caret(b + 1, 0));
      else this.apply({ blocks: [...this.blocks, M.para()], sel: caret(b + 1, 0) });
    }
  }

  onClick(e) {
    const a = e.target.closest?.('.lnk');
    if (!a) return;
    const s = this.sel();
    if (s && !collapsed(s)) return;
    if (e.metaKey || e.ctrlKey) this.emit('open', a.dataset.a.split('\n')[0]);
    else this.emit('link', { el: a, href: a.dataset.a.split('\n')[0], at: s?.f });
  }

  onCopy(e, cut) {
    const s = this.sel();
    if (!s || collapsed(s)) return;
    e.preventDefault();
    const [from, to] = ordered(s);
    const blocks = M.sliceBlocks(this.blocks, from, to);
    const text = this.plain ? blocks.map(textOf).join('\n') : toPlainText(blocks);
    const partial = blocks.length === 1 && (from.o > 0 || to.o < lengthOf(this.blocks[to.b]));
    this.copied = { text, blocks: partial && !isLiteral(blocks[0]) ? [{ t: 'p', runs: blocks[0].runs }] : blocks };
    e.clipboardData.setData('text/plain', text);
    if (!this.plain) e.clipboardData.setData('text/html', toHtml(this.copied.blocks));
    if (cut && !this.readOnly) this.apply(M.deleteRange(this.blocks, from, to));
  }

  onPaste(e) {
    e.preventDefault();
    if (this.readOnly) return;
    const pics = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (pics.length && !this.plain) { this.emit('files', { files: pics }); return; }
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const html = e.clipboardData.getData('text/html');
    const bare = this.pasteBare;
    this.pasteBare = false;
    this.paste(text, bare ? '' : html, bare);
  }

  paste(text, html = '', literal = false) {
    const s = this.sel() || this.last;
    if (!s) return;
    const url = /^(https?:\/\/|mailto:)\S+$/i.exec(text.trim());
    const [from, to] = ordered(s);
    if (url && !this.plain && !literal && !collapsed(s) && from.b === to.b && !isLiteral(this.blocks[from.b])) {
      this.apply({ blocks: M.setMark(this.blocks, from, to, 'a', url[0]), sel: s });
      return;
    }
    const c = this.cleared(s);
    const into = c.blocks[c.sel.f.b];
    if (isLiteral(into)) { this.apply(M.insertText(c.blocks, c.sel.f, text, {})); return; }
    let add;
    if (this.plain) add = text.split('\n').map((l) => M.para(l));
    else if (this.copied && this.copied.text === text && !literal) add = this.copied.blocks;
    else {
      if (html) add = blocksFromHtml(html);
      if (!add?.length) {
        add = fromPlainText(text, literal);
        if (url && !literal) add = [{ t: 'p', runs: inline(text.trim()) }];
      }
    }
    if (add.length) this.apply(M.insertBlocks(c.blocks, c.sel.f, add));
  }

  // ---- Commands ------------------------------------------------------------------

  toggle(k) {
    if (this.plain) return;
    const s = this.sel() || this.last;
    if (!s) return;
    const [from, to] = ordered(s);
    if (collapsed(s)) {
      const b = this.blocks[from.b];
      if (isLiteral(b) || isAtom(b)) return;
      const now = this.pending || M.marksAt(b.runs, from.o);
      this.pending = { ...now, [k]: now[k] ? undefined : true };
      this.pendingAt = from;
      this.emit('select');
      return;
    }
    this.apply({ blocks: M.setMark(this.blocks, from, to, k, M.hasMark(this.blocks, from, to, k) ? undefined : true), sel: s });
  }

  withSelection(f) {
    if (this.plain) return;
    const s = this.sel() || this.last || caret(0, 0);
    const [from, to] = ordered(s);
    const blocks = f(from, to, s);
    if (blocks) this.apply({ blocks, sel: s });
  }

  type(t) {
    this.withSelection((from, to, s) => {
      const blocks = M.setType(this.blocks, from, to, t);
      if (blocks.length !== this.blocks.length) { this.apply({ blocks, sel: caret(from.b, 0) }); return null; }
      return blocks;
    });
  }

  indent(by) { this.withSelection((from, to) => M.indentBlocks(this.blocks, from, to, by)); }

  tab(back) {
    const s = this.sel();
    if (!s) return;
    const b = this.blocks[s.f.b];
    if (isList(b) && !this.plain) this.indent(back ? -1 : 1);
    else if ((isLiteral(b) || this.plain) && !back) this.insert(this.plain ? '\t' : '  ', {});
  }

  check(idx) {
    const s = this.sel() || this.last;
    const b = idx ?? s?.f.b;
    const block = this.blocks[b];
    if (!block) return;
    if (block.t !== 'todo') { if (idx === undefined) this.type('todo'); return; }
    const blocks = this.blocks.slice();
    blocks[b] = { ...block, c: !block.c };
    this.apply({ blocks, sel: this.hasFocus() ? s : null });
  }

  move(dir) {
    const s = this.sel();
    if (!s) return;
    const [from, to] = ordered(s);
    const r = M.moveBlocks(this.blocks, from, to, dir);
    if (r) this.apply({ blocks: r.blocks, sel: { a: { b: s.a.b + r.shift, o: s.a.o }, f: { b: s.f.b + r.shift, o: s.f.o } } });
  }

  sort(how) {
    const s = this.sel() || this.last;
    const next = s && M.sortList(this.blocks, s.f.b, how);
    if (!next) return;
    const b = next.indexOf(this.blocks[s.f.b]);
    this.apply({ blocks: next, sel: caret(b < 0 ? s.f.b : b, s.f.o) });
  }

  startNumber(n) {
    const s = this.sel() || this.last;
    const list = s && M.listAround(this.blocks, s.f.b);
    if (!list || this.blocks[list.s].t !== 'number') return;
    const blocks = this.blocks.slice();
    const { n: _, ...rest } = blocks[list.s];
    blocks[list.s] = n === 1 ? rest : { ...rest, n };
    this.apply({ blocks, sel: s });
  }

  // ---- Tables and pictures ------------------------------------------------------

  /** A table or picture changed from inside: keep its element, which has the focus, and remember it. */
  replaceAtom(k, b) {
    if (this.readOnly || !isAtom(this.blocks[k])) return;
    this.remember('atom');
    const blocks = this.blocks.slice();
    blocks[k] = b;
    if (this.root.children[k]) this.root.children[k].block = b;
    this.blocks = blocks;
    this.drawn = blocks;
    this.emit('change');
  }

  indexOf(el) { return [].indexOf.call(this.root.children, el.closest('.b')); }

  /** Puts a block (a table or picture) where the caret is, on an empty line if there is one. */
  insertAtom(atom) {
    if (this.plain || this.readOnly) return -1;
    const c = this.cleared();
    const { b } = c.sel.f;
    const blocks = c.blocks.slice();
    const here = blocks[b];
    const empty = here && !lengthOf(here) && !isAtom(here) && here.t === 'p';
    const at = empty ? b : b + 1;
    const add = [atom];
    if (!blocks[at + (empty ? 1 : 0)] || isAtom(blocks[at + (empty ? 1 : 0)])) add.push(M.para());
    blocks.splice(at, empty ? 1 : 0, ...add);
    this.apply({ blocks, sel: caret(Math.min(at + 1, blocks.length - 1), 0) });
    return at;
  }

  insertTable(cols = 3, rows = 2) {
    const k = this.insertAtom({ t: 'raw', w: 'table', src: tableSource(newTable(cols, rows)), runs: [] });
    if (k >= 0) this.focusCell(k, 0, 0);
  }

  insertImage(img) { return this.insertAtom({ t: 'raw', w: 'img', src: imageSource(img), runs: [] }); }

  focusCell(k, r, c, end = false) {
    const cell = this.root.children[k]?.querySelector(`[data-r="${r}"][data-c="${c}"]`);
    if (!cell) return;
    cell.focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(!end);
    if (end) { getSelection().removeAllRanges(); getSelection().addRange(range); } else getSelection().setBaseAndExtent(cell, 0, cell, 0);
  }

  /** Leave a table or picture for the text before or after it. */
  leaveAtom(k, dir) {
    this.root.focus({ preventScroll: true });
    if (dir > 0) {
      if (k + 1 < this.blocks.length && !isAtom(this.blocks[k + 1])) { this.select(caret(k + 1, 0)); return; }
      this.apply({ blocks: [...this.blocks.slice(0, k + 1), M.para(), ...this.blocks.slice(k + 1)], sel: caret(k + 1, 0) });
    } else if (k > 0 && !isAtom(this.blocks[k - 1])) this.select(caret(k - 1, lengthOf(this.blocks[k - 1])));
    else this.apply({ blocks: [...this.blocks.slice(0, k), M.para(), ...this.blocks.slice(k)], sel: caret(k, 0) });
  }

  removeAtom(k) {
    if (this.readOnly) return;
    const blocks = this.blocks.filter((_, j) => j !== k);
    this.root.focus({ preventScroll: true });
    this.apply({ blocks: blocks.length ? blocks : [M.para()], sel: caret(Math.min(k, Math.max(0, blocks.length - 1)), 0) });
  }

  /** A change from the table's menu: rows, columns, alignment. */
  tableOp(k, op, r, c) {
    const b = this.blocks[k];
    if (this.readOnly || b?.w !== 'table') return;
    if (op === 'delete') { this.removeAtom(k); return; }
    const t = editTable(parseTable(b.src), op, r, c);
    const blocks = this.blocks.slice();
    blocks[k] = { ...b, src: tableSource(t), o: undefined };
    this.apply({ blocks });
    const rows = t.rows.length;
    const nr = op === 'rowBelow' ? r + 1 : op === 'rowAbove' ? Math.max(1, r) : op === 'deleteRow' ? Math.min(r, rows) : r;
    const nc = op === 'colRight' ? c + 1 : op === 'deleteCol' ? Math.min(c, t.head.length - 1) : c;
    this.focusCell(k, nr, nc);
  }

  drawTable(b) {
    const t = parseTable(b.src);
    const box = document.createElement('div');
    box.className = 'widget wt';
    box.contentEditable = 'false';
    const table = document.createElement('table');
    const editable = !this.readOnly;
    const cell = (text, r, c) => {
      const x = document.createElement(r ? 'td' : 'th');
      x.textContent = text;
      x.dataset.r = r;
      x.dataset.c = c;
      if (t.align[c]) x.style.textAlign = t.align[c];
      if (editable) {
        x.contentEditable = 'true';
        x.spellcheck = false;
        x.setAttribute('role', 'textbox');
        x.setAttribute('aria-label', r ? `Row ${r}, column ${c + 1}` : `Heading, column ${c + 1}`);
      }
      return x;
    };
    const head = document.createElement('thead');
    const hr = document.createElement('tr');
    t.head.forEach((x, c) => hr.append(cell(x, 0, c)));
    head.append(hr);
    const body = document.createElement('tbody');
    t.rows.forEach((row, r) => { const tr = document.createElement('tr'); row.forEach((x, c) => tr.append(cell(x, r + 1, c))); body.append(tr); });
    table.append(head, body);
    box.append(table);
    if (!editable) return box;

    const more = document.createElement('button');
    more.className = 'wmore';
    more.type = 'button';
    more.title = 'Table';
    more.setAttribute('aria-label', 'Table options');
    more.textContent = '⋯';
    box.append(more);

    const read = () => {
      const rows = [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((x) => x.textContent.replace(/\s*\n\s*/g, ' ')));
      return { head: rows[0], align: t.align, rows: rows.slice(1) };
    };
    const where = (x) => ({ k: this.indexOf(box), r: +x.dataset.r, c: +x.dataset.c });
    let lastCell = null;
    box.addEventListener('focusin', (e) => { if (e.target.dataset.r !== undefined) lastCell = e.target; });
    box.addEventListener('input', () => {
      const k = this.indexOf(box);
      this.replaceAtom(k, { ...this.blocks[k], src: tableSource(read()), o: undefined });
    });
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData('text/plain') || '').replace(/\s*\n\s*/g, ' ');
      document.execCommand('insertText', false, text);
    });
    box.addEventListener('beforeinput', (e) => { if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') e.preventDefault(); });
    const menuAt = (x, at) => this.emit('widget', { kind: 'table', ...where(x), el: at || x });
    more.addEventListener('mousedown', (e) => e.preventDefault());
    more.addEventListener('click', () => { const x = lastCell && box.contains(lastCell) ? lastCell : table.querySelector('[data-r="0"][data-c="0"]'); menuAt(x, more); });
    box.addEventListener('contextmenu', (e) => { const x = e.target.closest('[data-r]'); if (!x) return; e.preventDefault(); x.focus(); menuAt(x); });
    box.addEventListener('keydown', (e) => {
      const x = e.target.closest?.('[data-r]');
      if (!x) return;
      const { k, r, c } = where(x);
      const cols = t.head.length;
      const rows = table.querySelectorAll('tr').length;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const atStart = () => { const s = getSelection(); return s.isCollapsed && s.anchorOffset === 0 && (s.anchorNode === x || s.anchorNode === x.firstChild); };
      const atEnd = () => { const s = getSelection(); const len = x.textContent.length; return s.isCollapsed && (s.anchorNode === x ? s.anchorOffset === x.childNodes.length : s.anchorOffset === len); };
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        const i = r * cols + c + (e.shiftKey ? -1 : 1);
        if (i < 0) { this.leaveAtom(k, -1); return; }
        if (i >= rows * cols) { this.tableOp(k, 'rowBelow', r, 0); this.focusCell(k, r + 1, 0); return; }
        this.focusCell(k, Math.floor(i / cols), i % cols);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (r + 1 < rows) this.focusCell(k, r + 1, c);
        else if (e.shiftKey || mod) this.leaveAtom(k, 1);
        else { this.tableOp(k, 'rowBelow', r, c); }
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); this.leaveAtom(k, 1); return; }
      if (e.key === 'ArrowUp' && r === 0) { e.preventDefault(); this.leaveAtom(k, -1); return; }
      if (e.key === 'ArrowDown' && r === rows - 1) { e.preventDefault(); this.leaveAtom(k, 1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.focusCell(k, r - 1, c); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); this.focusCell(k, r + 1, c); return; }
      if (e.key === 'ArrowLeft' && atStart() && c > 0) { e.preventDefault(); this.focusCell(k, r, c - 1, true); return; }
      if (e.key === 'ArrowRight' && atEnd() && c < cols - 1) { e.preventDefault(); this.focusCell(k, r, c + 1); }
    });
    return box;
  }

  drawImage(b) {
    const img = parseImage(b.src) || { alt: '', path: '' };
    const box = document.createElement('figure');
    box.className = 'widget wi';
    box.contentEditable = 'false';
    box.tabIndex = 0;
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', img.alt || 'Picture');
    const pic = document.createElement('img');
    pic.alt = img.alt;
    pic.draggable = false;
    box.append(pic);
    if (img.alt) { const cap = document.createElement('figcaption'); cap.textContent = img.alt; box.append(cap); }
    const shown = this.options.image ? this.options.image(img.path) : Promise.resolve(null);
    Promise.resolve(shown).then((url) => {
      if (url) pic.src = url;
      else { box.classList.add('missing'); pic.remove(); box.prepend(Object.assign(document.createElement('span'), { className: 'gone', textContent: `Picture not found: ${img.path}` })); }
    }).catch(() => box.classList.add('missing'));
    if (this.readOnly) return box;
    const menu = (at) => this.emit('widget', { kind: 'img', k: this.indexOf(box), el: at, img });
    box.addEventListener('click', () => { box.focus(); menu(box); });
    box.addEventListener('contextmenu', (e) => { e.preventDefault(); box.focus(); menu(box); });
    box.addEventListener('keydown', (e) => {
      const k = this.indexOf(box);
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); this.removeAtom(k); return; }
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); this.leaveAtom(k, 1); return; }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); this.leaveAtom(k, -1); }
    });
    return box;
  }

  /** A picture's description. */
  describeImage(k, alt) {
    const b = this.blocks[k];
    const img = b?.w === 'img' && parseImage(b.src);
    if (!img || this.readOnly) return;
    const blocks = this.blocks.slice();
    blocks[k] = { ...b, src: imageSource({ ...img, alt }), o: undefined };
    this.apply({ blocks });
  }

  divider() {
    if (this.plain) return;
    const c = this.cleared();
    const { b } = c.sel.f;
    const blocks = c.blocks.slice();
    const here = blocks[b];
    const empty = !lengthOf(here) && !isAtom(here);
    const after = blocks[b + 1];
    const add = [{ t: 'hr', runs: [] }];
    if (!after || isAtom(after)) add.push(M.para());
    blocks.splice(empty ? b : b + 1, empty ? 1 : 0, ...add);
    this.apply({ blocks, sel: caret((empty ? b : b + 1) + 1, 0) });
  }

  clear() {
    this.withSelection((from, to, s) => (collapsed(s)
      ? M.clearFormatting(this.blocks, { b: from.b, o: 0 }, { b: from.b, o: lengthOf(this.blocks[from.b]) })
      : M.clearFormatting(this.blocks, from, to)));
  }

  /** The link under the caret, as a range, or the selection. */
  linkSpan() {
    const s = this.sel() || this.last;
    if (!s) return null;
    const [from, to] = ordered(s);
    if (!collapsed(s)) {
      const r = M.sliceRuns(this.blocks[from.b].runs, from.o, from.b === to.b ? to.o : Infinity).find((x) => x.m.a);
      return { from, to, href: r ? r.m.a.split('\n')[0] : '', text: M.sliceBlocks(this.blocks, from, to).map(textOf).join(' ') };
    }
    let at = 0;
    const { runs } = this.blocks[from.b];
    for (let k = 0; k < runs.length; k++) {
      const start = at;
      at += runs[k].x.length;
      if (!runs[k].m.a || from.o < start || from.o > at) continue;
      let s0 = start;
      let e0 = at;
      for (let j = k - 1; j >= 0 && runs[j].m.a === runs[k].m.a; j--) s0 -= runs[j].x.length;
      for (let j = k + 1; j < runs.length && runs[j].m.a === runs[k].m.a; j++) e0 += runs[j].x.length;
      return { from: { b: from.b, o: s0 }, to: { b: from.b, o: e0 }, href: runs[k].m.a.split('\n')[0], text: textOf(this.blocks[from.b]).slice(s0, e0) };
    }
    return { from, to, href: '', text: '' };
  }

  setLink(span, href) {
    const { from, to } = span;
    this.root.focus({ preventScroll: true });
    if (!href) { this.apply({ blocks: M.setMark(this.blocks, from, to, 'a', undefined), sel: { a: to, f: to } }); return; }
    if (from.b === to.b && from.o === to.o) {
      const marks = { ...M.marksAt(this.blocks[from.b].runs, from.o), a: href };
      this.apply(M.insertText(this.blocks, from, href.replace(/^mailto:/, ''), marks));
      return;
    }
    this.apply({ blocks: M.setMark(this.blocks, from, to, 'a', href), sel: { a: to, f: to } });
  }

  /** Turn the text from s to e into a link to another note, and carry on after it. */
  linkNote(b, s, e, title) {
    const at = { b, o: s };
    const marks = M.marksAt(this.blocks[b].runs, s);
    const c = M.deleteRange(this.blocks, at, { b, o: e });
    const one = M.insertText(c.blocks, at, title, { ...marks, a: `note:${title}` });
    const two = M.insertText(one.blocks, one.sel.f, ' ', marks);
    this.root.focus({ preventScroll: true });
    this.apply(two);
  }

  replace(b, s, e, text) {
    const at = { b, o: s };
    const marks = M.sliceRuns(this.blocks[b].runs, s, e)[0]?.m || {};
    const c = M.deleteRange(this.blocks, at, { b, o: e });
    this.apply(M.insertText(c.blocks, at, text, marks));
  }

  // ---- Find ------------------------------------------------------------------------

  find(query, { matchCase = false } = {}) {
    if (!query) return [];
    const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
    const out = [];
    this.blocks.forEach((b, k) => {
      for (const m of textOf(b).matchAll(re)) out.push({ b: k, s: m.index, e: m.index + m[0].length });
    });
    return out;
  }

  replaceAll(hits, text) {
    let { blocks } = this;
    for (const h of hits.slice().reverse()) {
      const marks = M.sliceRuns(blocks[h.b].runs, h.s, h.e)[0]?.m || {};
      blocks = M.deleteRange(blocks, { b: h.b, o: h.s }, { b: h.b, o: h.e }).blocks;
      if (text) blocks = M.insertText(blocks, { b: h.b, o: h.s }, text, marks).blocks;
    }
    this.apply({ blocks, sel: null });
  }

  // ---- For the toolbar --------------------------------------------------------------

  state() {
    const s = this.sel() || this.last || caret(0, 0);
    const [from, to] = ordered(s);
    if (to.b >= this.blocks.length) return { t: 'p', marks: {}, list: false };
    const ts = new Set(this.blocks.slice(from.b, to.b + 1).map((b) => b.t));
    const b = this.blocks[from.b];
    let marks = {};
    if (collapsed(s)) marks = this.pending || (isLiteral(b) ? {} : M.marksAt(b.runs, from.o));
    else for (const k of M.MARKS) marks[k] = M.hasMark(this.blocks, from, to, k);
    return {
      t: ts.size === 1 ? b.t : '', marks, list: isList(b), level: b.i || 0, empty: collapsed(s), plain: this.plain,
      start: b.t === 'number' ? this.blocks[M.listAround(this.blocks, from.b).s].n || 1 : 1,
    };
  }
}

function leftMarks(runs, at) {
  let pos = 0;
  let found = runs[0]?.m || {};
  for (const r of runs) {
    if (at > pos) found = r.m;
    pos += r.x.length;
  }
  return found;
}
