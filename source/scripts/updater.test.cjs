const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isNewer, readRelease, createUpdater, replaceFile } = require('../updater.cjs');

const bytes = Buffer.from('the new app'.repeat(500));
const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const release = (version, asset = {}) => ({ body: 'IDE-beta ' + version + '\n\nBuilt from commit abc.', assets: [{ name: 'IDE-beta.exe', size: bytes.length, digest, browser_download_url: 'https://example.test/app', ...asset }] });
function setup(t, feed, data = bytes, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-update-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'IDE-beta.exe'), states = []; fs.writeFileSync(target, 'old');
  const fetch = async url => url.includes('example') ? new Response(data) : Response.json(feed);
  const updater = createUpdater({ platform: 'win32', env: env || { PORTABLE_EXECUTABLE_FILE: target }, version: '1.0.0-beta.19', dir: path.join(dir, 'updates'), fetch, onState: s => states.push(s.status) });
  return { dir, target, updater, states };
}

test('Versions are compared by number', () => {
  assert.ok(isNewer('1.0.0-beta.100', '1.0.0-beta.19')); assert.ok(isNewer('1.0.0', '1.0.0-beta.19')); assert.ok(isNewer('1.0.1-beta.1', '1.0.0'));
  for (const old of ['1.0.0-beta.19', '1.0.0-beta.9', 'nonsense']) assert.ok(!isNewer(old, '1.0.0-beta.19'));
});
test('A release without a version is refused, and one without a checksum is not downloaded', () => {
  assert.throws(() => readRelease({ body: 'Hello' }, 'win32'));
  assert.equal(readRelease(release('1.0.0-beta.20', { digest: null }), 'win32').file, null);
});
test('A newer app is downloaded and verified', async t => {
  const { dir, updater, states } = setup(t, release('1.0.0-beta.20'));
  await Promise.all([updater.check(), updater.check()]);
  assert.deepEqual(updater.state, { status: 'ready', version: '1.0.0-beta.20' });
  assert.equal(states.filter(s => s === 'checking').length, 1);
  const files = fs.readdirSync(path.join(dir, 'updates')); assert.equal(files.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'updates', files[0])), bytes);
});
test('Damaged, short and oversized downloads are thrown away', async t => {
  for (const data of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.concat([bytes, bytes])]) {
    const { dir, updater } = setup(t, release('1.0.0-beta.20'), data);
    assert.equal((await updater.check()).status, 'error');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'updates')), []);
    await assert.rejects(updater.install());
  }
});
test('The same version is current, and installed packages are only told about an update', async t => {
  assert.equal((await setup(t, release('1.0.0-beta.19')).updater.check()).status, 'current');
  assert.equal((await setup(t, release('1.0.0-beta.20'), bytes, {}).updater.check()).status, 'manual');
});
test('The app file is replaced only after the old app has closed', async t => {
  const { dir, target } = setup(t); const source = path.join(dir, 'new'); fs.writeFileSync(source, 'new');
  const old = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
  const replaced = replaceFile(source, target, { pid: old.pid, pause: 20 });
  await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(fs.readFileSync(target, 'utf8'), 'old');
  old.kill(); await replaced; assert.equal(fs.readFileSync(target, 'utf8'), 'new');
  await assert.rejects(replaceFile(path.join(dir, 'missing'), target)); assert.equal(fs.readFileSync(target, 'utf8'), 'new');
});
