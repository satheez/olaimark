"""Tags, views, Trash, links, quick open and import, through the real interface. python3 dev/e2e_org.py [OUTDIR]"""
import sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).parent)); OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp')
from shots import page
from playwright.sync_api import sync_playwright
fails = []
def eq(name, got, want=True):
    ok = got == want
    if not ok: fails.append(name)
    print('ok  ' if ok else 'FAIL', name, '' if ok else f'\n   got  {got!r}\n   want {want!r}')
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = page(b, {'theme': 'dark', 'saveDelay': 80}); k = p.keyboard
    file = lambda path: p.evaluate("async p=>{await olaimark.app.lib.save();return olaimark.app.host.files()[p]}", path)
    titles = lambda: p.locator('.nt .t b').all_inner_texts()
    go = lambda s: (p.click(f'.row[data-scope="{s}"]'), p.wait_for_timeout(60))
    # Tags
    p.click('[data-path="Books to read.md"]'); p.click('.tags input'); p.wait_for_timeout(50); k.type('do'); p.wait_for_timeout(50); p.screenshot(path=OUT / 'tagging.png')
    eq('tags are suggested', [x.split('\n')[0] for x in p.locator('.suggest .mi').all_inner_texts()], ['docker', 'to do', 'New tag “do”']); k.press('ArrowDown'); k.press('Enter'); p.wait_for_timeout(80)
    k.type('Reading list,'); p.wait_for_timeout(80); k.press('Escape'); eq('tags are saved in the note', file('Books to read.md').split('\n')[1], 'tags: [books, to do, Reading list]'); eq('and listed', p.locator('.row[data-scope=":tag:Reading list"]').count(), 1)
    p.click('[aria-label="Remove tag Reading list"]'); p.wait_for_timeout(100); eq('tag removed', p.locator('.row[data-scope=":tag:Reading list"]').count(), 0)
    go(':tag:Team: Atlas'); eq('a tag shows its notes', sorted(titles()), ['Monday call', 'Release steps'])
    p.evaluate("()=>olaimark.command('new')"); p.wait_for_timeout(60); k.type('Tagged from birth'); k.press('Enter'); k.type('x'); p.wait_for_timeout(250); eq('a note made there gets the tag', file('Tagged from birth.md'), '---\ntags: ["Team: Atlas"]\n---\n\nx\n')
    p.click('.row[data-scope=":tag:Team: Atlas"] >> nth=0', button='right'); p.wait_for_timeout(60); p.click('text=Icon and colour'); p.wait_for_timeout(120); p.screenshot(path=OUT / 'dress.png'); p.click('.dress [title="Pink"]'); k.press('Escape')
    p.click('.row[data-scope=":tag:Team: Atlas"] >> nth=0', button='right'); p.click('.menu >> text=Rename…'); p.fill('dialog input', 'Atlas'); k.press('Enter'); p.wait_for_timeout(200)
    eq('renaming a tag changes every note', ['tags: [Atlas, docker, release]' in file('Work/Release steps.md'), p.locator('.row[data-scope=":tag:Atlas"]').count(), p.evaluate("()=>olaimark.app.settings.get('looks').atlas.color")], [True, 2, 'pink'])
    # Star, archive, Trash
    go(':all'); p.click('[data-path="Books to read.md"]'); p.click('.bar [aria-label="Star note"]'); p.wait_for_timeout(100); go(':starred'); eq('starred', 'Books to read' in titles()); go(':all')
    p.click('[data-path="Books to read.md"]'); k.press('Control+Shift+a'); p.wait_for_timeout(200); eq('archived notes leave the list', 'Books to read' in titles(), False); go(':archived'); eq('and are in Archived', sorted(titles()), ['Books to read', 'Garden'])
    p.click('[data-path="Garden.md"]'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'archived.png'); p.click('.banner >> text=Unarchive'); p.wait_for_timeout(150); go(':all'); eq('back again', file('Garden.md').startswith('The curry'))
    p.click('[data-path="Garden.md"]'); p.evaluate("()=>olaimark.command('trash')"); p.wait_for_timeout(200); go(':trash'); eq('trashed', [titles(), 'trashed: true' in file('Garden.md')], [['Garden'], True])
    p.click('[data-path="Garden.md"]'); p.click('.banner >> text=Put back'); p.wait_for_timeout(120); eq('put back', file('Garden.md').startswith('The curry')); p.evaluate("()=>olaimark.command('trash')"); p.wait_for_timeout(150)
    p.click('.row[data-scope=":trash"]', button='right'); p.click('.menu >> text=Empty Trash'); p.click('dialog .main'); p.wait_for_timeout(150); eq('emptied, into the Mac’s Trash', [file('Garden.md'), p.evaluate('()=>olaimark.app.host.bin.size')], [None, 1])
    # Search and views
    go(':all'); p.fill('[aria-label="Search notes"]', '#atlas -freeze'); p.wait_for_timeout(60); eq('search by tag, minus a word', sorted(titles()), ['Monday call', 'Tagged from birth'])
    p.click('[aria-label="Save this search as a view"]'); p.fill('dialog input', 'Open work'); k.press('Enter'); p.wait_for_timeout(100); eq('saved as a view', [p.inner_text('#list h1'), len(titles())], ['Open work', 2])
    # Links
    go(':all'); p.click('[data-path="Tagged from birth.md"]'); p.click('#doc'); k.press('Control+End'); k.type(' see [[hou'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'linking.png'); k.press('Enter'); k.type('now'); p.wait_for_timeout(200)
    eq('link to a note', file('Tagged from birth.md').split('\n\n')[1], 'x see [[House move]] now\n')
    p.click('.lnk'); p.click('.pop .url'); p.wait_for_timeout(150); eq('following it', p.input_value('#title'), 'House move'); eq('and back', p.inner_text('.back').split('\n')[:2], ['Linked from 1 note', 'Tagged from birth'])
    p.evaluate("()=>document.querySelector('.back').scrollIntoView()"); p.screenshot(path=OUT / 'backlinks.png')
    p.click('#title'); k.press('End'); k.type(' 2026'); k.press('Enter'); p.wait_for_timeout(250); eq('links follow a new title', '[[House move 2026]]' in file('Tagged from birth.md'))
    # Quick open
    k.press('Control+p'); p.wait_for_timeout(60); k.type('re'); p.wait_for_timeout(60); p.screenshot(path=OUT / 'quick.png'); k.press('Enter'); p.wait_for_timeout(120); eq('quick open', p.input_value('#title') if p.is_visible('#title') else '', 'Release steps')
    # Group by tag
    p.evaluate("()=>olaimark.app.settings.set('group','tag')"); p.wait_for_timeout(60); eq('grouped by tag', [x.split('\n')[0] for x in p.locator('.gh').all_inner_texts()][:4], ['Pinned', 'Atlas', 'docker', 'release'])
    # Import
    sn = {'items': [{'uuid': f'n{i}', 'content_type': 'Note', 'created_at': '2024-03-01T10:00:00Z', 'updated_at': f'2025-0{i+1}-01T10:00:00Z', 'content': {'title': t, 'text': x, 'references': []}} for i, (t, x) in enumerate([('Logs', 'Work log\n\n    indented\n---\nDone'), ('Cred', 'For admin: zanzibar')])] + [{'uuid': 't', 'content_type': 'Tag', 'content': {'title': 'Ops', 'references': [{'uuid': 'n0', 'content_type': 'Note'}]}}]}
    p.evaluate("t=>{olaimark.app.host.opts.backup=t}", json.dumps(sn)); p.evaluate("()=>{olaimark.app.importNotes()}"); p.wait_for_selector('dialog >> text=Import 2 notes'); p.screenshot(path=OUT / 'import.png'); p.click('text=Encrypt and import'); p.click('dialog .main'); p.wait_for_selector('.newkey'); key = '-'.join(p.locator('.newkey span').all_inner_texts()); p.click('text=I’ve saved it'); p.fill('input.key', key); k.press('Enter'); p.click('button:has-text("Just open")'); p.wait_for_selector('text=2 notes imported')
    eq('imported, and locked', ['zanzibar' in p.evaluate('()=>JSON.stringify(olaimark.app.host.files())'), p.evaluate("()=>{const n=olaimark.app.lib.byTitle('Logs');return [n.tags[0],new Date(n.ctime).getFullYear(),new Date(n.mtime).getFullYear()]}")], [False, ['Ops', 2024, 2025]])
    p.evaluate("()=>olaimark.app.openPrefs('storage')"); p.wait_for_timeout(100); p.screenshot(path=OUT / 'prefs-storage2.png')
    b.close()
print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
