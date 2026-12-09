// A small reader for Hunspell dictionaries, used for Tamil, which macOS has no
// spelling support for. Covers what those dictionaries use: prefixes, suffixes,
// suffixes on suffixes, and replacement hints. No compounding.

export class Hunspell {
  constructor(aff, dic) {
    this.flagType = 'char';
    this.rep = [];
    this.try = '';
    this.sfx = new Map(); // last character of the ending → rules
    this.pfx = new Map(); // first character → rules
    this.words = new Map();
    this.special = {};
    this.parseAff(aff);
    this.parseDic(dic);
  }

  flags(s) {
    if (!s) return [];
    if (this.alias && /^\d+$/.test(s)) return this.alias[+s - 1] || [];
    if (this.flagType === 'long') return s.match(/../gu) || [];
    if (this.flagType === 'num') return s.split(',');
    return [...s];
  }

  parseAff(aff) {
    const groups = new Map();
    for (const line of aff.replace(/^\ufeff/, '').normalize('NFC').split(/\r?\n/)) {
      const p = line.split(/\s+/);
      const [d, a] = p;
      if (d === 'FLAG') this.flagType = a === 'UTF-8' ? 'char' : a;
      else if (d === 'TRY') this.try = a || '';
      else if (d === 'REP' && p[2] !== undefined) this.rep.push([a, p[2].replace(/_/g, ' ')]);
      else if (['NEEDAFFIX', 'FORBIDDENWORD', 'ONLYINCOMPOUND', 'NOSUGGEST'].includes(d)) this.special[d] = a;
      else if (d === 'AF') { if (this.alias) this.alias.push(this.flags2(a)); else this.alias = []; } else if (d === 'SFX' || d === 'PFX') {
        const id = `${d} ${a}`;
        if (!groups.has(id)) { groups.set(id, p[2] === 'Y'); continue; }
        if (p.length < 4) continue;
        const [add, cont] = p[3].split('/');
        const suffix = d === 'SFX';
        const cond = p[4] && p[4] !== '.' ? p[4] : '';
        let re = null;
        if (cond) try { re = new RegExp(suffix ? `${cond}$` : `^${cond}`, 'u'); } catch { re = null; }
        const rule = { flag: a, cross: groups.get(id), strip: p[2] === '0' ? '' : p[2], add: add === '0' ? '' : add, cont: this.flags(cont), re };
        const map = suffix ? this.sfx : this.pfx;
        const k = suffix ? rule.add.slice(-1) : rule.add.slice(0, 1);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(rule);
      }
    }
  }

  flags2(s) { const { alias } = this; this.alias = null; const f = this.flags(s); this.alias = alias; return f; }

  parseDic(dic) {
    const lines = dic.replace(/^\ufeff/, '').split(/\r?\n/);
    for (let k = /^\d+\s*$/.test(lines[0]) ? 1 : 0; k < lines.length; k++) {
      const line = lines[k].split(/\t| (?=\w\w:)/)[0].trimEnd();
      if (!line) continue;
      const cut = line.search(/(?<!\\)\//);
      const w = (cut < 0 ? line : line.slice(0, cut)).replace(/\\\//g, '/').normalize('NFC');
      const f = cut < 0 ? '' : line.slice(cut + 1);
      const old = this.words.get(w);
      this.words.set(w, old === undefined ? f : old + (this.flagType === 'num' && old && f ? ',' : '') + f);
    }
  }

  has(stem, ...need) {
    const f = this.words.get(stem);
    if (f === undefined) return false;
    const flags = this.flags(f);
    if (this.special.FORBIDDENWORD && flags.includes(this.special.FORBIDDENWORD)) return false;
    if (!need.length) return !(this.special.NEEDAFFIX && flags.includes(this.special.NEEDAFFIX)) && !(this.special.ONLYINCOMPOUND && flags.includes(this.special.ONLYINCOMPOUND));
    return need.every((n) => flags.includes(n));
  }

  * stems(word, map, suffix) {
    for (const k of [suffix ? word.slice(-1) : word.slice(0, 1), '']) {
      for (const r of map.get(k) || []) {
        if (r.add && !(suffix ? word.endsWith(r.add) : word.startsWith(r.add))) continue;
        const stem = suffix ? word.slice(0, word.length - r.add.length) + r.strip : r.strip + word.slice(r.add.length);
        if (stem && (!r.re || r.re.test(stem))) yield [stem, r];
      }
      if (k === '') break;
    }
  }

  check(raw) {
    const word = raw.normalize('NFC').replace(/[\u200c\u200d]/g, '');
    if (!word) return true;
    if (this.known(word)) return true;
    const lower = word.toLowerCase();
    return lower !== word && this.known(lower);
  }

  known(word) {
    if (this.has(word)) return true;
    for (const [stem, r] of this.stems(word, this.sfx, true)) {
      if (this.has(stem, r.flag)) return true;
      for (const [inner, r2] of this.stems(stem, this.sfx, true)) {
        if (r2.cont.includes(r.flag) && this.has(inner, r2.flag)) return true;
      }
    }
    for (const [stem, p] of this.stems(word, this.pfx, false)) {
      if (this.has(stem, p.flag)) return true;
      if (!p.cross) continue;
      for (const [inner, r] of this.stems(stem, this.sfx, true)) if (r.cross && this.has(inner, r.flag, p.flag)) return true;
    }
    return false;
  }

  suggest(raw, max = 6) {
    const word = raw.normalize('NFC').replace(/[\u200c\u200d]/g, '');
    const out = new Set();
    const add = (w) => {
      if (w !== word && w && !out.has(w) && (w.includes(' ') ? w.split(' ').every((x) => x && this.known(x)) : this.known(w))) out.add(w);
      return out.size >= max;
    };
    for (const [from, to] of this.rep) {
      for (let at = word.indexOf(from); at >= 0; at = word.indexOf(from, at + 1)) if (add(word.slice(0, at) + to + word.slice(at + from.length))) return [...out];
    }
    // Letters that are easily mixed up, in up to two places.
    const near = alike(word);
    for (const w of near) if (add(w)) return [...out];
    for (const w of near) for (const v of alike(w)) if (add(v)) return [...out];

    const chars = [...word];
    const letters = [...new Set([...this.try])];
    for (let k = 0; k < chars.length - 1; k++) if (add([...chars.slice(0, k), chars[k + 1], chars[k], ...chars.slice(k + 2)].join(''))) return [...out];
    for (let k = 0; k < chars.length; k++) if (add([...chars.slice(0, k), ...chars.slice(k + 1)].join(''))) return [...out];
    for (let k = 0; k <= chars.length; k++) {
      const a = chars.slice(0, k).join('');
      for (const c of letters) {
        if (k < chars.length && add(a + c + chars.slice(k + 1).join(''))) return [...out];
        if (add(a + c + chars.slice(k).join(''))) return [...out];
      }
    }
    // A missing doubled consonant, as in அப்பா.
    for (let k = 1; k < chars.length; k++) if (/[க-ஹ]/.test(chars[k]) && add([...chars.slice(0, k), chars[k], '்', ...chars.slice(k)].join(''))) break;
    return [...out];
  }
}

const GROUPS = ['னணந', 'லளழ', 'ரற', 'ிீ', 'ுூ', 'ெே', 'ொோ', 'அஆ', 'இஈ', 'உஊ', 'எஏ', 'ஒஓ', 'சஸஷ'];
const ALIKE = new Map();
for (const g of GROUPS) for (const c of g) ALIKE.set(c, [...g].filter((x) => x !== c));

function alike(word) {
  const out = [];
  const chars = [...word];
  chars.forEach((c, k) => {
    for (const r of ALIKE.get(c) || []) out.push([...chars.slice(0, k), r, ...chars.slice(k + 1)].join(''));
  });
  return out;
}
