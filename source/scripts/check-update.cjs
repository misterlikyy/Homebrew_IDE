/* Updates an older app to the Rust build in dist/ and checks that it opens with the project intact.
   node scripts/check-update.cjs electron   from the Electron app, as Beta 20 users will
   node scripts/check-update.cjs rust       from an older Rust app, as everyone will after that */
const { execFileSync, spawn } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const from = process.argv[2] === 'rust' ? 'rust' : 'electron';

const root = path.resolve(__dirname, '..'), windows = process.platform === 'win32';
const name = windows ? 'IDE-beta.exe' : 'IDE-beta-linux-x86_64.AppImage';
const version = require('../package.json').version, oldVersion = '0.0.1-beta.1';
const newest = path.join(root, 'dist', name), work = fs.mkdtempSync(path.join(os.tmpdir(), 'ide update check '));
const target = path.join(work, 'My Arduino apps', name), inspectPort = 9377;
// Electron always uses the real settings folder on Windows, so there this check needs an unused computer.
const realProfile = windows && from === 'electron';
const config = realProfile ? process.env.APPDATA : path.join(work, 'config'), profile = path.join(config, 'ide-alpha');
if (realProfile && (!process.env.CI || fs.existsSync(profile))) { console.error('On Windows this check would use your real IDE-beta settings, so it only runs on GitHub.'); process.exit(1); }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/* Runs code in the app's main process through the Node inspector. The updated app is opened with the same options. */
async function evaluate(expression) {
  const [main] = await (await fetch('http://127.0.0.1:' + inspectPort + '/json', { signal: AbortSignal.timeout(5000), headers: { Connection: 'close' } })).json();
  const socket = new WebSocket(main.webSocketDebuggerUrl);
  const code = `(async () => { const electron = process.mainModule.require('electron'), page = code => electron.BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(code); return ${expression}; })()`;
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The app did not answer')), 10000);
      const fail = error => { clearTimeout(timer); reject(error); };
      socket.on('error', fail); socket.on('close', () => fail(new Error('The app closed')));
      socket.on('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } })));
      socket.on('message', data => {
        const m = JSON.parse(data); if (m.id !== 1) return; clearTimeout(timer);
        const error = m.error?.message || m.result.exceptionDetails?.exception?.description;
        error ? reject(new Error(error)) : resolve(m.result.result.value);
      });
    });
  } finally { socket.terminate(); }
}
async function until(expression, seconds, label) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
    try { last = await evaluate(expression); if (last) return last; } catch (error) { last = error.message; }
  }
  throw new Error('Timed out: ' + label + ' (' + last + ')');
}

/* Processes of the app under test, and nothing else. */
function processes() {
  if (windows) {
    const script = "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '" + target + "' } | ForEach-Object { $_.ProcessId }";
    return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(Number);
  }
  return fs.readdirSync('/proc').filter(id => /^\d+$/.test(id)).filter(id => { try { return fs.readFileSync('/proc/' + id + '/environ', 'utf8').includes(work) && !/^(sh|xvfb|node)$/.test(fs.readFileSync('/proc/' + id + '/comm', 'utf8').trim()); } catch { return false; } }).map(Number).filter(id => id !== process.pid);
}
const running = () => processes().length > 0;
const stop = () => processes().forEach(id => { try { process.kill(id, 'SIGKILL'); } catch {} });

/* The new app is a normal release without any test access, so its own saved files are read instead. */
function savedByNewApp(marker) {
  const folder = path.join(profile, 'webview'), texts = [Buffer.from(marker, 'latin1'), Buffer.from(marker, 'utf16le')];
  return fs.existsSync(folder) && fs.readdirSync(folder, { recursive: true }).some(name => {
    try { const data = fs.readFileSync(path.join(folder, name)); return texts.some(text => data.includes(text)); } catch { return false; }
  });
}
async function waitFor(check, seconds, label) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) { try { const value = await check(); if (value) return value; } catch {} }
  throw new Error('Timed out: ' + label);
}
const env = { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config, APPDATA: config };

const older = {
  async electron(base, marker) {
    execFileSync(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'), ...(windows ? ['--win', 'portable'] : ['--linux', 'AppImage']), '--x64', '--publish', 'never',
      '-c.extraMetadata.version=' + oldVersion, '-c.extraMetadata.updateFeed=' + base + '/', '-c.directories.output=' + path.join(work, 'build'), '-c.compression=store'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    fs.copyFileSync(path.join(work, 'build', name), target); fs.chmodSync(target, 0o755);
    spawn(target, ['--inspect=' + inspectPort, '--user-data-dir=' + profile, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], { detached: true, stdio: 'ignore', env }).unref();
    await until(`electron.app.getVersion() === '${oldVersion}' && page(\`typeof project === 'object' && typeof saveProject === 'function'\`)`, 90, 'the older app did not open');
    if (path.resolve(await evaluate("electron.app.getPath('userData')")) !== path.resolve(profile)) throw new Error('The older app is not using the test profile');
    await evaluate('page(' + JSON.stringify(`project.files[0].text = ${JSON.stringify(marker)}; loadEditor(); saveProject(); true`) + ')');
    await evaluate("(electron.dialog.showMessageBox = async () => ({ response: 0 }), true)");
  },
  async rust(base, marker) {
    const folder = path.join(work, 'build');
    execFileSync('cargo', ['build', '--target-dir', folder], { cwd: path.join(root, 'src-tauri'), stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, IDE_UPDATE_FEED: base + '/', IDE_UPDATE_VERSION: oldVersion } });
    fs.copyFileSync(path.join(folder, 'debug', windows ? 'ide-beta.exe' : 'ide-beta'), target); fs.chmodSync(target, 0o755);
    const channel = new WebSocket.Server({ port: 0, host: '127.0.0.1' });
    await new Promise(resolve => channel.on('listening', resolve));
    const connected = new Promise(resolve => channel.on('connection', resolve));
    spawn(target, [], { detached: true, stdio: 'ignore', env: { ...env, IDE_TEST_PORT: String(channel.address().port), ...(windows ? {} : { APPIMAGE: target }) } }).unref();
    const socket = await connected;
    socket.send(JSON.stringify({ t: 'replace', names: [], first: true }));
    socket.send(JSON.stringify({ t: 'run', id: 1, code: `document.querySelector('#workspaceDialog').close(); project.files[0].text = ${JSON.stringify(marker)}; loadEditor(); saveProject();
      setInterval(() => [...document.querySelectorAll('dialog button')].find(button => button.textContent === 'Restart now')?.click(), 300); true` }));
  }
};

(async () => {
  let base, failed = false;
  const server = http.createServer((request, response) => {
    if (request.url === '/' + name) return fs.createReadStream(newest).pipe(response);
    if (request.url.startsWith('/latest-linux.yml')) return fs.createReadStream(path.join(root, 'dist', 'latest-linux.yml')).pipe(response);
    if (request.url !== '/') { response.statusCode = 404; return response.end(); }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ body: 'IDE-beta ' + version + '\n', assets: [{ name, size: fs.statSync(newest).size, digest: 'sha256:' + sha(newest), browser_download_url: base + '/' + name }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  const marker = 'kept across the update ' + process.pid;
  try {
    fs.mkdirSync(path.dirname(target)); fs.mkdirSync(profile, { recursive: true });
    console.log('Building and starting the older ' + from + ' app');
    await older[from](base, marker);
    console.log('Updating');
    await waitFor(() => sha(target) === sha(newest), 90, 'the app file was not replaced');
    if (from === 'electron') await waitFor(() => fs.readFileSync(path.join(profile, 'projects-moved'), 'utf8') === version, 60, 'the new version did not open with the saved work');
    else await waitFor(() => running(), 60, 'the new version did not open');
    await waitFor(() => savedByNewApp(marker), 20, 'the project was lost');
    await wait(3000);
    if (!running()) throw new Error('The new version closed again');
    if (fs.readdirSync(path.dirname(target)).length !== 1) throw new Error('Temporary files were left beside the app');
    console.log(JSON.stringify({ updated: true, from, platform: process.platform, to: version, projectKept: true }));
  } catch (error) { failed = true; console.error(error.stack); }
  stop();
  server.close(); server.closeAllConnections(); await wait(2000);
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }); } catch (error) { console.warn('Could not remove ' + work); }
  process.exit(failed ? 1 : 0);
})();
