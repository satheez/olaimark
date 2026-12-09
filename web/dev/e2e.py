"""Drives the real interface in Chromium. python3 dev/e2e.py"""
import random, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shots import page
from playwright.sync_api import sync_playwright
fails = []
def eq(name, got, want):
    ok = got == want
    if not ok: fails.append(name)
    print('ok  ' if ok else 'FAIL', name, '' if ok else f'\n   got  {got!r}\n   want {want!r}')
SRC = "async()=>{const a=olaimark.app;await a.lib.save();return a.lib.cur.note?a.host.files()[a.lib.cur.note.path]:null}"
with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = page(b, {'theme': 'light', 'saveDelay': 100}, '&empty=1')
    k = p.keyboard
    n = [0]
    def fresh(opts=None):
        n[0] += 1
        p.evaluate("()=>olaimark.command('new')"); p.wait_for_timeout(60)
        k.type(f'T{n[0]}'); k.press('Enter')
    def src(): return p.evaluate(SRC)
    def state(): return p.evaluate("()=>{const e=olaimark.app.editor,s=e.sel();return [s.f.b,s.f.o]}")

    fresh(); k.type('Hello world'); eq('plain typing', src(), 'Hello world\n')
    eq('file named by title', p.evaluate("()=>olaimark.app.lib.cur.note.path"), 'T1.md')
    fresh(); k.type('- one'); k.press('Enter'); k.type('two'); k.press('Enter'); k.press('Tab'); k.type('sub'); k.press('Enter'); k.press('Enter'); k.type('three'); k.press('Enter'); k.press('Enter'); k.type('end')
    eq('bullets, nesting, leaving the list', src(), '- one\n- two\n  - sub\n- three\n\nend\n')
    fresh(); k.type('1. a'); k.press('Enter'); k.type('b'); k.press('Enter'); k.type('c'); k.press('ArrowUp'); k.press('Backspace'); k.press('Backspace'); k.press('Backspace')
    eq('numbers close up when one goes', src(), '1. a\n2. c\n')
    fresh(); k.type('5. a'); k.press('Enter'); k.type('b'); eq('start at five', src(), '5. a\n6. b\n')
    eq('shown number', p.evaluate("()=>document.querySelectorAll('#doc .b')[1].dataset.n"), '6.')
    fresh(); k.type('[] milk'); k.press('Enter'); k.type('eggs'); k.press('Control+Enter'); eq('checklist', src(), '- [ ] milk\n- [x] eggs\n')
    bx = p.evaluate("()=>{const r=document.querySelector('#doc .b').getBoundingClientRect();return [r.left,r.top+r.height/2]}")
    p.mouse.click(bx[0] + 14, bx[1]); eq('click a checkbox', src(), '- [x] milk\n- [x] eggs\n')
    fresh(); k.type('# Head'); k.press('Enter'); k.type('body'); k.press('Enter'); k.type('> said'); eq('heading and quote', src(), '# Head\n\nbody\n\n> said\n')
    fresh(); k.type('a'); k.press('Enter'); k.type('---'); k.press('Enter'); k.type('b'); eq('divider', src(), 'a\n\n---\n\nb\n')
    k.press('Home'); k.press('Backspace'); eq('backspace removes divider', src(), 'a\n\nb\n')
    k.press('Backspace'); eq('backspace joins', src(), 'ab\n')
    k.press('Control+z'); eq('undo join', src(), 'a\n\nb\n'); k.press('Control+Shift+z'); eq('redo join', src(), 'ab\n')
    fresh(); k.type('x '); k.press('Control+b'); k.type('bold'); k.press('Control+b'); k.type(' y'); eq('bold while typing', src(), 'x **bold** y\n')
    fresh(); k.type('say **hi** now'); eq('**bold** typed', src(), 'say **hi** now\n'); eq('is real bold', p.evaluate("()=>document.querySelector('#doc strong').textContent"), 'hi')
    k.type(' 2*3*4 snake_case_x'); eq('maths is left alone', p.evaluate("()=>document.querySelectorAll('#doc em').length"), 0)
    fresh(); k.type('one two three')
    for _ in range(5): k.press('Shift+ArrowLeft')
    k.press('Control+i'); k.press('Control+Shift+h'); eq('styles on a selection', src(), 'one two *==three==*\n')
    fresh(); k.type('one'); k.press('Enter'); k.type('two'); k.press('Enter'); k.type('three'); k.press('Shift+ArrowUp'); k.press('Shift+ArrowUp'); k.type('X'); eq('type over several lines', src(), 'oneX\n')
    fresh(); k.type('one'); k.press('Enter'); k.type('two'); k.press('Control+a'); k.press('Backspace'); k.type('z'); eq('select all, delete, type', src(), 'z\n')
    fresh(); k.type('a'); k.press('Shift+Enter'); k.type('b'); eq('soft line', src(), 'a  \nb\n')
    k.press('Shift+Enter'); k.press('Shift+Enter'); k.type('c'); eq('two soft lines make a paragraph', src(), 'a  \nb\n\nc\n')
    fresh(); k.type('a'); k.press('Enter'); k.press('Enter'); k.type('b'); eq('empty line is kept', src(), 'a\n\n\nb\n')
    fresh(); k.type('```'); k.press('Enter'); k.type('let a'); k.press('Enter'); k.type('b'); k.press('Enter'); k.press('Enter'); k.type('after'); eq('code block', src(), '```\nlet a\nb\n```\n\nafter\n')
    fresh(); k.type('- c'); k.press('Enter'); k.type('a'); k.press('Enter'); k.type('b'); p.evaluate("()=>olaimark.app.editor.sort('az')"); eq('sort a list', src(), '- a\n- b\n- c\n')
    k.press('Alt+ArrowUp'); eq('move line up', src(), '- b\n- a\n- c\n')
    fresh(); k.type('visit site'); 
    for _ in range(4): k.press('Shift+ArrowLeft')
    k.press('Control+k'); k.type('example.com/a b'); k.press('Enter'); k.type(' now'); eq('link', src(), 'visit [site](https://example.com/a%20b) now\n')
    # Input methods: what a Tamil keyboard sends
    fresh(); cdp = p.context.new_cdp_session(p)
    for t in ['த', 'தம', 'தமி', 'தமிழ']: cdp.send('Input.imeSetComposition', {'text': t, 'selectionStart': len(t), 'selectionEnd': len(t)})
    cdp.send('Input.insertText', {'text': 'தமிழ்'}); p.wait_for_timeout(30); k.type(' ok'); eq('composed Tamil', src(), 'தமிழ் ok\n')
    k.press('Enter'); k.press('Control+b'); cdp.send('Input.imeSetComposition', {'text': 'அ', 'selectionStart': 1, 'selectionEnd': 1}); cdp.send('Input.insertText', {'text': 'ஆ'}); p.wait_for_timeout(30); eq('composed in bold', src(), 'தமிழ் ok\n\n**ஆ**\n')
    # Paste
    def paste(html, text): p.evaluate("([h,t])=>{const d=new DataTransfer();if(h)d.setData('text/html',h);d.setData('text/plain',t);document.querySelector('#doc').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}", [html, text])
    fresh(); paste('<meta charset=utf-8><b style="font-weight:normal"><h2>Plan</h2><p>Some <span style="font-weight:700">bold</span> <a href="https://x.y">l</a><script>alert(1)</script></p><ul><li><p>a</p><ul><li>b</li></ul></li><li>c</li></ul><ol start=3><li>d</li></ol></b>', 'x')
    eq('rich paste', src(), '## Plan\n\nSome **bold** [l](https://x.y)\n\n- a\n  - b\n- c\n\n3. d\n')
    fresh(); paste('', 'Shop\n- milk\n- **eggs**'); eq('text paste', src(), 'Shop\n\n- milk\n- \\*\\*eggs\\*\\*\n')
    fresh(); k.type('abc'); k.press('ArrowLeft'); paste('', 'X\nY'); eq('paste in the middle', src(), 'abX\n\nYc\n')
    # Find and replace
    fresh(); k.type('cat Cat'); k.press('Enter'); k.type('cat'); k.press('Control+f'); k.type('cat'); eq('find', p.inner_text('.findbar .n')[-4:], 'of 3')
    p.evaluate("()=>olaimark.command('replace')"); p.fill('[aria-label="Replace with"]', 'dog'); p.click('text=Replace all'); eq('replace all', src(), 'dog dog\n\ndog\n'); k.press('Escape')
    # Titles
    fresh(); k.type('body'); src(); p.click('#title'); k.press('End'); k.type(' new/name'); k.press('Enter'); p.wait_for_timeout(80); eq('rename by title', p.evaluate("()=>olaimark.app.lib.cur.note.path").endswith(' new-name.md'), True)
    # Spelling
    fresh(); k.type('This is teh end of it. '); p.wait_for_timeout(900)
    eq('misspelling found', p.evaluate("()=>olaimark.app.spell.found.map(x=>x.w)"), ['teh'])
    r = p.evaluate("()=>{const r=olaimark.app.editor.range(0,9,10).getBoundingClientRect();return [r.left+2,r.top+8]}")
    p.mouse.click(r[0], r[1], button='right'); p.wait_for_timeout(150); items = p.locator('.menu .fix').all_inner_texts(); print('    suggestions', items)
    p.screenshot(path='/tmp/shots/spell.png'); p.locator('.menu .mi', has_text='the').first.click(); w = src(); eq('suggestion applied', w.startswith('This is teh') , False)
    # Errors stay visible and nothing is lost
    fresh(); k.type('keep me'); src(); p.evaluate("()=>{olaimark.app.host.fail='The disk is full.'}"); k.type('!'); p.wait_for_timeout(400); eq('failed save is shown', 'Not saved' in p.inner_text('.status'), True)
    p.evaluate("()=>{olaimark.app.host.fail=null}"); eq('then saved', src(), 'keep me!\n')

    # Random keys: the page and the document must always agree, and reopen the same.
    KEYS = ['Enter', 'Enter', 'Backspace', 'Backspace', 'Delete', 'Tab', 'Shift+Tab', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Shift+ArrowLeft', 'Shift+ArrowUp', 'Shift+ArrowDown', 'Control+b', 'Control+i', 'Control+e', 'Control+z', 'Control+Shift+z', 'Shift+Enter', 'Control+Shift+Digit7', 'Control+Shift+Digit8', 'Control+Shift+Digit9', 'Control+Enter', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Control+Alt+Digit1', 'Control+Backspace', 'Control+Shift+ArrowLeft', 'Control+x', 'Control+v']
    TEXT = ['word ', 'கடை ', '- ', '1. ', '# ', '**b** ', 'x', '.', '> ', '[] ', '`c` ', '---', '```', ' ']
    CHECK = """()=>{const e=olaimark.app.editor;const dom=[...e.root.children].map(x=>x.dataset.t==='hr'?[]:e.readRuns(x));
      const bad=[];if(dom.length!==e.blocks.length)bad.push('count '+dom.length+' '+e.blocks.length);
      e.blocks.forEach((b,i)=>{if(JSON.stringify(dom[i])!==JSON.stringify(b.runs))bad.push('block '+i+' '+JSON.stringify(dom[i])+' vs '+JSON.stringify(b.runs));if(e.root.children[i]?.dataset.t!==b.t)bad.push('type '+i)});
      if(!e.sel())bad.push('no selection');return bad}"""
    p.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    bad = 0
    for seed in range(40):
        rnd = random.Random(seed); fresh(); log = []
        for _ in range(70):
            if rnd.random() < .45: t = rnd.choice(TEXT); k.type(t); log.append(repr(t))
            else: t = rnd.choice(KEYS); k.press(t); log.append(t)
            if not p.evaluate("()=>olaimark.app.editor.hasFocus()"): p.evaluate("()=>olaimark.app.editor.focus()"); 
            c = p.evaluate(CHECK)
            if c: bad += 1; print('FUZZ', seed, c[:2], log[-8:]); break
    eq('random keys', bad, 0)
    b.close()
print('\nFAILED: ' + ', '.join(fails) if fails else '\nAll good')
sys.exit(1 if fails else 0)
