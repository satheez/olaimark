// Everything a person can choose, with the value it starts at.
export const DEFAULTS = {
  // Where notes live
  root: '',
  recents: [],
  format: 'md', // md | txt
  saveDelay: 600,
  // Look
  theme: 'system', // system | light | dark
  accent: 'palm',
  font: 'sans', // sans | serif | mono | rounded
  size: 16,
  leading: 'normal', // tight | normal | roomy
  width: 'full', // full | wide | normal | narrow
  // Writing
  shortcuts: true,
  numberStyle: 'outline',
  toolbar: true,
  count: true,
  // Spelling
  spelling: true,
  english: 'en',
  englishOn: true,
  tamilOn: true,
  words: [],
  // Notes list
  sort: 'edited',
  dir: 'desc',
  group: 'date',
  subfolders: true,
  lines: 2,
  startWith: 'last', // last | new | none
  confirmTrash: false,
  // Security
  encrypt: false, // every note, and every new one
  appLock: '', // on | off, or empty before that has been decided
  lockAfter: 5, // minutes, 0 for never
  // Remembered, not shown in Settings
  keyId: '', // which key is in use. It says nothing about the key itself.
  offered: false,
  last: '',
  scope: ':all',
  favorites: [], // tags, folders and views, by scope
  views: [], // [{ id, name, q }]
  looks: {}, // tag → { icon, color }
  folderLooks: {}, // 3.3.0 kept folder looks here; they now live in the notes folder (layout.js)
  closedParts: [],
  collapsed: [],
  closedFolders: [],
  sidebar: true,
  list: true,
  sideWidth: 216,
  listWidth: 296,
};

const CHOICES = {
  format: ['md', 'txt'], theme: ['system', 'light', 'dark'], accent: ['palm', 'violet', 'indigo', 'turmeric', 'hibiscus', 'slate'],
  font: ['sans', 'serif', 'mono', 'rounded'], leading: ['tight', 'normal', 'roomy'], width: ['full', 'wide', 'normal', 'narrow'],
  numberStyle: ['outline', 'decimal', 'alpha', 'roman', 'tamil'], sort: ['edited', 'created', 'title'], dir: ['asc', 'desc'],
  appLock: ['', 'on', 'off'], group: ['date', 'title', 'folder', 'tag', 'none'], startWith: ['last', 'new', 'none'],
};

export class Settings extends EventTarget {
  constructor(saved, persist) {
    super();
    this.values = { ...DEFAULTS };
    for (const [k, v] of Object.entries(saved || {})) {
      if (!(k in DEFAULTS) || typeof v !== typeof DEFAULTS[k] || Array.isArray(v) !== Array.isArray(DEFAULTS[k])) continue;
      if (CHOICES[k] && !CHOICES[k].includes(v)) continue;
      this.values[k] = v;
    }
    if (saved?.lockNew && !('encrypt' in saved)) this.values.encrypt = true; // its name before version 3
    if (this.values.scope === 'all') this.values.scope = ':all';
    this.persist = persist;
  }

  get(k) { return this.values[k]; }

  set(k, v) {
    if (this.values[k] === v) return;
    this.values[k] = v;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.store(), 150);
    this.dispatchEvent(new CustomEvent('change', { detail: k }));
  }

  store() {
    clearTimeout(this.timer);
    return this.persist(this.values);
  }
}
