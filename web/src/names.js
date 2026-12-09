// Turning titles into file names that work on a Mac, on Windows and in every sync service.
const bytes = (s) => new TextEncoder().encode(s).length;
const pad = (n) => String(n).padStart(2, '0');

export function cleanTitle(title, max = 180) {
  let s = (title || '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\s*[/\\:|]+\s*/g, (m) => (/\s/.test(m) ? ' - ' : '-'))
    .replace(/[<>"*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (bytes(s) > max) {
    // Cut between letters, never inside one: a Tamil letter can be several characters.
    let out = '';
    for (const { segment } of new Intl.Segmenter('ta').segment(s)) {
      if (bytes(out + segment) > max) break;
      out += segment;
    }
    s = out.trim();
  }
  return s;
}

/** A title from the first words of a note. */
export function titleFrom(text) {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (line.length <= 60) return cleanTitle(line);
  const cut = line.slice(0, 60);
  return cleanTitle(/\s/.test(cut) ? cut.replace(/\s+\S*$/, '') : cut);
}

export const join = (dir, name) => (dir ? `${dir}/${name}` : name);
export const dirOf = (path) => path.split('/').slice(0, -1).join('/');
export const nameOf = (path) => path.split('/').pop();
export const splitExt = (name) => {
  const m = /^(.+)\.(md|markdown|txt|olai)$/i.exec(name);
  return m ? [m[1], m[2]] : [name, ''];
};
/** Locked notes are .olai files. Their names are random, because a title can give a note away. */
export const isLocked = (path) => /\.olai$/i.test(path);
export const randomName = () => `locked-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
export const key = (path) => path.normalize('NFC').toLowerCase();

/** `base.ext`, or `base 2.ext` and so on when that name is taken. */
export function freePath(dir, base, ext, taken) {
  const dot = ext ? `.${ext}` : '';
  for (let n = 1; ; n++) {
    const path = join(dir, (n === 1 ? base : `${base} ${n}`) + dot);
    if (!taken(path)) return path;
  }
}

export const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
