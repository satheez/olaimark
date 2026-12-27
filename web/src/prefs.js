// Settings. Each page holds one subject, and every change applies at once.
import { h, iconButton, keys, svg, toast, ask } from './ui.js';
import { OS } from './words.js';

const PAGES = [['storage', 'Notes folder', 'sync'], ['look', 'Appearance', 'palette'], ['writing', 'Writing', 'type'], ['spelling', 'Spelling', 'spell'], ['lock', 'Security', 'shield'], ['list', 'Notes list', 'list'], ['general', 'General', 'sliders'], ['keys', 'Shortcuts', 'keyboard'], ['about', 'About', 'info']];
const ACCENTS = { palm: ['Palm', '#1d6b48', '#74c69b'], violet: ['Violet', '#6a48c7', '#b79cff'], indigo: ['Indigo', '#3d4fb8', '#a3b0ff'], turmeric: ['Turmeric', '#8a5a00', '#e8b84e'], hibiscus: ['Hibiscus', '#b02a5b', '#ff9bbd'], slate: ['Slate', '#445268', '#b3c1d6'] };
const DICTIONARY = 'https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries/+/83a1f854454f27139f2be88340b6458a600847ca/README_ta_IN.txt';

export function openPrefs(app, page) {
  const { settings, host, lib, spell, lock } = app;
  const was = document.querySelector('dialog.prefs');
  if (was) { if (page) was.go(page); return; }
  const before = document.activeElement;
  const get = (k) => settings.get(k);
  const set = (k, v) => settings.set(k, v);
  let uid = 0;

  const group = (title, ...rows) => h('section', {}, title && h('h4', {}, title), h('div', { class: 'card' }, rows));
  const opt = (ic, label, help, control, { off = false, id } = {}) => h('div', { class: `opt ${off ? 'off' : ''}` }, svg(ic, 19),
    h('div', { class: 'tx' }, id ? h('label', { for: id }, label) : h('b', {}, label), help && h('small', {}, help)), control && h('div', { class: 'ctl' }, control));
  const toggle = (k, ic, label, help, o = {}) => {
    const id = `o${uid++}`;
    return opt(ic, label, help, h('input', { type: 'checkbox', role: 'switch', class: 'sw', id, checked: !!get(k), disabled: !!o.off, onchange: (e) => { set(k, e.target.checked); if (o.redraw) draw(); } }), { ...o, id });
  };
  const choose = (k, ic, label, help, options, o = {}) => {
    const id = `o${uid++}`;
    return opt(ic, label, help, h('select', { class: 'sel', id, onchange: (e) => { set(k, typeof get(k) === 'number' ? +e.target.value : e.target.value); draw(); } },
      Object.entries(options).map(([v, t]) => h('option', { value: v, selected: String(get(k)) === v }, t))), { ...o, id });
  };
  const radio = (k, label, options) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, options.map(([v, t, ic]) => h('button', {
    role: 'radio', 'aria-checked': String(get(k) === v), tabindex: get(k) === v ? '0' : '-1', onclick: () => { set(k, v); draw(); body.querySelector(`[data-k="${k}"][aria-checked="true"]`)?.focus(); }, 'data-k': k,
    onkeydown: (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const n = options[(options.findIndex((x) => x[0] === get(k)) + d + options.length) % options.length][0];
      set(k, n);
      draw();
      body.querySelector(`[data-k="${k}"][aria-checked="true"]`)?.focus();
    },
  }, ic && svg(ic, 15), t)));
  const note = (...t) => h('p', { class: 'note' }, ...t);

  const pages = {
    storage: () => {
      const r = lib.root;
      const others = get('recents').filter((p) => p !== r?.path);
      return [
        group('Where notes are kept',
          opt(r?.service ? 'cloud' : 'drive', r ? r.name : 'No folder yet', r?.shown, [h('button', { class: 'btn', onclick: () => host.call('reveal', { path: '' }) }, `Show in ${OS.files}`)]),
          opt('folder', 'Use a different folder', 'Choose an empty folder to start fresh, or one that already has notes to open them.', h('button', { class: 'btn main', onclick: async () => { if (await app.changeRoot()) draw(); } }, 'Choose…')),
          others.map((p) => opt('clock', p.split('/').pop(), p, h('button', { class: 'btn', onclick: async () => { if (await app.changeRoot(p)) draw(); } }, 'Open')))),
        note(r?.service ? `${r.service} keeps this folder in sync. Changes made on another device show up here by themselves.` : 'To have your notes on every computer, choose a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive. That service does the syncing.'),
        group('Saving',
          choose('format', 'file', 'File type for new notes', get('format') === 'txt' ? 'Words only. No bold text, headings or checkboxes.' : 'Keeps formatting, and any text editor can open it.', { md: 'Formatted (.md)', txt: 'Plain text (.txt)' }),
          choose('saveDelay', 'timer', 'Save after', 'How long to wait once you stop typing.', { 600: 'Half a second', 2000: '2 seconds', 5000: '5 seconds' })),
        note('If a note changes in two places at once, both versions are kept.'),
        group('Bring notes in',
          opt('import', 'From Standard Notes', 'In Standard Notes, export a decrypted backup, then choose the .zip or the backup file inside it.', h('button', { class: 'btn', disabled: !r, onclick: () => app.importNotes() }, 'Import…'))),
      ];
    },
    look: () => [
      group('Colour',
        opt('moon', 'Theme', null, radio('theme', 'Theme', [['system', `Match ${OS.computer === 'PC' ? 'Windows' : 'Mac'}`, 'system'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']])),
        opt('palette', 'Accent', ACCENTS[get('accent')][0], h('div', { class: 'dots', role: 'radiogroup', 'aria-label': 'Accent' }, Object.entries(ACCENTS).map(([k, [name, a, b]]) => h('button', { role: 'radio', title: name, 'aria-label': name, 'aria-checked': String(get('accent') === k), style: `--c:${document.documentElement.dataset.theme === 'dark' ? b : a}`, onclick: () => { set('accent', k); draw(); } }))))),
      group('Text',
        opt('type', 'Font', null, radio('font', 'Font', [['sans', 'Sans'], ['serif', 'Serif'], ['rounded', 'Rounded'], ['mono', 'Mono']])),
        opt('case', 'Size', null, [h('input', { type: 'range', min: '12', max: '26', step: '1', value: String(get('size')), 'aria-label': 'Text size', oninput: (e) => { set('size', +e.target.value); e.target.nextSibling.textContent = `${e.target.value} px`; } }), h('span', { style: 'width:38px;text-align:right' }, `${get('size')} px`)]),
        opt('leading', 'Line spacing', null, radio('leading', 'Line spacing', [['tight', 'Tight'], ['normal', 'Normal'], ['roomy', 'Roomy']])),
        opt('measure', 'Page width', null, radio('width', 'Page width', [['full', 'Fill window'], ['wide', 'Wide'], ['normal', 'Medium'], ['narrow', 'Narrow']])),
        h('div', { class: 'sample' }, 'Rain by evening, so bring the clothes in. ', h('span', { lang: 'ta' }, 'மாலையில் மழை வரும்.'))),
    ],
    writing: () => [
      group('While you type',
        toggle('shortcuts', 'wand', 'Format as you type', 'Type “- ” for bullets, “1. ” for numbers, “[] ” for a checkbox, or “# ” for a heading.'),
        choose('numberStyle', 'number', 'Numbered lists', 'How numbers look here. The file itself always has 1, 2, 3.', { outline: '1, a, i by level', decimal: '1, 2, 3', alpha: 'a, b, c', roman: 'i, ii, iii', tamil: '௧, ௨, ௩' })),
      group('Around the page',
        toggle('toolbar', 'sliders', 'Show the formatting bar', 'Shortcuts and the Format menu work without it.'),
        toggle('count', 'words', 'Show word count', null)),
    ],
    spelling: () => {
      const on = get('spelling');
      const t = spell.tamilState;
      const langs = Object.fromEntries((app.info.languages || []).filter((l) => /^en/.test(l)).map((l) => [l, l === 'en' ? 'English' : new Intl.DisplayNames(['en'], { type: 'language' }).of(l.replace('_', '-'))]));
      if (!Object.keys(langs).length) langs.en = 'English';
      const busy = (label) => async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = label;
        try {
          const r = await host.call(label ? 'dictInstall' : 'dictPick');
          if (r.picked === false) return;
          await spell.loadTamil();
          toast(spell.tamilState === 'ready' ? 'Tamil spelling is ready' : 'That isn’t a Tamil dictionary');
        } catch (x) { toast(x.message); } finally { if (d.isConnected) draw(); }
      };
      const words = get('words');
      return [
        group('Check spelling',
          toggle('spelling', 'spell', 'Underline misspelled words', 'Right-click a word for suggestions.', { redraw: true })),
        group('Languages',
          toggle('englishOn', 'languages', 'English', OS.computer === 'PC' ? 'Uses Windows’ own spelling checker.' : 'Uses the Mac’s own dictionary.', { off: !on, redraw: true }),
          choose('english', 'book', 'Kind of English', null, langs, { off: !on || !get('englishOn') }),
          toggle('tamilOn', 'languages', 'தமிழ் (Tamil)', t === 'ready' ? `${spell.tamil.words.size.toLocaleString()} words, and their endings.` : `Needs a dictionary, because ${OS.system} doesn’t come with one for Tamil.`, { off: !on || t !== 'ready' }),
          t === 'ready'
            ? opt('check', 'Tamil dictionary is installed', spell.tamilInfo?.source || null, h('button', { class: 'btn', onclick: async () => { await host.call('dictRemove'); await spell.loadTamil(); draw(); } }, 'Remove'))
            : opt('download', t === 'broken' ? 'The Tamil dictionary is damaged' : 'Get the Tamil dictionary', 'Free, about 3 MB, made by the Thamizha team. Downloaded once from Google’s Chromium project.', [h('button', { class: 'btn', onclick: busy('') }, 'From a file…'), h('button', { class: 'btn main', onclick: busy('Getting it…') }, 'Download')])),
        note('Each word is checked in the language it’s written in, so one line can mix both. Tamil joins words in many ways, so correct ones are sometimes marked. Add those to your words.'),
        h('section', {}, h('h4', {}, 'Your words'), h('div', { class: 'card' },
          opt('book', words.length ? `${words.length} ${words.length === 1 ? 'word' : 'words'} never marked` : 'None yet', words.length ? 'Choose a word to remove it.' : 'Right-click a marked word to add it here.', h('button', {
            class: 'btn', onclick: async () => { const w = (await ask({ title: 'Add a word', input: '', actions: [{ label: 'Add', main: true }] }))?.trim(); if (w && !get('words').includes(w)) spell.learn(w); draw(); },
          }, 'Add…')),
          words.length > 0 && h('div', { class: 'chips scroll' }, words.map((w) => h('button', { 'aria-label': `Remove ${w}`, onclick: () => { set('words', get('words').filter((x) => x !== w)); draw(); } }, w, svg('x', 12)))))),
      ];
    },
    lock: () => {
      const all = [...lib.notes.values()];
      const open = lock.loose.length;
      const drive = lib.root?.service || 'The folder';
      const button = (label, run, cls = '') => h('button', { class: `btn ${cls}`, onclick: async () => { await run(); draw(); } }, label);
      if (!lock.encrypts && !lock.any) {
        return [group(null, opt('shieldOff', 'Your notes aren’t encrypted', 'Anyone who can open the folder can read them.', button('Encrypt…', () => lock.encrypt(), 'main'))),
          note('Olaimark makes a key that only you have. Encrypted notes look like scrambled text to everyone else, and you write as before. You can choose whether the app also asks for the key each time.')];
      }
      const id = 'applock';
      return [
        group('Encryption',
          open ? opt('shieldOff', `${open} of ${all.length} notes ${open === 1 ? 'isn’t' : 'aren’t'} encrypted`, 'Anyone who can open the folder can read them.', button('Encrypt…', () => lock.encrypt(), 'main'))
            : opt('shield', 'Your notes are encrypted', `${drive} holds only scrambled text, whether the lock below is on or off.`),
          opt('key', 'Check your key', 'Make sure the copy you saved is right.', button('Check…', () => lock.test())),
          opt('refresh', 'Change key', lock.locks ? 'If someone else may have seen it.' : 'If someone else may have seen it, or if you’ve lost your copy.', button('Change…', () => lock.change())),
          opt('off', 'Stop encrypting', 'Turns your notes back into ordinary files. Needs your key.', button('Stop…', () => lock.stop()))),
        group('Lock',
          opt('lock', 'Ask for the key', lock.locks ? `When Olaimark opens, and each time it locks. The key isn’t kept on this ${OS.computer}.` : `Off. Olaimark opens by itself, with the key kept in ${OS.keyStore}.`,
            h('input', { type: 'checkbox', role: 'switch', class: 'sw', id, checked: lock.locks, onchange: async (e) => { await lock.setLock(e.target.checked); draw(); } }), { id }),
          choose('lockAfter', 'timer', 'Lock when unused for', `It also locks when ${OS.sleeps}, and when you quit.`, { 1: '1 minute', 5: '5 minutes', 15: '15 minutes', 30: '30 minutes', 60: '1 hour', 0: 'Never' }, { off: !lock.locks }),
          lock.locks && opt('eyeOff', 'Lock now', `Or press ${keys('mod l')} at any time.`, button('Lock', () => lock.lock(true)))),
        group('Getting your notes back',
          opt('laptop', `On another ${OS.computer}, or after a reinstall`, 'Install Olaimark, choose this same folder, and enter your key. That’s all it needs.')),
        note(`There is no reset. If you lose your key and this ${OS.computer} too, the notes are gone for good, so keep a second copy of the key somewhere safe. Titles and tags are encrypted as well. Folder names and dates are not.`),
      ];
    },
    list: () => [
      group('Order',
        choose('group', 'folder', 'Group notes by', null, { date: 'Date', folder: 'Folder', tag: 'Tag', title: 'First letter', none: 'No groups' }),
        choose('sort', 'sort', 'Sort notes by', null, { edited: 'Date edited', created: 'Date created', title: 'Title' }),
        choose('dir', 'arrowDown', 'Direction', null, get('sort') === 'title' ? { asc: 'A to Z', desc: 'Z to A' } : { desc: 'Newest first', asc: 'Oldest first' }),
        toggle('subfolders', 'folderInput', 'Include notes in subfolders', 'When a folder is selected.')),
      note('Pinned notes always come first.'),
      group('Each note',
        choose('lines', 'lines', 'Preview', null, { 0: 'Title only', 1: '1 line', 2: '2 lines', 3: '3 lines' })),
    ],
    general: () => [
      group('Starting up', choose('startWith', 'start', 'When Olaimark opens', null, { last: 'Show the last note', new: 'Start a new note', none: 'Show the list only' })),
      group('Deleting', toggle('confirmTrash', 'trash', 'Ask before moving to the Trash', 'Trashed notes stay in Olaimark’s Trash until you empty it.')),
    ],
    keys: () => {
      const all = {
        Notes: [['New note', 'mod n'], ['Go to anything', 'mod p'], ['Lock Olaimark', 'mod l'], ['New folder', 'shift mod n'], ['Search all notes', 'shift mod f'], ['Find in note', 'mod f'], ['Add a tag', 'shift mod t'], ['Star', 'shift mod d'], ['Archive', 'shift mod a'], ['Read only or writable', 'shift mod r'], ['Export note', 'shift mod e'], ['Save now', 'mod s'], ['Hide sidebars', 'mod \\']],
        Text: [['Bold', 'mod b'], ['Italic', 'mod i'], ['Underline', 'mod u'], ['Strikethrough', 'shift mod x'], ['Highlight', 'shift mod h'], ['Code', 'mod e'], ['Link', 'mod k'], ['Link to a note', '[['], ['Table', 'alt mod t'], ['Picture', 'alt mod i'], ['Paste without formatting', 'shift mod v'], ['Text', 'alt mod 0'], ['Headings 1 to 3', 'alt mod 1'], ['Bigger text', 'mod +'], ['Smaller text', 'mod -']],
        Lists: [['Numbered list', 'shift mod 7'], ['Bulleted list', 'shift mod 8'], ['Checklist', 'shift mod 9'], ['Tick or untick', 'mod enter'], ['Indent', 'tab'], ['Outdent', 'shift tab'], ['Move line up', 'alt up'], ['Move line down', 'alt down'], ['New line, same item', 'shift enter']],
      };
      return Object.entries(all).map(([t, rows]) => h('section', {}, h('h4', {}, t), h('dl', { class: 'keys' }, rows.map(([l, k]) => h('div', {}, h('dt', {}, l), h('dd', {}, keys(k)))))));
    },
    about: () => [
      h('section', {}, h('div', { class: 'card' },
        h('div', { class: 'about' }, h('img', { src: app.logo, alt: '' }), h('div', {}, h('b', {}, 'Olaimark'), h('span', {}, `Version ${app.info.version}`), h('p', { class: 'note', style: 'margin-left:0' }, 'Named after ', h('span', { lang: 'ta' }, 'ஓலை'), ' (olai), the palm leaf that Tamil was written on for centuries.'))),
        opt('shield', 'Private', 'No account and no tracking. The only thing it ever downloads is the Tamil dictionary, when you ask.'),
        opt('file', 'Yours', 'Notes are files in a folder you choose. Encrypted or not, you can take them anywhere.'))),
      note('Icons by Lucide (ISC licence). ', h('button', { style: 'text-decoration:underline', onclick: () => host.call('openUrl', { url: DICTIONARY }) }, 'About the Tamil dictionary'), ' (Mozilla Public License 1.1).'),
    ],
  };

  let at = PAGES.some((p) => p[0] === page) ? page : 'storage';
  const nav = h('nav', { 'aria-label': 'Settings' });
  const body = h('div', { class: 'pane scroll' });
  const d = h('dialog', { class: 'prefs', 'aria-label': 'Settings' }, h('div', { class: 'wrap' }, nav, body));
  function draw(fresh) {
    const top = fresh ? 0 : body.scrollTop;
    const active = fresh ? null : document.activeElement?.id;
    uid = 0;
    nav.replaceChildren(h('h2', {}, 'Settings'), ...PAGES.map(([id, label, ic]) => h('button', { class: `row ${id === at ? 'on' : ''}`, 'aria-current': id === at ? 'page' : undefined, onclick: () => d.go(id) }, svg(ic, 17), h('span', { class: 'nm' }, label))));
    body.replaceChildren(h('header', {}, h('h3', {}, PAGES.find((p) => p[0] === at)[1]), iconButton('x', 'Close', () => d.close())), ...pages[at]().flat());
    body.scrollTop = top;
    if (active) document.getElementById(active)?.focus();
  }
  d.go = (id) => { at = id; draw(true); nav.querySelector('.on').focus(); };
  const again = () => draw();
  spell.addEventListener('tamil', again);
  lock.addEventListener('change', again);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { spell.removeEventListener('tamil', again); lock.removeEventListener('change', again); d.remove(); before?.focus?.({ preventScroll: true }); });
  document.body.append(d);
  draw(true);
  d.showModal();
  nav.querySelector('.on').focus();
}
