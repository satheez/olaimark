"""Tables, pictures and history, through the real interface.
python3 dev/e2e_media.py [OUTDIR]   (BROWSER=webkit to run in WebKit)"""
import sys, os, pathlib, base64, io, zipfile
sys.path.insert(0, str(pathlib.Path(__file__).parent)); OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp')
from shots import page
from playwright.sync_api import sync_playwright
fails = []
def eq(name, got, want=True):
    ok = got == want
    if not ok: fails.append(name)
    print('ok  ' if ok else 'FAIL', name, '' if ok else f'\n   got  {got!r}\n   want {want!r}')

# A 2×2 PNG, red and blue.
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANBgECdJ4hzQAAAABJRU5ErkJggg==')

with sync_playwright() as pw:
    b = getattr(pw, os.environ.get('BROWSER', 'chromium')).launch(); print('browser:', b.browser_type.name)
    p = page(b, {'theme': 'light', 'saveDelay': 80}, size=(1280, 900)); k = p.keyboard
    mod = 'Meta' if b.browser_type.name == 'webkit' and sys.platform == 'darwin' else 'Control'
    file = lambda path: p.evaluate("async p=>{await olaimark.app.lib.save();return olaimark.app.host.files()[p]}", path)
    every = lambda: p.evaluate("async()=>{await olaimark.app.lib.save();return olaimark.app.host.files(undefined,true)}")
    cmd = lambda c: (p.evaluate(f"()=>olaimark.command('{c}')"), p.wait_for_timeout(150))
    open_note = lambda path: (p.click(f'.nt[data-path="{path}"]'), p.wait_for_timeout(200))

    # ---- Tables ----
    cmd('new'); p.fill('#title', 'Shopping'); p.click('#doc'); k.type('List'); k.press('Enter')
    cmd('table')
    eq('a new table has its first cell ready to type in', p.evaluate("()=>document.activeElement.dataset.r+','+document.activeElement.dataset.c"), '0,0')
    for i, word in enumerate(['Item', 'Price', 'Qty', 'Rice', '450', '2', 'Dhal', '380']):
        k.type(word); k.press('Tab')
    k.type('1')
    p.wait_for_timeout(300)
    text = file('Shopping.md')
    eq('typing in cells writes a Markdown table', ['| Item | Price | Qty |' in text.replace('  ', ' ').replace('  ', ' '), 'Rice' in text and '450' in text and '| 1' in text.replace('  ', ' ')], [True, True])
    eq('Tab at the last cell would add a row; here the grid has 3 rows', p.locator('.wt tr').count(), 3)
    p.screenshot(path=OUT / 'table.png')
    k.press('Tab'); p.wait_for_timeout(150)
    eq('Tab past the last cell adds a row', p.locator('.wt tr').count(), 4)
    p.click('.wt [data-r="1"][data-c="1"]'); p.hover('.wt'); p.click('.wt .wmore'); p.click('.menu >> text=Column right'); p.wait_for_timeout(200)
    eq('the table menu adds a column', p.locator('.wt thead th').count(), 4)
    p.hover('.wt'); p.click('.wt .wmore'); p.click('.menu >> text=Align right'); p.wait_for_timeout(200)
    eq('and aligns one', '-:' in file('Shopping.md').replace(' ', ''), True)
    k.press(f'{mod}+z'); p.wait_for_timeout(200)
    eq('undo works inside a table', '-:' in file('Shopping.md').replace(' ', ''), False)
    p.click('.wt [data-r="0"][data-c="0"]'); k.press('Escape'); k.type('Done.'); p.wait_for_timeout(300)
    eq('Escape leaves the table for the line after it', file('Shopping.md').rstrip().endswith('Done.'), True)
    p.click('#doc .b >> nth=0'); k.press('End'); k.press('Enter'); k.press('Backspace'); k.press('ArrowDown'); k.press('Backspace'); p.wait_for_timeout(200)
    eq('Backspace next to a table never deletes it', p.locator('.wt').count(), 1)
    open_note('Trip to Jaffna.md')
    before = file('Trip to Jaffna.md')
    eq('a note’s own table shows as a grid', p.locator('.wt table').count(), 1)
    cell = p.locator('.wt td').first; old = cell.inner_text(); cell.click(); k.press('End'); k.type('!'); p.wait_for_timeout(300)
    after = file('Trip to Jaffna.md')
    eq('editing one cell changes only the table', [after.split('|')[0] == before.split('|')[0], (old + '!') in after], [True, True])
    cmd('readonly'); p.wait_for_timeout(200)
    eq('in a read-only note the table can’t be edited', [p.locator('.wt [contenteditable="true"]').count(), p.locator('.wt .wmore').count()], [0, 0])
    cmd('readonly'); p.wait_for_timeout(200)

    # ---- Pictures ----
    cmd('new'); p.fill('#title', 'Photo'); p.click('#doc'); k.type('Look:'); k.press('Enter')
    p.evaluate("""b64=>{const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],'dot.png',{type:'image/png'}));
      document.getElementById('doc').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}""", base64.b64encode(PNG).decode())
    p.wait_for_timeout(600)
    files = every(); pics = [f for f in files if f.startswith('.attachments/')]
    eq('a pasted picture is saved in .attachments', [len(pics), pics[0].endswith('.png') if pics else None], [1, True])
    eq('and written into the note', f'![]({pics[0]})' in file('Photo.md') if pics else False, True)
    p.wait_for_function("()=>document.querySelector('.wi img')?.naturalWidth===2", timeout=5000)
    eq('and shown', p.evaluate("()=>document.querySelector('.wi img').naturalWidth"), 2)
    eq('the folder of pictures is never a note or a folder', [p.locator('.nt[data-path^=".attachments"]').count(), p.locator('.row[data-scope=".attachments"]').count()], [0, 0])
    p.click('.wi'); p.click('.menu >> text=Description…'); p.fill('dialog input', 'Two dots'); k.press('Enter'); p.wait_for_timeout(250)
    eq('a picture can have a description', f'![Two dots]({pics[0]})' in file('Photo.md'), True)
    p.screenshot(path=OUT / 'picture.png')
    exp = p.evaluate("async()=>{await olaimark.command('exportNote');await new Promise(r=>setTimeout(r,400));return olaimark.app.host.exported}")
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(exp['data'])))
    names = sorted(z.namelist())
    eq('a note with a picture exports as a zip, picture included', [exp['name'], len(names), z.read('Photo.md').decode().count('](attachments/')], ['Photo.zip', 2, 1])
    eq('the exported picture is the same picture', z.read([n for n in names if n.startswith('attachments/')][0]), PNG)
    p.locator('.wi').focus(); k.press('Backspace'); p.wait_for_timeout(250)
    eq('Backspace on a picture removes it from the note', ['![' in file('Photo.md'), p.locator('.wi').count()], [False, 0])

    # ---- History ----
    open_note('House move.md')
    first = file('House move.md')
    p.click('#doc'); k.press(f'{mod}+End'); k.type(' Added later.'); p.wait_for_timeout(300); cmd('save')
    p.evaluate("()=>olaimark.app.lib.kept.clear()")
    k.type(' And more.'); p.wait_for_timeout(300); cmd('save')
    cmd('history'); p.wait_for_selector('dialog.history')
    eq('History lists each earlier version, newest first', p.locator('.history .v').count(), 2)
    eq('and shows what it said', p.inner_text('.history .text') == first.rstrip('\n') + ' Added later.\n' or 'Added later.' in p.inner_text('.history .text'), True)
    p.screenshot(path=OUT / 'history.png')
    p.click('.history .v >> nth=1'); p.click('.history >> text=Restore this version'); p.wait_for_timeout(500)
    eq('an earlier version can be put back', file('House move.md'), first)
    eq('and the editor shows it', 'Added later' in p.inner_text('#doc'), False)
    cmd('history'); p.wait_for_selector('dialog.history')
    eq('what it replaced is kept too', p.locator('.history .v').count(), 3)
    k.press('Escape')
    b.close()

print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
