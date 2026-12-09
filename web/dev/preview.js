// Runs the interface in an ordinary browser, on sample notes.
import { MemoryHost } from './memory-host.js';

const now = Date.now();
const H = 36e5;
const D = 24 * H;
const n = (text, ago, born = ago + D) => ({ text, mtime: now - ago, ctime: now - born });
const SAMPLE = {
  'House move.md': n('---\npinned: true\nstarred: true\ntags: [home, "to do"]\n---\n\nKeys are handed over on **Friday 18 December** at 10. The van is booked for ==two trips==, so boxes for the kitchen go first.\n\n## Before the van comes\n\n- [x] Tell the bank and the school\n- [x] Read the electricity meter\n- [ ] Pack the kitchen\n  - [ ] Wrap the glasses in newspaper\n  - [ ] Keep one pan and the kettle out\n- [ ] Return the library books\n\n## Order of rooms\n\n1. Kitchen\n2. Children’s room\n   1. Beds first\n   2. Toys last, or nobody sleeps\n3. Everything else\n\n> அம்மா சொன்னது: முதலில் பால் காய்ச்ச வேண்டும்.\n\nVan company: https://example.com/booking\n', 20 * 6e4, 9 * D),
  'Family/மளிகைப் பட்டியல்.md': n('---\npinned: true\ntags: [home, கடை]\n---\n\n- [ ] அரிசி 5 கிலோ\n- [ ] துவரம் பருப்பு\n- [x] நல்லெண்ணெய்\n- [ ] வெங்காயம், தக்காளி\n- [ ] Coffee powder\n', 3 * H, 30 * D),
  'Work/Monday call.md': n('---\ntags: ["Team: Atlas", "to do"]\n---\n\nPriya wants the new checkout live before the holidays. Two things are in the way:\n\n1. Refunds still go through the old screen\n2. Nobody has tested it on a slow phone\n\nI said we would have an answer by Wednesday. The steps are in [[Release steps]].\n', 5 * H),
  'Work/Release steps.md': n('---\ntags: ["Team: Atlas", docker, release]\nstarred: true\n---\n\n1. Freeze the branch\n2. Run the full tests\n3. Write the notes\n\n```sh\ngit tag v2.4.0\ngit push --tags\n```\n', 1.2 * D),
  'Family/பாட்டியின் ரசம்.md': n('புளியை வெந்நீரில் ஊற வைக்கவும். மிளகு, சீரகம், பூண்டு மூன்றையும் இடிக்கவும்.\n\n- தக்காளி 2\n- மிளகு 1 தேக்கரண்டி\n', 4 * D, 60 * D),
  'Books to read.md': n('---\ntags: [books]\n---\n\n- Ponniyin Selvan, again\n- The Design of Everyday Things\n- Anything short for the train\n', 6 * D),
  'Garden.md': n('---\narchived: true\n---\n\nThe curry leaf plant needs a bigger pot. Move it after the rain stops.\n', 16 * D),
  'Work/Clients/Questions for the accountant.txt': n('Can the laptop be claimed this year?\nWhat do I need to keep for the phone bill?\n', 25 * D),
  'Trip to Jaffna.md': n('| Day | Place |\n|---|---|\n| 1 | Nallur |\n| 2 | Delft |\n\nBook the ferry early.\n', 70 * D, 90 * D),
};
const q = new URLSearchParams(location.search);
const files = q.has('empty') ? {} : SAMPLE;
const settings = q.has('first') ? null : { root: '/notes', offered: true, looks: { 'team: atlas': { icon: 'done', color: 'violet' }, home: { icon: 'home', color: 'green' }, docker: { icon: 'server', color: 'blue' } }, favorites: [':tag:Team: Atlas', 'Family'], ...JSON.parse(q.get('s') || '{}') };
window.olaimarkHost = new MemoryHost(files, { realTime: true, settings, shown: '~/Library/CloudStorage/GoogleDrive/My Drive/Notes', service: q.has('local') ? '' : q.get('service') || 'Google Drive', pick: '/drive/Notes', chain: JSON.parse(q.get('chain') || '[]'), ...(window.olaimarkDictionaries || {}) });
