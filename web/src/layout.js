// How folders are arranged and dressed: their order in the sidebar, and each one's icon and
// colour. Kept in .olaimark.json at the top of the notes folder, so it syncs with the notes and
// both the Mac and Windows apps share it. Hidden files are never listed as notes.
//
//   { "version": 1,
//     "order": { "": ["Work", "Family"], "Work": ["Clients", "Archive"] },   parent → names
//     "looks": { "Work": { "icon": "book", "color": "pink" } } }              folder → look
//
// Folders not in a list come after the ones that are, A to Z.

export const LAYOUT_FILE = '.olaimark.json';

const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const nameIn = (p) => p.slice(p.lastIndexOf('/') + 1);

export class Layout {
  constructor(host) {
    this.host = host;
    this.order = {};
    this.looks = {};
    this.mtime = null;
    this.dirty = new Set(); // 'order:<parent>' and 'looks:<folder>' changed here, not yet written
    this.saving = null;
  }

  read(text) {
    let d = {};
    try { d = JSON.parse(text); } catch { /* broken: start again, and the next save replaces it */ }
    const order = {};
    for (const [k, v] of Object.entries(plain(d.order))) if (Array.isArray(v)) order[k] = v.filter((x) => typeof x === 'string');
    const looks = {};
    for (const [k, v] of Object.entries(plain(d.looks))) {
      const l = {};
      if (typeof v?.icon === 'string') l.icon = v.icon;
      if (typeof v?.color === 'string') l.color = v.color;
      if (l.icon || l.color) looks[k] = l;
    }
    return { order, looks };
  }

  /** Reads the file again. Returns true if anything changed. */
  async load() {
    let r;
    try { r = await this.host.call('read', { path: LAYOUT_FILE }); } catch { r = null; }
    if (!r) {
      const had = Object.keys(this.order).length + Object.keys(this.looks).length;
      if (!this.dirty.size) { this.order = {}; this.looks = {}; }
      this.mtime = null;
      return had > 0 && !this.dirty.size;
    }
    if (r.mtime === this.mtime) return false;
    const before = this.text();
    this.mtime = r.mtime;
    this.take(this.read(r.text));
    return this.text() !== before;
  }

  /** Their version, with what changed here on top. */
  take(theirs) {
    const order = { ...theirs.order };
    const looks = { ...theirs.looks };
    for (const k of this.dirty) {
      const [kind, key] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
      const mine = kind === 'order' ? this.order : this.looks;
      const into = kind === 'order' ? order : looks;
      if (key in mine) into[key] = mine[key]; else delete into[key];
    }
    this.order = order;
    this.looks = looks;
  }

  text() {
    const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
    return `${JSON.stringify({ version: 1, order: sorted(this.order), looks: sorted(this.looks) }, null, 2)}\n`;
  }

  save() {
    if (this.saving) return this.saving.then(() => (this.dirty.size ? this.save() : undefined));
    this.saving = (async () => {
      for (let i = 0; i < 5 && this.dirty.size; i++) {
        const sent = new Set(this.dirty);
        const r = await this.host.call('write', { path: LAYOUT_FILE, text: this.text(), mtime: this.mtime });
        if (r.conflict) { this.mtime = r.mtime; this.take(this.read(r.text)); continue; }
        if (r.exists || r.missing) {
          // Made or removed on another computer since this one last looked.
          let t = null;
          try { t = await this.host.call('read', { path: LAYOUT_FILE }); } catch { /* gone */ }
          this.mtime = t ? t.mtime : null;
          if (t) this.take(this.read(t.text));
          continue;
        }
        this.mtime = r.mtime;
        for (const k of sent) this.dirty.delete(k);
      }
    })().finally(() => { this.saving = null; });
    return this.saving;
  }

  // ---- Order ----

  /** Sorts sibling folders: listed ones in their order, the rest after them, A to Z. */
  sort(folders, parent) {
    const list = this.order[parent] || [];
    const rank = (f) => { const i = list.indexOf(nameIn(f)); return i < 0 ? Infinity : i; };
    return [...folders].sort((a, b) => rank(a) - rank(b) || nameIn(a).localeCompare(nameIn(b), ['en', 'ta'], { numeric: true, sensitivity: 'base' }));
  }

  /** Puts folder f just before or after sibling `next` (null: last). siblings: all folders in that parent. */
  place(f, next, after, siblings) {
    const parent = parentOf(f);
    const names = this.sort(siblings, parent).map(nameIn).filter((n) => n !== nameIn(f));
    let at = next ? names.indexOf(nameIn(next)) : names.length;
    if (at < 0) at = names.length; else if (after) at += 1;
    names.splice(at, 0, nameIn(f));
    this.order[parent] = names;
    this.dirty.add(`order:${parent}`);
    return this.save();
  }

  /** Back to A to Z for the folders in parent. */
  reset(parent) {
    if (!(parent in this.order)) return Promise.resolve();
    delete this.order[parent];
    this.dirty.add(`order:${parent}`);
    return this.save();
  }

  // ---- Looks ----

  look(f) { return this.looks[f] || {}; }

  dress(f, patch) {
    this.looks[f] = { ...this.look(f), ...patch };
    this.dirty.add(`looks:${f}`);
    return this.save();
  }

  // ---- Keeping up with renames and moves ----

  /** Folder `from` is now `to` (with everything inside it). */
  moved(from, to) {
    const swap = (p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    const re = (o, kind) => {
      const out = {};
      for (const [k, v] of Object.entries(o)) {
        const k2 = swap(k);
        if (k2 !== k) { this.dirty.add(`${kind}:${k}`); this.dirty.add(`${kind}:${k2}`); }
        out[k2] = v;
      }
      return out;
    };
    this.order = re(this.order, 'order');
    this.looks = re(this.looks, 'looks');
    const [p1, p2] = [parentOf(from), parentOf(to)];
    const list1 = this.order[p1];
    if (list1?.includes(nameIn(from))) {
      if (p1 === p2) this.order[p1] = list1.map((n) => (n === nameIn(from) ? nameIn(to) : n));
      else this.order[p1] = list1.filter((n) => n !== nameIn(from));
      this.dirty.add(`order:${p1}`);
    }
    return this.dirty.size ? this.save() : Promise.resolve();
  }
}
