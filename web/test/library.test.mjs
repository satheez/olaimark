import test from 'node:test';
import assert from 'node:assert/strict';
import { Library, arrange, initial, matches, previewOf } from '../src/library.js';
import { Settings } from '../src/settings.js';
import { MemoryHost } from '../dev/memory-host.js';
import { cleanTitle, titleFrom } from '../src/names.js';
import { para, plain } from '../src/model.js';

const setup = async (files = {}) => {
  const host = new MemoryHost(files);
  const settings = new Settings({ saveDelay: 1e6 }, () => {});
  const lib = new Library(host, settings);
  const events = [];
  for (const n of ['conflict', 'reload', 'removed', 'renamed', 'problem']) lib.addEventListener(n, (e) => events.push([n, e.detail]));
  await lib.openRoot('/notes');
  await lib.filling;
  return { host, lib, events, settings };
};
const type = (lib, x) => lib.edited([para(x)]);

test('opening a folder finds its notes and subfolders', async () => {
  const { lib } = await setup({ 'a.md': '# hi', 'Work/b.txt': 'x', 'Work/Deep/c.md': 'y', 'image.png': '?', '.hidden/z.md': 'no' });
  assert.deepEqual([...lib.notes.keys()].sort(), ['Work/Deep/c.md', 'Work/b.txt', 'a.md']);
  assert.deepEqual([...lib.folders].sort(), ['Work', 'Work/Deep']);
  assert.equal(lib.notes.get('a.md').preview, 'hi');
});

test('a new note becomes a file named by its title', async () => {
  const { lib, host } = await setup();
  await lib.create('');
  lib.setTitle('Plan: A/B');
  type(lib, 'body');
  await lib.close();
  assert.deepEqual(host.files(), { 'Plan - A-B.md': 'body\n' });
});

test('an empty new note leaves nothing behind', async () => {
  const { lib, host } = await setup();
  await lib.create('');
  await lib.close();
  assert.deepEqual(host.files(), {});
});

test('a note without a title is named by its first words', async () => {
  const { lib, host } = await setup();
  await lib.create('');
  type(lib, 'இன்று');
  await lib.save();
  assert.deepEqual(Object.keys(host.files()), ['இன்று.md']);
  type(lib, 'இன்று கடைக்குப் போக வேண்டும்');
  await lib.close();
  assert.deepEqual(Object.keys(host.files()), ['இன்று கடைக்குப் போக வேண்டும்.md']);
});

test('names never collide', async () => {
  const { lib, host } = await setup({ 'Idea.md': 'old\n' });
  await lib.create('');
  lib.setTitle('idea');
  type(lib, 'new');
  await lib.close();
  assert.deepEqual(host.files(), { 'Idea.md': 'old\n', 'idea 2.md': 'new\n' });
});

test('renaming moves the file, including a change of case only', async () => {
  const { lib, host } = await setup({ 'idea.md': 'x\n' });
  await lib.open('idea.md');
  lib.setTitle('Idea');
  await lib.close();
  assert.deepEqual(host.files(), { 'Idea.md': 'x\n' });
});

test('opening a note without editing it never writes', async () => {
  const { lib, host } = await setup({ 'a.md': 'x\n\n\n* y' });
  await lib.open('a.md');
  await lib.close();
  assert.equal(host.writes, 0);
});

test('a change from outside shows up in the open note', async () => {
  const { lib, host, events } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  host.outside('a.md', 'two\n');
  await lib.refresh();
  assert.deepEqual(events.map((e) => e[0]), ['reload']);
  assert.equal(lib.cur.base, 'two\n');
});

test('edits on both sides keep both versions', async () => {
  const { lib, host, events } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'mine');
  host.outside('a.md', 'theirs\n');
  await lib.refresh();
  await lib.save();
  const files = host.files();
  assert.equal(files['a.md'], 'mine\n');
  const other = Object.keys(files).find((k) => k !== 'a.md');
  assert.match(other, /^a \(other version .*\)\.md$/);
  assert.equal(files[other], 'theirs\n');
  assert.equal(events.filter((e) => e[0] === 'conflict').length, 1);
});

test('a touched file with the same text is not a conflict', async () => {
  const { lib, host, events } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'mine');
  host.outside('a.md', 'one\n');
  await lib.save();
  assert.deepEqual(host.files(), { 'a.md': 'mine\n' });
  assert.equal(events.length, 0);
});

test('a file deleted elsewhere while being edited is saved again', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'mine');
  host.outside('a.md', null);
  await lib.refresh();
  await lib.save();
  assert.deepEqual(Object.values(host.files()), ['mine\n']);
});

test('a file renamed elsewhere is followed', async () => {
  const { lib, host, events } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  host.outside('a.md', null);
  host.outside('b.md', 'one\n');
  await lib.refresh();
  assert.equal(lib.cur.note.path, 'b.md');
  assert.deepEqual(events.map((e) => e[0]), ['renamed']);
});

test('typing during a save is not lost', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'first');
  const p = lib.save();
  await new Promise((r) => lib.addEventListener('state', (e) => e.detail === 'saving' && r(), { once: true }));
  type(lib, 'second');
  await p;
  assert.equal(lib.cur.dirty, true);
  await lib.close();
  assert.deepEqual(host.files(), { 'a.md': 'second\n' });
});

test('a failed save keeps the text and succeeds later', async () => {
  const { lib, host, events } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'mine');
  host.fail = 'Disk full';
  await assert.rejects(lib.save());
  assert.equal(lib.cur.dirty, true);
  assert.equal(events[0][0], 'problem');
  host.fail = null;
  await lib.save();
  assert.deepEqual(host.files(), { 'a.md': 'mine\n' });
  clearTimeout(lib.timer);
});

test('a note that cannot be saved stays open', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n', 'b.md': 'b' });
  await lib.open('a.md');
  type(lib, 'mine');
  host.fail = 'Offline';
  await assert.rejects(lib.open('b.md'));
  assert.equal(lib.cur.note.path, 'a.md');
  clearTimeout(lib.timer);
});

test('pinning, trash and undo', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  const n = lib.notes.get('a.md');
  await lib.pin(n, true);
  assert.equal(host.files()['a.md'], '---\npinned: true\n---\n\none\n');
  assert.equal(n.pinned, true);
  await lib.pin(n, false);
  assert.equal(host.files()['a.md'], 'one\n');
  const { undo } = await lib.trash(n);
  assert.deepEqual(host.files(), {});
  await undo();
  assert.ok(lib.notes.has('a.md'));
});

test('folders: rename carries the open note along', async () => {
  const { lib, host } = await setup({ 'Work/a.md': 'one\n' });
  await lib.open('Work/a.md');
  type(lib, 'two');
  await lib.renameFolder('Work', 'Office');
  type(lib, 'three');
  await lib.close();
  assert.deepEqual(host.files(), { 'Office/a.md': 'three\n' });
});

test('copying notes into another folder leaves the old folder alone', async () => {
  const { lib, host } = await setup({ 'Work/a.md': 'one\n', 'b.md': 'b\n' });
  host.roots['/drive'] = host.make({ 'b.md': 'different\n' });
  await lib.copyInto('/drive');
  assert.deepEqual(host.files('/drive'), { 'b.md': 'different\n', 'b 2.md': 'b\n', 'Work/a.md': 'one\n' });
  assert.deepEqual(host.files('/notes'), { 'Work/a.md': 'one\n', 'b.md': 'b\n' });
});

test('grouping and sorting', () => {
  const now = new Date(2026, 11, 7, 12);
  const ago = (d) => new Date(2026, 11, 7 - d, 9).getTime();
  const n = (title, d, extra) => ({ title, mtime: ago(d), ctime: ago(d), dir: '', ...extra });
  const notes = [n('கடை', 0, { dir: 'Home' }), n('apple', 1), n('Banana', 4, { pinned: true }), n('avocado', 20), n('10 things', 400)];
  const g = (o) => arrange(notes, o, now).map((x) => `${x.label}: ${x.notes.map((y) => y.title).join(', ')}`);
  assert.deepEqual(g({}), ['Pinned: Banana', 'Today: கடை', 'Yesterday: apple', 'Previous 30 days: avocado', '2025: 10 things']);
  assert.deepEqual(g({ group: 'title', sort: 'title', dir: 'asc', pins: false }), ['A: apple, avocado', 'B: Banana', 'க: கடை', '#: 10 things']);
  assert.deepEqual(g({ group: 'folder', pins: false }), ['Home: கடை', 'Not in a folder: apple, Banana, avocado, 10 things']);
  assert.equal(initial('கோவில்'), 'க');
});

test('search is across title and text, any case', () => {
  const note = { title: 'Shopping', text: 'Milk and கடை' };
  assert.ok(matches(note, 'milk SHOP'));
  assert.ok(matches(note, 'கடை'));
  assert.ok(!matches(note, 'bread'));
});

test('titles and previews', () => {
  assert.equal(cleanTitle('  ..a/b: "c"?  '), 'a-b - c?');
  assert.ok(new TextEncoder().encode(cleanTitle('கொ'.repeat(200))).length <= 180);
  assert.equal(titleFrom('\n\n  Hello there\nx'), 'Hello there');
  assert.equal(previewOf('---\npinned: true\n---\n\n# A **b**\n\n- [ ] c [d](e)\n1. f'), 'A b c d 1. f');
});

test('a file that never finishes loading does not hold up saving', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  const call = host.call.bind(host);
  host.call = (name, args) => (name === 'read' && args.path === 'stuck.md' ? new Promise(() => {}) : call(name, args));
  host.outside('stuck.md', 'x');
  await lib.refresh();
  type(lib, 'mine');
  await lib.save();
  assert.equal(host.files()['a.md'], 'mine\n');
});

test('tags across notes', async () => {
  const { lib, host } = await setup({ 'a.md': '---\ntags: [x, "Team: Atlas"]\n---\n\none\n', 'b.md': '---\ntags: [X]\narchived: true\n---\n\ntwo\n', 'c.md': 'three\n' });
  assert.deepEqual(lib.tags(), [{ name: 'Team: Atlas', count: 1 }, { name: 'x', count: 1 }]);
  await lib.retag('x', 'why');
  assert.match(host.files()['a.md'], /tags: \[why, "Team: Atlas"\]/);
  assert.match(host.files()['b.md'], /tags: \[why\]/);
  await lib.retag('why', '');
  assert.equal(host.files()['b.md'], '---\narchived: true\n---\n\ntwo\n');
  await lib.create('', false, { tags: ['n'], starred: true });
  type(lib, 'new');
  await lib.close();
  const n = lib.notes.get('new.md');
  assert.deepEqual([n.tags, n.starred], [['n'], true]);
});

test('searching by tag and kind', () => {
  const n = { title: 'Plan', text: '- [ ] call\n', tags: ['Team: Atlas'], starred: true };
  for (const [q, want] of [['#team', true], ['#"team: atlas" call', true], ['#other', false], ['-#team', false], ['is:starred', true], ['is:todo', true], ['-is:locked', true], ['"call"', true], ['-call', false], ['#', true]]) assert.equal(matches(n, q), want, q);
});

test('links follow a renamed note', async () => {
  const { lib, host } = await setup({ 'Plan.md': 'x\n', 'a.md': 'see [[plan]], [[Plan|that]] and ![[Plan]]\n', 'b.md': 'none\n' });
  assert.deepEqual(lib.linksTo('Plan').map((n) => n.path), ['a.md']);
  await lib.rename(lib.notes.get('Plan.md'), 'Big plan');
  assert.equal(await lib.relink('Plan', 'Big plan'), 1);
  assert.equal(host.files()['a.md'], 'see [[Big plan]], [[Big plan|that]] and ![[Plan]]\n');
});

test('importing twice adds nothing twice', async () => {
  const { lib, host } = await setup();
  const list = [{ id: 'standard-notes/1', title: 'A/B', text: '---\nimported: standard-notes/1\n---\n\nx\n', created: 1000, modified: 2000 }];
  assert.deepEqual(await lib.bring(list), { added: 1, skipped: 0 });
  assert.deepEqual(await lib.bring(list), { added: 0, skipped: 1 });
  const n = lib.notes.get('A-B.md');
  assert.deepEqual([n.ctime, n.mtime, Object.keys(host.files())], [1000, 2000, ['A-B.md']]);
});

void plain;

// ---- History ----

const settle = (lib) => lib.historyWork;

test('history keeps the version before each spell of editing', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'two');
  await lib.save();
  await settle(lib);
  assert.deepEqual((await lib.versions(lib.notes.get('a.md'))).map((v) => v.text), ['one\n']);
  type(lib, 'three');
  await lib.save(); // within ten minutes: no new version
  assert.deepEqual((await lib.versions(lib.notes.get('a.md'))).map((v) => v.text), ['one\n']);
  lib.kept.clear(); // as if ten minutes had passed
  type(lib, 'four');
  await lib.save();
  assert.deepEqual((await lib.versions(lib.notes.get('a.md'))).map((v) => v.text), ['three\n', 'one\n'], 'newest first');
  assert.ok(Object.keys(host.files(undefined, true)).some((p) => p.startsWith('.olaimark/history/')));
  assert.deepEqual(Object.keys(host.files()), ['a.md'], 'history is never a note');
  assert.deepEqual([...lib.notes.keys()], ['a.md']);
});

test('an earlier version can be put back, and what it replaced is kept', async () => {
  const { lib, host } = await setup({ 'a.md': 'one\n' });
  await lib.open('a.md');
  type(lib, 'two');
  await lib.save();
  const n = lib.notes.get('a.md');
  const [first] = await lib.versions(n);
  assert.equal(await lib.restore(n, first.text), true);
  assert.equal(host.files()['a.md'], 'one\n');
  assert.deepEqual((await lib.versions(n)).map((v) => v.text), ['two\n', 'one\n']);
});

test('history follows a note when it is renamed or moved', async () => {
  const { lib } = await setup({ 'a.md': 'one\n', 'Work/x.md': 'x' });
  await lib.open('a.md');
  type(lib, 'two');
  await lib.save();
  await lib.moveTo(lib.notes.get('a.md'), 'Work');
  await settle(lib);
  const n = lib.notes.get('Work/a.md');
  assert.deepEqual((await lib.versions(n)).map((v) => v.text), ['one\n']);
});

test('pictures are kept in .attachments and read back', async () => {
  const { lib, host } = await setup({ 'Work/a.md': 'x' });
  const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 250]);
  const ref = await lib.addPicture(bytes, 'png', 'Work', false);
  assert.match(ref, /^\.\.\/\.attachments\/\d{12}-[0-9a-f]{8}\.png$/);
  const at = ref.slice(3);
  assert.deepEqual([...(await lib.readPicture(at)).bytes], [...bytes]);
  assert.equal((await lib.readPicture(at)).type, 'image/png');
  assert.deepEqual(Object.keys(host.files()), ['Work/a.md'], 'pictures are never notes');
});

test('a picture in an encrypted note is encrypted too', async () => {
  const { lib, host } = await setup({ 'a.md': 'x' });
  host.held = new Set(['k1']);
  host.current = 'k1';
  const bytes = new Uint8Array([137, 80, 78, 71, 9, 8, 7]);
  const ref = await lib.addPicture(bytes, 'png', '', true);
  assert.match(ref, /^\.attachments\/.+\.png\.olai$/);
  const stored = host.files(undefined, true)[ref];
  assert.ok(stored && !stored.includes(btoa(String.fromCharCode(...bytes))), 'not readable on disk');
  assert.deepEqual([...(await lib.readPicture(ref)).bytes], [...bytes]);
  host.held = new Set();
  await assert.rejects(lib.readPicture(ref), /another key|locked/i);
});
