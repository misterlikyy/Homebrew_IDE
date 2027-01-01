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
const target = path.join(work, 'My Arduino apps', name), inspectPort = 9377;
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
  try {
    console.log('Building the older app');
    execFileSync(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'), ...(windows ? ['--win', 'portable'] : ['--linux', 'AppImage']), '--x64', '--publish', 'never',
      '-c.extraMetadata.version=' + oldVersion, '-c.extraMetadata.updateFeed=' + base + '/', '-c.directories.output=' + path.join(work, 'build'), '-c.compression=store'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    fs.mkdirSync(path.dirname(target)); fs.copyFileSync(path.join(work, 'build', name), target); fs.chmodSync(target, 0o755);
    console.log('Starting it');
    spawn(target, ['--inspect=' + inspectPort, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], { detached: true, stdio: 'ignore', env: { ...process.env, XDG_CONFIG_HOME: path.join(work, 'config') } }).unref();
    const ready = "page(`typeof project === 'object' && typeof saveProject === 'function'`)";
    await until(`electron.app.getVersion() === '${oldVersion}' && ${ready}`, 90, 'the older app did not open');
    const marker = '// kept across the update ' + process.pid;
    await evaluate('page(' + JSON.stringify(`project.files[0].text = ${JSON.stringify(marker)}; loadEditor(); saveProject(); true`) + ')');
    await evaluate("(electron.dialog.showMessageBox = async (...args) => { globalThis.asked = args.at(-1); return { response: 0 }; }, true)");
    console.log('Updating');
    try { await until(`electron.app.getVersion() === '${version}' && ${ready}`, 90, 'the new version did not open'); }
    catch (error) { throw new Error(error.message + ' last prompt: ' + await evaluate('JSON.stringify(globalThis.asked)').catch(e => e.message)); }
    const kept = await until('page(' + JSON.stringify(`project.files[0].text === ${JSON.stringify(marker)}`) + ')', 10, 'the project was lost');
    if (sha(target) !== sha(newest)) throw new Error('The app file was not replaced');
    if (fs.readdirSync(path.dirname(target)).length !== 1) throw new Error('Temporary files were left beside the app');
    console.log(JSON.stringify({ updated: true, platform: process.platform, from: oldVersion, to: version, projectKept: kept }));
  } catch (error) { failed = true; console.error(error.stack); }
  try { await evaluate('electron.app.quit()'); } catch {}
  server.close(); server.closeAllConnections(); await wait(3000);
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }); } catch (error) { console.warn('Could not remove ' + work); }
  process.exit(failed ? 1 : 0);
})();
