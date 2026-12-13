import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, serialize, parsePlain, serializePlain, canonRuns, inline, fromPlainText, toHtml } from '../src/markdown.js';
import { metaOf, setMeta } from '../src/meta.js';
import { readBackup, toFile, fromLines } from '../src/standard.js';
import { normalize, ordinals, textOf, para, isList } from '../src/model.js';

const types = (s) => parse(s).blocks.map((b) => b.t + (b.i ? b.i : ''));
const strip = (b) => {
  const heading = /^h\d$/.test(b.t);
  return { t: b.t, i: b.i || 0, c: !!b.c, n: b.n || 1, lang: b.lang || '', runs: b.t === 'code' || b.t === 'raw' ? b.runs : canonRuns(b.runs, heading) };
};

const SAMPLES = [
  '', '\n', '\n\n\n', 'hello', 'hello\n', 'a\n\nb\n', 'a\n\n\n\nb\n\n\n', '\n\na\n\n', 'a\nb\nc\n',
  '# Title\ntext right after\n\n## Sub ##\n', 'Title\n=====\n\nOther\n---\ntext\n',
  '- a\n- b\n  - c\n    - d\n- e\n', '* a\n\n* b\n\n* c\n', '1. a\n1. b\n1. c\n', '3) a\n4) b\n   - x\n     1. y\n',
  '- [ ] todo\n- [x] done\n  - [X] nested\n', 'Intro:\n- a\n- b\nlazy line\n\nafter\n',
  '- a\n\n  second paragraph\n\n- b\n  ```js\n  code()\n  ```\n- c\n', '1. a\n  - two space child\n2. b\n',
  '> quote\n> more\n>\n> para two\n\n> other\nlazy\n', '> - list in quote\n> # head\n', '>\n> a\n>\n\nb\n', '> [!NOTE]\n> callout\n',
  '```js\nlet a = 1;\n\n\n- not a list\n```\n', '~~~\nopen fence\n', '    indented code\n    more\n\ntext\n',
  '| a | b |\n|---|---|\n| 1 | 2 |\n\nafter\n', '<div>\n  <p>x</p>\n</div>\n\ntext <b>bold</b>\n', '<!-- multi\n\nline -->\nx\n',
  '$$\n\\frac{a}{b}\n$$\n\ntext $a_b$\n', '[ref]: http://x.y\n\nsee [it][ref] and ![img](a.png) and [[wiki]] ^1\n\n[^1]: note\n',
  '---\ntitle: x\ntags: [a, b]\n---\n\nbody\n', '---\n\nnot front matter\n\n---\n', '***\n___\n- - -\n',
  'line one  \nline two\\\nthree\n', 'a\r\n\r\n- b\r\n- c\r\n', '\ufeffbom\n', '\\* not a list\n\n1\\. nor this\n',
  'தமிழ் **தடித்த** எழுத்து\n\n- ஒன்று\n- இரண்டு\n', 'no newline at end\n- a\n- b', 'a\n\n   \n\nb\n', '\t- tab\n', '- a\n\t- tabbed child\n\t\t- deeper\n',
  '#hashtag not heading\n#\n# \n', '-\n- \n1.\n', '+ plus\n+ plus\n- dash\n', 'text\n2. not list\n', '<https://a.b> https://x.y/z(1). "https://q.r"\n',
];

test('files that are not edited are written back exactly', () => {
  for (const s of SAMPLES) assert.equal(serialize(parse(s)), s, JSON.stringify(s));
});

test('blocks are recognised', () => {
  assert.deepEqual(types('# A\n\ntext\n\n- a\n  - b\n\n1. c\n\n---\n'), ['h1', 'p', 'bullet', 'bullet1', 'number', 'hr']);
  assert.deepEqual(types('a\n\n\n\nb'), ['p', 'p', 'p', 'p']);
  assert.deepEqual(types('| a |b|\n|---|---|\n| 1 |2|\n'), ['raw']);
  assert.deepEqual(types('> a\n>\n> b'), ['quote', 'quote']);
  assert.deepEqual(types('* a\n* b\n* c'), ['bullet', 'bullet', 'bullet']);
  assert.deepEqual(types('- a\n\t- b\n\t\t- c\n- d'), ['bullet', 'bullet1', 'bullet2', 'bullet']);
  assert.deepEqual(types('1. a\n   - b\n   - c\n2. d'), ['number', 'bullet1', 'bullet1', 'number']);
  assert.deepEqual(types('- a\n    - b\n      - c\n  - d'), ['bullet', 'bullet1', 'bullet2', 'bullet1']);
});

test('inline styles', () => {
  const f = (s) => inline(s).map((r) => [r.x, Object.keys(r.m).join('')]);
  assert.deepEqual(f('a **b** c'), [['a ', ''], ['b', 'b'], [' c', '']]);
  assert.deepEqual(f('***x***'), [['x', 'bi']]);
  assert.deepEqual(f('**a *b* c**'), [['a ', 'b'], ['b', 'bi'], [' c', 'b']]);
  assert.deepEqual(f('snake_case_name 2*3*4 a * b'), [['snake_case_name 2', ''], ['3', 'i'], ['4 a * b', '']]);
  assert.deepEqual(f('~~s~~ ==h== <u>u</u> `c*d*`'), [['s', 's'], [' ', ''], ['h', 'h'], [' ', ''], ['u', 'u'], [' ', ''], ['c*d*', 'c']]);
  assert.deepEqual(inline('[a **b**](http://x.y "t")')[1].m, { a: 'http://x.y\nt', b: true });
  assert.equal(inline('see https://a.b/c_d_e.')[1].x, 'https://a.b/c_d_e');
  assert.deepEqual(f('![x](y.png) <kbd>k</kbd>'), [['![x](y.png) <kbd>k</kbd>', '']]);
});

test('an edit changes only its own block', () => {
  const src = '# T\nkeep *this* _style_\n\n* a\n* b\n\n| t | u |\n|---|---|\n\nlast __one__\n';
  const doc = parse(src);
  const k = doc.blocks.findIndex((b) => textOf(b) === 'b');
  doc.blocks[k] = { ...doc.blocks[k], runs: [{ x: 'b!', m: {} }] };
  assert.equal(serialize(doc), src.replace('* b\n', '* b!\n'));
});

test('lists renumber when an item is removed', () => {
  const doc = parse('1. a\n2. b\n3. c\n');
  doc.blocks.splice(1, 1);
  assert.equal(serialize(doc), '1. a\n2. c\n');
});

test('text that looks like Markdown stays text', () => {
  for (const x of ['# x', '- x', '1. x', '> x', '---', '===', '**x**', '[a](b)', '`x`', '<u>x</u>', 'a\n---', 'https://x.y', '| a | b |\n|---|---|', '\\*', '[ ] x', '$$', '```', '[a]: b', '<div>', '<!-- x', '    x', '~~x~~', 'a ==b== c']) {
    for (const t of ['p', 'bullet', 'number', 'todo', 'quote', 'h1']) {
      if (x.includes('\n') && t === 'h1') continue;
      const b = { t, runs: [{ x, m: {} }], ...(isList({ t }) ? { i: 0 } : {}) };
      const back = parse(serialize({ blocks: [b] })).blocks;
      assert.deepEqual(back.map(strip), [strip(b)], `${t}: ${x} → ${serialize({ blocks: [b] })}`);
    }
  }
});

test('simple notes are written as simple files', () => {
  const blocks = normalize([
    { t: 'h1', runs: [{ x: 'Plan', m: {} }] }, para('Call Sam & Priya at 5:30 (maybe) #home'),
    { t: 'bullet', i: 0, runs: [{ x: 'one', m: {} }] }, { t: 'number', i: 1, runs: [{ x: 'sub', m: {} }] },
    { t: 'todo', i: 0, c: true, runs: [{ x: 'done', m: { b: true } }] }, para(), para(), para('end'),
  ]);
  assert.equal(serialize({ blocks }), '# Plan\n\nCall Sam & Priya at 5:30 (maybe) #home\n\n- one\n  1. sub\n- [x] **done**\n\n\n\nend\n');
});

// Random documents must survive a save and a reopen.
function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
function randomDoc(r) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const words = ['a', 'foo', 'தமிழ்', 'கடை', '*', '**', '_', '#', '-', '1.', '`', '[x]', '(y)', '<b>', '&amp;', '\\', '~~', '==', '>', '|', 'x_y_z', '"q"', '.', '!', '😀', 'https://a.b/c', '$$', '  ', '[', '](', '[[', ']]', '[[a b]]', '!'];
  const text = () => Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(words)).join(r() < 0.7 ? ' ' : '');
  const blocks = [];
  let n = 1 + Math.floor(r() * 7);
  while (n--) {
    const t = pick(['p', 'p', 'p', 'h1', 'h2', 'quote', 'bullet', 'bullet', 'number', 'number', 'todo', 'code', 'hr']);
    const b = { t, runs: [] };
    if (isList(b)) b.i = Math.floor(r() * 3);
    if (t === 'todo') b.c = r() < 0.5;
    if (t === 'code') b.runs = [{ x: text() + (r() < 0.5 ? '\n\n' + text() : ''), m: {} }];
    else if (t !== 'hr' && !(t === 'p' && r() < 0.2)) {
      const c = 1 + Math.floor(r() * 4);
      for (let k = 0; k < c; k++) {
        const m = {};
        for (const q of ['b', 'i', 'u', 's', 'h', 'c']) if (r() < 0.15) m[q] = true;
        if (r() < 0.1) m.a = pick(['https://x.y/z', 'mailto:a@b.c', 'https://x.y/(a b)', 'note:Plan', 'note:தமிழ் x']);
        if (m.c) m.c = true;
        b.runs.push({ x: text() + (r() < 0.15 && !m.c ? '\n' : ''), m });
      }
      if (!canonRuns(b.runs, /^h/.test(t)).length) b.runs = [{ x: 'z', m: {} }];
    }
    blocks.push(b);
  }
  return normalize(blocks);
}

test('random notes survive saving and reopening', () => {
  let bad = 0;
  for (let s = 1; s <= 4000; s++) {
    const blocks = randomDoc(rng(s * 7919));
    const src = serialize({ blocks });
    const back = parse(src).blocks;
    try { assert.deepEqual(back.map(strip), blocks.map(strip)); } catch (e) {
      if (bad++ < 3) console.log(s, JSON.stringify(src), '\n', JSON.stringify(blocks.map(strip)), '\n', JSON.stringify(back.map(strip)));
    }
    assert.equal(serialize(parse(src)), src);
  }
  assert.equal(bad, 0);
});

test('random edits to real files keep the rest intact', () => {
  let bad = 0;
  for (let s = 1; s <= 4000; s++) {
    const r = rng(s * 104729);
    const doc = parse(SAMPLES[Math.floor(r() * SAMPLES.length)]);
    const other = randomDoc(r);
    let { blocks } = doc;
    for (let k = 0; k < 2; k++) {
      const at = Math.floor(r() * blocks.length);
      const how = r();
      if (how < 0.35) blocks = [...blocks.slice(0, at), ...blocks.slice(at + 1)];
      else if (how < 0.7) blocks = [...blocks.slice(0, at), other[k % other.length], ...blocks.slice(at)];
      else if (blocks.length > 1) { blocks = blocks.slice(); blocks.push(...blocks.splice(at, 1)); }
      blocks = normalize(blocks);
    }
    if (blocks.some((b) => b.t === 'raw' || (b.t === 'quote' && !textOf(b)) || /^h/.test(b.t) && !textOf(b))) continue;
    const src = serialize({ ...doc, blocks });
    const back = parse(src).blocks;
    const a = blocks.map(strip);
    const b = back.map(strip);
    while (a.length > 1 && a.at(-1).t === 'p' && !a.at(-1).runs.length) a.pop();
    while (b.length > 1 && b.at(-1).t === 'p' && !b.at(-1).runs.length) b.pop();
    try { assert.deepEqual(b, a); } catch (e) {
      if (bad++ < 4) console.log(s, JSON.stringify(src), '\n', JSON.stringify(a), '\n', JSON.stringify(b));
    }
  }
  assert.equal(bad, 0);
});

test('plain text files are exact', () => {
  for (const s of ['', 'a', 'a\n', '# a\n\n\n - b  \n', 'x\r\ny\r\n']) assert.equal(serializePlain(parsePlain(s)), s);
});

test('pins live in front matter and leave nothing behind', () => {
  const on = setMeta('', { pinned: true });
  assert.ok(metaOf(on).pinned);
  assert.equal(setMeta(on, { pinned: false }), '');
  for (const other of ['---\ntitle: x\n---\n\n', '---\ntitle: x\n---\n', '---\na: 1\n# note\nlist:\n  - x\n---\n\n']) assert.equal(setMeta(setMeta(other, { pinned: true, tags: ['a'] }), { pinned: false, tags: [] }), other);
  assert.equal(parse(on + 'body\n').front, on);
});

test('tags, in every form other apps write them', () => {
  const t = (s) => metaOf(`---\n${s}\n---\n`).tags;
  assert.deepEqual(t('tags: [a, "Team: Atlas", \'b, c\']'), ['a', 'Team: Atlas', 'b, c']);
  assert.deepEqual(t('tags:\n  - one\n  - "two three"\nx: 1'), ['one', 'two three']);
  assert.deepEqual(t('tags: a, #b, A'), ['a', 'b']);
  const odd = ['Team: Atlas', 'கடை', 'a "b"', 'x, y', '[z]', 'true', '2026', "it's", 'C#', 'a/b'];
  const f = setMeta('', { tags: odd, starred: true });
  assert.deepEqual(metaOf(f).tags, odd);
  assert.equal(parse(`${f}body\n`).front, f);
  assert.deepEqual(metaOf(setMeta('---\ntags:\n  - a\n  - b\nk: v\n---\n', { tags: ['c'] })), { pinned: false, starred: false, archived: false, trashed: false, readonly: false, tags: ['c'] });
});

test('links to other notes', () => {
  assert.deepEqual(inline('see [[My plan]] and [[A|the **b**]]').map((r) => [r.x, r.m.a || '']), [['see ', ''], ['My plan', 'note:My plan'], [' and ', ''], ['the ', 'note:A'], ['b', 'note:A']]);
  const b = { t: 'p', runs: [{ x: 'Plan', m: { a: 'note:Plan' } }] };
  assert.equal(serialize({ blocks: [b] }), '[[Plan]]\n');
  assert.equal(inline('![[pic.png]]')[0].m.a, undefined);
});

test('indents come back as ordinary spaces', () => {
  const blocks = [para('if x:\n    run()')];
  assert.equal(textOf(parse(serialize({ blocks })).blocks[0]), 'if x:\n    run()');
});

test('a Standard Notes backup', () => {
  const sn = (o) => ({ appData: { 'org.standardnotes.sn': o } });
  const file = JSON.stringify({ version: '004', items: [
    { uuid: 'n1', content_type: 'Note', created_at: '2024-01-02T03:04:05.000Z', updated_at: '2025-01-01T00:00:00Z', content: { title: 'Logs', text: 'Work log\n\nUpdate >>>\nWorking on:\n\n\n\nDone\n---\n# a comment\n    $x = [1];\n- item', references: [], ...sn({ pinned: true, client_updated_at: '2025-06-01T00:00:00Z' }) } },
    { uuid: 'n2', content_type: 'Note', created_at: '2024-01-02T03:04:05Z', content: { title: '', text: '# Hi', noteType: 'markdown', starred: true, trashed: true, references: [] } },
    { uuid: 'n3', content_type: 'Note', content: { title: 'S', noteType: 'super', text: JSON.stringify({ root: { children: [{ type: 'heading', tag: 'h2', children: [{ text: 'H' }] }, { type: 'list', listType: 'check', children: [{ type: 'listitem', checked: true, children: [{ text: 'do', format: 1 }] }] }] } }) } },
    { uuid: 't1', content_type: 'Tag', content: { title: 'Team: Atlas', references: [{ uuid: 'n1', content_type: 'Note' }] } }, { uuid: 'x', content_type: 'SN|UserPreferences', content: {} },
  ] });
  const [a, b, c] = readBackup(file);
  assert.deepEqual([a.title, a.tags, a.pinned, new Date(a.modified).getUTCFullYear(), new Date(a.created).getUTCFullYear()], ['Logs', ['Team: Atlas'], true, 2025, 2024]);
  const doc = parse(toFile(a));
  assert.deepEqual(metaOf(doc.front).tags, ['Team: Atlas']);
  assert.deepEqual(doc.blocks.map((x) => [x.t, textOf(x)]), [['p', 'Work log'], ['p', 'Update >>>\nWorking on:'], ['p', ''], ['p', ''], ['p', 'Done'], ['hr', ''], ['p', '# a comment\n    $x = [1];'], ['bullet', 'item']]);
  assert.ok(toFile(b).endsWith('# Hi\n') && metaOf(toFile(b)).trashed && metaOf(toFile(b)).starred);
  assert.ok(toFile(c).endsWith('## H\n\n- [x] **do**\n'));
  assert.throws(() => readBackup(JSON.stringify({ items: [{ uuid: 'a', content_type: 'Note', content: '004:abc' }] })), /encrypted/);
  assert.throws(() => readBackup('hello'), /isn’t a Standard Notes/);
  assert.deepEqual(fromLines('').map((x) => x.t), ['p']);
});

test('pasted plain text understands lists', () => {
  assert.deepEqual(fromPlainText('Shop:\n• milk\n  • oat\n1. x\n2. y\n[ ] no').map((b) => b.t + (b.i || '')), ['p', 'bullet', 'bullet1', 'number', 'number', 'p']);
});

test('html nests lists', () => {
  const html = toHtml(parse('- a\n  1. b\n- c\n\nd <script>').blocks);
  assert.equal(html, '<ul><li>a<ol><li>b</li></ol></li><li>c</li></ul><p>d &lt;script&gt;</p>');
});

test('read only is a flag in the front matter, kept beside the others', () => {
  const front = setMeta('---\ntags: [work]\nauthor: me\n---\n', { readonly: true });
  assert.equal(metaOf(front).readonly, true);
  assert.deepEqual(metaOf(front).tags, ['work']);
  assert.match(front, /author: me/);
  assert.equal(metaOf(setMeta(front, { readonly: false })).readonly, false);
  assert.equal(setMeta('', { readonly: true }), '---\nreadonly: true\n---\n\n');
  assert.equal(metaOf('---\nreadonly: yes\n---\n').readonly, true);
});
