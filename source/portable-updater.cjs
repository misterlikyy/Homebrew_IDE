/* Updates for the Windows EXE, with the same methods as the Linux engines in updater.cjs.
   A running EXE cannot be replaced. The downloaded copy is therefore started with FINISH_* set: it waits
   for the old app to close, puts itself in its place and opens it from there. */
const { spawn } = require('child_process');
const { createHash } = require('crypto');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

const FEED = 'https://api.github.com/repos/misterlikyy/Homebrew_IDE/releases/tags/latest';
const ASSET = 'IDE-beta.exe';
const FINISH_TARGET = 'IDE_UPDATE_TARGET', FINISH_PID = 'IDE_UPDATE_PID', FINISH_ARGS = 'IDE_UPDATE_ARGS';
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
function readRelease(release) {
  const version = (/^IDE-beta (\d\S*)/.exec(release?.body || '') || [])[1];
  if (!version || !parseVersion(version)) throw new Error('The latest release has no readable version.');
  const asset = (release.assets || []).find(a => a.name === ASSET);
  const sha256 = (/^sha256:([0-9a-f]{64})$/.exec(asset?.digest || '') || [])[1];
  return { version, file: sha256 && asset.size > 0 ? { url: asset.browser_download_url, size: asset.size, sha256 } : null };
}

/* 'manual' when the EXE is in a folder this user cannot write to */
function installKind(env = process.env) {
  const target = env.PORTABLE_EXECUTABLE_FILE;
  if (!target) return 'manual';
  const probe = target + '.update-check';
  try { fs.writeFileSync(probe, ''); fs.rmSync(probe); return 'portable'; } catch { return 'manual'; }
}

async function download(fetch, file, destination) {
  const part = destination + '.part';
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  let handle;
  try {
    const response = await fetch(file.url);
    if (!response.ok || !response.body) throw new Error('The download failed (HTTP ' + response.status + ').');
    handle = await fs.promises.open(part, 'w');
    const hash = createHash('sha256'); let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > file.size) break;
      hash.update(chunk); await handle.writeFile(chunk);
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

class PortableUpdater extends EventEmitter {
  constructor({ version, dir, fetch, quit, args = [], env = process.env, feed = FEED }) {
    super();
    Object.assign(this, { version, dir, fetch, quit, args, env, feed, release: null, ready: null });
  }
  async checkForUpdates() {
    const response = await this.fetch(this.feed, { headers: { Accept: 'application/vnd.github+json' } });
    if (!response.ok) throw new Error('GitHub did not answer as expected (HTTP ' + response.status + ').');
    this.release = readRelease(await response.json());
    return { isUpdateAvailable: isNewer(this.release.version, this.version), updateInfo: { version: this.release.version } };
  }
  async downloadUpdate() {
    if (!this.release?.file) throw new Error('The latest release has no verified Windows download.');
    const destination = path.join(this.dir, this.release.version + '-' + ASSET);
    await download(this.fetch, this.release.file, destination);
    this.ready = destination;
  }
  async quitAndInstall() {
    try {
      await launch(this.ready, [], { ...this.env, [FINISH_TARGET]: this.env.PORTABLE_EXECUTABLE_FILE, [FINISH_PID]: String(process.pid), [FINISH_ARGS]: JSON.stringify(this.args) });
      this.quit();
    } catch (error) { this.emit('error', error); }
  }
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
    for (;;) {
      try { fs.renameSync(staged, target); return; }        // refused while another copy of the old app is open
      catch (error) { if (Date.now() > end || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error; }
      await wait(pause);
    }
  } catch (error) { fs.rmSync(staged, { force: true }); throw error; }
}

const finishing = env => !!env?.[FINISH_TARGET];
async function finish({ env, onError }) {
  const target = env[FINISH_TARGET], args = JSON.parse(env[FINISH_ARGS] || '[]'), next = { ...env };
  for (const name of [FINISH_TARGET, FINISH_PID, FINISH_ARGS]) delete next[name];
  try { await replaceFile(env.PORTABLE_EXECUTABLE_FILE, target, { pid: Number(env[FINISH_PID]) }); }
  catch (error) { onError(error); }
  await launch(target, args, next);
}

/* The copy that finished the update can need a moment to close before it can be deleted. */
async function cleanUp(dir, tries = 8, pause = 1000) {
  for (let i = 0; i < tries; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { await wait(pause); }
  }
  return false;
}

module.exports = { PortableUpdater, installKind, isNewer, readRelease, replaceFile, finishing, finish, cleanUp };
