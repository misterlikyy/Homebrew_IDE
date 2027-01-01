/* Uses the real engine of the Rust app, with no stand-ins: node scripts/check-engine.cjs <debug build of the app>
   Tools, boards, libraries and builds use the real arduino-cli when its download site can be reached (always on GitHub).
   Uploads use a pretend arduino-cli with two pretend boards on Linux. Sharing is checked between the Electron and the Rust app. */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const program = path.resolve(process.argv[2]), root = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-engine-')), processes = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const need = (value, label) => { if (!value) throw Error(label); return value; };
async function until(check, label, seconds = 15) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(50)) { const value = await check(); if (value) return value; }
  throw Error('Timed out: ' + label);
}

/* Starts the Rust app. page(code) runs in its first window, page(code, 2) in the second. */
async function rust(name, file) {
  const config = path.join(work, name), server = new WebSocket.Server({ port: 0, host: '127.0.0.1' }), windows = new Map(); let count = 0;
  fs.mkdirSync(config, { recursive: true });
  await new Promise(resolve => server.on('listening', resolve));
  server.on('connection', socket => {
    const win = { socket, waiting: new Map(), ready: false }; let id;
    socket.on('message', data => {
      const message = JSON.parse(data);
      if (message.t === 'hello') { id = Number(message.window); windows.set(id, win); socket.send(JSON.stringify({ t: 'replace', names: [], first: true })); }
      if (message.t === 'ready') win.ready = true;
      if (message.t === 'problem') console.error(`${name} ${id}: ${message.text}`);
      if (message.t === 'done') { const [resolve, reject] = win.waiting.get(message.id); message.error ? reject(Error(name + ': ' + message.error)) : resolve(message.value); }
    });
    socket.on('close', () => { if (windows.get(id) === win) windows.delete(id); });
  });
  const child = spawn(program, [], { stdio: 'inherit', env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config, XDG_CACHE_HOME: config, APPDATA: config, IDE_TEST_PORT: String(server.address().port), ...(file ? { IDE_TEST_FILE: file } : {}) } });
  processes.push(child);
  const exited = new Promise(resolve => child.on('exit', resolve));
  await until(() => windows.get(1)?.ready, name + ' did not open', 30);
  const page = (code, window = 1) => new Promise((resolve, reject) => {
    const win = windows.get(window); if (!win) return reject(Error(`${name}: window ${window} is not open`));
    win.waiting.set(++count, [resolve, reject]); win.socket.send(JSON.stringify({ t: 'run', id: count, code }));
  });
  return { page, windows, exited, config, close: async () => { page('window.__ide.close()').catch(() => {}); await Promise.race([exited, wait(5000).then(() => { throw Error(name + ' did not close'); })]); server.close(); } };
}
/* Starts the Electron app from this folder and talks to its page. */
async function electron(name) {
  const port = 9411, child = spawn(require('electron'), [root, '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(work, name), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], { stdio: 'ignore', env: { ...process.env, IDE_UPDATE_TARGET: '' } });
  processes.push(child);
  const target = await until(async () => { try { return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(item => item.url.includes('index.html')); } catch {} }, name + ' did not open', 40);
  const socket = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(); let count = 0;
  await new Promise(resolve => socket.on('open', resolve));
  socket.on('message', data => { const message = JSON.parse(data); waiting.get(message.id)?.(message); });
  const page = code => new Promise((resolve, reject) => {
    waiting.set(++count, ({ result }) => result.exceptionDetails ? reject(Error(name + ': ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text))) : resolve(result.result.value));
    socket.send(JSON.stringify({ id: count, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
  });
  await until(() => page("document.readyState === 'complete' && !!window.ideCollaboration"), name + ' did not load');
  return { page };
}
const quote = JSON.stringify;

const checks = {
  async windows() {
    const app = await rust('windows', path.join(work, 'saved.ideproj'));
    need(await app.page("uno.copyText('copied żółć').then(result => result.ok)"), 'Copying failed');
    await app.page("document.querySelector('#workspaceDialog').close(); code.value = ''; code.focus(); uno.edit('paste')");
    await until(() => app.page("code.value.includes('copied żółć')"), 'pasting in the editor');
    await app.page("uno.edit('undo')"); await until(() => app.page("!code.value.includes('copied')"), 'undo');
    need(await app.page('uno.newWindow()') === 2, 'The second window has the wrong number');
    await until(() => app.windows.get(2)?.ready, 'the second window');
    need(await app.page("uno.newWindow({ view: 'proj', owner: '1' })") === 3, 'The visualization did not open');
    await until(() => app.windows.get(3)?.ready, 'the visualization');
    need(await app.page("uno.newWindow({ view: 'proj', owner: '1' })") === 3, 'The visualization opened twice');
    await app.page('project.name = "Saved on close"; project.files[0].text = "// typed just before closing"; 0', 2);
    await app.page("uno.closeWindow('2')"); await until(() => !app.windows.has(2), 'window 2 closing');
    need(await app.page("localStorage.getItem('ide.project.v2.2')?.includes('typed just before closing')"), 'Closing a window lost the last change');
    need((await app.page("uno.saveProject({ name: 'X', files: [{ name: 'X.ino', text: 'a' }, { name: 'x.ino', text: 'b' }] })")).ok === false, 'Clashing file names were saved');
    await app.page('project.files[0].text = "// kept after a restart"; saveProject(); 0');
    await app.page("uno.closeWindow('3')"); await until(() => !app.windows.has(3), 'the visualization closing');
    await app.close();
    const again = await rust('windows');
    need(await again.page('project.files[0].text') === '// kept after a restart', 'The project was lost after a restart');
    // An empty window left behind would keep the app running, so close() below fails.
    need(await again.page('uno.newWindow()') === 2, 'The window to close from its page did not open');
    await until(() => again.windows.get(2)?.ready, 'the window to close from its page');
    again.page('window.close()', 2).catch(() => {}); await until(() => !again.windows.has(2), 'a window closing from its page');
    need(await again.page("uno.newWindow({ view: 'proj', owner: '1' })") === 3, 'The visualization did not open after a restart');
    await until(() => again.windows.get(3)?.ready, 'the visualization after a restart');
    await again.close();
  },

  async tools() {
    if (!process.env.CI) { try { await fetch('https://downloads.arduino.cc', { method: 'HEAD' }); } catch { return 'skipped, the download site cannot be reached'; } }
    const app = await rust('tools'), sketch = text => `[{ name: 'Test.ino', text: ${quote(text)} }]`;
    await app.page('window.lines = []; uno.onOutput(line => lines.push(line)); 0');
    need((await app.page(`uno.compile(${sketch('')})`)).needInstall, 'A missing arduino-cli was not noticed');
    const installed = await app.page('uno.installCore()'); need(installed.ok, 'Install: ' + installed.error);
    const found = await app.page('uno.cliCheck()'); need(found.found && found.hasAvr, 'The installed tools were not found');
    need((await app.page('uno.installCore()')).alreadyInstalled, 'The Uno support was installed twice');
    const good = await app.page(`uno.compile(${sketch('void setup() { Serial.begin(9600); }\nvoid loop() {}')}, 'arduino:avr:uno')`); need(good.ok, 'Build: ' + good.error);
    need(await app.page("lines.some(line => /Sketch uses \\d+ bytes/.test(line))"), 'The size of the sketch is missing');
    const bad = await app.page(`uno.compile(${sketch('void setup() { nope(); }\nvoid loop() {}')})`); need(!bad.ok && /Build failed/.test(bad.error), 'A broken sketch was built');
    need(await app.page("lines.some(line => /uno_bench_sketch\\.ino:1.*nope/.test(line))"), 'The mistake was not reported with its line');
    need((await app.page('uno.listBoards()')).boards.some(board => board.fqbn === 'arduino:avr:uno'), 'Uno is missing from the boards');
    need((await app.page("uno.pkgSearch('core', 'avr')")).items.some(core => core.id === 'arduino:avr' && core.installed && core.latest), 'Boards Manager search');
    need((await app.page("uno.pkgSearch('lib', 'Servo')")).items.some(library => library.name === 'Servo' && library.latest && library.author), 'Library Manager search');
    need((await app.page("uno.pkgInstall('lib', 'Servo')")).ok, 'Installing a library');
    need((await app.page('uno.pkgInstalled()')).libs.some(library => library.name === 'Servo' && library.version), 'The installed library is missing');
    need((await app.page("uno.pkgRemove('lib', 'Servo')")).ok && !(await app.page('uno.pkgInstalled()')).libs.some(library => library.name === 'Servo'), 'Removing a library');
    const address = 'https://example.com/package_test_index.json';
    need((await app.page(`uno.pkgUrls('add', '${address}')`)).urls.includes(address), 'Adding a boards address');
    need(!(await app.page(`uno.pkgUrls('remove', '${address}')`)).urls.includes(address), 'Removing a boards address');
    await app.close();
  },

  async uploads() {
    if (process.platform !== 'linux') return 'Linux only';
    const folder = path.join(work, 'uploads', 'ide-alpha', 'arduino-cli'), log = path.join(work, 'upload.log'), backup = path.join(work, 'backup.hex');
    fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(backup, 'the old backup');
    const ports = ['/dev/ttyFAKE1', '/dev/ttyFAKE2'].map(address => ({ port: { address, protocol: 'serial', properties: { vid: '0x2341', pid: '0x0043' } }, matching_boards: [{ name: 'Arduino Uno' }] }));
    fs.writeFileSync(path.join(folder, 'arduino-cli'), `#!/bin/sh
case "$1 $2" in
  "version "*) echo "arduino-cli  Version: 1.0.0";;
  "core list") echo "arduino:avr 1.8.6";;
  "board list") echo '${JSON.stringify({ detected_ports: ports })}';;
  "board details") echo "upload.tool.default=avrdude";;
  compile*) sleep 1; echo "Sketch uses 444 bytes";;
  upload*) echo "$@" >> '${log}'; printf 'New upload '; sleep 0.2; echo 'port: /dev/ttyFAKE3 (serial)';;
esac
`, { mode: 0o755 });
    const app = await rust('uploads', backup), files = "[{ name: 'Test.ino', text: 'void setup(){} void loop(){}' }]";
    await app.page(`window.lines = []; uno.onOutput(line => lines.push(line)); window.first = uno.upload(${files}, 'arduino:avr:uno'); 0`);
    const question = "document.querySelector('dialog:last-of-type')";
    await until(() => app.page(`[...document.querySelectorAll('dialog button')].some(button => button.textContent.includes('ttyFAKE2'))`), 'the port question');
    need(/Another board operation/.test((await app.page(`uno.upload(${files})`)).error), 'Two uploads ran together');
    await app.page(`[...${question}.querySelectorAll('button')].find(button => button.textContent === '/dev/ttyFAKE2 (Arduino Uno)').click()`);
    const result = await app.page('first'); need(result.ok && result.port === '/dev/ttyFAKE3', 'Upload: ' + quote(result));
    need(/-p \/dev\/ttyFAKE2 --fqbn arduino:avr:uno/.test(fs.readFileSync(log, 'utf8')), 'The chosen port was not used');
    need(await app.page("lines.includes('New upload port: /dev/ttyFAKE3 (serial)')"), 'A line that arrived in pieces was split');
    await app.page(`window.second = uno.upload(${files}); 0`);
    await until(() => app.page(`!!${question} && ${question}.textContent.includes('Which port')`), 'the second port question');
    await app.page(`${question}.dispatchEvent(new Event('cancel', { cancelable: true }))`);
    need(/Could not find the serial port/.test((await app.page('second')).error), 'Cancelling the port question');
    await app.page('window.third = uno.readFirmware("arduino:avr:uno"); 0');
    await until(() => app.page(`!!${question} && ${question}.textContent.includes('Which port')`), 'the firmware port question');
    await app.page(`${question}.querySelector('button').click()`);
    need((await app.page('third')).ok === false && fs.readFileSync(backup, 'utf8') === 'the old backup', 'A failed firmware backup changed the old file');
    // A window that closes during a build must not disturb the others or keep the board busy.
    await app.page('uno.newWindow()'); await until(() => app.windows.get(2)?.ready, 'the second window');
    await app.page(`uno.upload(${files}); 0`, 2);
    await until(() => app.page(`!!${question} && ${question}.textContent.includes('Which port')`, 2), 'the question in the second window');
    await app.page("uno.closeWindow('2')"); await until(() => !app.windows.has(2), 'the second window closing');
    await until(async () => !/Another board/.test((await app.page("uno.nativeSerialOpen('/dev/ttyNONE', 9600, 't')")).error) && !/current board/.test((await app.page("uno.nativeSerialOpen('/dev/ttyNONE', 9600, 't')")).error), 'the board being free again');
    await app.close();
  },

  async sharing() {
    const service = require('../collaboration/server.cjs').createServer({ directory: path.join(work, 'server'), createKey: 'engine-test-key' });
    await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
    const address = 'http://127.0.0.1:' + service.server.address().port;
    const [first, second] = await Promise.all([rust('sharing-rust'), electron('sharing-electron')]);
    for (const [host, guest, label] of [[first, second, 'Rust host'], [second, first, 'Electron host']]) {
      for (const app of [host, guest]) await app.page("document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); askConfirm = async () => true; 0");
      await host.page(`project.files[0].text = ${quote('// from the ' + label)}; loadEditor(); saveProject(); $('#shareProject').click(); $('#collabName').value = 'Host'; $('#collabMode').value = 'computer'; $('#collabServer').value = '${address}'; $('#collabServer').dispatchEvent(new Event('input')); $('#collabCheck').click(); 0`);
      await until(() => host.page("!$('#collabHostProject').hidden && !$('#collabCheck').disabled"), label + ': server check');
      await host.page("$('#collabKey').value = 'engine-test-key'; $('#collabCreate').click(); 0");
      await until(() => host.page("ideCollaboration.session?.status === 'connected' && !!$('#collabEditorCode').value"), label + ': creating');
      const code = await host.page("$('#collabEditorCode').value"); need(/^IDE2\./.test(code), label + ': invitation');
      await guest.page(`$('#shareProject').click(); $('#collabJoinTab').click(); $('#collabName').value = 'Guest'; $('#collabInvite').value = '${address}\\n${code}'; $('#collabInvite').dispatchEvent(new Event('input')); $('#collabSamePC').checked = true; $('#collabJoin').click(); 0`);
      await until(() => guest.page(`project.files[0].text === ${quote('// from the ' + label)}`), label + ': the guest does not see the project');
      await guest.page("document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); code.focus(); code.value += ' + guest'; onEdit(); 0");
      await until(() => host.page("project.files[0].text.endsWith(' + guest')"), label + ': the host does not see the guest\u2019s change');
      for (const app of [guest, host]) { await app.page("$('#collabLeave').click(); 0"); await until(() => app.page('!ideCollaboration.active'), label + ': leaving'); }
    }
    await first.close(); service.server.close(); service.server.closeAllConnections?.();
  }
};

(async () => {
  const started = Date.now(), wanted = process.argv.slice(3); let failed = false;
  await Promise.all(Object.entries(checks).filter(([name]) => !wanted.length || wanted.includes(name)).map(async ([name, check]) => {
    try { const note = await check(); console.log(`${name}: ${note || 'ok'} (${Math.round((Date.now() - started) / 1000)} s)`); }
    catch (error) { failed = true; console.error(`${name}: FAILED ${error.stack}`); }
  }));
  processes.forEach(child => { if (child.exitCode === null) { if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', child.pid, '/t', '/f'], { stdio: 'ignore' }); } catch {} else child.kill('SIGKILL'); } });
  await wait(1000);
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch {}
  process.exit(failed ? 1 : 0);
})();
