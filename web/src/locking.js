// Encryption and the app lock. They are separate: encryption protects the files, and
// is on all the time. The lock decides whether this Mac keeps the key.
//
//   lock off   the key is in the Mac's Keychain, so Olaimark opens the notes by itself
//   lock on    the key is kept nowhere, and has to be entered each time
//
// Encrypting happens on the Mac side (mac/Sources/OlaimarkCore/Vault.swift). The key passes
// through here only while it is being shown or typed.
import { h, iconButton, svg, ask, clearToasts, closeMenu, toast } from './ui.js';
import { OS, onWindows } from './words.js';

const NO_WAY = 'There is no reset. Without this key, your notes can’t be opened by you, by Olaimark or by anyone else.';
const WRONG = 'That isn’t the key for these notes.';
const some = (n) => `${n} ${n === 1 ? 'note' : 'notes'}`;

export class Locking extends EventTarget {
  constructor(app) {
    super();
    this.app = app;
    this.open = false; // is the key in memory?
    this.active = Date.now();
    this.veil = document.getElementById('veil');
    for (const n of ['keydown', 'mousedown', 'mousemove', 'wheel']) addEventListener(n, () => { this.active = Date.now(); }, { passive: true, capture: true });
    const idle = () => {
      const limit = this.get('lockAfter');
      if (this.open && this.locks && limit && Date.now() - this.active > limit * 60000) this.lock();
    };
    setInterval(idle, 5000);
    document.addEventListener('visibilitychange', idle);
  }

  get(k) { return this.app.settings.get(k); }
  set(k, v) { this.app.settings.set(k, v); }
  get notes() { return [...this.app.lib.notes.values()]; }
  get any() { return this.notes.some((n) => n.locked); }
  /** Notes that are still ordinary files. */
  get loose() { return this.notes.filter((n) => !n.locked); }
  /** Is everything meant to be encrypted? */
  get encrypts() { return this.get('encrypt'); }
  /** Is the app lock on? */
  get locks() { return this.get('appLock') === 'on'; }
  get ready() { return !!this.get('keyId') || this.any; }
  get covering() { return this.any && !this.open; }
  changed() { this.dispatchEvent(new Event('change')); }

  // ---- Having the key ----

  /** At launch: with the lock off, take the key from the Keychain. */
  async wake() {
    if (this.locks) return;
    const slow = setTimeout(() => this.waiting(), 600);
    try {
      const { held } = await this.app.host.call('keyLoad', { current: this.get('keyId') });
      this.open = held.length > 0;
    } catch (e) { this.problem = e.message; } finally {
      clearTimeout(slow);
      this.veil.hidden = true;
    }
  }

  /** Once the folder is open: was it the right key? */
  async settle() {
    // Before version 3, having a key meant that the app locked.
    if (!this.get('appLock')) this.set('appLock', this.any && this.get('keyId') && !this.open ? 'on' : 'off');
    if (!this.open || !this.any) return;
    await this.app.lib.filling;
    const read = this.notes.filter((n) => n.locked && n.keyId);
    if (!this.open || !read.length || read.some((n) => !n.shut) || this.app.lib.cur?.dirty) return;
    await this.app.lib.shut();
    this.open = false;
    this.cover();
    this.changed();
  }

  /** Make sure the key is in memory. Asks for it, or makes one the first time. */
  async need() {
    if (this.open) return true;
    const got = this.ready ? await this.enter() : 'new';
    return got === 'new' ? this.make() : got;
  }

  /** Try a typed key. Throws with the reason when it isn't right. */
  async use(typed) {
    const { host, lib } = this.app;
    const { id } = await host.call('keyId', { key: typed });
    await Promise.race([lib.filling, new Promise((r) => { setTimeout(r, 4000); })]);
    const used = new Set(this.notes.filter((n) => n.locked && n.keyId).map((n) => n.keyId));
    const mine = this.get('keyId');
    if (id !== mine && !used.has(id)) throw new Error(WRONG);
    // The key may have been changed, or made, on another Mac.
    const current = id === mine || !mine || !used.has(mine);
    await host.call('keyHold', { key: typed, current });
    if (current) this.set('keyId', id);
    if (!mine && this.any) this.set('encrypt', true); // these notes were encrypted on another Mac
    this.open = true;
    this.problem = '';
    this.active = Date.now();
    if (!this.locks && this.any) await this.keep();
    await lib.reopen();
    this.changed();
  }

  /** Put the key in the Keychain. If that fails, the lock has to be on. */
  async keep() {
    try { await this.app.host.call('keyKeep', {}); return true; } catch (e) {
      this.set('appLock', 'on');
      toast(`The key couldn’t be kept on this ${OS.computer}, so Olaimark will ask for it each time. ${e.message}`, null, 15000);
      return false;
    }
  }

  field(label) {
    const input = h('input', { type: 'password', class: 'key', 'aria-label': label, placeholder: 'Paste or type your key', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' });
    const eye = iconButton('eye', 'Show the key', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.replaceChildren(svg(show ? 'eyeOff' : 'eye', 17));
      eye.title = show ? 'Hide the key' : 'Show the key';
      eye.setAttribute('aria-label', eye.title);
      input.focus();
    }, { size: 17 });
    return { input, row: h('div', { class: 'keyrow' }, input, eye) };
  }

  form(label, button, submit) {
    const { input, row } = this.field(label);
    const why = h('p', { class: 'why', role: 'alert' });
    const go = h('button', { type: 'submit', class: 'btn main' }, button);
    const form = h('form', {}, row, why, go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      go.disabled = true;
      why.textContent = '';
      try { await submit(input.value); input.value = ''; } catch (x) { why.textContent = x.message; input.focus(); input.select(); } finally { go.disabled = false; }
    });
    /** Put other buttons beside the main one. */
    const act = (...other) => { const row2 = h('div', { class: 'acts' }, ...other); go.before(row2); row2.append(go); };
    return { form, input, go, why, act };
  }

  dialog(title, build) {
    closeMenu();
    const before = document.activeElement;
    return new Promise((done) => {
      const d = h('dialog', { class: 'ask keys-dlg', 'aria-label': title });
      let answer = false;
      const fill = (...kids) => d.replaceChildren(...kids);
      build({ fill, finish: (v) => { answer = v; d.close(); }, cancel: () => h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel') });
      d.addEventListener('close', () => { d.replaceChildren(); d.remove(); before?.focus?.({ preventScroll: true }); done(answer); });
      document.body.append(d);
      d.showModal();
      d.querySelector('[autofocus],input,.main')?.focus();
    });
  }

  enter() {
    return this.dialog('Enter your key', ({ fill, finish, cancel }) => {
      const f = this.form('Key', 'Continue', async (typed) => { await this.use(typed); finish(true); });
      // Nothing is encrypted with it yet, so a lost key can simply be replaced.
      f.act(...[cancel(), !this.any && h('button', { type: 'button', class: 'btn', onclick: () => finish('new') }, 'Get a new key')].filter(Boolean));
      fill(h('h2', {}, 'Enter your key'), h('p', {}, this.any ? 'Some of your notes need it.' : 'You already have a key from before. Use it, or get a new one if you don’t have it any more.'), f.form);
    });
  }

  /** Ask for the key even when the app is open, so that only its owner can go on. */
  prove(title, text, button) {
    const { host } = this.app;
    return this.dialog(title, ({ fill, finish, cancel }) => {
      const f = this.form('Key', button, async (typed) => {
        const { id } = await host.call('keyId', { key: typed });
        if (id !== this.get('keyId')) throw new Error(WRONG);
        await host.call('keyHold', { key: typed, current: true });
        finish(true);
      });
      f.act(cancel());
      fill(h('h2', {}, title), h('p', {}, text), f.form);
    });
  }

  /** Show a new key, then make sure it was saved by asking for it back. */
  make(title = 'Your new key') {
    const { host } = this.app;
    return this.dialog(title, ({ fill, finish, cancel }) => {
      let key = '';
      const first = async () => {
        key ||= (await host.call('keyNew')).key;
        const box = h('div', { class: 'newkey', 'aria-label': 'Your key' }, key.split('-').map((g) => h('span', {}, g)));
        fill(h('h2', {}, title), h('p', {}, `It opens your notes on any ${OS.computer === 'PC' ? 'computer' : 'Mac'}. Save it in your password manager now, or write it down and keep it somewhere safe.`), box,
          h('p', { class: 'stop' }, svg('alert', 18), h('span', {}, NO_WAY)),
          h('div', { class: 'acts' }, cancel(),
            h('button', { class: 'btn', onclick: async () => { await host.call('copySecret', { text: key }); toast('Key copied. It leaves the clipboard in one minute.'); } }, svg('copy', 15), 'Copy'),
            h('button', { class: 'btn main', onclick: second }, 'I’ve saved it')));
      };
      const second = () => {
        const f = this.form('Your new key', 'Finish', async (typed) => {
          const [a, b] = await Promise.all([host.call('keyId', { key: typed }), host.call('keyId', { key })]);
          if (a.id !== b.id) throw new Error('That’s a different key. Check what you saved.');
          await host.call('keyHold', { key, current: true });
          this.set('keyId', a.id);
          await this.app.settings.store();
          this.open = true;
          this.active = Date.now();
          key = '';
          this.changed();
          finish(true);
        });
        f.act(h('button', { type: 'button', class: 'btn', onclick: first }, 'Back'));
        fill(h('h2', {}, 'Enter the key you saved'), h('p', {}, 'This checks that your copy is right before anything is encrypted with it.'), f.form);
        f.input.focus();
      };
      first();
    });
  }

  async change() {
    const { host, lib } = this.app;
    const n = this.notes.filter((x) => x.locked).length;
    const title = 'Change your key?';
    const text = `You’ll get a new key, and ${n === 1 ? 'your note is' : `all ${n} notes are`} encrypted again with it. Keep the old key too: older versions that ${this.app.lib.root?.service || 'your sync service'} still holds open only with that one.`;
    // With the lock on, someone at an open Mac must not be able to swap the key.
    const ok = this.locks ? await this.prove(title, `${text} Enter your key now to go on.`, 'Get a new key')
      : (await this.need()) && await ask({ title, text, actions: [{ label: 'Get a new key', main: true, value: true }] });
    if (!ok || !(await this.make())) return;
    if (!this.locks) await this.keep();
    try {
      const left = await lib.relock();
      if (!left) await host.call('keyDrop', this.locks ? {} : { except: this.get('keyId') });
      toast(left ? `Key changed. ${some(left)} still ${left === 1 ? 'needs' : 'need'} a different key.` : 'Key changed');
    } catch (e) { toast(`Some notes still use the old key, so keep both. ${e.message}`, null, 15000); }
  }

  async test() {
    if (await this.prove('Check your key', 'Enter the copy you saved, to make sure it’s right.', 'Check')) toast('That’s the right key. Keep it safe.');
  }

  // ---- Locking the app ----

  /** Turn the lock on or off. Both need the key: see why in each text. */
  async setLock(on) {
    const { host, settings } = this.app;
    const ok = on
      ? await this.prove('Turn on the lock?', `Olaimark will ask for your key when you open it, after a while unused and after sleep. The key is then no longer kept on this ${OS.computer}, so enter your own copy now to show that you have it.`, 'Turn on')
      : await this.prove('Remove the lock?', `Olaimark will open without asking, using the key kept in ${OS.keyStore}. Your notes stay encrypted. Enter your key to remove the lock.`, 'Remove lock');
    if (!ok) return false;
    if (on) {
      try { await host.call('keyDrop', {}); } catch (e) { toast(`The lock is still off. ${e.message}`, null, 12000); return false; }
    } else if (!(await this.keep())) return false;
    this.set('appLock', on ? 'on' : 'off');
    await settings.store();
    this.active = Date.now();
    this.changed();
    toast(on ? 'The lock is on' : 'The lock is removed. Your notes are still encrypted.');
    return true;
  }

  /** Forget the key. Returns false if unsaved words would be lost. */
  async lock(byHand) {
    if (byHand && !this.any) { this.app.openPrefs('lock'); return true; }
    if (!this.open) return true;
    if (!this.locks && (!byHand || !(await this.setLock(true)))) return true;
    if (this.busy) return false;
    this.busy = true;
    try {
      this.resume = this.app.lib.cur?.note?.path || '';
      await this.app.lib.shut();
      this.open = false;
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      closeMenu();
      this.app.wipe();
      this.cover();
      this.changed();
      return true;
    } catch (e) {
      if (byHand) toast(`Not locked yet, because your last changes aren’t saved. ${e.message}`);
      return false;
    } finally { this.busy = false; }
  }

  cover() {
    const on = this.covering;
    this.veil.hidden = !on;
    document.getElementById('app').classList.toggle('veiled', on);
    document.getElementById('app').inert = on;
    if (!on) { this.veil.replaceChildren(); return; }
    const f = this.form('Key', 'Unlock', async (typed) => {
      await this.use(typed);
      this.cover();
      await this.app.resume(this.resume);
    });
    f.go.classList.add('big');
    const why = this.locks ? 'Only your key opens it. There is no reset.' : this.problem ? `${this.problem} Enter your key to go on.` : `These notes are encrypted. Enter your key once, and this ${OS.computer} will remember it.`;
    this.paint(h('h1', {}, this.locks ? 'Olaimark is locked' : 'Enter your key'), f.form, h('p', { class: 'tip' }, why),
      h('button', { type: 'button', class: 'other', onclick: () => this.app.changeRoot() }, 'Use a different notes folder…'));
    f.input.focus();
  }

  paint(...kids) { this.veil.replaceChildren(h('div', { class: 'bar' }), h('div', { class: 'box' }, h('img', { src: this.app.logo, alt: '' }), ...kids)); }

  /** macOS is asking the person whether Olaimark may use the key, as it does after an update. */
  waiting() {
    this.paint(h('h1', {}, 'Opening your notes'), h('p', {}, onWindows ? 'This takes a moment.' : 'If macOS asks for your Mac’s login password, that’s to use the key kept in your Keychain. Choose Always Allow.'));
    this.veil.hidden = false;
    this.app.appear();
  }

  // ---- Encrypting the notes ----

  /** Encrypt every note there is, and from now on every new one. */
  async encrypt() {
    const { lib, settings } = this.app;
    const drive = lib.root?.service;
    const n = this.loose.length;
    const first = !this.encrypts;
    const ok = await ask({
      title: first ? 'Encrypt your notes?' : `Encrypt ${some(n)}?`,
      text: `${drive || 'The folder'} will hold only scrambled text, and other apps can’t read it.${first ? ' You write as before.' : ''}${n ? ` The readable ${n === 1 ? 'file is' : `${n} files are`} deleted for good, not moved to the Mac’s Trash.${drive ? ` ${drive} may keep the old ${n === 1 ? 'one' : 'ones'} in its own trash for about 30 days, so empty that too.` : ''}` : ''}`,
      cancel: first ? 'Not now' : undefined,
      actions: [{ label: first ? 'Continue' : 'Encrypt', main: true, value: true }],
    });
    if (!ok || !(await this.need())) return false;
    if (first && !this.locks) {
      const how = await ask({
        title: 'Should Olaimark ask for your key?',
        text: `Your notes are encrypted either way. If it doesn’t ask, the key is kept in ${OS.keyStore} and your notes just open. If it asks, the key isn’t kept, and nobody at this ${OS.computer} can read them without it. You can change this in Settings.`,
        actions: [{ label: 'Ask each time', value: 'on' }, { label: 'Just open', main: true, value: 'off' }],
      });
      if (!how) return false;
      if (how === 'on') this.set('appLock', 'on');
      else await this.keep();
    }
    this.set('encrypt', true);
    await settings.store();
    await lib.flush().catch(() => {});
    if (lib.cur && !lib.cur.note) lib.cur.locked = true;
    const { done, failed } = await this.each(this.loose, true);
    clearToasts();
    toast(failed.length ? `${some(done)} encrypted, ${failed.length} not. ${failed[0]}` : n ? `${some(done)} encrypted` : 'New notes will be encrypted', null, failed.length ? 15000 : 4000);
    this.changed();
    return true;
  }

  /** Offer it once, to someone whose notes are still ordinary files. */
  async offer() {
    if (this.encrypts || this.get('offered') || this.covering) return;
    this.set('offered', true);
    await this.encrypt();
  }

  /** Encrypt or decrypt several notes, saying how far it is if that takes a while. */
  async each(list, on) {
    let done = 0;
    let told = Date.now();
    const failed = [];
    this.working = true;
    for (const n of list) {
      this.active = Date.now(); // don't lock the app halfway
      try { await this.app.lib.setLocked(n, on); done++; } catch (e) { failed.push(`“${n.title}”: ${e.message}`); }
      if (Date.now() - told > 1500) { told = Date.now(); clearToasts(); toast(`${done} of ${list.length} ${on ? 'encrypted' : 'done'}`); }
    }
    this.working = false;
    return { done, failed };
  }

  /** Turn every note back into an ordinary file, then stop using a key. */
  async stop() {
    const { host, lib, settings } = this.app;
    const n = this.notes.filter((x) => x.locked).length;
    const ok = await this.prove('Stop encrypting?', `${n ? `${n === 1 ? 'Your note becomes an ordinary file' : `Your ${n} notes become ordinary files`} again, which anyone with access to the folder can read. ` : ''}Keep your key if it also opens notes in another folder or in older copies.`, 'Stop encrypting');
    if (!ok) return false;
    this.open = true;
    try {
      await lib.flush();
      const { done, failed } = await this.each(this.notes.filter((x) => x.locked), false);
      if (failed.length) { toast(`Encryption is still on. ${some(done)} changed, ${failed.length} not. ${failed[0]}`, null, 15000); return false; }
      if (lib.cur) lib.cur.locked = false;
      await lib.shut();
      this.open = false;
      for (const [k, v] of [['keyId', ''], ['encrypt', false], ['appLock', 'off']]) this.set(k, v);
      await settings.store();
      await host.call('keyDrop', {}).catch(() => {});
      this.cover();
      this.changed();
      clearToasts();
      toast('Your notes are ordinary files again');
      return true;
    } catch (e) { toast(`Encryption is still on. ${e.message}`, null, 12000); return false; }
  }
}
