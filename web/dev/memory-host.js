// Stands in for the Mac side: a pretend disk in memory. Used by the tests and by
// the browser preview. Behaves like mac/Sources/Olaimark/Bridge.swift.
import { Hunspell } from '../src/hunspell.js';

export class MemoryHost {
  constructor(files = {}, opts = {}) {
    this.clock = 1;
    this.writes = 0;
    this.opts = opts;
    this.saved = opts.settings || null;
    this.roots = { '/notes': this.make(files) };
    this.root = '/notes';
    this.bin = new Map();
  }

  make(files) {
    const fs = { files: new Map(), dirs: new Set() };
    for (const [p, v] of Object.entries(files)) {
      const f = typeof v === 'string' ? { text: v } : v;
      const t = f.mtime ?? this.clock++;
      fs.files.set(p, { text: f.text, mtime: t, ctime: f.ctime ?? t });
      this.parents(fs, p);
    }
    return fs;
  }

  parents(fs, p) { const s = p.split('/'); for (let k = 1; k < s.length; k++) fs.dirs.add(s.slice(0, k).join('/')); }
  get fs() { return this.roots[this.root]; }
  /** The notes folder's files and their text, without the hidden history and pictures unless `all`. */
  files(root = this.root, all = false) {
    return Object.fromEntries([...this.roots[root].files].filter(([k]) => all || !/^\.(olaimark|attachments)\//.test(k)).map(([k, v]) => [k, v.text]));
  }
  tick() { return this.opts.realTime ? Date.now() + this.clock++ / 1000 : this.clock++; }

  outside(path, text) {
    if (text === null) this.fs.files.delete(path);
    else this.fs.files.set(path, { ctime: 1, ...this.fs.files.get(path), text, mtime: this.tick() });
  }

  async call(name, args) {
    await null;
    if (this.fail && /write|move|trash/.test(name)) throw new Error(this.fail);
    if (!this[`do_${name}`]) throw new Error(`No ${name}`);
    return structuredClone(this[`do_${name}`](args) ?? {});
  }

  find(p) { const k = p.toLowerCase(); return [...this.fs.files.keys(), ...this.fs.dirs].find((x) => x.toLowerCase() === k); }

  do_info() { return { version: '1.0.0', build: 'preview', settings: this.saved, languages: ['en', 'en_GB', 'en_US', 'en_AU', 'en_CA', 'en_IN'], defaultRoot: '/Users/you/Documents/Olaimark', mac: false }; }
  do_saveSettings({ values }) { this.saved = values; }
  do_openRoot({ path }) {
    if (!this.roots[path]) this.roots[path] = this.make({});
    this.root = path;
    return { path, shown: this.opts.shown || path, name: path.split('/').pop(), service: this.opts.service || '' };
  }
  do_pickFolder() { return { path: this.opts.pick || null }; }
  // Export. The fake save dialog keeps what it was given, so the tests can look inside.
  do_saveFile({ name, data }) { this.exported = { name, data }; return { path: this.opts.noSave ? null : `/Exports/${name}` }; }
  do_folderInfo() { return { notes: 0 }; }
  do_scan() {
    const files = [...this.fs.files].filter(([p]) => /\.(md|markdown|txt|olai)$/i.test(p) && !/(^|\/)\./.test(p))
      .map(([path, f]) => ({ path, mtime: f.mtime, ctime: f.ctime, size: f.text.length }));
    return { files, folders: [...this.fs.dirs].filter((p) => !/(^|\/)\./.test(p)) };
  }
  // Pictures: kept as base64 beside the text files, never listed as notes.
  do_readFile({ path }) {
    const f = this.fs.files.get(path);
    if (!f || f.data === undefined) throw new Error('That picture isn’t there.');
    return { data: f.data };
  }
  do_writeFile({ path, data }) {
    if (!path.startsWith('.attachments/')) throw new Error('New pictures go in .attachments.');
    if (this.fs.files.has(path)) return { exists: true };
    const t = this.tick();
    this.fs.files.set(path, { text: '', data, mtime: t, ctime: t });
    return { saved: true };
  }
  do_read({ path }) {
    const f = this.fs.files.get(path);
    if (!f) throw new Error('Not found');
    return { text: f.text, mtime: f.mtime, size: f.text.length };
  }
  do_write({ path, text, mtime, created, modified }) {
    const f = this.fs.files.get(path);
    if (mtime === null && this.find(path)) return { exists: true };
    if (mtime !== null && !f) return { missing: true };
    if (mtime !== null && f.mtime !== mtime) return { conflict: true, text: f.text, mtime: f.mtime };
    const t = modified ?? this.tick();
    this.writes++;
    this.fs.files.set(path, { text, mtime: t, ctime: f?.ctime ?? created ?? t });
    this.parents(this.fs, path);
    return { mtime: t, ctime: f?.ctime ?? created ?? t, size: text.length };
  }
  do_move({ from, to }) {
    const hit = this.find(to);
    if (hit && hit.toLowerCase() !== from.toLowerCase()) return { exists: true };
    const swap = (p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    this.fs.files = new Map([...this.fs.files].map(([p, f]) => [swap(p), f]));
    this.fs.dirs = new Set([...this.fs.dirs].map(swap));
    return {};
  }
  do_mkdir({ path }) { this.fs.dirs.add(path); }
  do_trash({ path }) {
    const id = `bin${this.clock++}`;
    const inside = (p) => p === path || p.startsWith(`${path}/`);
    this.bin.set(id, { path, files: [...this.fs.files].filter(([p]) => inside(p)), dirs: [...this.fs.dirs].filter(inside) });
    this.fs.files = new Map([...this.fs.files].filter(([p]) => !inside(p)));
    this.fs.dirs = new Set([...this.fs.dirs].filter((p) => !inside(p)));
    return { trashed: id };
  }
  do_untrash({ trashed }) {
    const b = this.bin.get(trashed);
    if (this.find(b.path)) return { exists: true };
    b.files.forEach(([p, f]) => this.fs.files.set(p, f));
    b.dirs.forEach((d) => this.fs.dirs.add(d));
    return {};
  }
  do_remove({ path, mtime }) {
    const f = this.fs.files.get(path);
    if (!f || f.mtime !== mtime) return { changed: true };
    this.fs.files.delete(path);
    return {};
  }

  // Not real encryption: just enough to see that locked text never lands in a file.
  // The real thing is mac/Sources/OlaimarkCore/Vault.swift.
  keyName(typed) {
    const k = typed.toUpperCase().replace(/[-\s]/g, '');
    if (k.length !== 32) throw new Error(`A key has 32 letters and numbers. This has ${k.length}.`);
    if (!k.startsWith('K')) throw new Error('There’s a typing mistake in the key.');
    return `id${[...k].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16)}`;
  }
  do_keyNew() { return { key: `K${Array.from({ length: 31 }, () => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(Math.random() * 32)]).join('')}`.match(/.{4}/g).join('-') }; }
  do_keyId({ key }) { return { id: this.keyName(key) }; }
  do_keyHold({ key, current }) {
    const id = this.keyName(key);
    (this.held ??= new Set()).add(id);
    if (current || !this.current) this.current = id;
    return { id };
  }
  // The pretend Keychain. It outlives the pretend app: see `saved` in preview.js.
  do_keyLoad({ current }) {
    if (this.denied) throw new Error('Olaimark wasn’t allowed to use the key kept in the Keychain.');
    const held = [...(this.chain ??= new Set(this.opts.chain))];
    this.held = new Set(held);
    this.current = held.includes(current) ? current : held[0] || null;
    return { held };
  }
  do_keyKeep() { if (this.denied) throw new Error('The Keychain answered: no.'); this.chain = new Set([...(this.chain || []), ...this.held]); }
  do_keyDrop({ except }) { this.chain = new Set([...(this.chain || [])].filter((x) => x === except)); }
  do_keyForget() { this.held = new Set(); this.current = null; }
  do_seal({ text }) {
    if (!this.current) throw new Error('Olaimark is locked. Enter your key first.');
    return { id: this.current, text: `FAKE ${this.current} ${this.clock++}\n${[...new TextEncoder().encode(text)].map((b) => (b ^ 90).toString(16).padStart(2, '0')).join('')}\n` };
  }
  do_unseal({ text }) {
    const [head, body] = text.split('\n');
    const id = head.split(' ')[1];
    if (!head.startsWith('FAKE ')) throw new Error('This locked note is damaged.');
    if (!this.held?.has(id)) return { shut: true, id };
    return { id, text: new TextDecoder().decode(Uint8Array.from(body.match(/../g), (x) => parseInt(x, 16) ^ 90)) };
  }
  do_pickBackup() { return { text: this.opts.backup ?? null, name: 'Standard Notes Backup and Import File.txt' }; }
  do_copySecret({ text }) { this.clip = text; }
  do_reveal() {}
  do_openUrl({ url }) { this.opened = url; }
  do_window() {}
  do_theme() {}
  do_print() {}

  english() {
    if (!this.en && this.opts.english) this.en = new Hunspell(this.opts.english.aff, this.opts.english.dic);
    return this.en;
  }
  do_spellCheck({ words }) { const d = this.english(); return words.map((w) => (d ? !d.check(w.replace(/’/g, "'")) : false)); }
  do_spellSuggest({ word }) { return this.english()?.suggest(word, 5) || []; }
  do_dictRead() { return this.opts.tamil || {}; }
  do_dictInstall() { this.opts.tamil = this.opts.tamilOffer; return {}; }
  do_dictPick() { return { picked: false }; }
  do_dictRemove() { this.opts.tamil = null; }
}
