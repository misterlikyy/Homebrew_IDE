// Update prompts and the Linux engines. AppImage, DEB and RPM installs download the new
// version and replace themselves; the tar.gz copy can only point at the download.
// The Windows engine is in portable-updater.cjs.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const FEED = 'https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/';
const DOWNLOAD_PAGE = 'https://github.com/misterlikyy/Homebrew_IDE/releases/tag/latest';
const FIRST_CHECK = 10000;
const CHECK_EVERY = 6 * 60 * 60 * 1000;

// package-type is written into the shared build folder, so the install location is checked too.
function installKind({ env = process.env, execPath = process.execPath, resourcesPath = process.resourcesPath } = {}) {
  if (env.APPIMAGE) return 'appimage';
  if (!execPath.startsWith('/opt/')) return 'manual';
  try {
    const type = fs.readFileSync(path.join(resourcesPath, 'package-type'), 'utf8').trim();
    return ['deb', 'rpm'].includes(type) ? type : 'manual';
  } catch { return 'manual'; }
}

// Start the new AppImage only after this process has gone: two copies must not open the same saved workspace.
function relaunchAppImage(file, env = process.env, pid = process.pid, args = []) {
  const next = { ...env };
  if (/appimage_extracted_/.test(env.APPDIR || '')) next.APPIMAGE_EXTRACT_AND_RUN = '1';
  for (const name of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']) delete next[name];
  const child = spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; shift; exec "$@"', 'sh', String(pid), file, ...args],
    { detached: true, stdio: 'ignore', env: next, cwd: '/' });
  child.unref();
  return child;
}

function createEngine(kind, feed = FEED) {
  const { AppImageUpdater, DebUpdater, RpmUpdater } = require('electron-updater');
  const options = { provider: 'generic', url: feed, channel: 'latest', useMultipleRangeRequest: false };
  const engine = new (kind === 'appimage' ? AppImageUpdater : kind === 'rpm' ? RpmUpdater : DebUpdater)(options);
  if (kind === 'appimage') engine.spawnLog = async file => { relaunchAppImage(file, process.env, process.pid, process.argv.slice(1)); return true; };
  engine.autoDownload = false;
  engine.autoInstallOnAppQuit = false;
  return engine;
}

/* ask(options) shows a message box and resolves to the chosen button index. */
function createUpdater({ kind, engine, version, isBusy, ask, openPage, log = () => {} }) {
  let working = null, ready = null, asked = null, installError = null;
  engine.on('error', error => { installError = error; log(error.message); });

  async function offerInstall(next) {
    asked = next;
    const password = ['appimage', 'portable'].includes(kind) ? '' : ' Your system will ask for your password.';
    const choice = await ask({
      type: 'info', message: 'IDE-beta ' + next + ' is ready to install.',
      detail: 'You have ' + version + '. Save your project before restarting.' + password,
      buttons: ['Restart now', 'Later'], defaultId: 1, cancelId: 1
    });
    if (choice !== 0) return 'later';
    if (isBusy()) {
      await ask({ type: 'info', message: 'The board or upload tools are busy.', detail: 'Wait for that to finish, then choose Help → Check for Updates.', buttons: ['OK'] });
      return 'busy';
    }
    installError = null;
    await engine.quitAndInstall(false, true);
    if (!installError) return 'installing';
    await offerPage('The update could not be installed.', 'You can keep using this version, or download the new one yourself.');
    return 'failed';
  }
  async function offerPage(message, detail) {
    if (await ask({ type: 'info', message, detail, buttons: ['Open download page', 'Close'], defaultId: 1, cancelId: 1 }) === 0) openPage(DOWNLOAD_PAGE);
  }
  async function work(manual) {
    try {
      const result = await engine.checkForUpdates();
      const next = result?.isUpdateAvailable ? result.updateInfo.version : null;
      if (!next) {
        if (manual) await ask({ type: 'info', message: 'IDE-beta is up to date.', detail: 'You have ' + version + '.', buttons: ['OK'] });
        return 'current';
      }
      if (!manual && asked === next) return 'later';
      if (kind === 'manual') {
        asked = next;
        await offerPage('IDE-beta ' + next + ' is available.', 'You have ' + version + '. This copy cannot update itself, so download the new one.');
        return 'page';
      }
      if (ready !== next) { await engine.downloadUpdate(); ready = next; }
      return await offerInstall(next);
    } catch (error) {
      log(error.message);
      if (manual) await offerPage('Could not get the update.', 'Check your internet connection and try again.');
      return 'error';
    }
  }
  function check(manual = false) {
    if (working) return manual ? Promise.resolve('running') : working;
    working = work(manual).finally(() => { working = null; });
    return working;
  }
  function start() {
    setTimeout(() => check(), FIRST_CHECK).unref?.();
    setInterval(() => check(), CHECK_EVERY).unref?.();
  }
  return { check, start };
}

module.exports = { installKind, relaunchAppImage, createEngine, createUpdater, DOWNLOAD_PAGE };
