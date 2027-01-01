/* App updates: find the newest release, download and verify it, then swap the app file.
   A running program cannot replace itself on Windows. The downloaded copy is therefore started with
   FINISH_* set: it waits for the old app to close, puts itself in its place and opens it from there. */
const { spawn } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const FEED = 'https://api.github.com/repos/misterlikyy/Homebrew_IDE/releases/tags/latest';
const PAGE = 'https://github.com/misterlikyy/Homebrew_IDE/releases/tag/latest';
const FINISH_TARGET = 'IDE_UPDATE_TARGET', FINISH_PID = 'IDE_UPDATE_PID', FINISH_ARGS = 'IDE_UPDATE_ARGS', DONE = 'IDE_UPDATE_DONE';
const ASSETS = { win32: 'IDE-beta.exe', linux: 'IDE-beta-linux-x86_64.AppImage' };
// Without FUSE, every copy of one AppImage shares an unpacked folder. The copy in between must not delete it on exit.
const KEEP_UNPACKED = { NO_CLEANUP: '1' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/* 1.0.0-beta.9 < 1.0.0-beta.10 < 1.0.0 */
function parseVersion(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(text);
  return m && [+m[1], +m[2], +m[3], m[4] === undefined ? Infinity : +m[4]];
}
function isNewer(candidate, current) {
  const a = parseVersion(candidate), b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

/* The release keeps one fixed tag, so its version is on the first line of the notes. */
function readRelease(release, platform) {
  const version = (/^IDE-beta (\d\S*)/.exec(release?.body || '') || [])[1];
  if (!version || !parseVersion(version)) throw new Error('The latest release has no readable version.');
  const asset = (release.assets || []).find(a => a.name === ASSETS[platform]);
  const sha256 = (/^sha256:([0-9a-f]{64})$/.exec(asset?.digest || '') || [])[1];
  return { version, file: sha256 && asset.size > 0 ? { url: asset.browser_download_url, size: asset.size, sha256 } : null };
}

/* The single file the user started, or null for an installed package, which its package manager owns. */
function appFile(platform, env) {
  return (platform === 'win32' ? env.PORTABLE_EXECUTABLE_FILE : platform === 'linux' ? env.APPIMAGE : '') || null;
}
function canReplace(target) {
  const probe = target + '.update-check';
  try { fs.writeFileSync(probe, ''); fs.rmSync(probe); return true; } catch { return false; }
}

async function download(fetch, file, destination, onProgress = () => {}) {
  const part = destination + '.part';
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  let handle;
  try {
    const response = await fetch(file.url);
    if (!response.ok || !response.body) throw new Error('The download failed (HTTP ' + response.status + ').');
    handle = await fs.promises.open(part, 'w', 0o755);
    const hash = createHash('sha256'); let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > file.size) break;
      hash.update(chunk); await handle.writeFile(chunk); onProgress(Math.floor(size / file.size * 100));
    }
    await handle.close(); handle = null;
    if (size !== file.size || hash.digest('hex') !== file.sha256) throw new Error('The download was damaged. It was not installed.');
    fs.renameSync(part, destination);
  } catch (error) {
    await handle?.close().catch(() => {});
    fs.rmSync(part, { force: true });
    throw error;
  }
}

function createUpdater({ platform, env, version, dir, feed = FEED, fetch, onState }) {
  const target = appFile(platform, env);
  let state = { status: 'idle' }, running = null, ready = null;
  const set = next => { state = next; onState?.(state); return state; };
  async function check() {
    set({ status: 'checking' });
    try {
      const response = await fetch(feed, { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) throw new Error('GitHub did not answer as expected (HTTP ' + response.status + ').');
      const release = readRelease(await response.json(), platform);
      if (!isNewer(release.version, version)) return set({ status: 'current', version });
      if (!target || !release.file || !canReplace(target)) return set({ status: 'manual', version: release.version });
      const destination = path.join(dir, release.version + '-' + path.basename(ASSETS[platform]));
      set({ status: 'downloading', version: release.version, percent: 0 });
      let shown = 0;
      await download(fetch, release.file, destination, percent => { if (percent > shown) { shown = percent; set({ status: 'downloading', version: release.version, percent }); } });
      ready = destination;
      return set({ status: 'ready', version: release.version });
    } catch (error) {
      return set({ status: 'error', error: error.message });
    }
  }
  return {
    get state() { return state; },
    /* one check at a time; a finished download stays ready until the app restarts */
    check: () => state.status === 'ready' ? Promise.resolve(state) : running ||= check().finally(() => { running = null; }),
    /* starts the downloaded app; the caller then closes this one */
    async install(args = []) {
      if (!ready) throw new Error('No update is ready.');
      // The user's launch options belong to the reopened app. The copy in between only needs the sandbox setting.
      await launch(ready, args.filter(arg => arg === '--no-sandbox'), { ...env, [FINISH_TARGET]: target, [FINISH_PID]: String(process.pid), [FINISH_ARGS]: JSON.stringify(args), ...KEEP_UNPACKED });
    }
  };
}

function launch(file, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', env, cwd: path.dirname(file) });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/* Copies beside the target and renames, so an interrupted update never leaves half an app. */
async function replaceFile(source, target, { pid = 0, timeout = 60000, pause = 250 } = {}) {
  const staged = target + '.new', end = Date.now() + timeout;
  while (pid && alive(pid)) {
    if (Date.now() > end) throw new Error('The old version is still open.');
    await wait(pause);
  }
  try {
    await fs.promises.copyFile(source, staged);
    fs.chmodSync(staged, 0o755);
    for (;;) {
      try { fs.renameSync(staged, target); return; }        // Windows refuses while another window of the old app is open
      catch (error) { if (Date.now() > end || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error; }
      await wait(pause);
    }
  } catch (error) { fs.rmSync(staged, { force: true }); throw error; }
}

const finishing = env => !!env[FINISH_TARGET];
async function finish({ platform, env, onError }) {
  const target = env[FINISH_TARGET], next = { ...env }, args = JSON.parse(env[FINISH_ARGS] || '[]');
  delete next[FINISH_TARGET]; delete next[FINISH_PID]; delete next[FINISH_ARGS];
  for (const key of Object.keys(KEEP_UNPACKED)) delete next[key];
  try { await replaceFile(appFile(platform, env), target, { pid: Number(env[FINISH_PID]) }); next[DONE] = '1'; }
  catch (error) { onError(error); }
  await launch(target, args, next);
}

/* The copy that finished the update can need a moment to close before it can be deleted. */
async function cleanUp(dir, tries = 20, pause = 1000) {
  for (let i = 0; i < tries; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { await wait(pause); }
  }
  return false;
}

module.exports = { PAGE, DONE, isNewer, readRelease, appFile, download, createUpdater, replaceFile, finishing, finish, cleanUp };
