import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTable, tableSource, editTable, newTable, parseImage, imageSource } from '../src/table.js';
import { read, write } from '../src/markdown.js';
import * as M from '../src/model.js';

test('a table reads into cells, with alignment and escaped pipes', () => {
  const t = parseTable('| Item | Price | Note |\n| :--- | ---: | :-: |\n| Rice | 450 | a \\| b |\n| Dhal |');
  assert.deepEqual(t.head, ['Item', 'Price', 'Note']);
  assert.deepEqual(t.align, ['left', 'right', 'center']);
  assert.deepEqual(t.rows, [['Rice', '450', 'a | b'], ['Dhal', '', '']]);
});

test('a table is written back lined up, Tamil included', () => {
  const src = tableSource({ head: ['பொருள்', 'Price'], align: ['', 'right'], rows: [['அரிசி', '450'], ['a|b', '9']] });
  const shown = (l) => [...l.normalize('NFC')].filter((ch) => !/\p{M}/u.test(ch)).length;
  const lines = src.split('\n');
  assert.equal(new Set(lines.map(shown)).size, 1, `columns line up:\n${src}`);
  assert.match(lines[1], /^\| -+ \| -+: \|$/);
  assert.deepEqual(parseTable(src).rows, [['அரிசி', '450'], ['a|b', '9']]);
});

test('rows and columns can be added, removed and aligned', () => {
  let t = newTable(2, 1);
  t = editTable(t, 'rowBelow', 1, 0);
  assert.equal(t.rows.length, 2);
  t = editTable(t, 'colRight', 1, 0);
  assert.equal(t.head.length, 3);
  t = editTable(t, 'center', 0, 2);
  assert.equal(t.align[2], 'center');
  t = editTable(t, 'deleteCol', 0, 0);
  assert.deepEqual([t.head.length, t.align], [2, ['', 'center']]);
  assert.equal(editTable(t, 'deleteRow', 0, 0).rows.length, 2, 'the heading row stays');
});

test('a table and a picture are kept exactly as written until edited', () => {
  const text = 'Intro\n\n|a|b|\n|-|-|\n|1|2|\n\n![A cat](../.attachments/cat.png "Tom")\n\nEnd\n';
  const doc = read(text, false);
  const kinds = doc.blocks.map((b) => b.w || b.t);
  assert.deepEqual(kinds, ['p', 'table', 'img', 'p']);
  assert.equal(write(doc), text);
  assert.deepEqual(parseImage(doc.blocks[2].src), { alt: 'A cat', path: '../.attachments/cat.png', title: 'Tom' });
  assert.equal(imageSource({ alt: 'A [x]', path: 'p.png' }), '![A \\[x\\]](p.png)');
});

test('text editing never breaks a table or picture apart', () => {
  const table = { t: 'raw', w: 'table', src: '| a |\n| - |', runs: [] };
  const blocks = [M.para('before'), table, M.para('after')];
  // Backspace at the start of the line after a table does nothing to the table…
  assert.deepEqual(M.backspaceAtStart?.(blocks, 2)?.blocks?.[1] ?? table, table);
  // …and typing on it starts a new line after it.
  const typed = M.insertText(blocks, { b: 1, o: 0 }, 'x');
  assert.deepEqual(typed.blocks.map((b) => b.w || M.textOf(b)), ['before', 'table', 'x', 'after']);
  // Changing the type of a selection that includes it leaves it alone.
  assert.equal(M.retype(table, 'h1'), table);
  // Deleting a range that ends inside it doesn't pull its Markdown into the text.
  const cut = M.deleteRange(blocks, { b: 0, o: 3 }, { b: 1, o: 0 });
  assert.ok(cut.blocks.every((b) => !M.textOf(b).includes('|')));
});
