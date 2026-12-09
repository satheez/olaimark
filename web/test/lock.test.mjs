import test from 'node:test';
import assert from 'node:assert/strict';
import { Library } from '../src/library.js';
import { Settings } from '../src/settings.js';
import { MemoryHost } from '../dev/memory-host.js';
import { para } from '../src/model.js';

const KEY = 'K123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const OTHER = 'K999-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const setup = async (files = {}, key = KEY) => {
  const host = new MemoryHost(files);
  const everything = [];
  const call = host.call.bind(host);
  host.call = (name, args) => { if (name === 'write') everything.push(args.text, args.path); return call(name, args); };
  const lib = new Library(host, new Settings({ saveDelay: 1e6 }, () => {}));
  const events = [];
  for (const n of ['conflict', 'removed', 'reload', 'problem']) lib.addEventListener(n, (e) => events.push(n));
  await lib.openRoot('/notes');
  await lib.filling;
  if (key) await host.call('keyHold', { key, current: true });
  return { host, lib, events, everything, all: () => JSON.stringify(host.files()) };
};
const type = (lib, x) => lib.edited([para(x)]);
const only = (lib) => [...lib.notes.values()][0];

test('locking replaces the readable file with one that gives nothing away', async () => {
  const { lib, host, all } = await setup({ 'Work/Salary plan.md': 'ask for **more**\n' });
  const n = only(lib);
  await lib.setLocked(n, true);
  const [path] = Object.keys(host.files());
  assert.match(path, /^Work\/locked-[0-9a-f]{16}\.olai$/);
  assert.ok(!/Salary|ask|more/.test(all()));
  assert.equal(host.bin.size, 0, 'not left readable in the Trash');
  assert.deepEqual([n.title, n.text, n.locked], ['Salary plan', 'ask for **more**\n', true]);
});

test('a new locked note is never written in readable form, not even once', async () => {
  const { lib, everything } = await setup();
  await lib.create('', true);
  type(lib, 'secret one');
  await lib.save();
  lib.setTitle('secret title');
  type(lib, 'secret two');
  await lib.close();
  assert.ok(everything.length >= 4);
  assert.ok(!everything.some((x) => /secret/.test(x)), 'nothing readable was written');
  assert.deepEqual([only(lib).title, only(lib).text], ['secret title', 'secret two\n']);
});

test('after locking the app, nothing readable is kept in memory, and the key brings it back', async () => {
  const { lib, host } = await setup({ 'a.md': 'secret\n', 'b.md': 'open\n' });
  await lib.setLocked(lib.notes.get('a.md'), true);
  const n = [...lib.notes.values()].find((x) => x.locked);
  await lib.open(n.path);
  type(lib, 'secret, edited');
  await lib.shut();
  assert.equal(lib.cur, null);
  assert.ok(!/secret/.test(JSON.stringify([...lib.notes.values()])));
  assert.deepEqual([n.title, n.text, n.shut], ['Locked note', null, true]);
  await assert.rejects(lib.open(n.path), (e) => e.shut);
  await lib.refresh();
  assert.equal(n.shut, true);
  await host.call('keyHold', { key: OTHER, current: false });
  await lib.reopen();
  assert.equal(n.shut, true, 'a different key does not open it');
  await host.call('keyHold', { key: KEY, current: true });
  await lib.reopen();
  assert.deepEqual([n.title, n.text], ['a', 'secret, edited\n']);
});

test('a save that fails stops the app from locking, so no words are lost', async () => {
  const { lib, host } = await setup();
  await lib.create('', true);
  type(lib, 'precious');
  host.fail = 'Disk full';
  await assert.rejects(lib.shut());
  assert.equal(lib.cur.doc.blocks[0].runs[0].x, 'precious');
  host.fail = null;
  await lib.shut();
  await host.call('keyHold', { key: KEY, current: true });
  await lib.reopen();
  assert.equal(only(lib).text, 'precious\n');
});

test('a locked copy that does not read back is thrown away and the original stays', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  const { call } = host;
  host.call = async (name, args) => { const r = await call(name, args); return name === 'unseal' ? { ...r, text: r.text.replace('one', 'two') } : r; };
  await assert.rejects(lib.setLocked(only(lib), true), /nothing was changed/);
  assert.deepEqual(host.files(), { 'a.md': 'one\n' });
});

test('a file that changes while it is being locked is not deleted', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  const { call } = host;
  host.call = async (name, args) => { if (name === 'remove' && args.path === 'a.md') host.outside('a.md', 'newer\n'); return call(name, args); };
  await assert.rejects(lib.setLocked(only(lib), true), /changed somewhere else/);
  assert.deepEqual(host.files(), { 'a.md': 'newer\n' });
});

test('removing a lock gives back the same file', async () => {
  const { lib, host } = await setup({ 'Idea.md': '* x\n\n\ny' });
  const n = only(lib);
  await lib.open(n.path);
  await lib.setLocked(n, true);
  type(lib, 'changed');
  await lib.save();
  await lib.setLocked(n, false);
  assert.deepEqual(host.files(), { 'Idea.md': 'changed' });
  type(lib, 'again');
  await lib.close();
  assert.deepEqual(host.files(), { 'Idea.md': 'again' });
});

test('renaming, moving, pinning and copying a locked note keep it locked', async () => {
  const { lib, host, all } = await setup({ 'a.md': 'secret\n', 'Work/w.md': 'w\n' });
  const n = lib.notes.get('a.md');
  await lib.setLocked(n, true);
  await lib.rename(n, 'Secret name');
  await lib.pin(n, true);
  await lib.moveTo(n, 'Work');
  const copy = await lib.duplicate(n);
  assert.ok(!/secret/i.test(all()));
  assert.deepEqual([n.title, n.dir, n.pinned, copy.title, copy.locked], ['Secret name', 'Work', true, 'Secret name copy', true]);
  assert.ok(Object.keys(host.files()).every((p) => p.startsWith('Work/')));
});

test('changed in two places: both versions are kept, both locked', async () => {
  const { lib, host, events, all } = await setup({ 'a.md': 'base\n' });
  const n = only(lib);
  await lib.setLocked(n, true);
  await lib.open(n.path);
  const theirs = await host.call('seal', { text: JSON.stringify({ title: 'a', ext: 'md', created: 1, text: 'theirs\n' }) });
  type(lib, 'mine');
  host.outside(n.path, theirs.text);
  await lib.save();
  assert.deepEqual(events, ['conflict']);
  assert.deepEqual([...lib.notes.values()].map((x) => x.text).sort(), ['mine\n', 'theirs\n']);
  assert.ok(!/mine|theirs/.test(all()));
});

test('changing the key locks everything again with the new one', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n', 'b.md': 'two\n' });
  for (const n of [...lib.notes.values()]) await lib.setLocked(n, true);
  await host.call('keyHold', { key: OTHER, current: true });
  assert.equal(await lib.relock(), 0);
  await lib.shut();
  await host.call('keyHold', { key: KEY, current: true });
  await lib.reopen();
  assert.ok([...lib.notes.values()].every((n) => n.shut), 'the old key no longer opens them');
  await host.call('keyHold', { key: OTHER, current: true });
  await lib.reopen();
  assert.deepEqual([...lib.notes.values()].map((n) => n.text).sort(), ['one\n', 'two\n']);
});

test('locked notes can be copied to another folder without the key', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.setLocked(only(lib), true);
  const before = host.files('/notes');
  await lib.shut();
  await lib.copyInto('/drive');
  assert.deepEqual(host.files('/drive'), before);
});
