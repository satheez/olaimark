"""The pictures in the README and the guides, from the sample notes. python3 dev/readme-shots.py"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shots import page
from playwright.sync_api import sync_playwright
OUT = pathlib.Path(__file__).parent / '../../docs/images'; OUT.mkdir(parents=True, exist_ok=True)
SIZE = (1440, 900)
def shot(p, name): p.wait_for_timeout(250); p.screenshot(path=OUT / f'{name}.png')
with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = page(b, {'theme': 'light'}, '&service=iCloud Drive', size=SIZE); shot(p, 'light')
    p = page(b, {'theme': 'dark', 'accent': 'violet'}, '&service=Dropbox', size=SIZE); p.click('[data-path="Family/மளிகைப் பட்டியல்.md"]'); shot(p, 'dark')
    p = page(b, {'theme': 'light', 'accent': 'indigo'}, size=SIZE); p.click('[data-path="Work/Monday call.md"]'); p.keyboard.press('Control+p'); p.keyboard.type('re'); shot(p, 'quick-open')
    p = page(b, {'theme': 'light'}, '&service=OneDrive', size=SIZE); p.click('[data-scope=":tag:home"]'); shot(p, 'tags')
    p = page(b, {'theme': 'dark'}, size=SIZE); p.evaluate("()=>olaimark.app.openPrefs('look')"); shot(p, 'settings')
    # Encryption, with a key made the way a person would
    p = page(b, {'theme': 'light'}, '&service=iCloud Drive', size=SIZE); k = p.keyboard
    p.click('#side [aria-label="Your notes aren’t encrypted"]'); shot(p, 'encrypt-offer'); p.click('dialog .main'); p.wait_for_selector('.newkey'); shot(p, 'new-key')
    key = '-'.join(p.locator('.newkey span').all_inner_texts()); p.click('text=I’ve saved it'); p.fill('dialog input.key', key); k.press('Enter')
    p.wait_for_selector('text=Should Olaimark ask'); shot(p, 'lock-choice'); p.click('button:has-text("Just open")'); p.wait_for_selector('text=notes encrypted'); p.wait_for_timeout(4200)
    p.evaluate("()=>olaimark.app.openPrefs('lock')"); shot(p, 'security')
    p.click('#applock'); p.fill('dialog input.key', key); k.press('Enter'); p.wait_for_selector('text=The lock is on'); p.wait_for_timeout(4200); k.press('Escape')
    k.press('Control+l'); p.wait_for_selector('#veil .box'); shot(p, 'locked')
    b.close()
print('Saved in docs/images')
