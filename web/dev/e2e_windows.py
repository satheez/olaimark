"""The interface as the Windows app runs it: messages through chrome.webview, Windows wording.
The pretend Mac (memory-host.js) answers behind a stand-in for WebView2's message channel."""
import json, pathlib, sys, urllib.parse
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).parent
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots')
fails = []
def eq(name, got, want=True):
    ok = got == want
    print(('ok  ' if ok else 'FAIL') + ' ' + name + ('' if ok else f'  got {got!r}'))
    if not ok: fails.append(name)

WEBVIEW = """
Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });
(() => {
  const listeners = [];
  window.sent = [];
  window.chrome = { webview: {
    addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
    postMessage(m) {
      window.sent.push(m.name);
      const h = window.olaimarkHost, args = JSON.parse(m.args);
      Promise.resolve().then(() => h.call(m.name, args)).then(
        (value) => listeners.forEach((fn) => fn({ data: { id: m.id, value: JSON.parse(JSON.stringify(value ?? {})) } })),
        (e) => listeners.forEach((fn) => fn({ data: { id: m.id, error: e.message } })));
    },
  } };
})();
"""
with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = b.new_page(viewport={'width': 1280, 'height': 800})
    p.on('pageerror', lambda e: print('ERROR', e))
    p.add_init_script(path=here / 'out/preview.js')
    p.add_init_script(WEBVIEW)
    p.goto((here / '../dist/index.html').resolve().as_uri() + '?s=' + urllib.parse.quote(json.dumps({'theme': 'light'})))
    p.wait_for_selector('body.ready', timeout=8000); p.wait_for_timeout(400)
    eq('starts through the Windows channel', [p.evaluate("()=>window.sent.includes('info')"), p.evaluate("()=>window.sent.includes('scan')")], [True, True])
    eq('no room kept for Mac window buttons', p.evaluate("()=>document.body.classList.contains('mac')"), False)
    eq('notes are listed', p.locator('.nt').count() > 3)
    p.click('[data-path] >> text=House move', button='right'); p.wait_for_timeout(100)
    eq('Windows names in menus', [p.is_visible('text=Show in File Explorer'), p.locator('text=Show in Finder').count()], [True, 0]); p.keyboard.press('Escape')
    p.evaluate("()=>olaimark.app.openPrefs('look')"); p.wait_for_timeout(100); eq('theme follows Windows', p.is_visible('text=Match Windows'))
    p.evaluate("()=>olaimark.app.openPrefs('keys')"); p.wait_for_timeout(100); eq('shortcuts say Ctrl', [p.locator('text=Ctrl+N').count() > 0, p.locator('text=⌘N').count()], [True, 0]); p.screenshot(path=OUT / 'windows-keys.png'); p.keyboard.press('Escape')
    p.wait_for_function("()=>!document.querySelector('dialog[open]')", timeout=5000)
    cur = p.evaluate("()=>olaimark.app.lib.cur && olaimark.app.lib.cur.path")
    p.keyboard.press('Control+n')
    p.wait_for_function("(c)=>olaimark.app.lib.cur && olaimark.app.lib.cur.path!==c && document.activeElement && document.activeElement.isContentEditable!==undefined", arg=cur, timeout=5000)
    p.wait_for_timeout(300); p.click('#title'); p.keyboard.type('From Windows'); p.keyboard.press('Enter'); p.keyboard.type('written on Windows')
    try:
        p.wait_for_function("()=>window.sent.includes('write') && JSON.stringify([...window.olaimarkHost.fs.files.keys()]).includes('From Windows')", timeout=15000)
    except Exception:
        print('  debug:', p.evaluate("()=>JSON.stringify({sent: window.sent.slice(-12), active: document.activeElement && (document.activeElement.id || document.activeElement.tagName), title: document.querySelector('#title').value, cur: olaimark.app.lib.cur && olaimark.app.lib.cur.path, files: [...window.olaimarkHost.fs.files.keys()].slice(-5)})"))
    eq('writing saves through the channel', [p.evaluate("()=>window.sent.includes('write')"), 'From Windows' in p.evaluate("()=>JSON.stringify([...window.olaimarkHost.fs.files.keys()])")], [True, True])
    p.evaluate("()=>olaimark.app.openPrefs('lock')"); p.wait_for_timeout(100); p.click('text=Encrypt…'); p.wait_for_selector('text=Encrypt your notes?'); p.click('dialog.ask .main'); p.wait_for_selector('.newkey')
    key = '-'.join(p.locator('.newkey span').all_inner_texts()); p.click('text=I’ve saved it'); p.fill('dialog input.key', key); p.keyboard.press('Enter'); p.wait_for_selector('text=Should Olaimark ask'); p.wait_for_timeout(100)
    eq('Windows names for the key store', 'Windows Credential Manager' in p.inner_text('dialog.ask'))
    p.screenshot(path=OUT / 'windows-lock.png')
    b.close()
print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
