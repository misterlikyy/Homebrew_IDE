/* Only in debug builds: scripts/rust-electron.cjs drives the window through this connection. */
(() => {
  const socket = new WebSocket('ws://127.0.0.1:' + "__PORT__"), queue = [], waiting = new Map(); let count = 0;
  const send = message => { const text = JSON.stringify(message); if (socket.readyState === 1) socket.send(text); else queue.push(text); };
  let ready; const opened = new Promise(resolve => { ready = resolve; });
  const real = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__), replaced = new Set();
  const invoke = (command, payload, ...rest) => {
    if (command !== 'call') return real(command, payload, ...rest);
    if (!replaced.has(payload.name)) return real(command, payload, ...rest);
    return new Promise((resolve, reject) => { const id = ++count; waiting.set(id, { resolve, reject }); send({ t: 'call', id, name: payload.name, args: payload.args }); });
  };
  window.__ideInvoke = invoke;
  const text = error => String(error?.stack && error?.message ? error.message + '\n' + error.stack : error);
  addEventListener('error', event => send({ t: 'problem', text: event.message + ' ' + event.filename + ':' + event.lineno }));
  addEventListener('unhandledrejection', event => send({ t: 'problem', text: text(event.reason) }));
  const consoleError = console.error; console.error = (...args) => { send({ t: 'problem', text: args.map(text).join(' ') }); consoleError(...args); };
  socket.onopen = () => { send({ t: 'hello', window: "__WINDOW__" }); queue.splice(0).forEach(item => socket.send(item)); };
  const load = new Promise(resolve => addEventListener('load', resolve));
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.t === 'replace') { replaced.clear(); message.names.forEach(name => replaced.add(name)); if (message.first) { await load; send({ t: 'ready' }); ready(); } }
    else if (message.t === 'event') window.__ide.event(message.name, message.value);
    else if (message.t === 'result') { const call = waiting.get(message.id); waiting.delete(message.id); message.error ? call.reject(Error(message.error)) : call.resolve(message.value); }
    else if (message.t === 'run') {
      await opened;
      try { const value = await (0, eval)(message.code); send({ t: 'done', id: message.id, value: value === undefined ? null : value }); }
      catch (error) { send({ t: 'done', id: message.id, error: text(error) }); }
    }
  };
})();
