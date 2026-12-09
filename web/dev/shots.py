"""Opens the preview in Chromium and takes pictures. python3 dev/shots.py OUTDIR"""
import json, pathlib, sys, urllib.parse
from playwright.sync_api import sync_playwright
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.'); here = pathlib.Path(__file__).parent
url = (here / '../dist/index.html').resolve().as_uri()
aff = pathlib.Path('/usr/share/hunspell/en_US.aff').read_text(); dic = pathlib.Path('/usr/share/hunspell/en_US.dic').read_text()
def page(b, s=None, q='', size=(1280, 800)):
    p = b.new_page(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=1.5)
    p.on('console', lambda m: print('console', m.type, m.text) if m.type in ('error', 'warning') else None)
    p.on('pageerror', lambda e: print('ERROR', e))
    p.add_init_script('window.olaimarkDictionaries=' + json.dumps({'english': {'aff': aff, 'dic': dic}}))
    p.add_init_script(path=here / 'out/preview.js')
    p.goto(url + '?s=' + urllib.parse.quote(json.dumps(s or {})) + q); p.wait_for_selector('body.ready', timeout=5000); p.wait_for_timeout(500)
    return p
if __name__ == '__main__':
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        p = page(b, {'theme': 'light'}); p.screenshot(path=out / 'light.png')
        p = page(b, {'theme': 'dark'}); p.screenshot(path=out / 'dark.png')
        p = page(b, {'theme': 'light'}, '&first=1'); p.screenshot(path=out / 'hello.png')
        for t, pages in (('light', ['storage', 'look', 'spelling', 'list']), ('dark', ['storage', 'writing', 'keys', 'about'])):
            p = page(b, {'theme': t})
            for n in pages:
                p.evaluate("n=>{const a=olaimark.app;document.querySelector('dialog.prefs')?.go(n)??a.command(n==='storage'?'folder':'settings')}", n)
                p.wait_for_timeout(150)
                p.evaluate("n=>document.querySelector('dialog.prefs').go(n)", n)
                p.screenshot(path=out / f'prefs-{n}.png')
        b.close()
