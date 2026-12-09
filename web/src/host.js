// The Mac side of the app, reached by messages. See mac/Sources/Olaimark/Bridge.swift.
const port = window.webkit?.messageHandlers?.olaimark;

export const native = !!port;
export const host = port
  ? {
    async call(name, args = {}) {
      try { return await port.postMessage({ name, args: JSON.stringify(args) }).then((r) => JSON.parse(r)); } catch (e) {
        throw new Error(typeof e === 'string' ? e : e?.message || 'Something went wrong');
      }
    },
  }
  : window.olaimarkHost;
