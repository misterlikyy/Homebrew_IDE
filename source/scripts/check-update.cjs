/* Updates a real packaged app to the build in dist/ and checks that it reopens with the project intact.
   Run "npm run dist:win" or "npm run dist:linux" first. */
const { execFileSync, spawn } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '..'), windows = process.platform === 'win32';
const name = windows ? 'IDE-beta.exe' : 'IDE-beta-linux-x86_64.AppImage';
const version = require('../package.json').version, oldVersion = '0.0.1-beta.1';
const newest = path.join(root, 'dist', name), work = fs.mkdtempSync(path.join(os.tmpdir(), 'ide update check '));
const target = path.join(work, 'My Arduino apps', name);
// Port 0 gives every start its own port. The app writes it to this file in its profile.
const portFile = path.join(windows ? process.env.APPDATA : path.join(work, 'config'), 'ide-alpha', 'DevToolsActivePort');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function evaluate(expression) {
  const debugPort = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch('http://127.0.0.1:' + debugPort + '/json', { signal: AbortSignal.timeout(5000), headers: { Connection: 'close' } })).json();
  const page = pages.find(p => p.type === 'page' && p.url.includes('index.html'));
  if (!page) throw new Error('No window yet');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The window did not answer')), 10000);
      socket.on('error', reject); socket.on('close', () => reject(new Error('The window closed'))); socket.on('close', () => clearTimeout(timer));
      socket.on('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })));
      socket.on('message', data => { const m = JSON.parse(data); if (m.id !== 1) return; clearTimeout(timer); m.result?.exceptionDetails ? reject(new Error(m.result.exceptionDetails.exception?.description)) : resolve(m.result.result.value); });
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

(async () => {
  let base, failed = false;
  const server = http.createServer((request, response) => {
    if (request.url === '/app') return fs.createReadStream(newest).pipe(response);
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ body: 'IDE-beta ' + version + '\n', assets: [{ name, size: fs.statSync(newest).size, digest: 'sha256:' + sha(newest), browser_download_url: base + '/app' }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  try {
    console.log('Building the older app');
    execFileSync(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'), ...(windows ? ['--win', 'portable'] : ['--linux', 'AppImage']), '--x64', '--publish', 'never',
      '-c.extraMetadata.version=' + oldVersion, '-c.extraMetadata.updateFeed=' + base, '-c.directories.output=' + path.join(work, 'build'), '-c.compression=store'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    fs.mkdirSync(path.dirname(target)); fs.copyFileSync(path.join(work, 'build', name), target); fs.chmodSync(target, 0o755);
    console.log('Starting it');
    spawn(target, ['--remote-debugging-port=0', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], { detached: true, stdio: 'ignore', env: { ...process.env, XDG_CONFIG_HOME: path.join(work, 'config') } }).unref();
    await until(`typeof updateState === 'object' && updateState.app === '${oldVersion}' && updateState.status === 'ready' && !$('#updateApp').hidden`, 120, 'the update was not downloaded');
    const marker = '// kept across the update ' + process.pid;
    await evaluate(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); project.files[0].text = ${JSON.stringify(marker)}; loadEditor(); saveProject(); $('#updateApp').click(); $('#cfOk').click(); true`);
    console.log('Updating');
    await until(`typeof updateState === 'object' && updateState.app === '${version}'`, 120, 'the new version did not open');
    const kept = await evaluate(`project.files[0].text === ${JSON.stringify(marker)}`);
    if (!kept) throw new Error('The project was lost');
    if (sha(target) !== sha(newest)) throw new Error('The app file was not replaced');
    if (fs.readdirSync(path.dirname(target)).length !== 1) throw new Error('Temporary files were left beside the app');
    console.log(JSON.stringify({ updated: true, platform: process.platform, from: oldVersion, to: version, projectKept: kept }));
  } catch (error) { failed = true; console.error(error.stack); }
  try { await evaluate('window.close()'); } catch {}
  server.close(); server.closeAllConnections(); await wait(3000);
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }); } catch (error) { console.warn('Could not remove ' + work); }
  process.exit(failed ? 1 : 0);
})();
