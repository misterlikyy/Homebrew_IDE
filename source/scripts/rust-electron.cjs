/* Lets scripts/smoke.cjs, written for the Electron app, check the Rust app too:
   node scripts/rust-electron.cjs <debug build of the app>
   It stands in for the few parts of Electron that the check uses and talks to the windows of the real app. */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');

const program = path.resolve(process.argv[2]), root = path.resolve(__dirname, '..');
const windows = new Map(), handlers = new Map(), started = [], app = new EventEmitter();
let child, count = 0, profile;
const names = () => [...handlers.keys()];

class Window extends EventEmitter {
  constructor(id, socket) {
    super(); this.id = id; this.socket = socket; this.loading = true; this.pending = new Map(); this.webContents = this;
  }
  send(message, value) { this.socket.send(JSON.stringify(typeof message === 'string' ? { t: 'event', name: { 'serial:native:data': 'serial' }[message], value: { ...value, ...(value.data ? { data: [...value.data] } : {}) } } : message)); }
  isLoading() { return this.loading; } isDestroyed() { return !windows.has(this.id); }
  setBackgroundThrottling() {} destroy() { this.run("window.__ide.close()").catch(() => {}); windows.delete(this.id); }
  async capturePage() { return { toPNG: () => Buffer.alloc(0) }; }
  run(code) {
    const id = ++count;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject, code }); this.send({ t: 'run', id, code }); });
  }
  async executeJavaScript(code) {
    const before = new Set(windows.values()), result = await this.run(code);
    // Electron knows a new window at once. Here it has to connect first.
    if (/newWindow\(|popOut\(|openVisualization\(/.test(code)) {
      const start = Date.now(), opened = () => [...windows.values()].some(win => !before.has(win));
      while (!opened() && Date.now() - start < 30000) await new Promise(next => setTimeout(next, 25));
      if (Date.now() - start > 5000) console.error(`A window took ${Date.now() - start} ms to open: ${opened()}. Open: ${[...windows.keys()]}`);
    }
    return result;
  }
}
const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
server.on('connection', socket => {
  let win;
  socket.on('message', async data => {
    const message = JSON.parse(data);
    if (message.t === 'hello') {
      win = new Window(message.window, socket); win.webContents.id = message.window; windows.set(message.window, win);
      app.emit('web-contents-created', {}, win); win.send({ t: 'replace', names: names(), first: true });
    } else if (message.t === 'ready') { win.loading = false; win.emit('did-finish-load'); started.splice(0).forEach(next => next()); }
    else if (message.t === 'problem') win.emit('console-message', {}, 3, message.text);
    else if (message.t === 'done') { const { resolve, reject } = win.pending.get(message.id); win.pending.delete(message.id); message.error ? reject(Error(message.error)) : resolve(message.value); }
    else if (message.t === 'call') {
      try { win.send({ t: 'result', id: message.id, value: await handlers.get(message.name)({ sender: win }, ...message.args) }); }
      catch (error) { win.send({ t: 'result', id: message.id, error: error.message }); }
    }
  });
  socket.on('close', () => { if (win && windows.get(win.id) === win) { windows.delete(win.id); console.error(`Window ${win.id} closed by itself`); } });
});

Object.assign(app, {
  setPath: (name, value) => { profile = value; }, disableHardwareAcceleration() {}, getVersion: () => require('../package.json').version,
  exit: code => { child?.kill(); setTimeout(() => process.exit(code), 300); },
  whenReady: async () => {
    fs.mkdirSync(path.join(profile, 'config'), { recursive: true });
    const config = path.join(profile, 'config');
    child = spawn(program, [], { stdio: 'inherit', env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config, XDG_CACHE_HOME: config, APPDATA: config,
      IDE_TEST_PORT: String(server.address().port), IDE_TEST_FILE: path.join(profile, 'Project.ideproj') } });
    child.on('exit', code => { if (code) { console.error('The app closed with code ' + code); process.exit(1); } });
    await new Promise(resolve => started.push(resolve));
  }
});
const tellAll = () => windows.forEach(win => win.send({ t: 'replace', names: names() }));
const electron = { app, BrowserWindow: { getAllWindows: () => [...windows.values()] }, dialog: {}, net: { fetch },
  ipcMain: { handle: (name, action) => { handlers.set(name, action); tellAll(); }, removeHandler: name => { handlers.delete(name); tellAll(); } } };

const load = Module._load;
Module._load = (name, ...rest) => name === 'electron' ? electron : load(name, ...rest);
/* The check starts the Electron app by compiling main.js. Here the app is already its own program. */
const compile = Module.prototype._compile;
Module.prototype._compile = function (code, file) { return file === path.join(root, 'main.js') ? undefined : compile.call(this, code, file); };
server.on('listening', () => require('./smoke.cjs'));
