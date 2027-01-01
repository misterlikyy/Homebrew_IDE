const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { installKind, relaunchAppImage, createUpdater } = require('../updater.cjs');
const { problem } = require('./check-version.cjs');

function setup({ kind = 'appimage', next = '2.0.0', answers = [], busy = false, fail, installFails } = {}) {
  const calls = [], asked = [], engine = new EventEmitter();
  engine.checkForUpdates = async () => { calls.push('check'); if (fail) throw new Error('offline'); return { isUpdateAvailable: !!next, updateInfo: { version: next } }; };
  engine.downloadUpdate = async () => { calls.push('download'); };
  engine.quitAndInstall = () => { calls.push('install'); if (installFails) engine.emit('error', new Error('cancelled')); };
  const updater = createUpdater({ kind, engine, version: '1.0.0', isBusy: () => busy, openPage: () => calls.push('page'),
    ask: async options => { asked.push(options); return answers.length ? answers.shift() : 1; } });
  return { updater, calls, asked };
}

test('downloads and installs only after Restart now', async () => {
  const s = setup({ answers: [0] });
  assert.equal(await s.updater.check(), 'installing');
  assert.deepEqual(s.calls, ['check', 'download', 'install']);
  assert.equal(s.asked[0].defaultId, 1);
});
test('Later is respected until the user asks again, without a second download', async () => {
  const s = setup();
  assert.equal(await s.updater.check(), 'later');
  await s.updater.check();
  assert.equal(s.asked.length, 1);
  await s.updater.check(true);
  assert.equal(s.asked.length, 2);
  assert.equal(s.calls.filter(c => c === 'download').length, 1);
  assert.ok(!s.calls.includes('install'));
});
test('never installs during a board operation', async () => {
  const s = setup({ answers: [0], busy: true });
  assert.equal(await s.updater.check(), 'busy');
  assert.ok(!s.calls.includes('install'));
});
test('background checks are silent when offline or current; manual checks answer', async () => {
  for (const options of [{ fail: true }, { next: null }]) {
    const s = setup(options);
    await s.updater.check(); assert.equal(s.asked.length, 0);
    await s.updater.check(true); assert.equal(s.asked.length, 1);
  }
});
test('archive copies get the download page and a failed install offers it', async () => {
  const archive = setup({ kind: 'manual', answers: [0] });
  await archive.updater.check();
  assert.deepEqual(archive.calls, ['check', 'page']);
  const failed = setup({ kind: 'deb', answers: [0, 0], installFails: true });
  assert.equal(await failed.updater.check(), 'failed');
  assert.ok(failed.calls.includes('page'));
});
test('recognizes each Linux install', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-kind-'));
  const at = (execPath, env = {}) => installKind({ env, execPath, resourcesPath: dir });
  assert.equal(at('/opt/IDE-beta/ide-beta'), 'manual');
  fs.writeFileSync(path.join(dir, 'package-type'), 'deb');
  assert.equal(at('/opt/IDE-beta/ide-beta'), 'deb');
  assert.equal(at('/home/me/ide-beta'), 'manual');
  assert.equal(at('/tmp/.mount_x/ide-beta', { APPIMAGE: '/home/me/IDE.AppImage' }), 'appimage');
  fs.rmSync(dir, { recursive: true });
});
test('the new AppImage starts only after the old process exits', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide relaunch ')), app = path.join(dir, 'new app'), mark = path.join(dir, 'started');
  fs.writeFileSync(app, '#!/bin/sh\necho "$APPIMAGE_EXTRACT_AND_RUN" > "$MARK"\n', { mode: 0o755 });
  const old = spawn('sleep', ['30']);
  const child = relaunchAppImage(app, { ...process.env, MARK: mark, APPDIR: '/tmp/appimage_extracted_1' }, old.pid);
  await new Promise(r => setTimeout(r, 500));
  assert.ok(!fs.existsSync(mark));
  child.ref();
  const done = new Promise(r => child.on('exit', r));
  old.kill(); await done;
  assert.equal(fs.readFileSync(mark, 'utf8').trim(), '1');
  fs.rmSync(dir, { recursive: true });
});
test('release check requires a newer version but allows rebuilding the same commit', () => {
  const sha = 'a'.repeat(40), notes = 'IDE-beta 1.0.0-beta.9\n\nBuilt from commit ' + sha + '.\n';
  assert.match(problem('1.0.0-beta.9', 'b'.repeat(40), notes), /not newer/);
  assert.equal(problem('1.0.0-beta.10', 'b'.repeat(40), notes), null);
  assert.equal(problem('1.0.0-beta.9', sha, notes), null);
  assert.equal(problem('1.0.0', sha, ''), null);
});
