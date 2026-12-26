// The notes folder: what is in it, the note that is open, and saving it.
// The folder on disk is the only copy that counts. Everything kept here can be
// rebuilt by reading it again, so another app or a sync service can change files
// at any time.

import { read, write } from './markdown.js';
import { metaOf, setMeta, tagKey, uniqueTags } from './meta.js';
import { cleanTitle, dirOf, freePath, isLocked, join, key, nameOf, randomName, splitExt, stamp, titleFrom } from './names.js';
import { textOf } from './model.js';
import { Layout } from './layout.js';

// Earlier versions of each note, one hidden file per note. Encrypted with the note when it is.
export const HISTORY = '.olaimark/history';
const KEEP_VERSIONS = 60;
const KEEP_CHARS = 3_000_000;
const VERSION_EVERY = 10 * 60 * 1000;
// Pictures put into notes.
export const ATTACHMENTS = '.attachments';

/** A short, steady name for a note's history file: two FNV-1a hashes of its path. */
function hashPath(path) {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (const ch of key(path)) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const PICTURE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', heic: 'image/heic', avif: 'image/avif' };

/** A path in the notes folder from one written in a note in `dir`, or null if it goes outside. */
export function resolvePath(dir, ref) {
  const parts = dir ? dir.split('/') : [];
  for (const p of ref.split('/')) {
    if (p === '' || p === '.') continue;
    if (p === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(p);
  }
  return parts.join('/') || null;
}
/** How a note in `dir` refers to `path`. */
export const relativePath = (dir, path) => `${'../'.repeat(dir ? dir.split('/').length : 0)}${path}`;

/** Thrown when a locked note is needed and its key hasn't been entered. */
export class ShutError extends Error {
  constructor() { super('This note is locked.'); this.shut = true; }
}

export class Library extends EventTarget {
  constructor(host, settings) {
    super();
    this.host = host;
    this.settings = settings;
    this.root = null;
    this.notes = new Map();
    this.folders = new Set();
    this.layout = new Layout(host);
    this.kept = new Map(); // note path → when its last version was kept, this session
    this.historyWork = Promise.resolve();
    this.cur = null;
    this.queue = Promise.resolve();
    this.epoch = 0; // goes up each time the app is locked
  }

  emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }

  /** File work happens one step at a time, in order. */
  run(job) {
    const p = this.queue.then(job);
    this.queue = p.catch(() => {});
    return p;
  }

  taken(path, except) {
    const k = key(path);
    if (except && key(except) === k) return false;
    for (const p of this.notes.keys()) if (key(p) === k) return true;
    for (const p of this.folders) if (key(p) === k) return true;
    return false;
  }

  // ---- Files, locked or not --------------------------------------------------
  // Everything that reads or writes a note's text goes through fetch and put.
  // A locked note is encrypted before it is handed over to be saved, so its
  // readable text never reaches the disk.

  async fetch(path) {
    const r = await this.host.call('read', { path });
    return isLocked(path) ? this.decode(r) : r;
  }

  async decode(r) {
    const u = await this.host.call('unseal', { text: r.text });
    if (u.shut) return { ...r, raw: r.text, text: null, shut: true, keyId: u.id };
    const p = JSON.parse(u.text);
    return { ...r, raw: r.text, text: p.text, title: p.title, ext: p.ext, ctime: p.created, keyId: u.id };
  }

  async put(note, text, mtime, dates = {}) {
    if (!isLocked(note.path)) return this.host.call('write', { path: note.path, text, mtime, ...dates });
    const data = JSON.stringify({ title: note.title, ext: note.ext, created: note.ctime, text });
    // Round the length up, so that the file size says little about the note.
    const spare = 1024 - (new TextEncoder().encode(data).length % 1024);
    const sealed = await this.host.call('seal', { text: data + ' '.repeat(spare) });
    const r = await this.host.call('write', { path: note.path, text: sealed.text, mtime, ...dates });
    if (r.conflict) return { ...(await this.decode(r)), conflict: true };
    return r.mtime === undefined ? r : { ...r, ctime: note.ctime, keyId: sealed.id };
  }

  /** Save text as a new file beside the others, under a name nobody has. */
  async add({ dir, title, ext, ctime, locked }, text, dates) {
    const tried = new Set();
    const note = { dir, title, ext, ctime: ctime ?? Date.now(), locked: !!locked };
    let r;
    do {
      const taken = (p) => this.taken(p) || tried.has(key(p));
      note.path = locked ? freePath(dir, randomName(), 'olai', taken) : freePath(dir, title, ext, taken);
      tried.add(key(note.path));
      r = await this.put(note, text, null, dates);
    } while (r.exists);
    if (!locked) Object.assign(note, { title: splitExt(nameOf(note.path))[0], ctime: ctime ?? r.ctime ?? note.ctime });
    this.absorb(note, { ...r, ctime: note.ctime, text });
    return note;
  }

  // ---- The folder ----------------------------------------------------------

  async openRoot(path) {
    await this.close();
    return this.run(async () => {
      const root = await this.host.call('openRoot', { path });
      this.root = root;
      this.notes = new Map();
      this.folders = new Set();
      this.loaded = false;
      this.layout = new Layout(this.host);
      await this.scan();
      await this.layout.load().catch(() => {});
      this.loaded = true;
      this.emit('list');
      return root;
    });
  }

  refresh() {
    if (!this.root) return Promise.resolve();
    // Many files can change at once. One more scan covers all of them.
    if (this.waiting) return this.waiting;
    this.waiting = this.run(async () => {
      this.waiting = null;
      await this.scan();
      // Another computer may have arranged the folders.
      if (await this.layout.load().catch(() => false)) this.emit('layout');
    }).catch((e) => this.emit('problem', { what: 'scan', message: e.message }));
    return this.waiting;
  }

  async scan() {
    const found = await this.host.call('scan', {});
    this.folders = new Set(found.folders);
    const next = new Map();
    const stale = [];
    for (const f of found.files) {
      const old = this.notes.get(f.path);
      const [title, ext] = splitExt(nameOf(f.path));
      const locked = isLocked(f.path);
      const n = old || { path: f.path, text: null, preview: '', ...metaOf(''), locked, ...(locked ? { title: SHUT, ext: 'md', ctime: f.ctime } : {}) };
      n.dir = dirOf(f.path);
      if (!locked) Object.assign(n, { title, ext: ext.toLowerCase(), ctime: f.ctime });
      if (!old || old.mtime !== f.mtime || old.size !== f.size || (old.text === null && !old.shut)) {
        if (!old) Object.assign(n, { mtime: f.mtime, size: f.size });
        stale.push(n);
      }
      next.set(f.path, n);
    }
    const gone = [...this.notes.values()].filter((n) => !next.has(n.path));
    this.notes = next;
    this.emit('list');

    // The open note first, as saving depends on it. The rest load in the background,
    // so a file that the sync service is slow to fetch never holds up a save.
    const open = stale.find((n) => n === this.cur?.note);
    if (open) await this.load(open);
    const reading = this.fill(stale.filter((n) => n !== open));
    this.filling = reading;

    const lost = this.cur?.note && gone.includes(this.cur.note) ? this.cur : null;
    if (lost) {
      // Renamed elsewhere? Follow it. Otherwise it was removed.
      await Promise.race([reading, new Promise((r) => { setTimeout(r, 3000); })]);
      const twin = stale.find((n) => n.text === lost.base && !gone.includes(n));
      if (twin && lost.base.trim()) {
        Object.assign(lost, { note: twin, title: twin.title, dir: twin.dir, mtime: twin.mtime });
        this.emit('renamed', twin);
      } else if (lost.dirty) {
        lost.note = null;
        lost.mtime = null;
      } else {
        this.cur = null;
        this.emit('removed', lost.title);
      }
    }
    if (stale.length || gone.length) this.emit('list');
  }

  async fill(list) {
    let at = 0;
    const worker = async () => { while (at < list.length) await this.load(list[at++]); };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (list.length) this.emit('list');
  }

  async load(n) {
    if (n.reading) return;
    n.reading = true;
    const was = n.mtime;
    const { epoch } = this;
    try {
      const r = await this.fetch(n.path);
      if (this.notes.get(n.path) !== n || n.mtime !== was) return; // moved or saved meanwhile
      if (n.locked && epoch !== this.epoch) return; // the app was locked meanwhile
      const { cur } = this;
      if (cur?.note !== n) { this.absorb(n, r); return; }
      if (r.shut) {
        // Locked with a new key on another Mac.
        if (cur.dirty) return;
        this.cur = null;
        this.absorb(n, r);
        this.emit('removed');
        return;
      }
      if (r.text !== cur.base) {
        if (cur.dirty) return; // saving will keep both
        cur.base = r.text;
        cur.doc = read(r.text, n.ext === 'txt');
        cur.mtime = r.mtime;
        this.absorb(n, r);
        this.emit('reload');
        return;
      }
      cur.mtime = r.mtime;
      this.absorb(n, r);
      if (n.locked && !cur.titleEdited && cur.title !== n.title) this.emit('renamed', n);
    } catch (e) {
      n.problem = e.message;
    } finally {
      n.reading = false;
    }
  }

  absorb(n, r) {
    if (n.locked) {
      n.keyId = r.keyId ?? n.keyId;
      n.shut = !!r.shut;
      if (r.shut) {
        Object.assign(n, { text: null, title: SHUT, preview: '', ...metaOf(''), haystack: null, problem: null, mtime: r.mtime, size: r.size ?? n.size });
        return;
      }
      if (r.title !== undefined) Object.assign(n, { title: r.title, ext: r.ext, ctime: r.ctime });
    }
    n.text = r.text;
    n.mtime = r.mtime;
    n.size = r.size ?? n.size;
    n.problem = null;
    n.preview = previewOf(r.text);
    Object.assign(n, metaOf(n.ext === 'txt' ? '' : /^\ufeff?---[ \t]*\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/.exec(r.text)?.[0]));
    n.haystack = null;
  }

  // ---- The open note ---------------------------------------------------------

  async open(path) {
    const note = this.notes.get(path);
    if (note?.text === null) this.absorb(note, await this.fetch(path));
    if (note?.shut) throw new ShutError();
    await this.close();
    if (!note) return null;
    this.cur = { note, dir: note.dir, title: note.title, base: note.text, mtime: note.mtime, doc: read(note.text, note.ext === 'txt'), dirty: false };
    return this.cur;
  }

  async create(dir = '', locked = false, meta = null) {
    await this.close();
    const ext = this.settings.get('format') === 'txt' ? 'txt' : 'md';
    this.cur = { note: null, dir, locked, title: '', auto: true, ext, base: '', mtime: null, doc: read('', ext === 'txt' && !meta), dirty: false };
    if (meta) { this.cur.ext = 'md'; this.cur.doc.front = setMeta('', meta); }
    return this.cur;
  }

  edited(blocks) {
    const c = this.cur;
    if (!c) return;
    c.doc = { ...c.doc, blocks };
    c.dirty = true;
    this.emit('state', 'editing');
    this.schedule();
  }

  schedule(ms = this.settings.get('saveDelay')) {
    clearTimeout(this.timer);
    this.firstEdit ??= Date.now();
    // Keep saving during long stretches of typing.
    const wait = Math.max(0, Math.min(ms, this.firstEdit + 8000 - Date.now()));
    this.timer = setTimeout(() => this.save().catch(() => {}), wait);
  }

  save() {
    clearTimeout(this.timer);
    const c = this.cur;
    if (!c) return Promise.resolve();
    return this.run(() => this.store(c)).catch((e) => {
      this.emit('state', 'failed');
      this.emit('problem', { what: 'save', message: e.message });
      if (this.cur === c) this.schedule(5000);
      throw e;
    });
  }

  async store(c) {
    if (!c.dirty) return;
    this.firstEdit = undefined;
    const { doc } = c;
    const body = doc.blocks.map(textOf).join('\n');
    if (!c.note && !body.trim() && !c.title) { c.dirty = false; return; }
    const text = write(doc);
    if (c.note && text === c.base) { c.dirty = false; this.emit('state', 'saved'); return; }
    this.emit('state', 'saving');

    let r;
    if (!c.note) {
      const ext = c.ext || (doc.plain ? 'txt' : 'md');
      const base = cleanTitle(c.title) || titleFrom(body) || 'Untitled';
      const note = await this.add({ dir: c.dir, title: base, ext, locked: c.locked }, text);
      this.notes.set(note.path, note);
      c.note = note;
      r = { mtime: note.mtime, size: note.size };
      this.emit('created', note);
    } else {
      if (c.base && c.base !== text && Date.now() - (this.kept.get(c.note.path) || 0) > VERSION_EVERY) this.keepVersion(c.note, c.base);
      r = await this.put(c.note, text, c.mtime);
      if (r.missing) r = await this.put(c.note, text, null);
      if (r.conflict) {
        if (r.shut || (r.text !== c.base && r.text !== text)) await this.keepOther(c, r);
        r = await this.put(c.note, text, r.mtime);
        if (r.conflict) throw new Error('The file keeps changing. Trying again.');
      }
    }
    this.absorb(c.note, { ...r, text });
    c.base = text;
    c.mtime = r.mtime;
    if (c.doc === doc) { c.dirty = false; this.emit('state', 'saved'); } else this.schedule();
    this.emit('list');
  }

  /** The file was changed somewhere else while it was being edited here. Keep both. */
  async keepOther(c, other) {
    const { note } = c;
    let copy;
    if (other.shut) {
      // Its key isn't here, so it can only be kept as it is.
      copy = { path: freePath(note.dir, randomName(), 'olai', (p) => this.taken(p)), dir: note.dir, locked: true, ctime: note.ctime };
      const r = await this.host.call('write', { path: copy.path, text: other.raw, mtime: null });
      if (r.exists) throw new Error('That name was just taken. Trying again.');
      this.absorb(copy, { ...r, shut: true, keyId: other.keyId });
    } else {
      copy = await this.add({ dir: note.dir, title: cleanTitle(`${other.title ?? note.title} (other version ${stamp()})`), ext: note.ext, locked: note.locked }, other.text);
    }
    this.notes.set(copy.path, copy);
    this.emit('conflict', copy);
  }

  /** Save, and settle the file name. Call before leaving the note. */
  async close() {
    const c = this.cur;
    if (!c) return;
    await this.save();
    if (c.note) {
      if (c.auto && !c.title) {
        const t = titleFrom(c.doc.blocks.map(textOf).join('\n'));
        if (t && t !== c.note.title && !c.note.title.startsWith(`${t} `)) await this.rename(c.note, t).catch(() => {});
      } else await this.commitTitle();
    }
    if (this.cur === c) this.cur = null;
  }

  async flush() {
    const c = this.cur;
    if (!c) return;
    await this.save();
    if (c.note && c.title) await this.commitTitle();
  }

  setTitle(title) {
    const c = this.cur;
    if (!c) return;
    c.title = title;
    c.titleEdited = true;
    c.auto = !title.trim();
    if (!c.note) { c.dirty = true; this.schedule(); }
  }

  async commitTitle() {
    const c = this.cur;
    if (!c?.note || !c.titleEdited) return;
    c.titleEdited = false;
    const t = cleanTitle(c.title);
    if (t && t !== c.note.title) await this.rename(c.note, t);
    c.title = c.note.title;
    this.emit('renamed', c.note);
  }

  rename(note, title) {
    return this.run(() => this.relocate(note, note.dir, cleanTitle(title) || 'Untitled', note.ext));
  }

  moveTo(note, dir) {
    if (note.dir === dir) return Promise.resolve();
    return this.run(() => this.relocate(note, dir, note.title, note.ext));
  }

  async relocate(note, dir, base, ext) {
    const from = note.path;
    if (note.locked) {
      // The title is inside the file. The file's own name never changes.
      if (dir !== note.dir) {
        const to = freePath(dir, splitExt(nameOf(from))[0], 'olai', (p) => this.taken(p));
        if ((await this.host.call('move', { from, to })).exists) throw new Error('That folder has a file with the same name.');
        this.notes.delete(from);
        Object.assign(note, { path: to, dir });
        this.notes.set(to, note);
        this.moveHistory(from, to, true);
        if (this.cur?.note === note) this.cur.dir = dir;
      }
      if (!note.shut && base !== note.title) await this.rewrite(note, { title: base });
      this.emit('list');
      return;
    }
    const tried = new Set();
    let to;
    let r;
    do {
      to = freePath(dir, base, ext, (p) => this.taken(p, from) || tried.has(key(p)));
      tried.add(key(to));
      if (to === from) return;
      r = await this.host.call('move', { from, to });
    } while (r.exists);
    this.notes.delete(from);
    Object.assign(note, { path: to, dir, title: splitExt(nameOf(to))[0], ext });
    this.notes.set(to, note);
    this.moveHistory(from, to, false);
    if (this.cur?.note === note) this.cur.dir = dir;
    this.emit('list');
  }

  /** Save a locked note again with a new title, kind or text. */
  async rewrite(note, { title = note.title, ext = note.ext, text = note.text }) {
    const w = await this.put({ ...note, title, ext }, text, note.mtime);
    if (w.conflict || w.missing) throw new Error('The note changed. Try again.');
    this.absorb(note, { ...w, title, ext, ctime: note.ctime, text });
    if (this.cur?.note === note) Object.assign(this.cur, { mtime: w.mtime, base: text });
  }

  pin(note, on) { return this.mark(note, { pinned: on }); }

  /** Tags, pins, stars and so on. They live at the top of the note's own file. */
  async mark(note, patch) {
    if (note.ext === 'txt') throw new Error('Plain text files can’t hold this. Use Turn on formatting first.');
    if (this.cur?.note === note) {
      this.cur.doc = { ...this.cur.doc, front: setMeta(this.cur.doc.front, patch) };
      this.cur.dirty = true;
      await this.save();
      return;
    }
    await this.run(async () => {
      const r = await this.fetch(note.path);
      if (r.shut) throw new ShutError();
      const doc = read(r.text, false);
      const text = write({ ...doc, front: setMeta(doc.front, patch) });
      const w = await this.put(note, text, r.mtime);
      if (w.conflict || w.missing) throw new Error('The note changed. Try again.');
      this.absorb(note, { ...w, text });
      this.emit('list');
    });
  }

  async duplicate(note) {
    await this.save();
    return this.run(async () => {
      if (note.shut) throw new ShutError();
      const copy = await this.add({ dir: note.dir, title: `${note.title} copy`, ext: note.ext, locked: note.locked }, note.text);
      this.notes.set(copy.path, copy);
      this.emit('list');
      return copy;
    });
  }

  /** Make a plain .txt note a formatted one. The words stay the same. */
  async makeFormatted(note) {
    await this.close();
    await this.run(async () => {
      const doc = read(note.text, true);
      const text = write({ front: '', blocks: doc.blocks.map((b) => ({ ...b, o: undefined })), crlf: doc.crlf });
      if (note.locked) { await this.rewrite(note, { ext: 'md', text }); this.emit('list'); return; }
      const w = await this.put(note, text, note.mtime);
      if (w.conflict || w.missing) throw new Error('The note changed. Try again.');
      await this.relocate(note, note.dir, note.title, 'md');
      this.absorb(note, { ...w, text });
      this.emit('list');
    });
    return note.path;
  }

  async trash(note) {
    if (this.cur?.note === note) {
      await this.save().catch(() => {});
      this.cur = null;
    }
    return this.run(async () => {
      const r = await this.host.call('trash', { path: note.path });
      this.notes.delete(note.path);
      this.emit('list');
      return { undo: this.restorer(r.trashed, note.path) };
    });
  }

  /** Some cloud folders don't say where a deleted file went, so there may be nothing to undo. */
  restorer(trashed, to) {
    if (!trashed) return null;
    const home = this.root.path;
    return async () => {
      if (this.root?.path !== home) throw new Error('You have since switched folders. The file is in the Trash.');
      const r = await this.run(() => this.host.call('untrash', { trashed, to }));
      if (r.exists) throw new Error('Something else has that name now. The file is still in the Trash.');
      await this.refresh();
    };
  }

  // ---- Tags --------------------------------------------------------------------------

  /** Every tag in use, with how many current notes have it. */
  tags() {
    const out = new Map();
    for (const n of this.notes.values()) {
      for (const t of n.tags || []) {
        const k = tagKey(t);
        if (!out.has(k)) out.set(k, { name: t, count: 0 });
        if (!n.archived && !n.trashed) out.get(k).count++;
      }
    }
    return [...out.values()].sort((a, b) => collator.compare(a.name, b.name));
  }

  /** Rename a tag everywhere, or remove it when `to` is empty. */
  async retag(from, to) {
    const k = tagKey(from);
    const hit = [...this.notes.values()].filter((n) => n.tags.some((t) => tagKey(t) === k));
    for (const n of hit) await this.mark(n, { tags: uniqueTags(n.tags.map((t) => (tagKey(t) === k ? to : t))) });
    return hit.length;
  }

  // ---- Links between notes -------------------------------------------------------------

  byTitle(title) {
    const k = title.normalize('NFC').toLowerCase();
    const all = [...this.notes.values()].filter((n) => n.title.normalize('NFC').toLowerCase() === k && !n.shut);
    return all.find((n) => !n.trashed) || all[0] || null;
  }

  linksTo(title) {
    const re = linkPattern(title);
    return [...this.notes.values()].filter((n) => n.text && !n.trashed && n.ext !== 'txt' && re.test(n.text));
  }

  /** After a note gets a new title, point the links in other notes at it. */
  async relink(from, to) {
    if (from === to || /[[\]|]/.test(to) || this.byTitle(from)) return 0;
    let done = 0;
    for (const n of this.linksTo(from)) {
      if (this.cur?.note === n) continue;
      await this.run(async () => {
        const r = await this.fetch(n.path);
        if (r.shut) return;
        const text = r.text.replace(linkPattern(from, 'giu'), (m, rest) => `[[${to}${rest}`);
        if (text === r.text) return;
        const w = await this.put(n, text, r.mtime);
        if (w.conflict || w.missing) return;
        this.absorb(n, { ...w, ctime: n.ctime, title: n.title, ext: n.ext, text });
        done++;
      });
    }
    if (done) this.emit('list');
    return done;
  }

  // ---- Bringing notes in ------------------------------------------------------------------

  /** list: [{ id, title, text, created, modified, locked }]. Skips notes that were imported before. */
  async bring(list, step = () => {}) {
    await this.save();
    const have = new Set([...this.notes.values()].map((n) => /^imported:[ \t]*(\S+)/m.exec((n.text || '').slice(0, 2000))?.[1]).filter(Boolean));
    let added = 0;
    let skipped = 0;
    for (const x of list) {
      if (have.has(x.id)) { skipped++; continue; }
      await this.run(async () => {
        const title = cleanTitle(x.title) || titleFrom(previewOf(x.text)) || 'Untitled';
        const note = await this.add({ dir: '', title, ext: 'md', ctime: x.created, locked: x.locked }, x.text, { created: x.created, modified: x.modified });
        this.notes.set(note.path, note);
      });
      step(++added);
    }
    this.emit('list');
    return { added, skipped };
  }

  // ---- Locking --------------------------------------------------------------------

  /** Encrypt a note, or turn an encrypted one back into an ordinary file. */
  async setLocked(note, on) {
    if (!!note.locked === on) return;
    if (this.cur?.note === note) await this.flush();
    await this.run(async () => {
      const was = { path: note.path, title: note.title };
      const r = await this.fetch(note.path);
      if (r.shut) throw new ShutError();
      const { cur } = this;
      if (cur?.note === note && cur.base !== r.text) throw new Error('The note was just changed somewhere else. Try again.');
      const made = await this.add({ dir: note.dir, title: note.title, ext: note.ext, ctime: note.ctime, locked: on }, r.text);
      const undo = () => this.host.call('remove', { path: made.path, mtime: made.mtime });

      // Never give up the old file before the new one has been read back and matches.
      const back = await this.fetch(made.path).catch(() => null);
      if (!back || back.text !== r.text || (on && back.title !== was.title)) {
        await undo().catch(() => {});
        throw new Error('The new file didn’t match, so nothing was changed.');
      }
      let gone;
      try {
        // A readable original is removed outright. In the Trash, anyone could still read it.
        gone = on ? await this.host.call('remove', { path: was.path, mtime: r.mtime }) : await this.host.call('trash', { path: was.path });
      } catch (e) {
        this.notes.set(made.path, made);
        this.emit('list');
        throw new Error(on ? `A locked copy was made, but the readable file “${nameOf(was.path)}” couldn’t be deleted. Delete it yourself. ${e.message}` : e.message);
      }
      if (gone.changed) {
        await undo();
        throw new Error('The note was just changed somewhere else. Try again.');
      }
      this.notes.delete(was.path);
      Object.assign(note, made, { keyId: made.keyId, shut: false });
      this.notes.set(note.path, note);
      this.moveHistory(was.path, note.path, on, true);
      if (cur?.note === note) Object.assign(cur, { locked: on, mtime: note.mtime, title: cur.titleEdited ? cur.title : note.title });
      this.emit('list');
    });
    if (this.cur?.note === note) this.emit('renamed', note);
  }

  /** Forget the key, and everything that was read with it. */
  async shut() {
    await this.flush();
    if (this.cur?.dirty) throw new Error('There are changes that aren’t saved yet.');
    await this.run(async () => {
      this.epoch++;
      await this.host.call('keyForget', {});
      if (this.cur?.note?.locked || this.cur?.locked) this.cur = null;
      for (const n of this.notes.values()) if (n.locked) this.absorb(n, { shut: true, mtime: n.mtime });
    });
    this.emit('list');
  }

  /** Read the locked notes again, once their key has been entered. */
  async reopen() {
    await this.fill([...this.notes.values()].filter((n) => n.locked && n.shut));
    this.emit('list');
  }

  /** Lock every open note again with the key that is now current. */
  async relock() {
    await this.flush();
    let left = 0;
    for (const note of [...this.notes.values()].filter((n) => n.locked)) {
      await this.run(async () => {
        const r = await this.fetch(note.path);
        if (r.shut) { left++; return; }
        this.absorb(note, r);
        await this.rewrite(note, {});
        const back = await this.fetch(note.path);
        if (back.text !== r.text) throw new Error('A note didn’t match after its key was changed. Keep your old key.');
      });
    }
    this.emit('list');
    return left;
  }

  // ---- Folders -------------------------------------------------------------------

  newFolder(parent, name) {
    return this.run(async () => {
      const path = freePath(parent, cleanTitle(name) || 'New folder', '', (p) => this.taken(p));
      await this.host.call('mkdir', { path });
      this.folders.add(path);
      this.emit('list');
      return path;
    });
  }

  // ---- History ----------------------------------------------------------------------------

  historyPath(path) { return `${HISTORY}/${hashPath(path)}.json`; }

  /** { versions: [{ t, text }], mtime }, oldest first. Throws if it is encrypted and the key isn't here. */
  async readHistory(path) {
    let r;
    try { r = await this.host.call('read', { path: this.historyPath(path) }); } catch { return { versions: [], mtime: null }; }
    let text = r.text;
    if (text && !text.trimStart().startsWith('{')) {
      const u = await this.host.call('unseal', { text });
      if (u.shut) throw new Error('This note’s history is locked with another key.');
      text = u.text;
    }
    let d = {};
    try { d = JSON.parse(text || '{}'); } catch { /* damaged: start again */ }
    const versions = (Array.isArray(d.versions) ? d.versions : []).filter((v) => typeof v?.text === 'string' && Number.isFinite(v?.t));
    return { versions, mtime: r.mtime };
  }

  async writeHistory(path, versions, mtime, sealed) {
    const list = [...versions].sort((x, y) => x.t - y.t);
    while (list.length > KEEP_VERSIONS || (list.length > 1 && list.reduce((n, v) => n + v.text.length, 0) > KEEP_CHARS)) list.shift();
    let text = JSON.stringify({ version: 1, versions: list });
    if (sealed) text = (await this.host.call('seal', { text })).text;
    return this.host.call('write', { path: this.historyPath(path), text, mtime });
  }

  /** Adds a version, merging with one written meanwhile on another computer. */
  async addVersion(note, text, t = Date.now()) {
    for (let i = 0; i < 3; i++) {
      const h = await this.readHistory(note.path);
      if (h.versions.some((v) => v.text === text && Math.abs(v.t - t) < VERSION_EVERY)) return;
      if (h.versions.at(-1)?.text === text) return;
      const r = await this.writeHistory(note.path, [...h.versions, { t, text }], h.mtime, note.locked);
      if (!r.conflict && !r.exists && !r.missing) return;
    }
  }

  /** Keeps `text` as an earlier version of the note, in the background. */
  keepVersion(note, text) {
    this.kept.set(note.path, Date.now());
    this.historyWork = this.historyWork.then(() => this.addVersion(note, text)).catch(() => {});
    return this.historyWork;
  }

  /** A note's history follows it to a new name or folder, and is encrypted or not as the note is. */
  moveHistory(from, to, sealed, always = false) {
    if (from === to && !always) return;
    this.historyWork = this.historyWork.then(async () => {
      const old = await this.readHistory(from);
      if (!old.versions.length) return;
      const here = from === to ? { versions: [], mtime: old.mtime } : await this.readHistory(to);
      const seen = new Set(here.versions.map((v) => `${v.t}`));
      await this.writeHistory(to, [...here.versions, ...old.versions.filter((v) => !seen.has(`${v.t}`))], here.mtime, sealed);
      // The old file is emptied, so nothing readable is left behind under the old name.
      if (from !== to) await this.host.call('write', { path: this.historyPath(from), text: '{}', mtime: old.mtime });
    }).catch(() => {});
  }

  async versions(note) {
    await this.historyWork;
    return (await this.readHistory(note.path)).versions.reverse();
  }

  /** Puts an earlier version back. What the note says now is kept as a version first. */
  async restore(note, text) {
    await this.save();
    const c = this.cur;
    if (c?.note !== note) throw new Error('Open the note first.');
    await this.keepVersion(note, c.base);
    c.doc = read(text, note.ext === 'txt');
    c.dirty = true;
    await this.save();
    this.emit('reload');
    return true;
  }

  // ---- Pictures ------------------------------------------------------------------------------

  /** Saves a picture for a note in `dir`, encrypted if the note is. Returns the path to write in the note. */
  async addPicture(bytes, ext, dir, sealed) {
    const name = `${stamp(new Date()).replace(/[^0-9]/g, '')}-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${ext}`;
    let path = `${ATTACHMENTS}/${name}`;
    let r;
    if (sealed) {
      path += '.olai';
      const s = await this.host.call('seal', { text: toB64(bytes) });
      r = await this.host.call('write', { path, text: s.text, mtime: null });
    } else r = await this.host.call('writeFile', { path, data: toB64(bytes) });
    if (r.exists) return this.addPicture(bytes, ext, dir, sealed);
    return relativePath(dir, path);
  }

  /** { bytes, type } of a picture in the notes folder. */
  async readPicture(path) {
    const sealed = path.endsWith('.olai');
    const ext = (sealed ? path.slice(0, -5) : path).split('.').pop().toLowerCase();
    const type = PICTURE_TYPES[ext];
    if (!type) throw new Error('That isn’t a picture.');
    if (sealed) {
      const r = await this.host.call('read', { path });
      const u = await this.host.call('unseal', { text: r.text });
      if (u.shut) throw new Error('This picture is locked with another key.');
      return { bytes: fromB64(u.text), type };
    }
    return { bytes: fromB64((await this.host.call('readFile', { path })).data), type };
  }

  async renameFolder(path, name) {
    const base = cleanTitle(name);
    if (!base || base === nameOf(path)) return path;
    return this.placeFolder(path, dirOf(path), base);
  }

  /** Move a folder, with everything in it, into another one, or to the top with ''. */
  async moveFolder(path, parent) {
    if (parent === path || parent.startsWith(`${path}/`)) throw new Error('A folder can’t go inside itself.');
    if (dirOf(path) === parent) return path;
    if (parent && !this.folders.has(parent)) throw new Error('That folder isn’t there any more.');
    return this.placeFolder(path, parent, nameOf(path));
  }

  async placeFolder(path, parent, base) {
    await this.save();
    return this.run(async () => {
      const to = freePath(parent, base, '', (p) => this.taken(p, path));
      const r = await this.host.call('move', { from: path, to });
      if (r.exists) throw new Error('A folder with that name already exists.');
      const swap = (p) => (p === path || p.startsWith(`${path}/`) ? to + p.slice(path.length) : p);
      this.folders = new Set([...this.folders].map(swap));
      const notes = [...this.notes.values()];
      this.notes = new Map();
      for (const n of notes) {
        const was = n.path;
        n.path = swap(n.path);
        n.dir = dirOf(n.path);
        this.notes.set(n.path, n);
        if (was !== n.path) this.moveHistory(was, n.path, n.locked);
      }
      if (this.cur) this.cur.dir = swap(this.cur.dir);
      this.layout.moved(path, to).catch((e) => this.emit('problem', { what: 'layout', message: e.message }));
      this.emit('list');
      return to;
    });
  }

  async trashFolder(path) {
    const inside = (p) => p === path || p.startsWith(`${path}/`);
    if (this.cur && inside(this.cur.dir)) { await this.save().catch(() => {}); this.cur = null; this.emit('removed'); }
    return this.run(async () => {
      const r = await this.host.call('trash', { path });
      for (const p of [...this.notes.keys()]) if (inside(dirOf(p))) this.notes.delete(p);
      for (const p of [...this.folders]) if (inside(p)) this.folders.delete(p);
      this.emit('list');
      return { undo: this.restorer(r.trashed, path) };
    });
  }

  /** Copy every note into another folder, then use that folder. Nothing is removed. */
  async copyInto(path) {
    await this.close();
    await this.refresh();
    await this.filling;
    const unread = [...this.notes.values()].filter((n) => n.text === null && !n.locked);
    if (unread.length) throw new Error(`${unread.length} notes could not be read, so nothing was copied. The first is “${unread[0].title}”.`);
    const all = [...this.notes.values()].filter((n) => !n.locked).map(({ dir, title, ext, text }) => ({ dir, title, ext, text }));
    // Locked notes are copied as they are, so this needs no key.
    for (const n of this.notes.values()) if (n.locked) all.push({ dir: n.dir, title: splitExt(nameOf(n.path))[0], ext: 'olai', text: (await this.host.call('read', { path: n.path })).text });
    const folders = [...this.folders].sort();
    await this.openRoot(path);
    return this.run(async () => {
      for (const f of folders) if (!this.folders.has(f)) await this.host.call('mkdir', { path: f });
      let copied = 0;
      for (const n of all) {
        const same = this.notes.get(join(n.dir, `${n.title}.${n.ext}`));
        if (same && (n.ext === 'olai' ? (await this.host.call('read', { path: same.path })).text : same.text) === n.text) continue;
        const tried = new Set();
        let r;
        do {
          const to = freePath(n.dir, n.title, n.ext, (p) => this.taken(p) || tried.has(key(p)));
          tried.add(key(to));
          r = await this.host.call('write', { path: to, text: n.text, mtime: null });
        } while (r.exists);
        copied++;
      }
      await this.scan();
      return copied;
    });
  }
}

const SHUT = 'Locked note';

// ---- What the list shows -------------------------------------------------------------

export function previewOf(text) {
  return text.slice(0, 1500)
    .replace(/^\ufeff/, '')
    .replace(/\\([!-/:-@[-`{-~])/g, (_, c) => String.fromCharCode(0xe000 + c.charCodeAt(0)))
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    // Tables read as their cells: "Item, Price · Rice, 450".
    .replace(/^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, (_, row) => `${row.split('|').map((c) => c.trim()).filter(Boolean).join(', ')} ·`)
    .replace(/^[ \t]*(?:`{3,}|~{3,}).*$/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|(\d+[.)])[ \t]+)/gm, (_, n) => (n ? `${n} ` : ''))
    .replace(/\[\[(?:[^[\]|]+\|)?([^[\]|]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__|~~|==|`)(?=\S)(.+?)\1/g, '$2')
    .replace(/(^|\W)[*_](?=\S)([^*_\n]+)[*_](?=\W|$)/g, '$1$2')
    .replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

const fold = (s) => s.normalize('NFC').toLowerCase();

const linkPattern = (title, flags = 'iu') => new RegExp(`(?<!!)\\[\\[${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\]\\]|\\|)`, flags);

/** Words, #tags, #"tags with spaces", is:starred and the like. A minus in front means "not". */
export function parseQuery(query) {
  return [...fold(query).matchAll(/(-?)(?:(#|is:)(?:"([^"]*)"?|(\S*))|"([^"]+)"?|(\S+))/gu)].map((m) => ({
    not: !!m[1], kind: m[2] === '#' ? 'tag' : m[2] ? 'is' : 'word', v: (m[3] ?? m[4] ?? m[5] ?? m[6] ?? '').trim(),
  })).filter((t) => t.v);
}
export const wordsOf = (query) => parseQuery(query).filter((t) => t.kind === 'word' && !t.not).map((t) => t.v);

export function matches(note, query) {
  const terms = parseQuery(query);
  if (!terms.length) return true;
  note.haystack ??= fold(`${note.title}\n${(note.text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')}`);
  return terms.every((t) => {
    let hit;
    if (t.kind === 'word') hit = note.haystack.includes(t.v);
    else if (t.kind === 'tag') hit = (note.tags || []).some((x) => fold(x).startsWith(t.v));
    else hit = { starred: note.starred, pinned: note.pinned, locked: note.locked, untagged: !note.tags?.length, todo: /^[ \t]*[-*+][ \t]+\[ \]/m.test(note.text || '') }[t.v];
    return !!hit !== t.not;
  });
}

/** The text around the first place a search term appears in the body. */
export function snippet(note, query) {
  const [term] = wordsOf(query);
  const body = (note.text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').replace(/[#*`>~=]+/g, '').replace(/\s+/g, ' ');
  const at = term ? fold(body).indexOf(term) : -1;
  if (at < 50) return note.preview;
  const from = body.indexOf(' ', at - 40) + 1 || at;
  return `…${body.slice(Math.min(from, at), at + 180)}`;
}

const collator = new Intl.Collator(['en', 'ta'], { numeric: true, sensitivity: 'base' });

export function arrange(notes, { sort = 'edited', dir = 'desc', group = 'date', pins = true } = {}, now = new Date()) {
  const sign = dir === 'asc' ? 1 : -1;
  const by = {
    edited: (a, b) => a.mtime - b.mtime,
    created: (a, b) => a.ctime - b.ctime,
    title: (a, b) => collator.compare(a.title, b.title),
  }[sort];
  const sorted = notes.slice().sort((a, b) => sign * by(a, b) || collator.compare(a.title, b.title));
  const groups = new Map();
  const add = (id, label, note) => {
    if (!groups.has(id)) groups.set(id, { id, label, notes: [] });
    groups.get(id).notes.push(note);
  };
  const pinned = pins ? sorted.filter((n) => n.pinned) : [];
  pinned.forEach((n) => add('pinned', 'Pinned', n));
  const rest = pins ? sorted.filter((n) => !n.pinned) : sorted;

  if (group === 'none') rest.forEach((n) => add('all', pinned.length ? 'Notes' : '', n));
  if (group === 'date') {
    const field = sort === 'created' ? 'ctime' : 'mtime';
    rest.forEach((n) => { const g = dateGroup(n[field], now); add(g, g, n); });
  }
  if (group === 'title') rest.forEach((n) => { const g = initial(n.title); add(g, g, n); });
  if (group === 'tag') {
    rest.forEach((n) => { if (n.tags?.length) n.tags.forEach((t) => add(`#${tagKey(t)}`, t, n)); else add('#', 'No tags', n); });
  }
  if (group === 'folder') rest.forEach((n) => add(`/${n.dir}`, n.dir ? n.dir.split('/').join(' / ') : 'Not in a folder', n));

  let out = [...groups.values()];
  const head = out.filter((g) => g.id === 'pinned');
  out = out.filter((g) => g.id !== 'pinned');
  if (group === 'title') out.sort((a, b) => (a.id === '#') - (b.id === '#') || collator.compare(a.id, b.id) * (sort === 'title' ? sign : 1));
  if (group === 'tag') out.sort((a, b) => (a.id === '#') - (b.id === '#') || collator.compare(a.label, b.label));
  if (group === 'folder') out.sort((a, b) => (a.id === '/') - (b.id === '/') || collator.compare(a.id, b.id));
  if (group === 'date' && sort === 'title') {
    const newest = (g) => Math.max(...g.notes.map((n) => n.mtime));
    out.sort((a, b) => newest(b) - newest(a));
  }
  return [...head, ...out];
}

/** "A" for Apple, "க" for கடை, "#" for anything that isn't a letter. */
export function initial(title) {
  const c = String.fromCodePoint((title.normalize('NFC') || '#').codePointAt(0));
  return /\p{L}/u.test(c) ? c.toUpperCase() : '#';
}

export function dateGroup(ms, now = new Date()) {
  const d = new Date(ms);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 864e5);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= 7) return 'Previous 7 days';
  if (days <= 30) return 'Previous 30 days';
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-GB', { month: 'long' });
  return String(d.getFullYear());
}

export function when(ms, now = new Date()) {
  const d = new Date(ms);
  const g = dateGroup(ms, now);
  if (g === 'Today') return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (g === 'Yesterday') return 'Yesterday';
  if (g === 'Previous 7 days') return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
