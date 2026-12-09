// Reading a decrypted Standard Notes backup: a JSON file with an `items` list.
import { para, plain } from './model.js';
import { write } from './markdown.js';
import { setMeta, uniqueTags } from './meta.js';

export function readBackup(source) {
  let data;
  try { data = JSON.parse(source.replace(/^\ufeff/, '')); } catch { throw new Error('That isn’t a Standard Notes backup file.'); }
  if (!Array.isArray(data?.items)) throw new Error('That isn’t a Standard Notes backup file.');
  const items = data.items.filter((i) => i && !i.deleted);
  if (items.some((i) => typeof i.content === 'string' && /^00\d/.test(i.content))) throw new Error('This backup is encrypted. In Standard Notes, export a decrypted backup and choose that.');

  const tags = new Map(); // note id → tag names
  const add = (id, name) => { if (id && name) tags.set(id, [...(tags.get(id) || []), name]); };
  const names = new Map(items.filter((i) => i.content_type === 'Tag').map((i) => [i.uuid, i.content?.title]));
  for (const i of items) {
    const refs = Array.isArray(i.content?.references) ? i.content.references : [];
    if (i.content_type === 'Tag') refs.filter((r) => r.content_type === 'Note').forEach((r) => add(r.uuid, i.content.title));
    if (i.content_type === 'Note') refs.filter((r) => names.has(r.uuid)).forEach((r) => add(i.uuid, names.get(r.uuid)));
  }
  return items.filter((i) => i.content_type === 'Note' && i.content && typeof i.content === 'object').map((i) => {
    const c = i.content;
    const own = c.appData?.['org.standardnotes.sn'] || {};
    const flag = (k) => !!(c[k] ?? own[k]);
    const time = (...v) => v.map((x) => Date.parse(x)).find((x) => x > 0) || Date.now();
    return {
      id: i.uuid, title: String(c.title || '').trim(), text: String(c.text || ''), kind: kindOf(c, own), tags: uniqueTags(tags.get(i.uuid) || []),
      pinned: flag('pinned'), starred: flag('starred'), archived: flag('archived'), trashed: flag('trashed'), protected: flag('protected'),
      created: time(i.created_at), modified: time(own.client_updated_at, i.updated_at, i.created_at),
    };
  });
}

function kindOf(c, own) {
  const t = `${c.noteType || ''} ${c.editorIdentifier || ''} ${own.editorIdentifier || ''}`.toLowerCase();
  if (/super/.test(t) || /^\{"root":\{/.test(c.text || '')) return 'super';
  if (/markdown|task/.test(t)) return /^\s*\{/.test(c.text || '') ? 'data' : 'markdown';
  if (/code|spreadsheet|authent|sheet/.test(t)) return 'code';
  if (/rich|html/.test(t)) return 'html';
  return 'plain';
}

/** The file to write for a note. `fromHtml` turns HTML into blocks, where there is a browser to do it. */
export function toFile(n, fromHtml) {
  const flags = Object.fromEntries(['pinned', 'starred', 'archived', 'trashed'].filter((k) => n[k]).map((k) => [k, true]));
  const front = setMeta('', { imported: `standard-notes/${n.id}`, ...flags, ...(n.tags.length ? { tags: n.tags } : {}) });
  if (n.kind === 'markdown') return front + n.text.replace(/\r\n/g, '\n').replace(/\n*$/, n.text.trim() ? '\n' : '');
  let blocks;
  if (n.kind === 'code' || n.kind === 'data') blocks = [{ t: 'code', runs: plain(n.text) }];
  else if (n.kind === 'super') blocks = fromLexical(n.text);
  else if (n.kind === 'html' && fromHtml) blocks = fromHtml(n.text);
  return write({ front, blocks: blocks?.length ? blocks : fromLines(n.text) });
}

/** Plain text, looking the same as it did: lines stay lines, and spacing and indents are kept. */
export function fromLines(text) {
  const out = [];
  let run = [];
  const flush = () => { if (run.length) out.push(para(run.join('\n'))); run = []; };
  let gap = 0;
  for (const l of text.replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n')) {
    if (!l.trim()) { flush(); gap++; continue; }
    const rule = /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(l);
    const item = /^([-*•])[ \t]+(?:\[([ xX])\][ \t]+)?(\S.*)$/.exec(l);
    if (gap || rule || item) flush();
    for (let k = 1; k < gap; k++) out.push(para());
    gap = 0;
    if (rule) out.push({ t: 'hr', runs: [] });
    else if (item) out.push(item[2] ? { t: 'todo', i: 0, c: item[2] !== ' ', runs: plain(item[3]) } : { t: 'bullet', i: 0, runs: plain(item[3]) });
    else run.push(l);
  }
  flush();
  return out.length ? out : [para()];
}

/** Super notes, Standard Notes' own editor. Text and structure are kept; embedded files are not. */
function fromLexical(source) {
  let root;
  try { root = JSON.parse(source).root; } catch { return null; }
  const out = [];
  const runsOf = (node, m = {}) => (node.children || []).flatMap((c) => {
    if (c.type === 'linebreak') return [{ x: '\n', m: {} }];
    if (typeof c.text === 'string') {
      const f = c.format || 0;
      return [{ x: c.text, m: { ...m, ...(f & 1 ? { b: true } : {}), ...(f & 2 ? { i: true } : {}), ...(f & 4 ? { s: true } : {}), ...(f & 8 ? { u: true } : {}), ...(f & 16 ? { c: true } : {}), ...(f & 128 ? { h: true } : {}) } }];
    }
    return runsOf(c, c.type === 'link' || c.type === 'autolink' ? { ...m, a: c.url } : m);
  });
  const plainOf = (node) => (node.children || []).map((c) => (c.type === 'linebreak' ? '\n' : c.text ?? plainOf(c))).join('');
  const list = (node, depth) => (node.children || []).forEach((li) => {
    const inner = (li.children || []).filter((c) => c.type === 'list');
    const own = { children: (li.children || []).filter((c) => c.type !== 'list') };
    if (own.children.length || !inner.length) {
      const t = { number: 'number', check: 'todo' }[node.listType] || 'bullet';
      out.push({ t, i: depth, ...(t === 'todo' ? { c: !!li.checked } : {}), runs: runsOf(own) });
    }
    inner.forEach((l) => list(l, own.children.length ? depth + 1 : depth + (inner.length && depth === 0 && !out.length ? 0 : 1)));
  });
  const walk = (node) => (node.children || []).forEach((c) => {
    if (c.type === 'heading') out.push({ t: `h${Math.min(3, +String(c.tag).slice(1) || 1)}`, runs: runsOf(c) });
    else if (c.type === 'list') list(c, 0);
    else if (c.type === 'quote') out.push({ t: 'quote', runs: runsOf(c) });
    else if (c.type === 'code') out.push({ t: 'code', runs: plain(plainOf(c)) });
    else if (c.type === 'horizontalrule') out.push({ t: 'hr', runs: [] });
    else if (c.type === 'paragraph') out.push({ t: 'p', runs: runsOf(c) });
    else if (c.type === 'tablerow') out.push(para((c.children || []).map((x) => plainOf(x).trim()).join('  |  ')));
    else if (c.children) walk(c);
  });
  walk(root || {});
  return out;
}

