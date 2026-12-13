// Small pieces of interface: elements, menus, dialogs, messages.
import { icon } from './icons.js';

export const isMac = /Mac/.test(navigator.platform);

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

export const svg = (name, size) => { const t = document.createElement('template'); t.innerHTML = icon(name, size); return t.content.firstChild; };

const SIGNS = { mod: ['⌘', 'Ctrl+'], shift: ['⇧', 'Shift+'], alt: ['⌥', 'Alt+'], enter: ['↩', 'Enter'], up: ['↑', 'Up'], down: ['↓', 'Down'], del: ['⌫', 'Backspace'], tab: ['⇥', 'Tab'] };
export const keys = (s) => {
  const p = s.split(' ');
  if (isMac) p.sort((a, b) => ['alt', 'shift', 'mod'].indexOf(a) - ['alt', 'shift', 'mod'].indexOf(b) || 0);
  const mods = p.filter((x) => ['alt', 'shift', 'mod'].includes(x));
  const rest = p.filter((x) => !mods.includes(x));
  return [...mods, ...rest].map((x) => (SIGNS[x] ? SIGNS[x][isMac ? 0 : 1] : x.toUpperCase())).join('');
};

export const iconButton = (name, label, onclick, { key, cls = '', size = 18, keep = false } = {}) => h('button', {
  class: `ib ${cls}`, 'aria-label': label, title: key ? `${label}  ${keys(key)}` : label, onclick,
  onmousedown: keep ? (e) => e.preventDefault() : undefined,
}, svg(name, size));

// ---- Menus ----

let openMenu = null;
export function closeMenu() {
  if (!openMenu) return;
  const m = openMenu;
  openMenu = null;
  m.el.remove();
  m.back?.();
}

function place(el, at, gap = 5) {
  document.querySelector('dialog[open]:last-of-type')?.append(el) ?? document.body.append(el);
  const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  const w = el.offsetWidth;
  const hh = el.offsetHeight;
  let x = at.end ? r.right - w : r.left;
  let y = r.bottom + gap;
  if (y + hh > innerHeight - 8) y = r.top - gap - hh > 8 ? r.top - gap - hh : Math.max(8, innerHeight - hh - 8);
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

/** items: { label, icon, key, on, warn, off, run } | '-' | { head } */
export function menu(items, at, { focus = true } = {}) {
  const same = openMenu?.at === at && at instanceof Element;
  closeMenu();
  if (same) return;
  const before = document.activeElement;
  const list = items.filter(Boolean);
  const checks = list.some((i) => i.on !== undefined);
  const el = h('div', { class: 'menu scroll', role: 'menu' }, list.map((i) => {
    if (i === '-') return h('hr');
    if (i.head) return h('div', { class: 'mh' }, i.head);
    const b = h('button', {
      class: `mi ${i.warn ? 'warn' : ''} ${i.cls || ''}`, role: i.on === undefined ? 'menuitem' : 'menuitemradio', tabindex: '-1', disabled: !!i.off,
      'aria-checked': i.on === undefined ? undefined : String(!!i.on),
      onmousedown: (e) => e.preventDefault(),
      onclick: () => { openMenu.back = null; closeMenu(); before?.focus?.({ preventScroll: true }); i.run(); },
    }, i.icon && svg(i.icon, 16), h('span', {}, i.label), i.key && h('kbd', {}, keys(i.key)), checks && h('i', { style: 'width:15px' }, i.on ? svg('check', 15) : ''));
    return b;
  }));
  el.addEventListener('keydown', (e) => {
    const all = [...el.querySelectorAll('.mi:not(:disabled)')];
    const k = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') all[(k + 1) % all.length].focus();
    else if (e.key === 'ArrowUp') all[(k - 1 + all.length) % all.length].focus();
    else if (e.key === 'Home') all[0].focus();
    else if (e.key === 'End') all.at(-1).focus();
    else if (e.key === 'Escape' || e.key === 'Tab') closeMenu();
    else if (e.key.length === 1 && e.key !== ' ') all.find((b) => b.innerText.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  place(el, at);
  openMenu = { el, at, back: focus ? () => before?.focus?.({ preventScroll: true }) : null };
  if (focus) { el.tabIndex = -1; el.focus({ preventScroll: true }); }
}

export function popover(el, at, onclose) {
  closeMenu();
  place(el, at);
  openMenu = { el, at, back: onclose };
}

addEventListener('mousedown', (e) => { if (openMenu && !openMenu.el.contains(e.target) && !(openMenu.at instanceof Element && openMenu.at.contains(e.target))) { openMenu.back = null; closeMenu(); } }, true);
addEventListener('blur', () => closeMenu());
addEventListener('resize', () => closeMenu());

/** A list of choices under a place where someone is typing. The typing keeps the keyboard. */
export class Suggest {
  constructor() { this.el = h('div', { class: 'menu scroll suggest', role: 'listbox' }); this.items = []; this.k = 0; }
  get open() { return this.el.isConnected; }
  show(items, at) {
    this.items = items;
    if (!items.length) { this.hide(); return; }
    this.k = 0;
    this.el.replaceChildren(...items.map((i, k) => h('button', { class: 'mi', role: 'option', tabindex: '-1', onmousedown: (e) => { e.preventDefault(); this.pick(k); }, onmousemove: () => this.mark(k) }, i.icon && svg(i.icon, 15), h('span', {}, i.label), i.hint && h('kbd', {}, i.hint))));
    place(this.el, at);
    this.mark(0);
  }
  mark(k) {
    this.k = k;
    [...this.el.children].forEach((x, j) => { x.classList.toggle('at', j === k); x.setAttribute('aria-selected', String(j === k)); });
    this.el.children[k]?.scrollIntoView({ block: 'nearest' });
  }
  pick(k = this.k) { const i = this.items[k]; this.hide(); i?.run(); }
  hide() { this.el.remove(); }
  /** Returns true if it used the key. */
  key(e) {
    if (!this.open || e.isComposing) return false;
    const n = this.items.length;
    if (e.key === 'ArrowDown') this.mark((this.k + 1) % n);
    else if (e.key === 'ArrowUp') this.mark((this.k - 1 + n) % n);
    else if (e.key === 'Enter' || e.key === 'Tab') this.pick();
    else if (e.key === 'Escape') this.hide();
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
}

// ---- Dialogs ----

/** Resolves to the chosen button's value (or the text, with `input`), or null. */
/** A question in a dialog. With `choose` ({ label, options: [{ value, label }], value }) there is
 *  also a list to pick from, and the answer is { value, choice } instead of the typed text. */
export function ask({ title, text, input, placeholder, cancel = 'Cancel', actions, choose }) {
  closeMenu();
  const before = document.activeElement;
  return new Promise((done) => {
    const field = input !== undefined && h('input', { value: input, placeholder: placeholder || '', 'aria-label': title, spellcheck: 'false' });
    const list = choose && h('select', { 'aria-label': choose.label }, choose.options.map((o) => h('option', { value: o.value, selected: o.value === choose.value ? '' : undefined }, o.label)));
    const d = h('dialog', { class: 'ask', 'aria-label': title });
    let answer = null;
    d.append(h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); const main = actions.find((a) => a.main); answer = field ? field.value : main?.value ?? null; if (list) answer = { value: answer, choice: list.value }; d.close(); } },
      h('h2', {}, title), text && h('p', {}, text), field, list && h('label', { class: 'choose' }, h('span', {}, choose.label), list),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, cancel),
        actions.map((a) => h('button', { type: a.main ? 'submit' : 'button', class: `btn ${a.main ? 'main' : ''} ${a.warn ? 'warn' : ''}`, onclick: a.main ? undefined : () => { answer = a.value; d.close(); } }, a.label)))));
    d.addEventListener('close', () => { d.remove(); before?.focus?.({ preventScroll: true }); done(answer); });
    document.body.append(d);
    d.showModal();
    if (field) field.select(); else d.querySelector('[type=submit]')?.focus();
  });
}

const box = h('div', { id: 'toasts' });
export const clearToasts = () => box.replaceChildren();
export function toast(text, action, ms = action ? 8000 : 4000) {
  const el = h('div', { class: 'toast', role: 'status' }, h('span', {}, text), action && h('button', { onclick: () => { el.remove(); action.run(); } }, action.label));
  const home = document.querySelector('dialog[open]') || document.body;
  if (box.parentNode !== home) home.append(box);
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}
