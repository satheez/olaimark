// The app around the interface, reached by messages: the Mac app (mac/Sources/Olaimark/Bridge.swift)
// or the Windows app (windows/Olaimark/Bridge.cs). In a plain browser, web/dev/memory-host.js stands in.
const mac = window.webkit?.messageHandlers?.olaimark;
const win = window.chrome?.webview;

const waiting = new Map();
let next = 0;
win?.addEventListener('message', (e) => {
  const m = e.data;
  const w = waiting.get(m?.id);
  if (!w) return;
  waiting.delete(m.id);
  if (typeof m.error === 'string') w.reject(new Error(m.error)); else w.resolve(m.value);
});

export const native = !!(mac || win);
export const platform = mac ? 'mac' : win ? 'windows' : 'browser';
export const host = mac
  ? {
    async call(name, args = {}) {
      try { return await mac.postMessage({ name, args: JSON.stringify(args) }).then((r) => JSON.parse(r)); } catch (e) {
        throw new Error(typeof e === 'string' ? e : e?.message || 'Something went wrong');
      }
    },
  }
  : win
    ? {
      call(name, args = {}) {
        return new Promise((resolve, reject) => {
          const id = ++next;
          waiting.set(id, { resolve, reject });
          win.postMessage({ id, name, args: JSON.stringify(args) });
        });
      },
    }
    : window.olaimarkHost;
