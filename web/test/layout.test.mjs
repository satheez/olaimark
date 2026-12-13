import test from 'node:test';
import assert from 'node:assert/strict';
import { Layout, LAYOUT_FILE } from '../src/layout.js';

/** A notes folder with one file, which another computer can change behind our back. */
function disk() {
  const d = { file: null, t: 0 };
  d.host = {
    async call(cmd, a) {
      if (cmd === 'read') { if (!d.file) throw new Error('Not found'); return { ...d.file }; }
      if (cmd === 'write') {
        assert.equal(a.path, LAYOUT_FILE);
        if (a.mtime === null && d.file) return { exists: true };
        if (a.mtime !== null && !d.file) return { missing: true };
        if (a.mtime !== null && a.mtime !== d.file.mtime) return { conflict: true, ...d.file };
        d.file = { text: a.text, mtime: ++d.t };
        return { mtime: d.t };
      }
      throw new Error(cmd);
    },
  };
  d.json = () => JSON.parse(d.file.text);
  return d;
}

test('folders sort A to Z until put in order', async () => {
  const d = disk();
  const l = new Layout(d.host);
  await l.load();
  const top = ['Work', 'Family', 'சமையல்', 'Archive 10', 'Archive 9'];
  assert.deepEqual(l.sort(top, ''), ['Archive 9', 'Archive 10', 'Family', 'Work', 'சமையல்']);
  await l.place('Work', 'Archive 9', false, top);
  assert.deepEqual(l.sort(top, ''), ['Work', 'Archive 9', 'Archive 10', 'Family', 'சமையல்']);
  await l.place('Archive 9', 'Family', true, top);
  assert.deepEqual(l.sort(top, ''), ['Work', 'Archive 10', 'Family', 'Archive 9', 'சமையல்']);
  assert.deepEqual(d.json().order[''], ['Work', 'Archive 10', 'Family', 'Archive 9', 'சமையல்']);
  assert.deepEqual(l.sort([...top, 'Books'], ''), ['Work', 'Archive 10', 'Family', 'Archive 9', 'சமையல்', 'Books'], 'a new folder goes after the ordered ones');
  await l.reset('');
  assert.deepEqual(l.sort(top, ''), ['Archive 9', 'Archive 10', 'Family', 'Work', 'சமையல்']);
  assert.equal(d.json().order[''], undefined);
});

test('order and looks follow a folder when it is renamed or moved', async () => {
  const d = disk();
  const l = new Layout(d.host);
  await l.place('Work/B', 'Work/A', false, ['Work/A', 'Work/B']);
  await l.place('Work', 'Family', true, ['Work', 'Family']);
  await l.dress('Work/B', { icon: 'book', color: 'pink' });
  await l.moved('Work', 'Jobs');
  assert.deepEqual(d.json().order, { '': ['Family', 'Jobs'], Jobs: ['B', 'A'] });
  assert.deepEqual(d.json().looks, { 'Jobs/B': { icon: 'book', color: 'pink' } });
  await l.moved('Jobs/B', 'Family/B');
  assert.deepEqual(d.json().order, { '': ['Family', 'Jobs'], Jobs: ['A'] });
  assert.deepEqual(d.json().looks, { 'Family/B': { icon: 'book', color: 'pink' } });
});

test('changes made on two computers at once are both kept', async () => {
  const d = disk();
  const mac = new Layout(d.host);
  const pc = new Layout(d.host);
  await mac.dress('Work', { color: 'blue' });
  await pc.load();
  await mac.place('Work', 'Family', true, ['Work', 'Family']); // the Mac writes first…
  await pc.dress('Family', { icon: 'home' }); // …so the PC's write meets a conflict
  assert.deepEqual(d.json().looks, { Work: { color: 'blue' }, Family: { icon: 'home' } });
  assert.deepEqual(d.json().order, { '': ['Family', 'Work'] });
  assert.equal(await mac.load(), true, 'the Mac sees the PC’s change on its next look');
  assert.deepEqual(mac.look('Family'), { icon: 'home' });
});

test('a damaged file is read as empty and replaced on the next change', async () => {
  const d = disk();
  d.file = { text: '{ not json', mtime: 5 };
  const l = new Layout(d.host);
  await l.load();
  assert.deepEqual([l.order, l.looks], [{}, {}]);
  await l.dress('Work', { color: 'green' });
  assert.deepEqual(d.json().looks, { Work: { color: 'green' } });
});
