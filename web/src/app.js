import './style.css';
import { Editor } from './editor.js';
import { Library, arrange, matches, snippet, when, wordsOf } from './library.js';
import { cleanTag, tagKey, uniqueTags, metaOf, setMeta } from './meta.js';
import { readBackup, toFile } from './standard.js';
import { blocksFromHtml } from './paste.js';
import { Settings } from './settings.js';
import { Spell } from './spell.js';
import { host, native, platform } from './host.js';
import { OS } from './words.js';
import { countWords, textOf, caret } from './model.js';
import { nameOf, dirOf, cleanTitle, join } from './names.js';
import { makeZip, toBase64 } from './zip.js';
import { parseImage } from './table.js';
import { resolvePath, relativePath } from './library.js';
import { NOTE, read, safeHref, toPlainText, write } from './markdown.js';
import { Locking } from './locking.js';
import { Suggest, ask, clearToasts, closeMenu, h, iconButton, isMac, keys, menu, popover, svg, toast } from './ui.js';
import { openPrefs } from './prefs.js';
import logo from '../../assets/Logo.svg';

const $ = (id) => document.getElementById(id);
const STYLES = [['p', 'Text', 'body', 'alt mod 0'], ['h1', 'Heading 1', 'h1', 'alt mod 1'], ['h2', 'Heading 2', 'h2', 'alt mod 2'], ['h3', 'Heading 3', 'h3', 'alt mod 3'], ['quote', 'Quote', 'quote'], ['code', 'Code block', 'codeblock']];
const STYLE_NAMES = { ...Object.fromEntries(STYLES.map((s) => [s[0], s[1]])), bullet: 'Bulleted', number: 'Numbered', todo: 'Checklist', raw: 'Source', hr: 'Divider', h4: 'Heading 4', h5: 'Heading 5', h6: 'Heading 6', '': 'Mixed' };
export const NUMBERING = { outline: '1, a, i by level', decimal: '1, 2, 3', alpha: 'a, b, c', roman: 'i, ii, iii', tamil: '௧, ௨, ௩' };

const info = await host.call('info');
const settings = new Settings(info.settings, (values) => host.call('saveSettings', { values }));
const lib = new Library(host, settings);
const app = { host, settings, lib, info, logo, native };
const lock = new Locking(app);
Object.assign(app, { lock, openPrefs: (page) => openPrefs(app, page) });
const set = (k, v) => settings.set(k, v);
const get = (k) => settings.get(k);

// ---- Frame -----------------------------------------------------------------

document.documentElement.lang = 'en';
document.body.classList.toggle('mac', platform === 'mac');
const titleBox = h('textarea', { id: 'title', rows: '1', placeholder: 'Title', 'aria-label': 'Title', spellcheck: 'false', autocorrect: 'off' });
const docBox = h('div', { id: 'doc' });
const paper = h('div', { id: 'paper', class: 'scroll' });
const meta = h('div', { class: 'meta' });
const tagBox = h('div', { class: 'tags' });
const backBox = h('div', { class: 'back' });
const banner = h('div', { class: 'banner', hidden: true });
const sheet = h('div', { class: 'sheet' }, titleBox, meta, tagBox, docBox, backBox);
const searchBox = h('input', { type: 'text', placeholder: 'Search notes, or #tag', 'aria-label': 'Search notes', spellcheck: 'false', autocomplete: 'off' });
const clearSearch = h('button', { 'aria-label': 'Clear search', hidden: true, onclick: () => { searchBox.value = ''; onSearch(); searchBox.focus(); } }, svg('x', 14));
const saveView = h('button', { 'aria-label': 'Save this search as a view', title: 'Save this search as a view', hidden: true, onclick: () => keepView() }, svg('view', 15));
const listBox = h('div', { id: 'notes', class: 'scroll', role: 'listbox', 'aria-label': 'Notes', tabindex: '0' });
const sideBody = h('div', { class: 'body scroll' });
const sideFoot = h('div', { class: 'foot' });
const listTitle = h('h1');
const listCount = h('span', { class: 'lc' });
const status = h('div', { class: 'status' });
const findBar = h('div', { class: 'findbar', hidden: true });
const editor = new Editor(docBox, paper);
const spell = new Spell(host, settings, editor);
Object.assign(app, { editor, spell });

const styleButton = h('button', { class: 'ib style', 'aria-haspopup': 'menu', title: 'Paragraph style', onmousedown: (e) => e.preventDefault(), onclick: () => styleMenu() }, h('span', {}, 'Text'), svg('down', 14));
const fmt = {};
const tool = (id, ic, label, run, opt = {}) => (fmt[id] = iconButton(ic, label, run, { keep: true, ...opt }));
const tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Formatting' },
  styleButton,
  h('i', { class: 'gap p1' }),
  tool('b', 'bold', 'Bold', () => editor.toggle('b'), { key: 'mod b', cls: 'p1' }),
  tool('i', 'italic', 'Italic', () => editor.toggle('i'), { key: 'mod i', cls: 'p1' }),
  tool('u', 'underline', 'Underline', () => editor.toggle('u'), { key: 'mod u', cls: 'p2' }),
  tool('s', 'strike', 'Strikethrough', () => editor.toggle('s'), { key: 'shift mod x', cls: 'p3' }),
  tool('h', 'highlight', 'Highlight', () => editor.toggle('h'), { key: 'shift mod h', cls: 'p2' }),
  tool('c', 'code', 'Code', () => editor.toggle('c'), { key: 'mod e', cls: 'p3' }),
  tool('a', 'link', 'Link', () => editLink(), { key: 'mod k', cls: 'p2' }),
  h('i', { class: 'gap' }),
  tool('bullet', 'bullet', 'Bulleted list', () => editor.type('bullet'), { key: 'shift mod 8' }),
  tool('number', 'number', 'Numbered list', () => editor.type('number'), { key: 'shift mod 7' }),
  tool('todo', 'todo', 'Checklist', () => editor.type('todo'), { key: 'shift mod 9' }),
  (fmt.listMore = iconButton('down', 'List options', () => listMenu(), { keep: true, cls: 'thin', size: 14 })),
  h('i', { class: 'gap p3' }),
  tool('quote', 'quote', 'Quote', () => editor.type('quote'), { cls: 'p3' }),
  tool('hr', 'divider', 'Divider', () => editor.divider(), { cls: 'p3' }),
  tool('table', 'table', 'Table', () => editor.insertTable(), { key: 'alt mod t', cls: 'p3' }),
  tool('img', 'image', 'Picture', () => pickPicture(), { key: 'alt mod i', cls: 'p3' }),
  (fmt.over = iconButton('more', 'More formatting', () => overMenu(), { keep: true, cls: 'ov' })));

const starButton = iconButton('star', 'Star note', () => toggleMark('starred'));
const pinButton = iconButton('pin', 'Pin note', () => togglePin());
const moreButton = iconButton('more', 'Note options', () => lib.cur?.note && menu(noteMenu(lib.cur.note, true), Object.assign(moreButton, { end: true })));
const mainBar = h('div', { class: 'bar' },
  iconButton('panel', 'Show or hide the sidebars', () => togglePanels(), { key: 'mod \\' }),
  tools, h('div', { class: 'sp' }),
  iconButton('search', 'Find in note', () => openFind(), { key: 'mod f' }), starButton, pinButton, moreButton);

const viewButton = iconButton('sliders', 'Group and sort', () => viewMenu());
const main = h('main', { id: 'main' }, mainBar, findBar, banner, paper, status);
$('app').append(
  h('nav', { id: 'side', 'aria-label': 'Folders' }, h('div', { class: 'bar' }), sideBody, sideFoot, h('div', { class: 'grip', 'data-w': 'sideWidth' })),
  h('section', { id: 'list', 'aria-label': 'Notes' },
    h('div', { class: 'bar' }, listTitle, listCount, h('div', { class: 'sp' }), viewButton, h('button', { class: 'plus', 'aria-label': 'New note', title: `New note  ${keys('mod n')}`, onclick: () => newNote() }, svg('plus', 19))),
    h('div', { class: 'find' }, svg('search', 15), searchBox, saveView, clearSearch),
    listBox, h('div', { class: 'grip', 'data-w': 'listWidth' })),
  main,
);

// Empty parts of the top bars move the window, as a title bar would.
addEventListener('mousedown', (e) => {
  if (e.button || !e.target.closest('.bar') || e.target.closest('button,input')) return;
  e.preventDefault();
  host.call('window', { do: e.detail === 2 ? 'zoom' : 'drag' });
});
document.querySelectorAll('.grip').forEach((g) => g.addEventListener('mousedown', (e) => {
  e.preventDefault();
  const k = g.dataset.w;
  const x0 = e.clientX;
  const w0 = get(k);
  const move = (m) => { set(k, Math.max(k === 'sideWidth' ? 180 : 230, Math.min(460, w0 + m.clientX - x0))); };
  const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}));

// ---- Look --------------------------------------------------------------------

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function look() {
  const root = document.documentElement;
  const t = get('theme');
  root.dataset.theme = t === 'system' ? (darkQuery.matches ? 'dark' : 'light') : t;
  root.dataset.accent = get('accent');
  const st = root.style;
  st.setProperty('--text-font', `var(--${get('font')})`);
  st.setProperty('--size', `${get('size')}px`);
  st.setProperty('--lh', { tight: 1.45, normal: 1.65, roomy: 1.9 }[get('leading')]);
  st.setProperty('--sheet', { full: 'none', wide: '1032px', normal: '812px', narrow: '672px' }[get('width')]);
  st.setProperty('--lines', get('lines'));
  const a = $('app');
  a.style.setProperty('--side', `${get('sideWidth')}px`);
  a.style.setProperty('--list', `${get('listWidth')}px`);
  a.classList.toggle('no-side', !get('sidebar'));
  a.classList.toggle('no-list', !get('list'));
  main.classList.toggle('no-tools', !get('toolbar'));
  editor.setOptions({ shortcuts: get('shortcuts'), numberStyle: get('numberStyle') });
  fitTitle();
}
darkQuery.addEventListener('change', look);

function togglePanels() {
  const any = get('sidebar') || get('list');
  set('sidebar', !any);
  set('list', !any);
}

// ---- Places: everything the sidebar can show ----------------------------------------------
// A scope is ':all', ':starred', ':untagged', ':archived', ':trash', ':tag:Name', ':view:id',
// or the path of a folder.

const LOOKS = ['hash', 'done', 'star', 'briefcase', 'home', 'heart', 'bulb', 'book', 'terminal', 'code', 'server', 'bug', 'wrench', 'users', 'cart', 'plane', 'calendar', 'cloud', 'lock', 'note'];
const COLORS = { none: '', green: '#2f9e6b', blue: '#4a7fe0', violet: '#8a63d8', pink: '#d1497f', red: '#d9534a', orange: '#d9822b', yellow: '#c79a12', teal: '#1f9aa5' };
const BUILT = { ':all': ['All notes', 'notes'], ':starred': ['Starred', 'star'], ':untagged': ['Untagged', 'untagged'], ':archived': ['Archived', 'archive'], ':trash': ['Trash', 'trash'] };
const isFolder = (s) => !s.startsWith(':');
const tagOf = (s) => (s.startsWith(':tag:') ? s.slice(5) : null);
const viewOf = (s) => (s.startsWith(':view:') ? get('views').find((v) => v.id === s.slice(6)) : null);
const lookOf = (tag) => get('looks')[tagKey(tag)] || {};
const folderLook = (f) => lib.layout.look(f);
const hasTag = (n, tag) => n.tags.some((t) => tagKey(t) === tagKey(tag));
const scopeName = (s) => BUILT[s]?.[0] || tagOf(s) || viewOf(s)?.name || nameOf(s);
const scopeIcon = (s) => BUILT[s]?.[1] || (tagOf(s) ? lookOf(tagOf(s)).icon || 'hash' : s.startsWith(':view:') ? 'view' : folderLook(s).icon || 'folder');
const scopeColor = (s) => (tagOf(s) ? COLORS[lookOf(tagOf(s)).color] || '' : s === ':starred' ? 'var(--thread)' : isFolder(s) ? COLORS[folderLook(s).color] || '' : '');
const scopeThere = (s) => !!BUILT[s] || !!viewOf(s) || (tagOf(s) ? lib.tags().some((t) => tagKey(t.name) === tagKey(tagOf(s))) || [...lib.notes.values()].some((n) => n.shut) : lib.folders.has(s));

function inScope(n, s = get('scope')) {
  if (s === ':trash') return n.trashed;
  if (n.trashed) return false;
  if (s === ':archived') return n.archived;
  if (n.archived) return false;
  if (s === ':all') return true;
  if (s === ':starred') return n.starred;
  if (s === ':untagged') return !n.tags.length && !n.shut;
  if (tagOf(s)) return hasTag(n, tagOf(s));
  if (s.startsWith(':view:')) return matches(n, viewOf(s)?.q || '');
  return get('subfolders') ? n.dir === s || n.dir.startsWith(`${s}/`) : n.dir === s;
}

let tagFilter = '';
const filterBox = h('input', { type: 'text', placeholder: 'Find a tag or folder', 'aria-label': 'Find a tag or folder', spellcheck: 'false', oninput: (e) => { tagFilter = e.target.value.trim().toLowerCase(); drawSide(); }, onkeydown: (e) => { if (e.key === 'Escape') { e.target.value = ''; tagFilter = ''; drawSide(); } } });
const filterRow = h('label', { class: 'find' }, svg('search', 14), filterBox);

function drawSide() {
  const scope = get('scope');
  const notes = [...lib.notes.values()];
  const row = (id, { depth = 0, kids = false, open = false, label = scopeName(id) } = {}) => h('button', {
    class: `row ${scope === id ? 'on' : ''}`, 'aria-current': scope === id ? 'true' : undefined, style: depth ? `padding-left:${8 + depth * 15}px` : undefined, 'data-scope': id,
    onclick: (e) => { if (kids && e.target.closest('.tw')) fold(id); else setScope(id); },
    onkeydown: (e) => { if (kids && ((e.key === 'ArrowRight' && !open) || (e.key === 'ArrowLeft' && open))) fold(id); },
    oncontextmenu: (e) => { e.preventDefault(); menu(scopeMenu(id), { x: e.clientX, y: e.clientY }); },
  }, kids && h('span', { class: `tw ${open ? 'open' : ''}`, style: `left:${depth * 15 - 6}px` }, svg('right', 13)), h('span', { class: 'ii', style: scopeColor(id) ? `color:${scopeColor(id)}` : undefined }, svg(scopeIcon(id), 17)), h('span', { class: 'nm' }, label), h('span', { class: 'ct' }, String(notes.filter((n) => inScope(n, id)).length || '')));

  const closed = get('closedFolders');
  const hit = (t) => !tagFilter || t.toLowerCase().includes(tagFilter);
  const folders = [...lib.folders].sort((a, b) => a.localeCompare(b, ['en', 'ta'], { numeric: true }));
  const tree = (parent, depth) => lib.layout.sort(folders.filter((f) => dirOf(f) === parent), parent).flatMap((f) => {
    const kids = folders.some((x) => dirOf(x) === f);
    const open = kids && !closed.includes(f);
    const el = row(f, { depth, kids, open });
    el.dataset.tree = ''; // in the folder tree, where folders can be put in order
    return [el, ...(open ? tree(f, depth + 1) : [])];
  });
  const part = (id, title, rows, add, hint) => {
    const shut = get('closedParts').includes(id) && !tagFilter;
    return [h('div', { class: 'side-h', 'data-drop': id === 'folders' ? 'top' : undefined, title: id === 'folders' ? 'Drop a folder or note here to move it to the top level' : undefined }, h('button', { class: `pt ${shut ? 'shut' : ''}`, 'aria-expanded': String(!shut), onclick: () => set('closedParts', shut ? get('closedParts').filter((x) => x !== id) : [...get('closedParts'), id]) }, title, svg('right', 11)), add || ''),
      ...(shut ? [] : rows.length ? rows : hint ? [h('div', { class: 'hint' }, hint)] : [])];
  };
  const tags = lib.tags().filter((t) => hit(t.name));
  const found = tagFilter ? folders.filter((f) => hit(nameOf(f))).map((f) => row(f, { label: f.split('/').join(' / ') })) : tree('', 0);
  const favorites = get('favorites').filter(scopeThere).filter((f) => hit(scopeName(f)));
  const many = lib.tags().length + folders.length > 8;
  const top = sideBody.scrollTop;
  const typing = document.activeElement === filterBox;
  sideBody.replaceChildren(...[
    many && filterRow,
    ...(tagFilter ? [] : [...Object.keys(BUILT).map((id) => row(id)), ...get('views').map((v) => row(`:view:${v.id}`))]),
    ...(favorites.length ? part('favorites', 'Favourites', favorites.map((f) => row(f))) : []),
    ...part('tags', 'Tags', tags.map((t) => row(`:tag:${t.name}`)), null, tagFilter ? 'No tags match.' : 'Add tags under a note’s title. A note can have several.'),
    ...part('folders', 'Folders', found, iconButton('plus', isFolder(scope) ? `New folder inside “${nameOf(scope)}”` : 'New folder', () => newFolder(isFolder(scope) ? scope : ''), { size: 16 }), tagFilter ? 'No folders match.' : 'Each one is a real folder on your disk.'),
  ].filter(Boolean));
  sideBody.scrollTop = top;
  if (typing) filterBox.focus();
  const r = lib.root;
  sideFoot.replaceChildren(...[
    h('button', { class: 'place', title: r?.shown || '', onclick: () => openPrefs(app, 'storage') }, svg(r?.service ? 'cloud' : 'drive', 18), h('span', {}, h('b', {}, r?.name || 'No folder'), h('small', {}, r?.service || 'On this Mac'))),
    lock.any || lock.encrypts ? iconButton(lock.locks ? 'lock' : 'unlock', lock.locks ? 'Lock Olaimark now' : 'Lock Olaimark…', () => lock.lock(true), { key: 'mod l', cls: lock.locks ? 'accent' : '' }) : iconButton('shieldOff', 'Your notes aren’t encrypted', () => lock.encrypt()),
    iconButton('gear', 'Settings', () => openPrefs(app), { key: 'mod ,' })].filter(Boolean));
}

const fold = (id) => {
  const c = get('closedFolders');
  set('closedFolders', c.includes(id) ? c.filter((x) => x !== id) : [...c, id]);
};

function setScope(id) {
  set('scope', id);
  shown = 300;
  drawList();
  listBox.scrollTop = 0;
  followScope();
}

/** Keep the open note if it's in the list now shown. If not, open the top one, or show nothing. */
async function followScope() {
  const c = lib.cur;
  if (c && !c.note) return; // a new note being written stays
  if (c?.note && visible.includes(c.note)) return;
  // A locked note would ask for the key, so go to the first one that opens without it.
  const top = visible.find((n) => !n.shut && !n.problem);
  if (top) { await openNote(top.path); return; }
  if (!c) return;
  try { await lib.close(); } catch (e) { toast(`“${c.title || 'This note'}” isn’t saved yet, so it stays open. ${e.message}`); return; }
  show(null);
}

/** Swap one place for another wherever it is remembered, or drop it. */
function rescope(from, to) {
  const swap = (x) => (x === from ? to : isFolder(from) && x.startsWith(`${from}/`) ? (to && to + x.slice(from.length)) : x);
  set('favorites', [...new Set(get('favorites').map(swap).filter(Boolean))]);
  if (isFolder(from)) set('closedFolders', [...new Set(get('closedFolders').map(swap).filter(Boolean))]);
  const now = swap(get('scope'));
  if (now !== get('scope')) setScope(now || ':all');
}

function scopeMenu(id) {
  const fav = get('favorites').includes(id);
  const favorite = { label: fav ? 'Remove from Favourites' : 'Add to Favourites', icon: 'star', run: () => set('favorites', fav ? get('favorites').filter((x) => x !== id) : [...get('favorites'), id]) };
  if (id === ':trash') return [{ label: 'Empty Trash…', icon: 'trash', warn: true, off: ![...lib.notes.values()].some((n) => n.trashed), run: emptyTrash }];
  if (BUILT[id]) return [{ label: 'New note', icon: 'compose', run: () => newNote(id) }, { label: 'New folder…', icon: 'folderPlus', run: () => newFolder('') }, ...(id === ':all' ? ['-', { label: 'Export all notes…', icon: 'download', run: exportAll }] : [])];
  const tag = tagOf(id);
  if (tag) return tagMenu(tag, favorite);
  const view = viewOf(id);
  if (view) {
    return [favorite, '-',
      { label: 'Rename…', icon: 'rename', run: async () => { const name = (await ask({ title: 'Rename view', input: view.name, actions: [{ label: 'Rename', main: true }] }))?.trim(); if (name) { set('views', get('views').map((v) => (v.id === view.id ? { ...v, name } : v))); drawList(); } } },
      { label: 'Change search…', icon: 'search', run: async () => { const q = (await ask({ title: `What “${view.name}” shows`, text: 'Words, #tags, is:starred, is:todo, is:locked. A minus in front means “not”.', input: view.q, actions: [{ label: 'Save', main: true }] }))?.trim(); if (q) { set('views', get('views').map((v) => (v.id === view.id ? { ...v, q } : v))); drawList(); } } },
      '-', { label: 'Remove view', icon: 'x', warn: true, run: () => { set('views', get('views').filter((v) => v.id !== view.id)); rescope(id, ''); drawList(); } }];
  }
  return [favorite, ...folderMenu(id)];
}

const tagMenu = (tag, favorite) => [
  { label: 'New note with this tag', icon: 'compose', run: () => newNote(`:tag:${tag}`) },
  favorite,
  { label: 'Icon and colour…', icon: 'swatch', run: () => dress(tag) },
  '-',
  {
    label: 'Rename…', icon: 'rename', run: async () => {
      const to = cleanTag((await ask({ title: 'Rename tag', text: 'Changes it in every note that has it.', input: tag, actions: [{ label: 'Rename', main: true }] })) || '');
      if (!to || to === tag || !(await everyNote())) return;
      const looks = { ...get('looks') };
      if (looks[tagKey(tag)]) { looks[tagKey(to)] = looks[tagKey(tag)]; if (tagKey(to) !== tagKey(tag)) delete looks[tagKey(tag)]; set('looks', looks); }
      if (await attempt(lib.retag(tag, to)) !== null) { rescope(`:tag:${tag}`, `:tag:${to}`); drawTags(); }
    },
  },
  {
    label: 'Remove from all notes…', icon: 'x', warn: true, run: async () => {
      if (!(await ask({ title: `Remove the tag “${tag}”?`, text: 'The notes themselves stay.', actions: [{ label: 'Remove tag', main: true, value: true }] })) || !(await everyNote())) return;
      if (await attempt(lib.retag(tag, '')) !== null) { rescope(`:tag:${tag}`, ''); drawTags(); }
    },
  },
];

/** A tag can be inside locked notes, which can only be changed with the key. */
const everyNote = async () => ![...lib.notes.values()].some((n) => n.shut) || lock.need();

const dress = (tag) => pickLook({ now: lookOf(tag), scope: `:tag:${tag}`, icons: LOOKS, save: (patch) => { set('looks', { ...get('looks'), [tagKey(tag)]: { ...lookOf(tag), ...patch } }); drawTags(); drawList(); } });
const dressFolder = (f) => pickLook({ now: folderLook(f), scope: f, icons: ['folder', ...LOOKS.filter((k) => k !== 'hash')], fallback: 'folder', save: (patch) => { lib.layout.dress(f, patch).catch((e) => toast(`The folder’s look wasn’t saved. ${e.message}`)); drawSide(); drawList(); } });

/** The icon and colour of a tag or a folder, in the sidebar. A tag's is kept in this computer's
 *  settings; a folder's in the notes folder (layout.js), so it syncs. */
function pickLook({ now, scope, icons, save, fallback = 'hash' }) {
  const at = sideBody.querySelector(`[data-scope="${CSS.escape(scope)}"]`) || sideBody;
  const one = (on, props, ...kids) => h('button', { role: 'radio', 'aria-checked': String(on), ...props, onmousedown: (e) => e.preventDefault(), onclick: (e) => { props.pick(); for (const x of e.currentTarget.parentNode.children) x.setAttribute('aria-checked', String(x === e.currentTarget)); } }, ...kids);
  popover(h('div', { class: 'pop dress' },
    h('div', { class: 'dots', role: 'radiogroup', 'aria-label': 'Colour' }, Object.entries(COLORS).map(([k, v]) => one((now.color || 'none') === k, { title: k === 'none' ? 'No colour' : k[0].toUpperCase() + k.slice(1), 'aria-label': k, style: `--c:${v || 'var(--ink-3)'}`, pick: () => save({ color: k }) }))),
    h('div', { class: 'grid', role: 'radiogroup', 'aria-label': 'Icon' }, icons.map((k) => one((now.icon || fallback) === k, { class: 'ib', title: k, 'aria-label': k, pick: () => save({ icon: k }) }, svg(k, 18))))), at);
}

async function keepView() {
  const q = searchBox.value.trim();
  const s = get('scope');
  // A search inside a tag keeps the tag.
  const all = tagOf(s) ? `#"${tagOf(s)}" ${q}` : s === ':starred' ? `is:starred ${q}` : q;
  const name = (await ask({ title: 'Save this search as a view', text: `It stays in the sidebar and shows every note that matches: ${all}`, input: q.replace(/^#/, ''), actions: [{ label: 'Save view', main: true }] }))?.trim();
  if (!name) return;
  const id = Math.random().toString(36).slice(2, 10);
  set('views', [...get('views'), { id, name, q: all }]);
  searchBox.value = '';
  onSearch();
  setScope(`:view:${id}`);
}

/** A new folder goes inside the selected folder. With none selected, it goes at the top level;
 *  clicking an empty part of the sidebar unselects a folder. */
async function newFolder(parent = '') {
  const name = await ask({ title: parent ? `New folder inside “${nameOf(parent)}”` : 'New folder', text: parent ? 'For a folder at the top level, cancel and click an empty part of the sidebar first.' : undefined, input: '', placeholder: 'Folder name', actions: [{ label: 'Create', main: true }] });
  if (!name?.trim()) return;
  const path = await attempt(lib.newFolder(parent, name));
  if (path) setScope(path);
}

// Clicking where there is nothing in the sidebar unselects a folder, so new folders go at the top.
sideBody.addEventListener('click', (e) => {
  if (e.target.closest('button, input, a, .row, .side-h') || !isFolder(get('scope'))) return;
  setScope(':all');
});

async function moveFolder(f, to) {
  if (dirOf(f) === to) return;
  const at = await attempt(lib.moveFolder(f, to));
  if (!at) return;
  rescope(f, at);
  toast(`Moved “${nameOf(f)}” ${to ? `into “${nameOf(to)}”` : 'to the top level'}`, { label: 'Undo', run: async () => { const back = await attempt(lib.moveFolder(at, dirOf(f))); if (back) rescope(at, back); } });
}

const folderMenu = (f) => [
  { label: 'New note here', icon: 'compose', run: () => newNote(f) },
  { label: 'New folder inside…', icon: 'folderPlus', run: () => newFolder(f) },
  { label: 'Move to…', icon: 'folderInput', run: () => folderMoveMenu(f) },
  { label: 'Icon and colour…', icon: 'swatch', run: () => dressFolder(f) },
  lib.layout.order[dirOf(f)] && { label: 'Sort these folders A to Z', icon: 'sort', run: () => { lib.layout.reset(dirOf(f)).catch((e) => toast(e.message)); drawSide(); } },
  { label: 'Export folder…', icon: 'download', run: () => exportNotes(notesIn(f), `${nameOf(f)}.zip`, dirOf(f)) },
  '-',
  {
    label: 'Rename…', icon: 'rename', run: async () => {
      const name = await ask({ title: 'Rename folder', input: nameOf(f), actions: [{ label: 'Rename', main: true }] });
      if (!name?.trim()) return;
      const to = await attempt(lib.renameFolder(f, name));
      if (to) rescope(f, to);
    },
  },
  { label: `Show in ${OS.files}`, icon: 'external', run: () => host.call('reveal', { path: f }) },
  '-',
  {
    label: 'Delete folder…', icon: 'trash', warn: true, run: async () => {
      const n = [...lib.notes.values()].filter((x) => x.dir === f || x.dir.startsWith(`${f}/`)).length;
      if (n && !(await ask({ title: `Delete “${nameOf(f)}”?`, text: `${n === 1 ? 'The note' : `All ${n} notes`} inside will go with it, to ${OS.bin}.`, actions: [{ label: 'Delete folder', main: true, value: true }] }))) return;
      const done = await attempt(lib.trashFolder(f));
      rescope(f, '');
      if (done) toast(`“${nameOf(f)}” is in ${OS.bin}`, done.undo && { label: 'Undo', run: () => attempt(done.undo()) });
    },
  },
];

// ---- Notes list -------------------------------------------------------------------

let shown = 300;
let visible = [];
function drawList() {
  const scope = get('scope');
  if (lib.loaded && !scopeThere(scope)) { set('scope', ':all'); return; }
  const q = searchBox.value.trim();
  listTitle.textContent = scopeName(scope);
  listCount.textContent = '';
  const notes = [...lib.notes.values()].filter((n) => inScope(n) && matches(n, q));
  listCount.textContent = notes.length ? String(notes.length) : '';
  const groups = arrange(notes, { sort: get('sort'), dir: get('dir'), group: get('group') });
  const shut = get('collapsed');
  const cur = lib.cur?.note;
  const keepTop = listBox.scrollTop;
  const hadFocus = listBox.contains(document.activeElement);
  const out = [];
  visible = [];
  let left = shown;
  const draft = lib.cur && !lib.cur.note && !q;
  if (draft) out.push(h('div', { class: 'nt on', role: 'option', 'aria-selected': 'true' }, h('div', { class: 't' }, h('b', {}, lib.cur.title || 'New note')), h('p', {}, 'Nothing written yet')));
  for (const g of groups) {
    const closed = shut.includes(g.id) && !q;
    if (g.label) {
      out.push(h('button', {
        class: `gh ${closed ? 'shut' : ''}`, 'aria-expanded': String(!closed), tabindex: '-1',
        onclick: () => set('collapsed', closed ? shut.filter((x) => x !== g.id) : [...shut, g.id]),
      }, h('span', {}, g.label), svg('right', 12), h('span', { class: 'ct' }, String(g.notes.length))));
    }
    if (closed) continue;
    g.notes.slice(0, left).forEach((n, k, arr) => {
      visible.push(n);
      const pin = g.id === 'pinned';
      const text = q ? snippet(n, q) : n.preview;
      out.push(h('div', {
        class: `nt ${n === cur ? 'on' : ''} ${pin ? 'pinned' : ''} ${pin && !k ? 'p-first' : ''} ${pin && k === arr.length - 1 ? 'p-last' : ''}`,
        role: 'option', 'aria-selected': String(n === cur), 'data-path': n.path,
      }, pin && h('i'), h('div', { class: 't' }, lock.encrypts && !n.locked && h('span', { class: 'bare', title: 'Not encrypted' }, svg('shieldOff', 12)), n.starred && h('span', { class: 'st', title: 'Starred' }, svg('star', 12)), n.readonly && h('span', { class: 'ro', title: 'Read only' }, svg('eye', 12)), h('b', {}, ...lit(n.title, q)), h('time', {}, when(get('sort') === 'created' ? n.ctime : n.mtime))),
      get('lines') > 0 && h('p', {}, n.problem ? `Can’t be read: ${n.problem}` : n.shut ? 'Enter your key to read it' : text ? lit(text, q) : n.text === null ? 'Loading…' : 'No text'),
      (n.tags.length > 0 || (n.dir && n.dir !== scope && get('group') !== 'folder')) && h('div', { class: 'in' },
        n.tags.slice(0, 3).map((t) => chip(t)), n.tags.length > 3 && h('span', {}, `+${n.tags.length - 3}`),
        n.dir && n.dir !== scope && get('group') !== 'folder' && h('span', { class: 'wh' }, svg('folder', 12), n.dir.split('/').join(' / ')))));
    });
    left -= g.notes.length;
    if (left <= 0) break;
  }
  if (!notes.length && !draft && lib.loaded) {
    out.push(q
      ? h('div', { class: 'blank' }, h('h2', {}, 'No matches'), h('p', {}, `Nothing ${scope === ':all' ? '' : `in “${scopeName(scope)}” `}matches “${q}”.`), scope !== ':all' && h('button', { class: 'btn', onclick: () => setScope(':all') }, 'Search all notes'))
      : h('div', { class: 'blank' }, h('h2', {}, { ':all': 'No notes yet', ':starred': 'No starred notes', ':untagged': 'Every note has a tag', ':archived': 'Nothing archived', ':trash': 'The Trash is empty' }[scope] || (isFolder(scope) ? 'Nothing in this folder' : 'No notes here')),
        h('p', {}, { ':starred': 'Star a note to find it quickly here.', ':archived': 'Archive notes you’re done with. They leave the other lists, and nothing is deleted.' }[scope] || ''),
        ![':untagged', ':archived', ':trash'].includes(scope) && h('button', { class: 'btn main', onclick: () => newNote() }, svg('compose', 16), 'New note')));
  }
  listBox.replaceChildren(...out);
  listBox.scrollTop = keepTop;
  if (hadFocus) listBox.focus({ preventScroll: true });
}

const chip = (t) => h('span', { class: 'chip' }, h('i', { style: COLORS[lookOf(t).color] ? `color:${COLORS[lookOf(t).color]}` : undefined }, svg(lookOf(t).icon || 'hash', 11)), t);

function lit(text, q) {
  const terms = wordsOf(q).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!terms.length) return [text];
  return text.split(new RegExp(`(${terms.join('|')})`, 'giu')).map((x, k) => (k % 2 ? h('mark', {}, x) : x));
}

listBox.addEventListener('scroll', () => {
  if (shown < lib.notes.size && listBox.scrollTop + listBox.clientHeight > listBox.scrollHeight - 600) { shown += 300; drawList(); }
});
listBox.addEventListener('click', (e) => {
  const p = e.target.closest('.nt')?.dataset.path;
  if (p) openNote(p);
});
listBox.addEventListener('dblclick', (e) => { if (e.target.closest('.nt') && lib.cur) editor.focus('end'); });
listBox.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const n = lib.notes.get(e.target.closest('.nt')?.dataset.path);
  menu(n ? noteMenu(n) : [{ label: 'New note', icon: 'compose', run: () => newNote() }, get('scope') === ':trash' && { label: 'Empty Trash…', icon: 'trash', warn: true, run: emptyTrash }], { x: e.clientX, y: e.clientY });
});
listBox.addEventListener('keydown', (e) => {
  const k = visible.indexOf(lib.cur?.note);
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = visible[k < 0 ? 0 : k + (e.key === 'ArrowDown' ? 1 : -1)];
    if (n) openNote(n.path).then(() => listBox.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
  } else if (e.key === 'Enter' && lib.cur) { e.preventDefault(); editor.focus('end'); } else if ((e.key === 'Backspace' && mod) || e.key === 'Delete') { e.preventDefault(); if (k >= 0) trashNote(visible[k]); }
});

// ---- Dragging notes and folders ----
// Notes go onto a folder, a tag, Starred, Archived or Trash. Folders go into another folder, or onto
// the Folders heading to be at the top. Pointer events rather than HTML drag and drop, which the
// Mac and Windows web views each handle in their own way.
let drag = null;
const targetAt = (x, y) => {
  const el = document.elementFromPoint(x, y)?.closest?.('.row, [data-drop]');
  return el && sideBody.contains(el) ? el : null;
};
/** Where the thing being dragged would go if dropped on el at height y, or null if it can't go there.
 *  A note: a scope. A folder: { to } to go inside a folder (or '' for the top), or
 *  { next, after } to sit just before or after another folder. */
function landing(d, el, y) {
  if (!el) return null;
  const s = el.dataset.drop === 'top' ? '' : el.dataset.scope;
  if (s === undefined) return null;
  if (d.note) return s === '' ? ':all' : s.startsWith(':view:') || s === ':untagged' ? null : s;
  const f = d.folder;
  if (isFolder(s) && s !== f && !s.startsWith(`${f}/`) && 'tree' in el.dataset) {
    const box = el.getBoundingClientRect();
    const open = !!el.querySelector('.tw.open');
    if (y < box.top + box.height * 0.3) return { next: s, after: false };
    if (y > box.bottom - box.height * 0.3 && !open) return { next: s, after: true };
  }
  const to = s === '' || s === ':all' ? '' : isFolder(s) ? s : null;
  if (to === null || to === f || to.startsWith(`${f}/`) || dirOf(f) === to) return null;
  return { to };
}
const clearDrop = () => sideBody.querySelectorAll('.drop, .drop-before, .drop-after').forEach((x) => x.classList.remove('drop', 'drop-before', 'drop-after'));
function endDrag(drop) {
  const d = drag;
  drag = null;
  if (!d?.on) return;
  d.ghost.remove();
  document.body.classList.remove('dragging');
  clearDrop();
  // The click that ends a drag isn't a click on what was dragged.
  const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', eat, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', eat, { capture: true }), 0);
  if (!drop || d.to === null || d.to === undefined) return;
  if (d.note) dropOn(d.note, d.to);
  else if (d.to.next) placeFolder(d.folder, d.to.next, d.to.after);
  else moveFolder(d.folder, d.to.to);
}
listBox.addEventListener('pointerdown', (e) => {
  const n = e.button === 0 && lib.notes.get(e.target.closest?.('.nt[data-path]')?.dataset.path);
  if (n && !n.trashed) drag = { note: n, label: n.shut ? 'Locked note' : n.title || 'Untitled', x: e.clientX, y: e.clientY };
});
sideBody.addEventListener('pointerdown', (e) => {
  const s = e.button === 0 && !e.target.closest('.tw') && e.target.closest?.('.row')?.dataset.scope;
  if (s && isFolder(s) && lib.folders.has(s)) drag = { folder: s, label: nameOf(s), x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!(e.buttons & 1)) { endDrag(false); return; }
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.on = true;
    drag.ghost = h('div', { class: 'ghost', 'aria-hidden': 'true' }, svg(drag.note ? 'note' : 'folder', 14), h('span', {}, drag.label));
    document.body.append(drag.ghost);
    document.body.classList.add('dragging');
    closeMenu();
  }
  e.preventDefault();
  drag.ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 10}px)`;
  // Near the top or bottom of the sidebar, it scrolls to reach folders out of sight.
  const box = sideBody.getBoundingClientRect();
  if (e.clientX >= box.left && e.clientX <= box.right) {
    if (e.clientY < box.top + 36) sideBody.scrollTop -= 14;
    else if (e.clientY > box.bottom - 36) sideBody.scrollTop += 14;
  }
  clearDrop();
  const el = targetAt(e.clientX, e.clientY);
  drag.to = landing(drag, el, e.clientY);
  if (drag.to !== null) el.classList.add(drag.to.next ? (drag.to.after ? 'drop-after' : 'drop-before') : 'drop');
});
addEventListener('pointerup', () => endDrag(true));
addEventListener('pointercancel', () => endDrag(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.on) { e.preventDefault(); e.stopPropagation(); endDrag(false); } }, true);

/** Puts folder f just before or after folder `next`, moving it into next's parent first if needed. */
async function placeFolder(f, next, after) {
  const parent = dirOf(next);
  let at = f;
  if (dirOf(f) !== parent) {
    at = await attempt(lib.moveFolder(f, parent));
    if (!at) return;
    rescope(f, at);
  }
  const done = lib.layout.place(at, next, after, [...lib.folders].filter((x) => dirOf(x) === parent));
  drawSide();
  try { await done; } catch (e) { toast(`The folder order wasn’t saved. ${e.message}`); }
}

function folderMoveMenu(f) {
  const at = sideBody.querySelector(`[data-scope="${CSS.escape(f)}"]`) || sideBody;
  menu([{ head: `Move “${nameOf(f)}” to` },
    { label: 'Top level', icon: 'folder', on: !dirOf(f), run: () => moveFolder(f, '') },
    ...[...lib.folders].filter((x) => x !== f && !x.startsWith(`${f}/`)).sort((a, b) => a.localeCompare(b)).map((x) => ({ label: x.split('/').join(' / '), icon: folderLook(x).icon || 'folder', on: dirOf(f) === x, run: () => moveFolder(f, x) }))], at);
}

function dropOn(n, s) {
  if (isFolder(s)) return moveNote(n, s);
  if (s === ':all') return moveNote(n, '');
  if (s === ':trash') return trashNote(n);
  if (s === ':starred') return markNote(n, { starred: true });
  if (s === ':archived') return archive(n);
  return markNote(n, { tags: uniqueTags([...n.tags, tagOf(s)]) });
}

function viewMenu() {
  const opt = (k, v, label, ic) => ({ label, icon: ic, on: get(k) === v, run: () => set(k, v) });
  const s = get('sort');
  menu([
    { head: 'Group by' }, opt('group', 'date', 'Date', 'calendar'), opt('group', 'folder', 'Folder', 'folder'), opt('group', 'tag', 'Tag', 'hash'), opt('group', 'title', 'First letter', 'az'), opt('group', 'none', 'No groups', 'lines'),
    '-', { head: 'Sort by' }, opt('sort', 'edited', 'Date edited', 'clock'), opt('sort', 'created', 'Date created', 'calendar'),
    { label: 'Title', icon: 'type', on: s === 'title', run: () => { set('sort', 'title'); set('dir', 'asc'); } },
    '-', opt('dir', 'desc', s === 'title' ? 'Z to A' : 'Newest first', 'arrowDown'), opt('dir', 'asc', s === 'title' ? 'A to Z' : 'Oldest first', 'up'),
    '-', { label: 'Include notes in subfolders', icon: 'folderInput', on: get('subfolders'), run: () => set('subfolders', !get('subfolders')) },
  ], viewButton);
}

function onSearch() {
  clearSearch.hidden = saveView.hidden = !searchBox.value.trim();
  shown = 300;
  listBox.scrollTop = 0;
  drawList();
}
searchBox.addEventListener('input', onSearch);
searchBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { searchBox.value = ''; onSearch(); editor.focus(); }
  if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); if (visible[0]) { if (!visible.includes(lib.cur?.note)) openNote(visible[0].path); listBox.focus(); } }
});

// ---- One note -----------------------------------------------------------------------

const noteMenu = (n, inBar) => (n.shut ? [
  { label: 'Enter your key…', icon: 'key', run: () => openNote(n.path) },
  '-',
  { label: 'Move to…', icon: 'folderInput', run: () => moveMenu(n, inBar) },
  { label: 'Export…', icon: 'download', run: () => exportNotes([n]) },
  { label: `Show in ${OS.files}`, icon: 'external', run: () => host.call('reveal', { path: n.path }) },
  '-',
  { label: 'Move to Trash', icon: 'trash', warn: true, run: () => trashNote(n) },
] : n.trashed ? [
  { label: 'Put back', icon: 'restore', run: () => markNote(n, { trashed: false }) },
  '-',
  { label: 'Delete…', icon: 'trash', warn: true, run: () => deleteNote(n) },
] : [
  n.ext !== 'txt' && { label: n.pinned ? 'Unpin' : 'Pin to top', icon: n.pinned ? 'unpin' : 'pin', run: () => markNote(n, { pinned: !n.pinned }) },
  n.ext !== 'txt' && { label: n.starred ? 'Remove star' : 'Star', icon: 'star', run: () => markNote(n, { starred: !n.starred }) },
  n.ext !== 'txt' && { label: n.archived ? 'Unarchive' : 'Archive', icon: n.archived ? 'restore' : 'archive', run: () => archive(n) },
  '-',
  !n.readonly && { label: 'Rename…', icon: 'rename', run: async () => { if (inBar) { titleBox.focus(); titleBox.select(); return; } const t = await ask({ title: 'Rename note', input: n.title, actions: [{ label: 'Rename', main: true }] }); if (t?.trim()) { const old = n.title; await attempt(lib.rename(n, t)); syncTitle(n); attempt(lib.relink(old, n.title)); } } },
  { label: 'Move to…', icon: 'folderInput', run: () => moveMenu(n, inBar) },
  { label: 'Duplicate', icon: 'copy', run: async () => { const c = await attempt(lib.duplicate(n)); if (c) openNote(c.path); } },
  n.ext !== 'txt' && { label: n.readonly ? 'Make writable' : 'Make read only', icon: n.readonly ? 'rename' : 'eye', key: inBar ? 'shift mod r' : undefined, run: () => setReadOnly(n, !n.readonly) },
  { label: 'Export…', icon: 'download', key: inBar ? 'shift mod e' : undefined, run: () => exportNotes([n]) },
  { label: 'History…', icon: 'clock', run: () => showHistory(n) },
  '-',
  lock.encrypts && !n.locked && { label: 'Encrypt', icon: 'shield', run: () => attempt(lib.setLocked(n, true)) },
  n.ext === 'txt' && { label: 'Turn on formatting', icon: 'wand', run: async () => { const p = await attempt(lib.makeFormatted(n)); if (p) openNote(p, true); } },
  { label: 'Copy as Markdown', icon: 'code', run: async () => { if (lib.cur?.note === n) await lib.save(); await copyText(n.text || ''); toast('Copied as Markdown'); } },
  { label: `Show in ${OS.files}`, icon: 'external', run: () => host.call('reveal', { path: n.path }) },
  '-',
  { label: 'Move to Trash', icon: 'trash', warn: true, key: inBar ? undefined : 'mod del', run: () => trashNote(n) },
]);

function moveMenu(n, inBar) {
  const at = inBar ? moreButton : listBox.querySelector(`[data-path="${CSS.escape(n.path)}"]`) || moreButton;
  menu([{ head: 'Move to' }, { label: 'Not in a folder', icon: 'notes', on: !n.dir, run: () => moveNote(n, '') },
    ...[...lib.folders].sort((a, b) => a.localeCompare(b)).map((f) => ({ label: f.split('/').join(' / '), icon: folderLook(f).icon || 'folder', on: n.dir === f, run: () => moveNote(n, f) })),
    '-', { label: 'New folder…', icon: 'folderPlus', run: async () => {
      const name = await ask({ title: 'New folder', input: '', placeholder: 'Folder name', actions: [{ label: 'Create and move', main: true }] });
      const p = name?.trim() && await attempt(lib.newFolder('', name));
      if (p) moveNote(n, p);
    } }], at);
}

async function moveNote(n, dir) {
  const from = n.dir;
  if (from === dir) return;
  await lib.save().catch(() => {});
  if (await attempt(lib.moveTo(n, dir).then(() => true))) {
    drawMeta();
    toast(`Moved to ${dir ? `“${nameOf(dir)}”` : 'All notes'}`, { label: 'Undo', run: () => lib.notes.get(n.path) === n && attempt(lib.moveTo(n, from)).then(drawMeta) });
  }
}

async function markNote(n, patch) {
  if (lib.notes.get(n.path) !== n) return false; // deleted since
  if (n.shut && !(await lock.need())) return false;
  if (n.ext === 'txt') {
    toast('Plain text files can’t hold tags or stars.', { label: 'Turn on formatting', run: async () => { const p = await attempt(lib.makeFormatted(n)); if (p) { await openNote(p, true); await markNote(n, patch); } } });
    return false;
  }
  const ok = await attempt(lib.mark(n, patch).then(() => true));
  if (lib.cur?.note === n) { drawTags(); drawTools(); drawBanner(); }
  return ok;
}

/** For the buttons above the note, which also work before anything is saved. */
function toggleMark(k) {
  const c = lib.cur;
  if (!c) return;
  if (c.note) { markNote(c.note, { [k]: !c.note[k] }); return; }
  if (c.doc.plain) return;
  c.doc = { ...c.doc, front: setMeta(c.doc.front, { [k]: !metaOf(c.doc.front)[k] }) };
  c.dirty = true;
  drawTools();
}

/** The note to show once `n` leaves the list. */
const neighbour = (n) => { const k = visible.indexOf(n); return visible[k + 1] || visible[k - 1]; };
async function moveOn(n, next) {
  if (lib.cur?.note !== n && lib.cur) return;
  if (next && lib.notes.get(next.path) === next && !next.shut) await openNote(next.path); else { await lib.close().catch(() => {}); if (!lib.cur) show(null); }
}

async function archive(n) {
  const next = neighbour(n);
  const on = !n.archived;
  if (!(await markNote(n, { archived: on }))) return;
  if (on) await moveOn(n, next);
  toast(on ? `“${n.title}” archived` : `“${n.title}” is back with your notes`, { label: 'Undo', run: () => markNote(n, { archived: !on }) });
}

async function trashNote(n) {
  if (n.trashed || n.ext === 'txt' || n.shut) { await deleteNote(n); return; }
  if (get('confirmTrash') && !(await ask({ title: `Move “${n.title}” to the Trash?`, actions: [{ label: 'Move to Trash', main: true, value: true }] }))) return;
  const next = neighbour(n);
  if (!(await markNote(n, { trashed: true }))) return;
  await moveOn(n, next);
  toast(`“${n.title}” moved to the Trash`, { label: 'Undo', run: async () => { if (await markNote(n, { trashed: false })) openNote(n.path); } });
}

/** Take the file out of the notes folder. It can still be found in the Mac's own Trash. */
async function deleteNote(n) {
  if (!(await ask({ title: `Delete “${n.title}”?`, text: `The file moves to ${OS.bin}, and leaves Olaimark.`, actions: [{ label: 'Delete', main: true, value: true }] }))) return;
  const next = neighbour(n);
  const was = lib.cur?.note === n;
  const done = await attempt(lib.trash(n));
  if (!done) return;
  if (was) await moveOn(n, next);
  toast(`“${n.title}” is in ${OS.bin}`, done.undo && { label: 'Undo', run: () => attempt(done.undo()) });
}

async function emptyTrash() {
  const list = [...lib.notes.values()].filter((n) => n.trashed);
  if (!list.length || !(await ask({ title: 'Empty the Trash?', text: `${list.length === 1 ? 'One note moves' : `${list.length} notes move`} to ${OS.bin}, and leave${list.length === 1 ? 's' : ''} Olaimark.`, actions: [{ label: 'Empty Trash', main: true, value: true }] }))) return;
  if (lib.cur?.note?.trashed) { await lib.close().catch(() => {}); show(null); }
  for (const n of list) if (!(await attempt(lib.trash(n)))) break;
  clearToasts();
  toast('The Trash is empty');
}

const copyText = (text) => host.call('copy', { text }).catch(() => navigator.clipboard.writeText(text));
const togglePin = () => toggleMark('pinned');

/** Run something that touches files, and say so plainly if it fails. */
async function attempt(p) {
  try { return await p; } catch (e) { toast(e.message || 'That didn’t work'); return null; }
}

async function openNote(path, again) {
  if (!again && lib.cur?.note?.path === path) return;
  try {
    await lib.open(path);
  } catch (e) {
    if (e.shut) {
      const n = lib.notes.get(path);
      if (lock.open) {
        // Another key is held. Ask for the one this note needs.
        if (await lock.enter() && !n.shut) await openNote(path, again);
      } else if (await lock.need() && !n.shut) await openNote(path, again);
      return;
    }
    toast(lib.cur ? `“${lib.cur.title || 'This note'}” isn’t saved yet, so it stays open. ${e.message}` : `Can’t open this note. ${e.message}`);
    return;
  }
  show(lib.cur);
}

async function newNote(where = get('scope')) {
  const dir = isFolder(where) ? where : '';
  const locked = lock.encrypts;
  const marks = tagOf(where) ? { tags: [tagOf(where)] } : where === ':starred' ? { starred: true } : null;
  if ([':archived', ':trash'].includes(get('scope'))) setScope(':all');
  if (locked && !(await lock.need())) return;
  try { await lib.create(dir, locked, marks); } catch (e) { toast(`This note isn’t saved yet, so it stays open. ${e.message}`); return; }
  if (searchBox.value) { searchBox.value = ''; onSearch(); }
  show(lib.cur);
  titleBox.focus();
}

// ---- Pictures and tables in notes ----

const pictures = new Map(); // path in the notes folder → Promise of a URL to show it
/** A picture written in the open note, ready to show, or null. Pictures on the web aren't loaded. */
editor.options.image = (ref) => {
  if (/^data:image\//i.test(ref)) return Promise.resolve(ref);
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return Promise.resolve(null);
  let path;
  try { path = resolvePath(lib.cur?.dir || '', decodeURI(ref)); } catch { path = null; }
  if (!path) return Promise.resolve(null);
  if (!pictures.has(path)) {
    pictures.set(path, lib.readPicture(path).then(({ bytes, type }) => URL.createObjectURL(new Blob([bytes], { type }))).catch(() => { pictures.delete(path); return null; }));
  }
  return pictures.get(path);
};

const pictureInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: '', hidden: '', onchange: () => { const files = [...pictureInput.files]; pictureInput.value = ''; addPictures(files); } });
document.body.append(pictureInput);
function pickPicture() {
  if (!lib.cur || editor.readOnly || editor.plain) return;
  pictureInput.click();
}

/** Big photos are made smaller, so notes stay quick to sync. GIFs are kept as they are. */
async function preparePicture(file) {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[file.type];
  if (!ext) throw new Error('Olaimark can show PNG, JPEG, GIF and WebP pictures.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === 'gif' || (bytes.length < 1_500_000 && ext !== 'webp')) return { bytes, ext };
  const pic = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(pic.width, pic.height));
  if (scale === 1 && bytes.length < 1_500_000) return { bytes, ext };
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(pic.width * scale), height: Math.round(pic.height * scale) });
  canvas.getContext('2d').drawImage(pic, 0, 0, canvas.width, canvas.height);
  const keepPng = ext === 'png' && bytes.length < 4_000_000;
  const blob = await new Promise((done) => { canvas.toBlob(done, keepPng ? 'image/png' : 'image/jpeg', 0.86); });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: keepPng ? 'png' : 'jpg' };
}

async function addPictures(files) {
  const c = lib.cur;
  if (!c || editor.readOnly || editor.plain) return;
  const sealed = c.note ? !!c.note.locked : !!c.locked;
  for (const file of files) {
    try {
      const { bytes, ext } = await preparePicture(file);
      if (sealed && bytes.length > 4_000_000) throw new Error('Pictures in encrypted notes can be up to 4 MB.');
      const ref = await lib.addPicture(bytes, ext, c.dir, sealed);
      if (lib.cur !== c) return;
      editor.insertImage({ alt: '', path: ref });
    } catch (e) {
      toast(`“${file.name}” wasn’t added. ${e.message}`);
    }
  }
}
editor.addEventListener('files', (e) => addPictures(e.detail.files));

editor.addEventListener('widget', (e) => {
  const { kind, k, r, c, el } = e.detail;
  if (kind === 'table') {
    const op = (o) => () => editor.tableOp(k, o, r, c);
    menu([
      { head: 'Table' },
      { label: 'Row above', icon: 'up', off: r === 0, run: op('rowAbove') }, { label: 'Row below', icon: 'down', run: op('rowBelow') },
      { label: 'Column left', icon: 'outdent', run: op('colLeft') }, { label: 'Column right', icon: 'indent', run: op('colRight') },
      '-',
      { label: 'Align left', icon: 'lines', run: op('left') }, { label: 'Align centre', icon: 'lines', run: op('center') }, { label: 'Align right', icon: 'lines', run: op('right') },
      '-',
      { label: 'Delete row', icon: 'x', off: r === 0, run: op('deleteRow') }, { label: 'Delete column', icon: 'x', run: op('deleteCol') },
      { label: 'Delete table', icon: 'trash', run: op('delete') },
    ], el, { focus: false });
    return;
  }
  menu([
    { label: 'Description…', icon: 'rename', run: async () => { const alt = await ask({ title: 'Describe the picture', text: 'Shown under it, and read out by screen readers.', input: e.detail.img.alt, placeholder: 'What it shows', actions: [{ label: 'Save', main: true }] }); if (alt !== null && alt !== undefined) editor.describeImage(k, alt.trim()); } },
    { label: 'Delete picture', icon: 'trash', run: () => editor.removeAtom(k) },
  ], el, { focus: false });
});

// ---- History ----
// Olaimark keeps the version before each spell of editing (at most one every ten minutes), so a
// bad edit or a sync mix-up can be undone days later. Kept with the notes, encrypted with them.

function versionTime(t) {
  const d = new Date(t);
  const today = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === new Date(today - 864e5).toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })}, ${time}`;
}

async function showHistory(n) {
  await lib.save().catch(() => {});
  let list;
  try { list = await lib.versions(n); } catch (e) { toast(e.message); return; }
  if (!list.length) { toast(`No earlier versions of “${n.title}” yet. One is kept each time you start editing it.`); return; }
  const before = document.activeElement;
  const d = h('dialog', { class: 'history', 'aria-label': `History of ${n.title}` });
  const view = h('pre', { class: 'text', tabindex: '0' });
  // Shown as the note reads, without its Markdown and front matter.
  const readable = (t) => { try { return toPlainText(read(t, false).blocks); } catch { return t; } };
  const words = (t) => (readable(t).match(/[\p{L}\p{N}]+/gu) || []).length;
  let pick = 0;
  const rows = list.map((v, k) => h('button', { type: 'button', class: 'v', role: 'option', onclick: () => choose(k) }, h("b", {}, versionTime(v.t)), h('span', {}, `${words(v.text)} words`)));
  function choose(k) {
    pick = k;
    rows.forEach((x, j) => x.setAttribute('aria-selected', String(j === k)));
    view.textContent = readable(list[k].text);
    view.scrollTop = 0;
  }
  const close = () => { d.close(); d.remove(); before?.focus?.(); };
  d.append(
    h('h2', {}, `History of “${n.title}”`),
    h('div', { class: 'cols' }, h('div', { class: 'list', role: 'listbox', 'aria-label': 'Versions' }, rows), view),
    h('div', { class: 'acts' },
      h('button', { type: 'button', class: 'btn', onclick: async () => { await host.call('copy', { text: list[pick].text }).catch(() => navigator.clipboard?.writeText(list[pick].text)); toast('Copied'); } }, 'Copy'),
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Close'),
      h('button', { type: 'button', class: 'btn main', disabled: readOnlyNow() && lib.cur?.note === n ? '' : undefined, onclick: async () => {
        const text = list[pick].text;
        close();
        if (lib.cur?.note !== n) await openNote(n.path);
        if (await attempt(lib.restore(n, text))) toast('Earlier version put back. What it said before is in History too.');
      } }, 'Restore this version')));
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); choose(Math.max(0, Math.min(list.length - 1, pick + (e.key === 'ArrowDown' ? 1 : -1)))); rows[pick].focus(); }
  });
  document.body.append(d);
  d.showModal();
  choose(0);
  rows[0].focus();
}

// ---- Read only ----
// A flag in the note's front matter, like a star, so it goes wherever the note goes. No key: it
// only keeps a note from being changed by accident.

const readOnlyNow = () => !!lib.cur && !lib.cur.doc.plain && metaOf(lib.cur.doc.front).readonly;

function showReadOnly() {
  const ro = readOnlyNow();
  editor.setReadOnly(ro);
  titleBox.readOnly = ro;
  main.classList.toggle('read-only', ro);
}

async function setReadOnly(n, on) {
  if (lib.cur?.note === n && document.activeElement === titleBox) await attempt(lib.commitTitle());
  if (!(await markNote(n, { readonly: on }))) return;
  if (lib.cur?.note === n) { showReadOnly(); drawTools(); drawBanner(); }
  drawList();
  toast(on ? `“${n.title}” is read only` : `“${n.title}” can be edited again`);
}

// ---- Export ----
// Readable copies outside the notes folder: one note as a Markdown file, or many in a zip that
// keeps their folders. Encrypted notes are exported readable, after asking.

const fileSafe = (t) => (cleanTitle(t || '') || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || 'Untitled';
const notesIn = (f) => [...lib.notes.values()].filter((n) => !n.trashed && (n.dir === f || n.dir.startsWith(`${f}/`)));
const exportAll = () => exportNotes([...lib.notes.values()].filter((n) => !n.trashed), `Olaimark notes ${new Date().toISOString().slice(0, 10)}.zip`, '');

async function exportNotes(list, zipName, base = '') {
  if (!list.length) { toast('There are no notes to export here.'); return; }
  await lib.save().catch(() => {});
  if (list.some((n) => n.shut) && !(await lock.need())) return;
  // Notes opened by the key are read in the background. Give them a moment.
  for (let t = 0; t < 50 && list.some((n) => (n.shut || n.text === null) && !n.problem); t++) await new Promise((r) => { setTimeout(r, 100); });
  const shut = list.filter((n) => n.shut);
  if (shut.length) { toast(`${shut.length === 1 ? 'A note is' : `${shut.length} notes are`} locked with another key, so nothing was exported.`); return; }
  const unread = list.filter((n) => n.text === null || n.problem);
  if (unread.length) { toast(`“${unread[0].title}” can’t be read, so nothing was exported.`); return; }
  if (list.some((n) => n.locked) && !(await ask({ title: 'Export encrypted notes?', text: 'The exported copy isn’t encrypted. Anyone who can open it can read these notes.', actions: [{ label: 'Export', main: true, value: true }] }))) return;
  const files = [];
  const used = new Set();
  const pics = new Map(); // picture in the notes folder → its place in the export
  for (const n of list) {
    const rel = base ? n.dir.slice(base.length + 1) : n.dir;
    const ext = n.ext === 'txt' ? 'txt' : 'md';
    let path = join(rel, `${fileSafe(n.title)}.${ext}`);
    for (let k = 2; used.has(path.toLowerCase()); k++) path = join(rel, `${fileSafe(n.title)} ${k}.${ext}`);
    used.add(path.toLowerCase());
    // Pictures go in an "attachments" folder of the export, readable, and the links follow them.
    const text = n.text.replace(/(!\[(?:[^\]\\]|\\.)*\]\(\s*<?)([^\s)>]+)/g, (all, lead, ref) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return all;
      let at;
      try { at = resolvePath(n.dir, decodeURI(ref)); } catch { at = null; }
      if (!at) return all;
      if (!pics.has(at)) pics.set(at, `attachments/${nameOf(at).replace(/\.olai$/, '')}`);
      return lead + relativePath(rel, pics.get(at));
    });
    files.push({ path, text, mtime: n.mtime });
  }
  for (const [at, path] of pics) {
    try { files.push({ path, bytes: (await lib.readPicture(at)).bytes }); } catch { /* a picture that isn't there stays a link */ }
  }
  if (!zipName && files.length > 1) zipName = `${fileSafe(list[0].title)}.zip`;
  const one = !zipName;
  const name = one ? nameOf(files[0].path) : zipName;
  const data = toBase64(one ? new TextEncoder().encode(files[0].text) : makeZip(files));
  const r = await attempt(host.call('saveFile', { name, data }));
  if (r?.path) toast(one ? `Exported “${list[0].title}”` : `Exported ${list.length} note${list.length === 1 ? '' : 's'}`);
}

function show(cur) {
  closeFind();
  if (!cur) {
    set('last', '');
    const none = h('div', { class: 'blank' }, h('h2', {}, lib.notes.size ? 'No note open' : 'Write your first note'), h('p', {}, lib.notes.size ? 'Pick one from the list, or start a new one.' : `It will be saved in “${lib.root?.name}” as you type.`), h('button', { class: 'btn main', onclick: () => newNote() }, svg('compose', 16), 'New note'));
    paper.style.display = 'flex';
    paper.replaceChildren(none);
    main.classList.remove('scrolled');
    main.classList.add('none');
    main.classList.remove('read-only');
    editor.setReadOnly(false);
    titleBox.readOnly = false;
    banner.hidden = true;
    status.replaceChildren();
    drawList();
    return;
  }
  paper.style.display = '';
  if (sheet.parentNode !== paper) paper.replaceChildren(sheet);
  main.classList.remove('none');
  titleBox.value = cur.title;
  editor.last = null;
  editor.load(cur.doc);
  showReadOnly();
  paper.scrollTop = 0;
  fitTitle();
  set('last', cur.note?.path || '');
  state = 'saved';
  drawMeta();
  drawTags();
  drawBack();
  drawBanner();
  drawTools();
  drawStatus();
  drawList();
  listBox.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  spell.soon(30);
}

const longDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
function drawMeta() {
  const c = lib.cur;
  if (!c) return;
  const at = h('button', { title: 'Move to another folder', onclick: () => c.note && moveMenu(c.note, true) }, svg('folder', 13), c.dir ? c.dir.split('/').join(' / ') : 'Not in a folder');
  meta.replaceChildren(h('span', {}, svg('calendar', 13), longDate(c.note?.ctime || Date.now())), at,
    ...(lock.encrypts && c.note && !c.note.locked ? [h('span', { class: 'lk', title: 'Anyone who can open the folder can read this file. Encrypt it from the note’s menu.' }, svg('shieldOff', 13), 'Not encrypted')] : []),
    ...(c.doc.plain ? [h('span', { title: 'This note is a .txt file. Use Turn on formatting in the note’s menu for bold text and lists.' }, svg('file', 13), 'Plain text')] : []));
}

// ---- Tags on the note ----

const tagHints = new Suggest();
const tagInput = h('input', { type: 'text', 'aria-label': 'Add a tag', spellcheck: 'false', autocomplete: 'off' });
const tagsNow = () => (lib.cur ? metaOf(lib.cur.doc.front).tags : []);

async function setTags(tags) {
  const c = lib.cur;
  if (!c) return;
  if (c.note) { await markNote(c.note, { tags }); } else {
    c.doc = { ...c.doc, front: setMeta(c.doc.front, { tags }) };
    c.dirty = true;
  }
  drawTags();
}

function drawTags() {
  const c = lib.cur;
  if (!c) return;
  const focus = document.activeElement === tagInput;
  const tags = tagsNow();
  tagBox.hidden = !!c.doc.plain;
  meta.classList.toggle('last', !!c.doc.plain);
  tagInput.placeholder = tags.length ? 'Add tag' : 'Add tags';
  tagBox.replaceChildren(...tags.map((t) => h('span', { class: 'chip' }, h('button', { class: 'go', title: `Show notes tagged “${t}”`, onclick: () => { if (!get('list')) set('list', true); setScope(`:tag:${t}`); } }, h('i', { style: COLORS[lookOf(t).color] ? `color:${COLORS[lookOf(t).color]}` : undefined }, svg(lookOf(t).icon || 'hash', 12)), t),
    h('button', { class: 'rm', 'aria-label': `Remove tag ${t}`, title: 'Remove', onclick: () => setTags(tags.filter((x) => x !== t)) }, svg('x', 11)))), h('span', { class: 'add' }, svg('tag', 13), tagInput));
  if (focus) tagInput.focus();
}

function hintTags() {
  const q = cleanTag(tagInput.value);
  const have = new Set(tagsNow().map(tagKey));
  const all = lib.tags().filter((t) => !have.has(tagKey(t.name)) && tagKey(t.name).includes(tagKey(q))).sort((a, b) => tagKey(b.name).startsWith(tagKey(q)) - tagKey(a.name).startsWith(tagKey(q)) || b.count - a.count);
  const add = (t) => () => { tagInput.value = ''; setTags(uniqueTags([...tagsNow(), t])).then(() => tagInput.focus()); };
  const items = all.slice(0, 7).map((t) => ({ label: t.name, icon: lookOf(t.name).icon || 'hash', hint: String(t.count || ''), run: add(t.name) }));
  if (q && !have.has(tagKey(q)) && !all.some((t) => tagKey(t.name) === tagKey(q))) items.push({ label: `New tag “${q}”`, icon: 'plus', run: add(q) });
  tagHints.show(items, tagInput);
}
tagInput.addEventListener('input', () => {
  if (/,/.test(tagInput.value)) { const t = cleanTag(tagInput.value); tagInput.value = ''; tagHints.hide(); if (t) setTags(uniqueTags([...tagsNow(), t])); return; }
  hintTags();
});
tagInput.addEventListener('focus', hintTags);
tagInput.addEventListener('blur', () => { tagHints.hide(); tagInput.value = ''; });
tagInput.addEventListener('keydown', (e) => {
  if (tagHints.key(e)) return;
  if (e.key === 'Backspace' && !tagInput.value && tagsNow().length) { e.preventDefault(); setTags(tagsNow().slice(0, -1)); }
  if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); editor.focus(); }
});

// ---- Trash and archive, said above the note ----

function drawBanner() {
  const n = lib.cur?.note;
  const ro = readOnlyNow();
  banner.hidden = !n || !(n.trashed || n.archived || ro);
  if (banner.hidden) return;
  if (!n.trashed && !n.archived) {
    banner.replaceChildren(svg('eye', 15), h('span', {}, 'This note is read only.'), h('button', { class: 'btn', onclick: () => setReadOnly(n, false) }, 'Make writable'));
    return;
  }
  banner.replaceChildren(svg(n.trashed ? 'trash' : 'archive', 15), h('span', {}, n.trashed ? 'This note is in the Trash.' : 'This note is archived.'), h('button', { class: 'btn', onclick: () => (n.trashed ? markNote(n, { trashed: false }) : archive(n)) }, n.trashed ? 'Put back' : 'Unarchive'), n.trashed ? h('button', { class: 'btn warn', onclick: () => deleteNote(n) }, 'Delete…') : '');
}

// ---- Links between notes ----

const linkHints = new Suggest();
function hintLinks() {
  const s = editor.sel();
  if (!s || editor.plain || s.a.b !== s.f.b || s.a.o !== s.f.o) { linkHints.hide(); return; }
  const b = editor.blocks[s.f.b];
  const m = b && b.t !== 'code' && b.t !== 'raw' && /\[\[([^[\]\n]{0,60})$/.exec(textOf(b).slice(0, s.f.o));
  if (!m) { linkHints.hide(); return; }
  const q = m[1].toLowerCase();
  const c = lib.cur;
  const inside = !!(c.note ? c.note.locked : c.locked);
  // A locked note's title stays out of notes that aren't locked.
  const list = [...lib.notes.values()].filter((n) => n !== c.note && !n.trashed && !n.shut && (inside || !n.locked) && !/[[\]|]/.test(n.title) && n.title.toLowerCase().includes(q))
    .sort((x, y) => y.title.toLowerCase().startsWith(q) - x.title.toLowerCase().startsWith(q) || y.mtime - x.mtime).slice(0, 8);
  const put = (title) => () => editor.linkNote(s.f.b, s.f.o - m[0].length, s.f.o, title);
  const items = list.map((n) => ({ label: n.title, icon: 'note', hint: n.dir ? nameOf(n.dir) : '', run: put(n.title) }));
  const fresh = m[1].trim();
  if (fresh && !list.some((n) => n.title.toLowerCase() === q.trim()) && !/\|/.test(fresh)) items.push({ label: `Link to a new note “${fresh}”`, icon: 'plus', run: put(fresh) });
  const r = editor.rectAt(s.f);
  linkHints.show(items, { x: r.left, y: r.bottom });
}
docBox.addEventListener('keydown', (e) => { if (linkHints.key(e)) e.stopImmediatePropagation(); }, true);
docBox.addEventListener('blur', () => linkHints.hide());
paper.addEventListener('scroll', () => { linkHints.hide(); tagHints.hide(); }, { passive: true });

async function followLink(title) {
  const n = lib.byTitle(title);
  if (n) { openNote(n.path); return; }
  if ([...lib.notes.values()].some((x) => x.shut)) { if (!(await lock.need())) return; if (lib.byTitle(title)) { openNote(lib.byTitle(title).path); return; } }
  if (!(await ask({ title: `There’s no note called “${title}”`, text: 'Make one now?', actions: [{ label: 'New note', main: true, value: true }] }))) return;
  await newNote(lib.cur?.dir || ':all');
  if (!lib.cur || lib.cur.note) return;
  titleBox.value = title;
  lib.setTitle(title);
  fitTitle();
  editor.focus('start');
}

function drawBack() {
  const n = lib.cur?.note;
  const from = n ? lib.linksTo(n.title).filter((x) => x !== n) : [];
  backBox.hidden = !from.length;
  backBox.replaceChildren(...(from.length ? [h('h4', {}, svg('backlink', 14), from.length === 1 ? 'Linked from 1 note' : `Linked from ${from.length} notes`), ...from.slice(0, 20).map((x) => h('button', { onclick: () => openNote(x.path) }, svg('note', 14), h('span', {}, x.title)))] : []));
}

// ---- Go to anything ----

function quickOpen() {
  const before = document.activeElement;
  const input = h('input', { type: 'text', placeholder: 'Go to a note, tag or folder', 'aria-label': 'Go to a note, tag or folder', spellcheck: 'false', autocomplete: 'off' });
  const box = h('div', { class: 'hits scroll', role: 'listbox' });
  const d = h('dialog', { class: 'quick', 'aria-label': 'Go to' }, h('label', {}, svg('search', 18), input), box);
  let hits = [];
  let k = 0;
  const go = (i) => { d.close(); hits[i]?.run(); };
  const mark = (i) => { k = i; [...box.children].forEach((x, j) => { x.classList.toggle('at', j === i); x.setAttribute('aria-selected', String(j === i)); }); box.children[i]?.scrollIntoView({ block: 'nearest' }); };
  const score = (name, q) => { const t = name.toLowerCase(); return t === q ? 4 : t.startsWith(q) ? 3 : t.split(/[^\p{L}\p{M}\p{N}]+/u).some((w) => w.startsWith(q)) ? 2 : t.includes(q) ? 1 : 0; };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const notes = [...lib.notes.values()].filter((n) => !n.trashed && !n.shut).map((n) => ({ s: q ? score(n.title, q) : 1, w: n.mtime, label: n.title, icon: 'note', hint: n.tags[0] || (n.dir ? nameOf(n.dir) : ''), run: () => openNote(n.path) }));
    const places = q ? [...Object.keys(BUILT), ...get('views').map((v) => `:view:${v.id}`), ...lib.tags().map((t) => `:tag:${t.name}`), ...lib.folders].map((x) => ({ s: score(scopeName(x), q), w: 0, label: scopeName(x), icon: scopeIcon(x), hint: tagOf(x) ? 'Tag' : isFolder(x) ? 'Folder' : 'View', run: () => { if (!get('list')) set('list', true); setScope(x); } })) : [];
    hits = [...notes, ...places].filter((x) => x.s).sort((a, b) => b.s - a.s || b.w - a.w).slice(0, 12);
    if (input.value.trim()) hits.push({ label: `New note “${input.value.trim()}”`, icon: 'plus', run: async () => { const t = input.value.trim(); await newNote(); if (lib.cur && !lib.cur.note) { titleBox.value = t; lib.setTitle(t); fitTitle(); editor.focus('start'); } } });
    box.replaceChildren(...hits.map((x, i) => h('button', { class: 'mi', role: 'option', tabindex: '-1', onclick: () => go(i), onmousemove: () => k !== i && mark(i) }, svg(x.icon, 17), h('span', {}, x.label), h('kbd', {}, x.hint || ''))));
    mark(0);
  };
  input.addEventListener('input', draw);
  d.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') mark((k + 1) % hits.length); else if (e.key === 'ArrowUp') mark((k - 1 + hits.length) % hits.length); else if (e.key === 'Enter') go(k); else return;
    e.preventDefault();
  });
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { d.remove(); before?.focus?.({ preventScroll: true }); });
  document.body.append(d);
  d.showModal();
  draw();
  input.focus();
}

// ---- Bringing notes in from Standard Notes ----

app.importNotes = async () => {
  const f = await attempt(host.call('pickBackup'));
  if (!f?.text) return;
  let list;
  try { list = readBackup(f.text); } catch (e) { toast(e.message, null, 9000); return; }
  if (!list.length) { toast('There are no notes in that file'); return; }
  const tags = new Set(list.flatMap((n) => n.tags.map(tagKey)));
  const how = await ask({
    title: `Import ${list.length} ${list.length === 1 ? 'note' : 'notes'}?`,
    text: `They’re added to “${lib.root.name}” with their dates, stars, pins and ${tags.size} ${tags.size === 1 ? 'tag' : 'tags'}. Archived and deleted ones go to Archived and Trash. Attached files aren’t included.${lock.encrypts ? ' They’re encrypted as they’re saved.' : ' Encrypt your notes if any hold passwords or other private details.'}`,
    actions: lock.encrypts ? [{ label: 'Import', main: true, value: 'in' }] : [{ label: 'Import only', value: 'in' }, { label: 'Encrypt and import', main: true, value: 'encrypt' }],
  });
  if (!how || (how === 'encrypt' && !(await lock.encrypt()))) return;
  if ((lock.encrypts || [...lib.notes.values()].some((n) => n.shut)) && !(await lock.need())) return;
  try {
    let last = 0;
    const r = await lib.bring(list.map((n) => ({ ...n, id: `standard-notes/${n.id}`, text: toFile(n, blocksFromHtml), locked: lock.encrypts })), (k) => { if (Date.now() - last > 1500) { last = Date.now(); clearToasts(); toast(`${k} of ${list.length} imported`); } });
    clearToasts();
    toast(`${r.added} ${r.added === 1 ? 'note' : 'notes'} imported${r.skipped ? `, ${r.skipped} already here` : ''}. The backup file “${f.name}” is readable by anyone, so delete it when you’re happy.`, null, 20000);
  } catch (e) { toast(`Stopped part way. Import the same file again to continue. ${e.message}`, null, 15000); }
};

function fitTitle() {
  titleBox.style.height = '0';
  titleBox.style.height = `${titleBox.scrollHeight}px`;
  titleBox.lang = /[஀-௿]/.test(titleBox.value) ? 'ta' : 'en';
}
function syncTitle(n) {
  if (lib.cur?.note !== n) return;
  lib.cur.title = n.title;
  if (document.activeElement !== titleBox) titleBox.value = n.title;
  set('last', n.path);
  fitTitle();
  drawMeta();
}
new ResizeObserver(() => fitTitle()).observe(paper);

titleBox.addEventListener('input', () => {
  if (/\n/.test(titleBox.value)) titleBox.value = titleBox.value.replace(/\s*\n\s*/g, ' ');
  fitTitle();
  lib.setTitle(titleBox.value);
  if (!lib.cur?.note) drawList();
});
titleBox.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const end = titleBox.selectionStart === titleBox.value.length;
  if (e.key === 'Enter' || (e.key === 'ArrowDown' && end) || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); editor.focus('start'); }
});
titleBox.addEventListener('blur', async () => {
  const n = lib.cur?.note;
  const old = n?.title;
  await attempt(lib.commitTitle());
  if (n && old !== n.title) { await attempt(lib.relink(old, n.title)); drawBack(); }
});
editor.addEventListener('leaveup', () => { titleBox.focus(); titleBox.setSelectionRange(titleBox.value.length, titleBox.value.length); });
paper.addEventListener('mousedown', (e) => {
  // Click anywhere below the text to carry on writing.
  if (e.target !== sheet && e.target !== paper) return;
  if (sheet.parentNode !== paper || e.clientY < docBox.getBoundingClientRect().top || e.offsetX > paper.clientWidth) return;
  e.preventDefault();
  editor.focus('end');
});
paper.addEventListener('scroll', () => main.classList.toggle('scrolled', paper.scrollTop > 4), { passive: true });

editor.addEventListener('change', () => {
  lib.edited(editor.blocks);
  hintLinks();
  spell.soon();
  countSoon();
  if (!findBar.hidden) runFind(false);
});
editor.addEventListener('select', () => drawTools());
editor.addEventListener('open', (e) => { if (e.detail.startsWith(NOTE)) followLink(e.detail.slice(NOTE.length)); else if (safeHref(e.detail)) host.call('openUrl', { url: safeHref(e.detail) }); });
editor.addEventListener('link', (e) => {
  const { el, href } = e.detail;
  const url = safeHref(href);
  if (href.startsWith(NOTE)) {
    const title = href.slice(NOTE.length);
    popover(h('div', { class: 'pop' }, h('button', { class: 'url', onclick: () => { closeMenu(); followLink(title); } }, `Open “${title}”`), iconButton('x', 'Remove link', () => { closeMenu(); editor.setLink(editor.linkSpan(), ''); }, { keep: true, size: 16 })), el);
    return;
  }
  popover(h('div', { class: 'pop' },
    h('button', { class: 'url', title: href, disabled: !url, onclick: () => { closeMenu(); host.call('openUrl', { url }); } }, href.replace(/^https?:\/\//, '')),
    iconButton('rename', 'Edit link', () => { closeMenu(); editLink(); }, { keep: true, size: 16 }),
    iconButton('x', 'Remove link', () => { closeMenu(); editor.setLink(editor.linkSpan(), ''); }, { keep: true, size: 16 })), el);
});

function editLink() {
  if (editor.plain) return;
  const span = editor.linkSpan();
  if (!span) return;
  const input = h('input', { value: span.href, placeholder: 'Paste or type a link', 'aria-label': 'Link', spellcheck: 'false' });
  const done = () => {
    let v = input.value.trim();
    closeMenu();
    if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) v = /^\S+@\S+\.\S+$/.test(v) ? `mailto:${v}` : `https://${v}`;
    if (v && !safeHref(v)) { toast('Links can start with http, https or mailto'); return; }
    if (v || span.href) editor.setLink(span, v.replace(/\s/g, '%20')); else editor.focus();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); done(); }
    if (e.key === 'Escape') { closeMenu(); editor.focus(); }
  });
  const r = editor.rectAt(span.from);
  editor.last = { a: span.from, f: span.to };
  popover(h('div', { class: 'pop' }, input, iconButton('check', 'Save link', done, { size: 16 })), { x: r.left, y: r.bottom });
  input.select();
}

// ---- Formatting menus -------------------------------------------------------------------

function drawTools() {
  const s = editor.state();
  styleButton.firstChild.textContent = editor.plain ? 'Plain text' : STYLE_NAMES[s.t] ?? 'Text';
  for (const k of ['b', 'i', 'u', 's', 'h', 'c', 'a']) { fmt[k].classList.toggle('on', !!s.marks[k]); fmt[k].setAttribute('aria-pressed', String(!!s.marks[k])); }
  for (const k of ['bullet', 'number', 'todo', 'quote']) { fmt[k].classList.toggle('on', s.t === k); fmt[k].setAttribute('aria-pressed', String(s.t === k)); }
  const off = editor.plain || s.t === 'raw' || editor.readOnly;
  [styleButton, ...Object.values(fmt)].forEach((b) => { b.disabled = off || !lib.cur; });
  const n = lib.cur?.note;
  const is = n || (lib.cur ? metaOf(lib.cur.doc.front) : {});
  starButton.classList.toggle('starred', !!is.starred);
  starButton.title = is.starred ? 'Remove star' : 'Star note';
  starButton.setAttribute('aria-label', starButton.title);
  starButton.disabled = !lib.cur || editor.plain;
  pinButton.classList.toggle('on', !!is.pinned);
  pinButton.title = is.pinned ? 'Unpin note' : 'Pin note';
  pinButton.setAttribute('aria-label', pinButton.title);
  pinButton.disabled = !lib.cur || editor.plain;
}

function styleMenu() {
  const s = editor.state();
  menu([...STYLES.map(([t, label, ic, key]) => ({ label, icon: ic, key, on: s.t === t, run: () => { if (s.t !== t) editor.type(t); } })), '-', { label: 'Clear formatting', icon: 'clear', run: () => editor.clear() }], styleButton, { focus: false });
}

function listMenu() {
  const s = editor.state();
  const need = !s.list;
  const num = get('numberStyle');
  menu([
    { label: 'Indent', icon: 'indent', key: 'tab', off: need, run: () => editor.indent(1) },
    { label: 'Outdent', icon: 'outdent', key: 'shift tab', off: need, run: () => editor.indent(-1) },
    { label: 'Move up', icon: 'up', key: 'alt up', run: () => editor.move(-1) },
    { label: 'Move down', icon: 'arrowDown', key: 'alt down', run: () => editor.move(1) },
    '-', { head: 'Put this list in order' },
    { label: 'A to Z', icon: 'az', off: need, run: () => editor.sort('az') },
    { label: 'Z to A', icon: 'za', off: need, run: () => editor.sort('za') },
    { label: 'Reverse', icon: 'sort', off: need, run: () => editor.sort('reverse') },
    { label: 'Checked items last', icon: 'todo', off: s.t !== 'todo', run: () => editor.sort('done') },
    '-', { head: 'Numbers' },
    ...Object.entries(NUMBERING).map(([k, label]) => ({ label, on: num === k, run: () => set('numberStyle', k) })),
    {
      label: 'Start from…', icon: 'hash', off: s.t !== 'number', run: async () => {
        const v = await ask({ title: 'Start numbering from', input: String(s.start), actions: [{ label: 'Set', main: true }] });
        const n = parseInt(v, 10);
        if (n >= 0 && n < 1e8) editor.startNumber(n);
      },
    },
  ], fmt.listMore, { focus: false });
}

function overMenu() {
  const m = editor.state().marks;
  menu([
    { label: 'Bold', icon: 'bold', key: 'mod b', on: m.b, run: () => editor.toggle('b') }, { label: 'Italic', icon: 'italic', key: 'mod i', on: m.i, run: () => editor.toggle('i') },
    { label: 'Underline', icon: 'underline', key: 'mod u', on: m.u, run: () => editor.toggle('u') }, { label: 'Strikethrough', icon: 'strike', key: 'shift mod x', on: m.s, run: () => editor.toggle('s') },
    { label: 'Highlight', icon: 'highlight', key: 'shift mod h', on: m.h, run: () => editor.toggle('h') }, { label: 'Code', icon: 'code', key: 'mod e', on: m.c, run: () => editor.toggle('c') },
    '-', { label: 'Link…', icon: 'link', key: 'mod k', on: m.a, run: editLink }, { label: 'Quote', icon: 'quote', run: () => editor.type('quote') }, { label: 'Divider', icon: 'divider', run: () => editor.divider() },
    { label: 'Table', icon: 'table', key: 'alt mod t', run: () => editor.insertTable() }, { label: 'Picture…', icon: 'image', key: 'alt mod i', run: () => pickPicture() },
  ].map((i) => (i === '-' ? i : { ...i, on: !!i.on })), fmt.over, { focus: false });
}

docBox.addEventListener('contextmenu', async (e) => {
  e.preventDefault();
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  const pos = r && docBox.contains(r.startContainer) ? editor.toPos(r.startContainer, r.startOffset) : null;
  const at = { x: e.clientX, y: e.clientY };
  const bad = pos && spell.at(pos);
  let s = editor.sel();
  if (bad) editor.select({ a: { b: bad.b, o: bad.s }, f: { b: bad.b, o: bad.e } }, false);
  else if (pos && (!s || (s.a.b === s.f.b && s.a.o === s.f.o))) editor.select(caret(pos.b, pos.o), false);
  s = editor.sel();
  const some = s && !(s.a.b === s.f.b && s.a.o === s.f.o);
  const fixes = bad ? await spell.suggest(bad) : [];
  const edit = (what) => () => { docBox.focus({ preventScroll: true }); host.call('edit', { do: what }).catch(() => document.execCommand(what)); };
  menu([
    ...(bad ? [
      ...fixes.map((w) => ({ label: w, cls: 'fix', run: () => editor.replace(bad.b, bad.s, bad.e, w) })),
      !fixes.length && { label: 'No suggestions', off: true, run() {} },
      '-', { label: `Add “${bad.w}” to your words`, icon: 'book', run: () => { spell.learn(bad.w); toast(`“${bad.w}” won’t be marked again`); } },
      { label: 'Ignore until you quit', icon: 'x', run: () => spell.ignore(bad.w) }, '-'] : []),
    { label: 'Cut', key: 'mod x', off: !some, run: edit('cut') }, { label: 'Copy', key: 'mod c', off: !some, run: edit('copy') }, { label: 'Paste', key: 'mod v', run: edit('paste') },
    { label: 'Paste without formatting', key: 'shift mod v', run: () => command('pastePlain') },
    !editor.plain && '-', !editor.plain && { label: 'Link…', icon: 'link', key: 'mod k', run: editLink },
  ], at);
});

// ---- Status line ------------------------------------------------------------------------------

let state = 'saved';
let countTimer;
const countSoon = () => { clearTimeout(countTimer); countTimer = setTimeout(drawStatus, 250); };
function drawStatus() {
  const c = lib.cur;
  if (!c) { status.replaceChildren(); return; }
  const label = { saved: c.note ? 'Saved' : 'Not saved yet', editing: 'Editing', saving: 'Saving', failed: 'Not saved' }[state];
  const parts = [state === 'failed' ? h('span', { class: 'sv bad', role: 'alert' }, svg('alert', 13), 'Not saved. Trying again.') : h('span', { class: 'sv' }, state === 'saved' && c.note ? svg('check', 13) : '', label), h('span', { style: 'flex:1' })];
  if (get('count')) {
    const n = countWords(editor.blocks);
    const todo = editor.blocks.filter((b) => b.t === 'todo');
    if (todo.length) parts.push(h('span', {}, `${todo.filter((b) => b.c).length} of ${todo.length} done`));
    parts.push(h('span', {}, `${n.words.toLocaleString()} ${n.words === 1 ? 'word' : 'words'}`), h('span', {}, `${n.chars.toLocaleString()} ${n.chars === 1 ? 'character' : 'characters'}`));
  }
  status.replaceChildren(...parts);
}

lib.addEventListener('state', (e) => { if (state !== e.detail) { state = e.detail; drawStatus(); } });
let listTimer;
lib.addEventListener('list', () => { clearTimeout(listTimer); listTimer = setTimeout(() => { drawSide(); drawList(); drawTools(); drawBanner(); if (!docBox.contains(document.activeElement)) drawBack(); }, 16); });
lib.addEventListener('created', (e) => { set('last', e.detail.path); drawMeta(); });
lib.addEventListener('renamed', (e) => syncTitle(e.detail));
lib.addEventListener('reload', () => {
  const top = paper.scrollTop;
  editor.load(lib.cur.doc, { keep: true });
  drawTags();
  paper.scrollTop = top;
  spell.soon(30);
  drawStatus();
  toast('Updated with changes from another device or app');
});
lib.addEventListener('removed', (e) => { show(null); if (e.detail) toast(`“${e.detail}” was removed from the folder`); });
lib.addEventListener('conflict', (e) => toast('This note was also changed somewhere else. Both versions are kept.', { label: 'See the other', run: () => openNote(e.detail.path) }, 15000));
let told = 0;
lib.addEventListener('layout', () => { drawSide(); drawList(); });

lib.addEventListener('problem', (e) => {
  if (Date.now() - told < 30000) return;
  told = Date.now();
  toast(e.detail.what === 'save' ? `Can’t save to “${lib.root.name}”. ${e.detail.message}` : e.detail.what === 'layout' ? `Can’t save the folder order in “${lib.root.name}”. ${e.detail.message}` : `Can’t read “${lib.root.name}”. ${e.detail.message}`, null, 9000);
});

// ---- Find in note ---------------------------------------------------------------------------------

const find = { hits: [], k: 0 };
const canPaint = typeof Highlight !== 'undefined' && !!CSS.highlights;
const hitMarks = canPaint && new Highlight();
const nowMark = canPaint && new Highlight();
if (canPaint) { CSS.highlights.set('found', hitMarks); nowMark.priority = 2; CSS.highlights.set('found-now', nowMark); }
const findInput = h('input', { type: 'text', placeholder: 'Find', 'aria-label': 'Find in note', spellcheck: 'false' });
const swapInput = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false' });
const findCount = h('span', { class: 'n', role: 'status' });
const caseButton = iconButton('case', 'Match upper and lower case', () => { caseButton.classList.toggle('on'); runFind(true); }, { size: 17 });
const swapRow = [h('label', { class: 'find' }, svg('replace', 15), swapInput), h('div', { class: 'g g2' }, h('button', { class: 'btn', onclick: () => swapOne() }, 'Replace'), h('button', { class: 'btn', onclick: () => swapAll() }, 'Replace all'))];
findBar.append(h('label', { class: 'find' }, svg('search', 15), findInput),
  h('div', { class: 'g' }, iconButton('up', 'Previous match', () => step(-1), { size: 16 }), iconButton('arrowDown', 'Next match', () => step(1), { size: 16 }), caseButton, iconButton('replace', 'Show replace', () => showSwap(swapRow[0].hidden), { size: 16 }), findCount),
  h('span'), iconButton('x', 'Close', () => { closeFind(); editor.focus(); }, { size: 16 }), ...swapRow);
const showSwap = (on) => { swapRow.forEach((x) => { x.hidden = !on; x.style.display = on ? '' : 'none'; }); };
showSwap(false);

function openFind(replace) {
  if (!lib.cur) return;
  const s = editor.linkSpan();
  if (s?.text && s.text.length < 80 && !s.text.includes('\n') && editor.hasFocus() && !editor.state().empty) findInput.value = s.text;
  findBar.hidden = false;
  if (replace === true) showSwap(true);
  findInput.focus();
  findInput.select();
  runFind(true);
}
function closeFind() {
  findBar.hidden = true;
  if (canPaint) { hitMarks.clear(); nowMark.clear(); }
}
function runFind(jump) {
  find.hits = editor.find(findInput.value, { matchCase: caseButton.classList.contains('on') });
  if (jump) {
    const from = editor.last?.a || { b: 0, o: 0 };
    const k = find.hits.findIndex((x) => x.b > from.b || (x.b === from.b && x.s >= from.o));
    find.k = Math.max(0, k);
  }
  find.k = Math.min(find.k, Math.max(0, find.hits.length - 1));
  paintFind(jump);
}
function paintFind(jump) {
  findCount.textContent = !findInput.value ? '' : find.hits.length ? `${find.k + 1} of ${find.hits.length}` : 'No match';
  const hit = find.hits[find.k];
  if (canPaint) {
    hitMarks.clear();
    nowMark.clear();
    find.hits.slice(0, 2000).forEach((x, k) => (k === find.k ? nowMark : hitMarks).add(editor.range(x.b, x.s, x.e)));
  }
  if (hit && jump) editor.reveal({ b: hit.b, o: hit.s });
}
function step(d) {
  if (!find.hits.length) return;
  find.k = (find.k + d + find.hits.length) % find.hits.length;
  paintFind(true);
}
function swapOne() {
  const x = find.hits[find.k];
  if (!x) return;
  editor.replaceAll([x], swapInput.value);
  runFind(false);
  paintFind(true);
}
function swapAll() {
  const n = find.hits.length;
  const { cur } = lib;
  if (!n) return;
  editor.replaceAll(find.hits, swapInput.value);
  runFind(false);
  toast(`Replaced ${n} ${n === 1 ? 'match' : 'matches'}`, { label: 'Undo', run: () => lib.cur === cur && editor.undo() });
}
findInput.addEventListener('input', () => runFind(true));
findBar.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeFind(); editor.focus(); }
  if (e.key === 'Enter' && e.target === findInput) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  if (e.key === 'Enter' && e.target === swapInput) { e.preventDefault(); swapOne(); }
});

// ---- Commands: the menu bar and the keyboard --------------------------------------------------------

function command(id) {
  const open = !!document.querySelector('dialog[open]');
  if (open && (id === 'undo' || id === 'redo')) { document.execCommand(id); return; }
  if (open && id !== 'settings') return;
  if (!$('hello').hidden || !$('veil').hidden) return;
  const run = {
    new: () => newNote(),
    lock: () => lock.lock(true),
    newFolder: () => newFolder(isFolder(get('scope')) ? get('scope') : ''),
    quick: () => quickOpen(),
    star: () => toggleMark('starred'),
    archive: () => lib.cur?.note && archive(lib.cur.note),
    tag: () => tagInput.focus(),
    import: () => app.importNotes(),
    save: () => lib.flush().then(() => drawStatus()).catch(() => {}),
    settings: () => openPrefs(app),
    search: () => { if (!get('list')) set('list', true); searchBox.focus(); searchBox.select(); },
    find: () => openFind(),
    replace: () => openFind(!editor.readOnly),
    findNext: () => (findBar.hidden ? openFind() : step(1)),
    findPrevious: () => (findBar.hidden ? openFind() : step(-1)),
    undo: () => (editor.hasFocus() || !/INPUT|TEXTAREA/.test(document.activeElement?.nodeName) ? lib.cur && editor.undo() : document.execCommand('undo')),
    redo: () => (editor.hasFocus() || !/INPUT|TEXTAREA/.test(document.activeElement?.nodeName) ? lib.cur && editor.redo() : document.execCommand('redo')),
    pastePlain: () => {
      if (document.activeElement !== titleBox && !findBar.contains(document.activeElement)) docBox.focus({ preventScroll: true });
      editor.pasteBare = editor.hasFocus();
      host.call('edit', { do: 'paste' }).catch(() => navigator.clipboard.readText().then((t) => { editor.pasteBare = false; editor.paste(t.replace(/\r\n?/g, '\n'), '', true); }));
    },
    panels: togglePanels,
    sidebar: () => set('sidebar', !get('sidebar')),
    bigger: () => set('size', Math.min(26, get('size') + 1)),
    smaller: () => set('size', Math.max(12, get('size') - 1)),
    normalSize: () => set('size', 16),
    trash: () => lib.cur?.note && trashNote(lib.cur.note),
    pin: () => togglePin(),
    readonly: () => lib.cur?.note && !lib.cur.doc.plain && setReadOnly(lib.cur.note, !readOnlyNow()),
    table: () => editor.insertTable(),
    picture: () => pickPicture(),
    history: () => lib.cur?.note && showHistory(lib.cur.note),
    exportNote: () => lib.cur?.note && exportNotes([lib.cur.note]),
    exportAll: () => exportAll(),
    folder: () => openPrefs(app, 'storage'),
    link: () => editLink(),
    bold: () => editor.toggle('b'), italic: () => editor.toggle('i'), underline: () => editor.toggle('u'), strike: () => editor.toggle('s'), highlight: () => editor.toggle('h'), code: () => editor.toggle('c'),
    bullet: () => editor.type('bullet'), number: () => editor.type('number'), todo: () => editor.type('todo'), check: () => editor.check(),
    p: () => editor.type('p'), h1: () => editor.type('h1'), h2: () => editor.type('h2'), h3: () => editor.type('h3'), quote: () => editor.type('quote'), divider: () => editor.divider(),
    indent: () => editor.indent(1), outdent: () => editor.indent(-1), moveUp: () => editor.move(-1), moveDown: () => editor.move(1), clear: () => editor.clear(),
  }[id];
  if (!run) return;
  const needsNote = !['new', 'lock', 'quick', 'import', 'exportAll', 'newFolder', 'save', 'settings', 'search', 'panels', 'sidebar', 'bigger', 'smaller', 'normalSize', 'folder'].includes(id);
  if (needsNote && !lib.cur) return;
  run();
}
app.command = command;

addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  const id = e.altKey ? (e.shiftKey ? null : { KeyT: 'table', KeyI: 'picture' }[e.code]) : e.shiftKey ? { f: 'search', n: 'newFolder', t: 'tag', a: 'archive', d: 'star', g: 'findPrevious', v: 'pastePlain', e: 'exportNote', r: 'readonly' }[k] : { n: 'new', p: 'quick', s: 'save', f: 'find', g: 'findNext', k: 'link', l: 'lock', ',': 'settings', '\\': 'panels', '=': 'bigger', '+': 'bigger', '-': 'smaller', 0: 'normalSize' }[k];
  if (id) { e.preventDefault(); command(id); }
});
if (native) addEventListener('contextmenu', (e) => e.preventDefault());

// ---- Settings that change the screen ------------------------------------------------------------------

settings.addEventListener('change', (e) => {
  const k = e.detail;
  if (['theme', 'accent', 'font', 'size', 'leading', 'width', 'lines', 'sidebar', 'list', 'sideWidth', 'listWidth', 'toolbar', 'shortcuts', 'numberStyle'].includes(k)) look();
  if (k === 'theme') host.call('theme', { theme: get('theme') });
  if (['sort', 'dir', 'group', 'subfolders', 'lines', 'collapsed', 'scope'].includes(k)) drawList();
  if (['scope', 'subfolders', 'closedFolders', 'closedParts', 'favorites', 'views', 'looks', 'folderLooks'].includes(k)) drawSide();
  if (['spelling', 'englishOn', 'tamilOn', 'words'].includes(k)) spell.soon(0);
  if (k === 'english') spell.reset();
  if (k === 'count') drawStatus();
});

// ---- The notes folder -------------------------------------------------------------------------------------

async function useRoot(path, { copy = false } = {}) {
  let copied = 0;
  appeared = true;
  if (copy) copied = await lib.copyInto(path);
  else await lib.openRoot(path);
  adoptLooks();
  set('root', lib.root.path);
  set('recents', [lib.root.path, ...get('recents').filter((p) => p !== lib.root.path)].slice(0, 6));
  set('scope', ':all');
  set('closedFolders', []);
  await settings.store();
  $('hello').hidden = true;
  drawSide();
  show(null);
  return copied;
}

/** Choose a folder, and what happens to the notes that are here now. */
app.changeRoot = async (path) => {
  const to = path || (await host.call('pickFolder', { from: lib.root?.path || '' })).path;
  if (!to || to === lib.root?.path) return false;
  let copy = false;
  const covered = !$('veil').hidden; // then nothing from this folder is offered or shown
  const n = lib.root && !covered ? lib.notes.size : 0;
  if (n) {
    const name = nameOf(to);
    const a = await ask({
      title: `Use “${name}” for your notes?`,
      text: `Open it to see the notes already in it. Or copy your ${n === 1 ? 'note' : `${n} notes`} from “${lib.root.name}” into it first. Either way, “${lib.root.name}” stays as it is.`,
      actions: [{ label: 'Copy notes and open', value: 'copy' }, { label: 'Open', main: true, value: 'open' }],
    });
    if (!a) return false;
    copy = a === 'copy';
  }
  const before = lib.root?.path;
  try {
    const done = await useRoot(to, { copy });
    const found = lib.notes.size;
    toast(copy ? `${done} ${done === 1 ? 'note' : 'notes'} copied to “${lib.root.name}”` : `${found ? `${found} ${found === 1 ? 'note' : 'notes'}` : 'No notes yet'} in “${lib.root.name}”`);
    lock.resume = '';
    lock.cover();
    if (!lock.covering) await app.resume('', true);
    lock.settle().catch(() => {});
    return true;
  } catch (e) {
    toast(e.message);
    if (before && lib.root?.path !== before) await useRoot(before).catch(() => {});
    return false;
  }
};

function hello(problem) {
  const el = $('hello');
  const go = (path) => async () => { if (await app.changeRoot(path)) { if (!lib.notes.size) await newNote(); await lock.offer(); } };
  el.hidden = false;
  el.replaceChildren(h('div', {}, h('img', { src: logo, alt: '' }),
    ...(problem
      ? [h('h1', {}, 'Your notes folder isn’t there right now'), h('p', {}, `${problem.path}. If it’s in a cloud folder, such as iCloud Drive or Dropbox, or on an external disk, make sure that is running or connected.`),
        h('div', { class: 'acts' }, h('button', { class: 'btn main big', onclick: () => start() }, svg('refresh', 17), 'Try again'), h('button', { class: 'btn big', onclick: go() }, svg('folder', 17), 'Choose another folder…'))]
      : [h('h1', {}, 'Where should your notes live?'), h('p', {}, 'Each note is saved as a file in a folder you choose. If that folder already has notes in it, they open here.'),
        h('div', { class: 'acts' }, h('button', { class: 'btn main big', onclick: go() }, svg('folder', 17), 'Choose a folder…'), h('button', { class: 'btn big', onclick: go(info.defaultRoot) }, 'Use Documents')),
        h('p', { class: 'tip' }, svg('cloud', 18), h('span', {}, 'To have notes on every computer, choose a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive. That service does the syncing.'))])));
  el.querySelector('.main').focus();
}

/** Say so when ordinary files turn up among encrypted notes, from another app for example. */
let seen = 0;
async function loose() {
  await lib.filling;
  if (lock.working || !lock.encrypts || lock.covering) return;
  const n = lock.loose.length;
  if (n > seen) toast(`${n} ${n === 1 ? 'note isn’t' : 'notes aren’t'} encrypted`, { label: 'Encrypt', run: () => lock.encrypt() });
  seen = n;
}

/** Folder icons and colours from 3.3.0 were kept on this computer. They now go with the notes. */
function adoptLooks() {
  const old = get('folderLooks');
  if (!Object.keys(old).length) return;
  for (const [f, look] of Object.entries(old)) if (lib.folders.has(f) && !lib.layout.looks[f]) lib.layout.dress(f, look).catch(() => {});
  set('folderLooks', {});
}

let appeared = false;
async function start() {
  const root = get('root');
  if (!root) { hello(); return; }
  try {
    await lib.openRoot(root);
  } catch (e) {
    hello({ path: root, message: e.message });
    return;
  }
  adoptLooks();
  $('hello').hidden = true;
  drawSide();
  const last = get('last');
  show(null);
  set('last', last);
  lock.settle().then(loose).catch(() => {});
  if (lock.covering) { lock.resume = last; lock.cover(); return; }
  await app.resume(last, true);
}

/** Open what was open before. At launch, follow the setting for that. */
app.resume = async (path, launching = !appeared) => {
  appeared = true;
  if (launching && get('startWith') === 'new') { await newNote(); return; }
  if (launching && get('startWith') === 'none') return;
  const n = lib.notes.get(path);
  if (n) await lib.load(n);
  if (n && !n.shut) { await openNote(path); return; }
  if (lib.cur || !launching) return;
  const readable = [...lib.notes.values()].filter((x) => !x.trashed && !x.archived && (!x.locked || x.text !== null));
  if (readable.length) await openNote(arrange(readable, { group: 'none' })[0].notes[0].path);
};

/** Clear the screen of anything that came from a locked note. */
app.wipe = () => {
  clearToasts();
  editor.copied = null;
  searchBox.value = '';
  findInput.value = '';
  swapInput.value = '';
  closeFind();
  clearSearch.hidden = saveView.hidden = true;
  spell.known.clear();
  spell.found = [];
  spell.ignored.clear();
  if (!lib.cur) {
    titleBox.value = '';
    editor.last = null;
    editor.load({ blocks: [{ t: 'p', runs: [] }] });
    meta.replaceChildren();
    tagBox.replaceChildren();
    backBox.replaceChildren();
    show(null);
  }
  listTimer = clearTimeout(listTimer);
  drawSide();
  drawList();
};
lock.addEventListener('change', () => { drawSide(); drawTools(); drawList(); drawMeta(); });

// What the Mac or Windows app calls.
window.olaimark = {
  command,
  changed: () => lib.refresh().then(loose),
  fullScreen: (on) => document.body.classList.toggle('mac', platform === 'mac' && !on),
  lock: () => lock.lock(),
  async flush() {
    try { await lib.flush(); await settings.store(); return true; } catch { return false; }
  },
  app,
};
if (!native) addEventListener('focus', () => lib.refresh());
addEventListener('pagehide', () => { lib.flush().catch(() => {}); });

look();
await host.call('theme', { theme: get('theme') });
app.appear = () => { document.body.classList.add('ready'); host.call('window', { do: 'ready' }); };
if (get('root')) await lock.wake();
await start();
spell.loadTamil().catch(() => {});
app.appear();
if (get('root') && $('hello').hidden) lock.offer();
void textOf; void write; void keys;
