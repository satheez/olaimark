// What a note says about itself, at the top of its file:
//   ---
//   tags: [work, "Team: Atlas"]
//   pinned: true
//   readonly: true   (opens for reading only, until made writable)
//   ---
// Other lines there belong to other apps and are left alone.
export const FLAGS = ['pinned', 'starred', 'archived', 'trashed', 'readonly'];
const isOn = (v) => /^(?:true|yes)$/i.test(v.trim());
export const tagKey = (t) => t.normalize('NFC').toLowerCase();
export const cleanTag = (t) => t.normalize('NFC').replace(/[\u0000-\u001f]+/g, ' ').replace(/^[#\s,]+|[\s,]+$/g, '').replace(/\s+/g, ' ').slice(0, 60);
export const uniqueTags = (list) => {
  const seen = new Set();
  return list.map(cleanTag).filter((t) => t && !seen.has(tagKey(t)) && seen.add(tagKey(t)));
};

const unquote = (s) => {
  const t = s.trim();
  if (/^".*"$/.test(t)) { try { return JSON.parse(t); } catch { return t.slice(1, -1); } }
  return /^'.*'$/.test(t) ? t.slice(1, -1).replace(/''/g, "'") : t;
};
const quote = (t) => (/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _./+&-]*$/u.test(t) && !/^(?:true|false|yes|no|null|\d[\d.]*)$/i.test(t) ? t : JSON.stringify(t));
const splitList = (s) => (s.match(/\s*(?:"(?:[^"\\]|\\.)*"(?=\s*(?:,|$))|'(?:[^']|'')*'(?=\s*(?:,|$))|[^,]+)/g) || []).map(unquote);

export function metaOf(front) {
  const out = { pinned: false, starred: false, archived: false, trashed: false, readonly: false, tags: [] };
  if (!front) return out;
  const lines = front.replace(/\r/g, '').split('\n');
  lines.forEach((l, k) => {
    const m = /^([\w-]+)[ \t]*:[ \t]*(.*)$/.exec(l);
    if (!m) return;
    const name = m[1].toLowerCase();
    if (FLAGS.includes(name)) out[name] = isOn(m[2]);
    if (name !== 'tags') return;
    if (m[2].trim()) out.tags = uniqueTags(splitList(m[2].trim().replace(/^\[([\s\S]*)\]$/, '$1')));
    else {
      const list = [];
      for (let j = k + 1; /^[ \t]*-[ \t]+/.test(lines[j] || ''); j++) list.push(unquote(lines[j].replace(/^[ \t]*-[ \t]+/, '')));
      out.tags = uniqueTags(list);
    }
  });
  return out;
}

/** Change some of it. Returns '' when nothing is left to say. */
export function setMeta(front, patch) {
  let body = (front || '').replace(/^---[ \t]*\n/, '').replace(/(^|\n)---[ \t]*\n*$/, '$1');
  for (const k of Object.keys(patch)) {
    const re = k === 'tags' ? /^tags[ \t]*:.*\n(?:[ \t]*-[ \t]+.*\n)*/im : new RegExp(`^${k}[ \\t]*:.*\\n`, 'im');
    const v = patch[k];
    const line = k === 'tags' ? (v.length ? `tags: [${uniqueTags(v).map(quote).join(', ')}]\n` : '') : v ? `${k}: ${v === true ? 'true' : v}\n` : '';
    body = re.test(body) ? body.replace(re, () => line) : line + body;
  }
  return body.trim() ? `---\n${body}---\n\n`.replace(/---\n\n$/, /---[ \t]*\n$/.test(front || '') && !/---[ \t]*\n\n$/.test(front) ? '---\n' : '---\n\n') : '';
}
