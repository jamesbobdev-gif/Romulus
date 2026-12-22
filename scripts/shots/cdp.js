/* A small Chrome DevTools Protocol client for scripts/shots.js: one WebSocket to one page, commands as
   promises, events to listeners. Uses Node's own WebSocket and fetch (Node 22), so there is nothing to install. */
'use strict';

// the app's page among what the DevTools port lists → its WebSocket address
async function findPage(port, isPage, timeoutMs) {
  const until = Date.now() + (timeoutMs || 20000);
  let last = '';
  for (;;) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const hit = list.find((t) => t.type === 'page' && isPage(t.url));
      if (hit) return hit.webSocketDebuggerUrl;
      last = 'open pages: ' + (list.map((t) => t.url).join(', ') || 'none');
    } catch (e) { last = String(e && e.message || e); }
    if (Date.now() > until) throw new Error('the app\'s page did not open (' + last + ')');
    await new Promise((r) => setTimeout(r, 200));
  }
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const waiting = new Map(), listeners = new Map();
    let next = 0, closed = false;
    const api = {
      send(method, params) {
        if (closed) return Promise.reject(new Error('the app closed (' + method + ')'));
        const id = ++next;
        return new Promise((done, fail) => {
          // an answer that never comes (a page that stopped drawing, a box the app is showing) is an error with a name, not a hang
          const timer = setTimeout(() => { waiting.delete(id); fail(new Error('no answer from the page in 30 seconds (' + method + ')')); }, 30000);
          waiting.set(id, { done: (v) => { clearTimeout(timer); done(v); }, fail: (e) => { clearTimeout(timer); fail(e); }, method });
          ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
      },
      on(event, fn) { if (!listeners.has(event)) listeners.set(event, []); listeners.get(event).push(fn); },
      close() { closed = true; try { ws.close(); } catch (e) {} },
    };
    ws.addEventListener('open', () => resolve(api));
    ws.addEventListener('error', () => { if (!next) reject(new Error('could not connect to the app\'s DevTools port')); });
    ws.addEventListener('close', () => {
      closed = true;
      for (const w of waiting.values()) w.fail(new Error('the app closed (' + w.method + ')'));
      waiting.clear();
    });
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id) {
        const w = waiting.get(msg.id); if (!w) return;
        waiting.delete(msg.id);
        if (msg.error) w.fail(new Error(w.method + ': ' + msg.error.message)); else w.done(msg.result);
        return;
      }
      for (const fn of listeners.get(msg.method) || []) { try { fn(msg.params); } catch (e) { console.error(e); } }
    });
  });
}

module.exports = { findPage, connect };
