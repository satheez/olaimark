"""New folders, dragging, the note shown for a folder, read only and export, through the real interface.
python3 dev/e2e_folders.py [OUTDIR]"""
import sys, os, pathlib, base64, io, zipfile
sys.path.insert(0, str(pathlib.Path(__file__).parent)); OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp')
from shots import page
from playwright.sync_api import sync_playwright
fails = []
def eq(name, got, want=True):
    ok = got == want
    if not ok: fails.append(name)
    print('ok  ' if ok else 'FAIL', name, '' if ok else f'\n   got  {got!r}\n   want {want!r}')

with sync_playwright() as pw:
    b = getattr(pw, os.environ.get('BROWSER', 'chromium')).launch(); print('browser:', b.browser_type.name); p = page(b, {'theme': 'light', 'saveDelay': 80}, size=(1280, 1000)); k = p.keyboard
    files = lambda: p.evaluate("async()=>{await olaimark.app.lib.save();return Object.keys(olaimark.app.host.files()).sort()}")
    file = lambda path: p.evaluate("async p=>{await olaimark.app.lib.save();return olaimark.app.host.files()[p]}", path)
    folders = lambda: p.evaluate("()=>[...olaimark.app.lib.folders].sort()")
    title = lambda: p.input_value('#title')
    go = lambda s: (p.click(f'.row[data-scope="{s}"]'), p.wait_for_timeout(150))
    def drag(src, dst, edge=None):
        p.locator(src).first.scroll_into_view_if_needed()
        a, z = p.locator(src).first.bounding_box(), p.locator(dst).first.bounding_box()
        y0, y1 = a['y'] + a['height'] / 2, z['y'] + {'top': 3, 'bottom': z['height'] - 3}.get(edge, z['height'] / 2)
        p.mouse.move(a['x'] + 30, y0); p.mouse.down()
        for i in range(1, 9): p.mouse.move(a['x'] + 30 + (z['x'] + 40 - a['x'] - 30) * i / 8, y0 + (y1 - y0) * i / 8); p.wait_for_timeout(15)
        p.mouse.up(); p.wait_for_timeout(250)
    tree = lambda: p.evaluate("()=>[...document.querySelectorAll('#side [data-tree]')].map(e=>e.dataset.scope)")
    top = lambda: [t for t in tree() if '/' not in t]
    layout = lambda: __import__('json').loads(file('.olaimark.json') or '{}')

    # 1. A new folder goes inside the selected folder; with none selected, at the top
    go('Family'); p.click('[data-drop="top"] .ib'); p.wait_for_timeout(80)
    eq('the dialog says where it goes', p.inner_text('dialog h2'), 'New folder inside “Family”')
    p.screenshot(path=OUT / 'new-folder.png')
    k.type('Kids'); k.press('Enter'); p.wait_for_timeout(150)
    eq('made inside the selected folder', 'Family/Kids' in folders())
    box = p.locator('#side .body').bounding_box(); p.mouse.click(box['x'] + 60, box['y'] + box['height'] - 16); p.wait_for_timeout(150)
    eq('clicking empty space in the sidebar unselects the folder', p.evaluate("()=>olaimark.app.settings.get('scope')"), ':all')
    p.click('[data-drop="top"] .ib'); p.wait_for_timeout(80); eq('then the dialog says nothing about inside', p.inner_text('dialog h2'), 'New folder')
    k.type('Recipes'); k.press('Enter'); p.wait_for_timeout(150)
    eq('and the folder goes at the top', 'Recipes' in folders())

    # 2. Dragging
    drag('.row[data-scope="Work/Clients"]', '[data-drop="top"]')
    eq('a folder dragged to the Folders heading goes to the top', ['Clients' in folders(), 'Clients/Questions for the accountant.txt' in files(), 'Work/Clients' in folders()], [True, True, False])
    drag('.row[data-scope="Family"]', '.row[data-scope="Work"]')
    eq('a folder dragged onto another goes inside it, with its notes', ['Work/Family/Kids' in folders(), 'Work/Family/பாட்டியின் ரசம்.md' in files()], [True, True])
    p.click('.row[data-scope="Work"] .tw') if p.locator('.row[data-scope="Work/Family"]').count() == 0 else None
    drag('.row[data-scope="Work"]', '.row[data-scope="Work/Family"]')
    eq('but not inside itself', 'Work/Family' in folders())
    go(':all'); drag('.nt[data-path="Books to read.md"]', '.row[data-scope="Recipes"]')
    eq('a note dragged onto a folder moves there', 'Recipes/Books to read.md' in files())
    drag('.nt[data-path="Trip to Jaffna.md"]', '.row[data-scope=":starred"]')
    eq('and onto Starred is starred', 'starred: true' in file('Trip to Jaffna.md'))
    eq('the drag leaves nothing behind', [p.locator('.ghost').count(), p.evaluate("()=>document.body.classList.contains('dragging')")], [0, False])

    # 3. Another folder shows its own notes
    p.click('.nt[data-path="House move.md"]'); p.wait_for_timeout(120); eq('a note is open', title(), 'House move')
    go('Recipes'); eq('a folder opens its top note', title(), 'Books to read')
    go(':all'); eq('a list that has the open note keeps it', title(), 'Books to read')
    go('Family/Kids') if p.locator('.row[data-scope="Family/Kids"]').count() else None
    p.evaluate("()=>olaimark.command('newFolder')"); p.wait_for_timeout(80); k.type('Empty'); k.press('Enter'); p.wait_for_timeout(200)
    eq('an empty folder shows no note', [p.evaluate("()=>document.getElementById('main').classList.contains('none')"), p.evaluate("()=>olaimark.app.lib.cur")], [True, None])
    p.screenshot(path=OUT / 'empty-folder.png')

    # 4. Read only
    go(':all'); p.click('.nt[data-path="Trip to Jaffna.md"]'); p.wait_for_timeout(120)
    before = file('Trip to Jaffna.md')
    p.evaluate("()=>olaimark.command('readonly')"); p.wait_for_timeout(250)
    eq('read only is kept in the note', 'readonly: true' in file('Trip to Jaffna.md'))
    eq('and said above it', p.is_visible('.banner >> text=This note is read only.'))
    p.click('#doc'); k.press('Control+End'); k.type('typed'); k.press('Backspace'); p.wait_for_timeout(250)
    p.click('#title'); k.press('End'); k.type(' x'); p.wait_for_timeout(250)
    eq('nothing can be typed into it', [('typed' in file('Trip to Jaffna.md')), title()], [False, 'Trip to Jaffna'])
    eq('text can still be selected', p.evaluate("()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#doc .b'));getSelection().removeAllRanges();getSelection().addRange(r);return getSelection().toString().length>0}"))
    eq('the list shows it', p.locator('.nt[data-path="Trip to Jaffna.md"] .ro').count(), 1)
    p.screenshot(path=OUT / 'read-only.png')
    p.click('.banner >> text=Make writable'); p.wait_for_timeout(250)
    p.click('#doc'); k.press('Control+End'); k.type(' Done.'); p.wait_for_timeout(300)
    eq('made writable, it can be edited again', ['readonly' in file('Trip to Jaffna.md'), 'Done.' in file('Trip to Jaffna.md')], [False, True])

    # 5. Export
    exported = lambda: p.evaluate("()=>olaimark.app.host.exported")
    unzip = lambda d: (lambda z: {i.filename: z.read(i).decode() for i in z.infolist()})(zipfile.ZipFile(io.BytesIO(base64.b64decode(d))))
    p.evaluate("()=>olaimark.command('exportNote')"); p.wait_for_timeout(250); e = exported()
    eq('one note exports as Markdown', [e['name'], base64.b64decode(e['data']).decode()], ['Trip to Jaffna.md', file('Trip to Jaffna.md')])
    p.click('.row[data-scope="Work"]', button='right'); p.click('.menu >> text=Export folder…'); p.wait_for_timeout(300); e = exported(); z = unzip(e['data'])
    eq('a folder exports as a zip that keeps its folders', [e['name'], sorted(z)[:2], z.get('Work/Monday call.md') == file('Work/Monday call.md')], ['Work.zip', ['Work/Family/பாட்டியின் ரசம்.md', 'Work/Family/மளிகைப் பட்டியல்.md'], True])
    p.click('.row[data-scope=":all"]', button='right'); p.click('.menu >> text=Export all notes…'); p.wait_for_timeout(300); z = unzip(exported()['data'])
    eq('everything exports, except the Trash', [len(z), 'Garden.md' in z], [len([f for f in files() if not f.startswith('.')]), True])
    p.screenshot(path=OUT / 'exported.png')

    # 6. Folders have their own icon and colour, which follow them
    p.click('.row[data-scope="Recipes"]', button='right'); p.click('.menu >> text=Icon and colour…'); p.wait_for_timeout(120)
    p.click('.dress [title="Pink"]'); p.click('.dress [aria-label="book"]'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'folder-look.png'); k.press('Escape')
    eq('a folder gets an icon and colour, kept in the notes folder so it syncs', [layout().get('looks', {}).get('Recipes'), p.locator('.row[data-scope="Recipes"] .ii[style*="color"]').count()], [{'color': 'pink', 'icon': 'book'}, 1])
    p.click('.row[data-scope="Recipes"]', button='right'); p.click('.menu >> text=Rename…'); p.fill('dialog input', 'Cooking'); k.press('Enter'); p.wait_for_timeout(250)
    eq('and keeps them when renamed', layout()['looks'], {'Cooking': {'color': 'pink', 'icon': 'book'}})
    eq('the settings file is never listed as a note', p.locator('.nt[data-path=".olaimark.json"]').count(), 0)

    # 7. Folders can be put in any order
    eq('folders start A to Z', top(), ['Clients', 'Cooking', 'Empty', 'Work'])
    drag('.row[data-tree][data-scope="Work"]', '.row[data-tree][data-scope="Clients"]', 'top')
    eq('dropped on the top edge of a folder, it goes before it', [top(), 'Work' in folders()], [['Work', 'Clients', 'Cooking', 'Empty'], True])
    drag('.row[data-tree][data-scope="Clients"]', '.row[data-tree][data-scope="Empty"]', 'bottom')
    eq('on the bottom edge, after it', top(), ['Work', 'Cooking', 'Empty', 'Clients'])
    eq('the order is kept in the notes folder', layout()['order'][''], ['Work', 'Cooking', 'Empty', 'Clients'])
    p.screenshot(path=OUT / 'folder-order.png')
    drag('.row[data-tree][data-scope="Empty"]', '.row[data-tree][data-scope="Work/Family"]', 'top')
    eq('a folder can go between folders of another level, which moves it there', ['Work/Empty' in folders(), [t for t in tree() if t.startswith('Work/') and t.count('/') == 1]], [True, ['Work/Empty', 'Work/Family']])
    p.click('.row[data-scope="Cooking"]', button='right'); p.click('.menu >> text=Sort these folders A to Z'); p.wait_for_timeout(250)
    eq('and the order can go back to A to Z', ['' in layout()['order'], top()], [False, ['Clients', 'Cooking', 'Work']])
    p.evaluate("()=>{const f=olaimark.app.host.fs.files;const o=JSON.parse(f.get('.olaimark.json').text);o.order['']=['Work','Cooking'];f.set('.olaimark.json',{text:JSON.stringify(o),mtime:9e12,ctime:1});}")
    p.evaluate("()=>olaimark.app.lib.refresh()"); p.wait_for_timeout(300)
    eq('an order set on another computer shows up', top(), ['Work', 'Cooking', 'Clients'])
    b.close()

print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
