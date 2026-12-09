"""Locking, driven through the real interface. python3 dev/e2e_lock.py [OUTDIR]"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent)); OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp')
from shots import page
from playwright.sync_api import sync_playwright
fails = []
def eq(name, got, want=True):
    ok = got == want
    if not ok: fails.append(name)
    print('ok  ' if ok else 'FAIL', name, '' if ok else f'\n   got  {got!r}\n   want {want!r}')
FILES = "()=>JSON.stringify(olaimark.app.host.files())"
with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = page(b, {'theme': 'dark', 'saveDelay': 100}); k = p.keyboard; b.contexts[0].set_default_timeout(6000)
    S = lambda k: p.evaluate("k=>olaimark.app.settings.get(k)", k)
    CHAIN = lambda: p.evaluate("()=>[...(olaimark.app.host.chain||[])].length")
    ALL = "()=>[...olaimark.app.lib.notes.values()].map(n=>[n.dir,n.title,n.text]).sort()"
    prefs = lambda: (p.evaluate("()=>olaimark.app.openPrefs('lock')"), p.wait_for_timeout(120))
    def reopen():
        """Quit and open the app again: same files, settings and Keychain, nothing else."""
        keep = p.evaluate("async()=>{const a=olaimark.app;await a.lib.flush();await a.settings.store();const h=a.host;return {files:[...h.fs.files],dirs:[...h.fs.dirs],saved:h.saved,chain:[...(h.chain||[])]}}")
        q = b.new_page(viewport={'width': 1280, 'height': 800}, device_scale_factor=1.5); q.on('pageerror', lambda e: print('ERROR', e))
        q.add_init_script(path=pathlib.Path(__file__).parent / 'out/preview.js')
        q.add_init_script("(k=>{const h=window.olaimarkHost;h.saved=k.saved;h.fs.files=new Map(k.files);h.fs.dirs=new Set(k.dirs);h.chain=new Set(k.chain)})(" + __import__('json').dumps(keep) + ")")
        q.goto(p.url); q.wait_for_selector('body.ready'); q.wait_for_timeout(400); return q
    before = p.evaluate(ALL); n = len(before)

    # ---- Someone new, or with ordinary files: offered once, then never in the way
    q = page(b, {'theme': 'dark', 'offered': False}); q.wait_for_selector('text=Encrypt your notes?'); q.screenshot(path=OUT / 'offer.png'); q.click('text=Not now'); eq('can be refused', q.evaluate("()=>[olaimark.app.settings.get('offered'),olaimark.app.settings.get('encrypt')]"), [True, False]); q.close()
    prefs(); p.screenshot(path=OUT / 'sec-none.png'); k.press('Escape')

    # ---- Encrypt, with the lock off
    p.click('#side [aria-label="Your notes aren’t encrypted"]'); p.click('dialog .main'); p.wait_for_selector('.newkey'); p.wait_for_timeout(100); p.screenshot(path=OUT / 'newkey.png'); key = '-'.join(p.locator('.newkey span').all_inner_texts()); eq('key has 32 characters', len(key.replace('-', '')), 32)
    p.click('text=I’ve saved it'); p.fill('input.key', 'K' + 'A' * 31); k.press('Enter'); p.wait_for_timeout(80); eq('a wrong copy is refused', 'different key' in p.inner_text('.why')); eq('nothing encrypted yet', '.olai' in p.evaluate(FILES), False)
    p.fill('input.key', key.lower()); k.press('Enter'); p.wait_for_selector('text=Should Olaimark ask'); p.screenshot(path=OUT / 'choice.png'); p.click('button:has-text("Just open")'); p.wait_for_selector(f'text={n} notes encrypted')
    f = p.evaluate(FILES); eq('every file is encrypted', ['.md"' in f or '.txt"' in f, 'kettle' in f, 'Priya' in f], [False] * 3); eq('and the key is in the Keychain', [CHAIN(), S('appLock'), S('encrypt')], [1, 'off', True]); eq('notes are the same', p.evaluate(ALL), before)
    p.evaluate("()=>{const h=olaimark.app.host,c=h.call.bind(h);window.wrote='';h.call=(n,a)=>{if(n==='write')window.wrote+=a.path+a.text;return c(n,a)}}")
    k.press('Control+n'); p.wait_for_timeout(80); k.type('Giraffe'); k.press('Enter'); k.type('giraffe text'); p.wait_for_timeout(500); eq('a new note is never readable on disk', [p.evaluate("()=>/giraffe/i.test(window.wrote)"), p.evaluate("()=>window.wrote.length>100")], [False, True])
    p.evaluate("()=>{olaimark.app.lock.active=Date.now()-99*60000;olaimark.lock()}"); p.wait_for_timeout(5500); eq('with the lock off, it never locks by itself', [p.is_hidden('#veil'), p.evaluate("()=>olaimark.app.lock.open")], [True, True])
    p.wait_for_timeout(100); p.screenshot(path=OUT / 'encrypted.png')
    p = reopen(); k = p.keyboard; eq('opens by itself after quitting', [p.is_hidden('#veil'), len(p.evaluate(ALL)), 'giraffe text' in str(p.evaluate(ALL)), 'giraffe' in p.evaluate(FILES)], [True, n + 1, True, False])
    prefs(); p.screenshot(path=OUT / 'sec-off.png'); eq('settings fit', p.evaluate("()=>{const e=document.querySelector('.pane');return e.scrollWidth<=e.clientWidth}"))
    p.evaluate("()=>{document.querySelector('.pane').scrollTop=9999}"); p.screenshot(path=OUT / 'sec-off2.png')

    # ---- Turn the lock on: only with the key, and then the Mac keeps nothing
    p.click('#applock'); p.wait_for_selector('text=Turn on the lock?'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'lock-on.png'); p.keyboard.press('Escape'); p.wait_for_timeout(80); eq('cancelling changes nothing', [S('appLock'), CHAIN(), p.is_checked('#applock')], ['off', 1, False])
    p.click('#applock'); p.fill('dialog input.key', 'K' + 'B' * 31); k.press('Enter'); p.wait_for_timeout(80); eq('not with a wrong key', [p.inner_text('.why'), S('appLock')], ['That isn’t the key for these notes.', 'off'])
    p.fill('dialog input.key', key); k.press('Enter'); p.wait_for_selector('text=The lock is on'); eq('the key has left the Keychain', [S('appLock'), CHAIN(), p.is_checked('#applock'), S('lockAfter')], ['on', 0, True, 5]); p.wait_for_timeout(80); p.screenshot(path=OUT / 'sec-on.png'); k.press('Escape')
    p.click('[data-path] >> text=House move'); p.click('#doc'); k.press('Control+End'); k.type(' zebra'); p.wait_for_timeout(800)
    k.press('Control+f'); k.type('zebra'); k.press('Control+l'); p.wait_for_selector('#veil .box'); p.wait_for_timeout(100); p.screenshot(path=OUT / 'veil.png')
    html = p.evaluate("()=>document.documentElement.outerHTML+[...document.querySelectorAll('input,textarea')].map(x=>x.value).join()"); eq('nothing readable left on the page', any(x in html for x in ('zebra', 'kettle', 'House move')), False)
    eq('nor in the app', p.evaluate("()=>{const a=olaimark.app;const s=JSON.stringify([[...a.lib.notes.values()],a.editor.blocks,a.editor.undoStack,a.editor.redoStack,a.editor.copied,a.lib.cur,[...a.spell.known.keys()]]);return /zebra|kettle|House move/.test(s)}"), False)
    p.evaluate("()=>{olaimark.command('new');olaimark.command('settings')}"); k.press('Control+n'); p.wait_for_timeout(60); eq('commands do nothing while locked', p.evaluate("()=>[!!document.querySelector('dialog'),!!olaimark.app.lib.cur]"), [False, False])
    p.fill('#veil input', key[:-1]); k.press('Enter'); p.wait_for_timeout(60); eq('a short key is explained', 'This has 31' in p.inner_text('#veil .why'))
    p.fill('#veil input', 'K' + 'B' * 31); k.press('Enter'); p.wait_for_timeout(60); eq('a wrong key is refused', p.inner_text('#veil .why'), 'That isn’t the key for these notes.')
    p.evaluate("()=>{const h=olaimark.app.host,c=h.call.bind(h),r=olaimark.app.lib.root.path;h.call=(n,a)=>n==='pickFolder'?Promise.resolve({path:r}):c(n,a)}"); p.click('#veil .other'); p.wait_for_timeout(100); eq('choosing the same folder opens nothing', [p.is_visible('#veil .box'), p.evaluate("()=>olaimark.app.lock.open")], [True, False])
    p.fill('#veil input', key); k.press('Enter'); p.wait_for_timeout(400); eq('the right key reopens the same note', [p.input_value('#title'), 'zebra' in p.inner_text('#doc'), p.is_hidden('#veil'), CHAIN()], ['House move', True, True, 0])
    p.evaluate("()=>{olaimark.app.lock.active=Date.now()-4*60000}"); p.wait_for_timeout(5500); eq('not locked after 4 minutes', p.is_hidden('#veil'))
    p.evaluate("()=>{olaimark.app.lock.active=Date.now()-6*60000}"); p.wait_for_selector('#veil .box', timeout=8000); eq('locked after 5', True); p.fill('#veil input', key); k.press('Enter'); p.wait_for_timeout(300)
    p.evaluate("()=>{olaimark.app.settings.set('lockAfter',15);olaimark.app.lock.active=Date.now()-6*60000}"); p.wait_for_timeout(5500); eq('the time can be changed', p.is_hidden('#veil')); p.evaluate("()=>olaimark.lock()"); p.wait_for_selector('#veil .box'); eq('locks when the Mac sleeps', True)
    p = reopen(); k = p.keyboard; eq('asks for the key after quitting', [p.is_visible('#veil .box'), 'zebra' in str(p.evaluate(ALL))], [True, False])
    saved = p.evaluate("()=>{const h=olaimark.app.host;olaimark.app.settings.values.appLock='off';return olaimark.app.settings.store()}"); p = reopen(); k = p.keyboard; eq('changing the settings file doesn’t get round it', [p.is_visible('#veil .box'), p.evaluate("()=>olaimark.app.lock.open")], [True, False]); p.evaluate("()=>{olaimark.app.settings.values.appLock='on'}")
    p.fill('#veil input', key); k.press('Enter'); p.wait_for_timeout(400)

    # ---- Remove the lock: only with the key. The files stay encrypted
    prefs(); p.click('#applock'); p.wait_for_selector('text=Remove the lock?'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'lock-off.png'); p.fill('dialog input.key', 'K' + 'C' * 31); k.press('Enter'); p.wait_for_timeout(80); eq('an open app is not enough to remove it', [S('appLock'), CHAIN()], ['on', 0])
    p.fill('dialog input.key', key); k.press('Enter'); p.wait_for_selector('text=still encrypted'); f = p.evaluate(FILES); eq('removed, and still encrypted', [S('appLock'), CHAIN(), '.md"' in f, 'zebra' in f], ['off', 1, False, False])
    # Check and change the key
    p.click('text=Check…'); p.fill('dialog input.key', key); k.press('Enter'); p.wait_for_selector('text=That’s the right key'); p.click('text=Change…'); p.click('dialog.ask .main'); p.wait_for_selector('.newkey'); key2 = '-'.join(p.locator('.newkey span').all_inner_texts()); p.click('text=I’ve saved it'); p.fill('dialog input.key', key2); k.press('Enter'); p.wait_for_selector('text=Key changed'); p.wait_for_timeout(100)
    eq('only the new key is kept', [CHAIN(), p.evaluate("()=>[...olaimark.app.host.chain][0]===olaimark.app.settings.get('keyId')"), p.evaluate("()=>{const i=olaimark.app.settings.get('keyId');return Object.values(olaimark.app.host.files()).every(t=>t.includes(i))}")], [1, True, True]); k.press('Escape'); k.press('Escape')
    p = reopen(); k = p.keyboard; eq('and opens by itself with it', [p.is_hidden('#veil'), 'zebra' in str(p.evaluate(ALL))], [True, True])

    # ---- A file from another app
    p.evaluate("()=>{olaimark.app.host.outside('From phone.md','hello from phone\\n');olaimark.changed()}"); p.wait_for_selector('text=1 note isn’t encrypted'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'loose.png'); p.click('.toast button'); p.click('dialog .main'); p.wait_for_selector('text=1 note encrypted'); eq('can be encrypted too', 'hello from phone' in p.evaluate(FILES), False)

    # ---- Another Mac, or a reinstall: same folder, no settings, empty Keychain
    files = p.evaluate("()=>[...olaimark.app.host.fs.files]"); old = p; now = p.evaluate(ALL)
    p = b.new_page(viewport={'width': 1280, 'height': 800}); k = p.keyboard; p.add_init_script(path=pathlib.Path(__file__).parent / 'out/preview.js'); p.add_init_script("(f=>{const h=window.olaimarkHost;h.saved={root:'/notes'};h.fs.files=new Map(f)})(" + __import__('json').dumps(files) + ")"); p.goto(old.url); p.wait_for_selector('body.ready'); p.wait_for_timeout(300)
    eq('a new Mac asks for the key', [p.is_visible('#veil .box'), 'this Mac will remember it' in p.inner_text('#veil')], [True, True]); p.screenshot(path=OUT / 'new-mac.png'); p.fill('#veil input', key2); k.press('Enter'); p.wait_for_timeout(500); eq('once, and everything is back', [p.is_hidden('#veil'), p.evaluate(ALL) == now, CHAIN(), S('encrypt'), S('appLock')], [True, True, 1, True, 'off'])
    p = reopen(); k = p.keyboard; eq('then opens by itself', [p.is_hidden('#veil'), p.evaluate(ALL) == now], [True, True])
    # macOS says no
    p.evaluate("()=>{const h=olaimark.app.host;h.denied=true}"); keep = p.evaluate("()=>{const h=olaimark.app.host;return{files:[...h.fs.files],saved:{...h.saved}}}"); q = b.new_page(); q.add_init_script(path=pathlib.Path(__file__).parent / 'out/preview.js'); q.add_init_script("(k=>{const h=window.olaimarkHost;h.saved=k.saved;h.fs.files=new Map(k.files);const c=h.call.bind(h);h.call=async(n,a)=>{if(n==='keyLoad'){await new Promise(r=>setTimeout(r,1500));h.denied=true}return c(n,a)}})(" + __import__('json').dumps(keep) + ")"); q.goto(p.url); q.wait_for_selector('text=Always Allow'); q.screenshot(path=OUT / 'waiting.png'); q.wait_for_selector('#veil input'); eq('if the Keychain refuses, your own key still works', 'wasn’t allowed' in q.inner_text('#veil')); q.fill('#veil input', key2); q.keyboard.press('Enter'); q.wait_for_timeout(500); eq('and then it asks each time', [q.is_hidden('#veil'), q.evaluate("()=>olaimark.app.settings.get('appLock')")], [True, 'on']); q.close()

    # ---- Stop encrypting
    prefs(); p.click('text=Stop…'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'stop.png'); p.fill('dialog input.key', key); k.press('Enter'); p.wait_for_timeout(80); eq('not with the old key', 'isn’t the key' in p.inner_text('.why')); p.fill('dialog input.key', key2); k.press('Enter'); p.wait_for_selector('text=ordinary files again')
    f = p.evaluate(FILES); eq('every note is back, in ordinary files', [p.evaluate(ALL) == now, '.olai"' in f, 'zebra' in f, CHAIN(), S('keyId'), S('encrypt')], [True, False, True, 0, '', False]); k.press('Escape'); p.click('[data-path] >> text=House move'); p.click('#doc'); k.press('Control+End'); k.type(' emu'); p.wait_for_timeout(800); eq('and writing goes on', 'emu' in p.evaluate(FILES))

    # ---- Coming from version 2
    p = page(b, {'theme': 'light', 'keyId': 'idabc'}); eq('a key with nothing encrypted is not in the way', [p.is_visible('#veil .box'), S('appLock')], [False, 'off'])
    k = p.keyboard; p.click('#side [aria-label="Your notes aren’t encrypted"]'); p.click('dialog .main'); p.wait_for_selector('text=You already have a key'); p.wait_for_timeout(80); p.screenshot(path=OUT / 'old-key.png'); p.click('button:has-text("Get a new key")'); p.wait_for_selector('.newkey'); key = '-'.join(p.locator('.newkey span').all_inner_texts()); p.click('text=I’ve saved it'); p.fill('dialog input.key', key); k.press('Enter'); p.click('button:has-text("Ask each time")'); p.wait_for_selector('text=notes encrypted'); eq('a lost one can be replaced', [S('appLock'), CHAIN()], ['on', 0])
    p.evaluate("()=>{const v=olaimark.app.settings.values;v.appLock='';}"); p = reopen(); eq('version 2 notes that were locked still lock', [p.is_visible('#veil .box'), S('appLock')], [True, 'on']); p.screenshot(path=OUT / 'veil-light.png')
    # Page width
    p = page(b, {'theme': 'light'}); w = lambda: p.evaluate("()=>document.querySelector('#doc').getBoundingClientRect().width"); a = w(); p.keyboard.press('Control+\\'); p.wait_for_timeout(100); eq('the page fills the space when the panels are hidden', w() > a + 450)
    b.close()
print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
