import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Hunspell } from '../src/hunspell.js';
import { wordsIn } from '../src/spell.js';

const aff = `SET UTF-8
TRY ்ுதமனகறடபரநலி
REP 2
REP ன்ர ன்ற
REP ரம் றம்
SFX A Y 2
SFX A ம் த்தை ம்
SFX A ம் த்தில் ம்
SFX B Y 2
SFX B 0 க்கு ை
SFX B 0 கள்/C .
SFX C Y 1
SFX C 0 உடன் ள்
PFX K Y 1
PFX K 0 அ .
`;
const dic = '6\nமரம்/A\nகடை/BK\nஒன்று\nபள்ளி\nவாழை\nநிறம்/A\n';

test('Tamil words, their endings and their prefixes', () => {
  const d = new Hunspell(aff, dic);
  for (const w of ['மரம்', 'மரத்தை', 'மரத்தில்', 'கடை', 'கடைக்கு', 'கடைகள்', 'கடைகள்உடன்', 'அகடை', 'அகடைக்கு', 'ஒன்று']) assert.ok(d.check(w), w);
  for (const w of ['மறம்', 'மரத்து', 'கடய்', 'பள்ளிக்கு', 'ஒன்ரு']) assert.ok(!d.check(w), w);
});

test('suggestions fix commonly confused Tamil letters', () => {
  const d = new Hunspell(aff, dic);
  assert.equal(d.suggest('ஒன்ரு')[0], 'ஒன்று');
  assert.ok(d.suggest('பல்லி').includes('பள்ளி'));
  assert.ok(d.suggest('வாலை').includes('வாழை'));
  assert.ok(d.suggest('நிரம்').includes('நிறம்'));
});

test('words are split by script; links, code and initials are left out', () => {
  const b = { t: 'p', runs: [{ x: "Visit https://teh.com or me@teh.co, USA's don't கடைக்கு போ iPhone x2 #teh ", m: {} }, { x: 'teh', m: { c: true } }] };
  assert.deepEqual(wordsIn(b).map((x) => `${x.lang}:${x.w}`), ['en:Visit', 'en:or', "en:USA's", "en:don't", 'ta:கடைக்கு', 'ta:போ']);
});

test('reads a full-size dictionary', { skip: !fs.existsSync('/usr/share/hunspell/en_US.dic') }, () => {
  const d = new Hunspell(fs.readFileSync('/usr/share/hunspell/en_US.aff', 'utf8'), fs.readFileSync('/usr/share/hunspell/en_US.dic', 'utf8'));
  for (const w of ['walked', 'unhappily', 'Running', 'notes', 'quickly', 'reopened']) assert.ok(d.check(w), w);
  for (const w of ['teh', 'recieve', 'walkd']) assert.ok(!d.check(w), w);
  assert.ok(d.suggest('recieve').includes('receive'));
});
