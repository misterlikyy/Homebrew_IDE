/* Photographs every screen of the Electron app: electron scripts/screenshots.cjs <empty folder> */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { START, scenes, linked } = require('./scenes.cjs');

const out = path.resolve(process.argv.at(-1));
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'ide-screens-')));
app.disableHardwareAcceleration();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function open(theme, width, height, query) {
  const win = new BrowserWindow({ width, height, useContentSize: true, backgroundColor: '#0A1426',
    webPreferences: { preload: path.join(__dirname, 'screenshots-bridge.cjs'), contextIsolation: false, sandbox: false, backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, '..', 'index.html'), { query });
  await win.webContents.executeJavaScript(START);
  await win.webContents.executeJavaScript(`setTheme('${theme}')`);
  return win;
}
async function photograph(theme, width, height) {
  const save = async (win, name) => fs.writeFileSync(path.join(out, [theme, width, name].join('-') + '.png'), (await win.webContents.capturePage()).toPNG());
  const win = await open(theme, width, height, { ws: '1' });
  for (const [name, code] of scenes) {
    try { await win.webContents.executeJavaScript(code + ';0'); } catch (error) { throw new Error(name + ': ' + error.message); }
    await wait(200);
    await save(win, name);
  }
  const second = await open(theme, width, height, linked.query);
  await wait(1000);
  await save(second, linked.name);
  second.destroy(); win.destroy();
}
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  await photograph('dark', 1280, 860); await photograph('light', 1280, 860); await photograph('dark', 760, 520);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
