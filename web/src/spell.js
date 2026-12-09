// Finding misspelled words. English goes to the Mac's own checker. Tamil goes to
// a Hunspell dictionary. Each word is sent to the language of its script, so a
// line can mix both.
import { isLiteral } from './model.js';
import { Hunspell } from './hunspell.js';

const WORD = /[A-Za-zÀ-ɏ]+(?:['’][A-Za-zÀ-ɏ]+)*|[஀-௥][஀-௥\u200c\u200d]*/g;
const SKIP = /(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|[@#][\p{L}\p{N}_-]+|\S*[\d_\\/]\S*|\b\w+\.(?:md|txt|com|org|net|dev|io|pdf|js|html)\b/gu;
const isTamil = (w) => /[஀-௿]/.test(w);

export function wordsIn(block) {
  if (isLiteral(block) || block.t === 'hr') return [];
  let text = '';
  for (const r of block.runs) text += r.m.c ? ' '.repeat(r.x.length) : r.x;
  text = text.replace(SKIP, (m) => ' '.repeat(m.length));
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const w = m[0];
    if (!isTamil(w)) {
      if (w.length < 2 || /^[A-Z]{2,}s?$/.test(w)) continue; // initials
      if (/[a-z][A-Z]/.test(w)) continue; // iPhone, camelCase
    }
    out.push({ w, s: m.index, e: m.index + w.length, lang: isTamil(w) ? 'ta' : 'en' });
  }
  return out;
}

export class Spell extends EventTarget {
  constructor(host, settings, editor) {
    super();
    Object.assign(this, { host, settings, editor });
    this.known = new Map(); // "lang word" → is it wrong?
    this.ignored = new Set();
    this.tamil = null;
    this.tamilState = 'missing';
    this.supported = typeof Highlight !== 'undefined' && !!CSS.highlights;
    if (this.supported) {
      this.marks = new Highlight();
      CSS.highlights.set('spelling', this.marks);
    }
  }

  async loadTamil() {
    const s = await this.host.call('dictRead', {});
    this.tamil = null;
    this.tamilInfo = s.info || null;
    this.tamilState = 'missing';
    if (s.aff && s.dic) {
      try {
        const d = new Hunspell(s.aff, s.dic);
        if (![...d.words.keys()].slice(0, 400).some(isTamil)) throw new Error('not Tamil');
        this.tamil = d;
        this.tamilState = 'ready';
      } catch { this.tamilState = 'broken'; }
    }
    this.known.forEach((_, k) => { if (k.startsWith('ta ')) this.known.delete(k); });
    this.dispatchEvent(new Event('tamil'));
    this.soon(0);
  }

  langs() {
    const g = (k) => this.settings.get(k);
    return { on: g('spelling'), en: g('spelling') && g('englishOn'), ta: g('spelling') && g('tamilOn') && !!this.tamil };
  }

  soon(ms = 350) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), ms);
  }

  wrong(x) {
    if (this.ignored.has(x.w) || this.settings.get('words').includes(x.w)) return false;
    return !!this.known.get(`${x.lang} ${x.w}`);
  }

  async check() {
    const { editor } = this;
    const use = this.langs();
    if (!this.supported) { editor.root.spellcheck = use.on; return; }
    if (!use.on) { this.marks.clear(); return; }
    this.cache ??= new WeakMap();
    const { blocks } = editor;
    const ask = new Set();
    for (const b of blocks) {
      if (!this.cache.has(b)) this.cache.set(b, wordsIn(b));
      for (const x of this.cache.get(b)) {
        const k = `${x.lang} ${x.w}`;
        if (!use[x.lang] || this.known.has(k)) continue;
        if (x.lang === 'ta') this.known.set(k, !this.tamil.check(x.w));
        else ask.add(x.w);
      }
    }
    if (ask.size) {
      const words = [...ask];
      const lang = this.settings.get('english');
      const bad = await this.host.call('spellCheck', { words, lang }).catch(() => words.map(() => false));
      if (lang !== this.settings.get('english')) return;
      words.forEach((w, k) => this.known.set(`en ${w}`, bad[k]));
      if (blocks !== editor.blocks) { this.soon(); return; }
    }
    this.paint(use);
  }

  paint(use = this.langs()) {
    const { editor } = this;
    const at = editor.hasFocus() ? editor.sel() : null;
    this.marks.clear();
    this.found = [];
    editor.blocks.forEach((b, k) => {
      for (const x of this.cache.get(b) || []) {
        if (!use[x.lang] || !this.wrong(x)) continue;
        // Leave the word being typed alone.
        if (at && at.f.b === k && at.f.o > x.s && at.f.o <= x.e && editor.lastKind === 'type' && Date.now() - editor.lastTime < 1500) { this.soon(1500); continue; }
        this.found.push({ ...x, b: k });
        this.marks.add(editor.range(k, x.s, x.e));
      }
    });
  }

  at(pos) { return (this.found || []).find((x) => x.b === pos.b && pos.o >= x.s && pos.o <= x.e); }

  suggest(x) {
    if (x.lang === 'ta') return Promise.resolve(this.tamil ? this.tamil.suggest(x.w) : []);
    return this.host.call('spellSuggest', { word: x.w, lang: this.settings.get('english') }).catch(() => []);
  }

  learn(w) {
    this.settings.set('words', [...this.settings.get('words'), w].sort((a, b) => a.localeCompare(b)));
    this.paint();
  }

  ignore(w) { this.ignored.add(w); this.paint(); }
  reset() { this.known.clear(); this.soon(0); }
}
