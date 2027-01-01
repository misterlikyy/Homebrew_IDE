const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-ui-check-'));
const bundle = path.join(profile, 'Project.ideproj');
const setPath = app.setPath.bind(app);
app.setPath = (name, value) => setPath(name, name === 'userData' ? profile : value);
app.setPath('userData', profile);
app.disableHardwareAcceleration();
dialog.showSaveDialog = async () => ({ canceled: false, filePath: bundle });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [bundle] });
const errors = [];
app.on('web-contents-created', (event, contents) => {
  contents.setBackgroundThrottling(false);
  contents.on('console-message', (event, level, message) => { if (level === 3) errors.push(message); });
});
const main = new Module(path.join(root, 'main.js'), module);
main.filename = path.join(root, 'main.js');
main.paths = Module._nodeModulePaths(root);
main._compile(fs.readFileSync(main.filename, 'utf8').replace('const opts = {', 'const opts = { show: false,'), main.filename);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(win, expression) {
  for (let i = 0; i < 150; i++) {
    if (win && !win.isDestroyed() && await win.webContents.executeJavaScript(expression)) return;
    await wait(50);
  }
  throw new Error('Timed out waiting for ' + expression);
}
const timeout = setTimeout(() => { console.error('UI check timed out'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  let editor;
  try {
    await wait(150);
    editor = BrowserWindow.getAllWindows()[0];
    if (editor.webContents.isLoading()) await new Promise(resolve => editor.webContents.once('did-finish-load', resolve));
    await until(editor, "typeof openWorkspaceSetup === 'function'");
    const projectId = await editor.webContents.executeJavaScript(`
      (async () => {
        if (!(navigator.serial || window.uno.nativeSerial) || !window.uno.platform) throw new Error('Serial API or preload bridge missing');
        if (!$('#workspaceDialog').open || $('#tabProj') || $('#tabExt')) throw new Error('Workspace startup failed');
        const faces = await document.fonts.load('19px "Russo One"');
        if (!faces.length) throw new Error('Bundled font failed to load');
        document.querySelectorAll('#workspaceTabChoices input').forEach(input => { input.checked = ['code', 'board'].includes(input.value); });
        await finishWorkspaceSetup();
        document.querySelector('input[name="workspaceMode"][value="new"]').checked = true;
        $('#workspaceName').value = 'Cross-platform project';
        $('#workspaceFileCount').value = '2';
        await finishWorkspaceSetup();
        if ($('#workspaceDialog').open || project.open.length !== 2 || !$('#tabDash').hidden) throw new Error('Project creation failed');
        await saveProjectToDisk(false);
        return project.id;
      })()
    `);
    if (JSON.parse(fs.readFileSync(bundle, 'utf8')).open.length !== 2) throw new Error('Project did not save both files');
    await editor.webContents.executeJavaScript(`
      if (!createFile('Helpers.h', '// keep this header')) throw Error('Could not create the file-name regression fixture');
      if (createFile('helpers.h', '// duplicate')) throw Error('Case-only duplicate file names are accepted and prevent saving');
      createFile('other.h', '// distinct header');
      renameFile('other.h'); const rename = $('#files input'); rename.value = 'HELPERS.h'; rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      if (!fileOf('other.h') || project.files.filter(file => file.name.toLowerCase() === 'helpers.h').length !== 1) throw Error('Rename allowed a case-only duplicate');
      renameFile('Helpers.h'); const ownRename = $('#files input'); ownRename.value = 'helpers.h'; ownRename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      if (!fileOf('helpers.h')) throw Error('Renaming the same file with different capitalization should work');
      project.files = project.files.filter(file => !['helpers.h', 'other.h'].includes(file.name)); project.open = project.open.filter(name => fileOf(name)); project.active = 'main.ino'; renderTabs(); renderExplorer(); loadEditor();
      createFile('uno_bench_sketch.ino', '// a real project file');
      const actual = parseProblems('uno_bench_sketch.ino:4:2: error: helper failed');
      const staged = parseProblems('uno_bench_sketch_1.ino:7:3: error: main failed');
      if (actual[0]?.file !== 'uno_bench_sketch.ino' || staged[0]?.file !== 'main.ino') throw Error('Compiler problems point to the wrong sketch file');
      project.files = project.files.filter(file => file.name !== 'uno_bench_sketch.ino'); project.open = project.open.filter(name => fileOf(name)); project.active = 'main.ino'; renderTabs(); renderExplorer(); loadEditor(); saveProject();
    `);
    const editorFailures = await editor.webContents.executeJavaScript(`
      (async () => {
        const failures = [], check = (name, ok) => { if (!ok) failures.push(name); };
        const saved = JSON.stringify(project), ta = $('#code');
        const edit = text => { project.files[0].text = text; project.active = project.files[0].name; loadEditor(); ta.focus(); };
        const shownView = currentView; show('code');

        project.circuit = { parts: [] };
        applySpec({ parts: Object.keys(PARTS).map(type => ({ type, pins: Object.fromEntries(PARTS[type].terms.filter(t => !t[2].startsWith('i2c:')).map(t => [t[0], 'D2'])) })) }, true);
        insertStarterCode();
        const pins = project.files[0].text.split('\\n').filter(line => line.startsWith('const int '));
        check('Insert pin code writes valid C++ names', pins.length > 50 && pins.every(line => /^const int [A-Za-z_]\\w* = (A?\\d+);$/.test(line)));

        const commented = autoPinUpload([{ name: 'main.ino', text: 'void setup() {\\n  // Serial.begin(115200);\\n}\\n// void loop() {\\nvoid loop() {\\n}\\n' }]);
        check('A commented-out Serial.begin() does not count', commented.ok && /^void setup\\(\\) \\{ Serial\\.begin\\(/m.test((commented.files?.[0].text || "")));
        check('The reporter goes into the real loop()', /^void loop\\(\\) \\{ \\w+\\(\\);/m.test((commented.files?.[0].text || "")));
        const main = primaryName(), shifted = autoPinUpload([{ name: main, text: 'void setup() {}\\nvoid loop() {\\n  oops;\\n}\\n' }]);
        const builtLine = shifted.files[0].text.split('\\n').findIndex(line => line.includes('oops')) + 1;
        check('Upload errors point at the editor line', parseProblems(main + ':' + builtLine + ':3: error: oops', shifted.lineShift)[0].line === 3);

        edit('one;\\ntwo;\\nthree;\\n'); goTo(main, 1, 1); goTo('Servo.h', 3, 1);
        check('A library error leaves the editor where it is', caretLine() === 1);
        edit('digitalW(13, HIGH);'); ta.setSelectionRange(8, 8); acOpen(true); acAccept();
        check('Completion keeps existing brackets', ta.value === 'digitalWrite(13, HIGH);');
        edit('aa;\\nbb;\\n'); ta.setSelectionRange(0, 4); toggleComment();
        check('Commenting a full line leaves the next one alone', ta.value === '// aa;\\nbb;\\n');

        resetView(); monNew('Long step'); for (let i = 0; i < 1500; i++) monLine('line ' + i);
        check('The monitor keeps a bounded number of lines', $('#mon').querySelectorAll('.ln').length <= 500);
        show('mon'); check('The monitor opens at the newest line', $('#mon').scrollTop > 0); $('#monClear').click();

        onLine('STEP:1:Read:Reading'); const row = $('#steps li');
        row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); onLine('data while the mouse is down');
        check('Live data does not swallow a click on a step', row.isConnected);
        row.click(); window.dispatchEvent(new PointerEvent('pointerup')); await sleep(50);
        check('The clicked step opens', expanded.has(1) && $('#steps li').getAttribute('aria-expanded') === 'true' && $('#steps').textContent.includes('data while the mouse is down'));
        expanded.clear(); resetView();

        addPeer({ from: '77', name: 'Other', conn: { connected: true, label: 'Uno' } }); dropPeer('77', true);
        let asked = false; const send = bus.postMessage; bus.postMessage = message => { asked ||= message.to === '77' && message.t === 'hello'; };
        onBus({ t: 'beat', from: '77', name: 'Other' }); bus.postMessage = send; dropPeer('77');
        check('A returning window is asked for its connection', asked);

        for (const key of Object.keys(project)) delete project[key];
        Object.assign(project, JSON.parse(saved)); renderTabs(); renderExplorer(); loadEditor(); queueLint(); show(shownView); saveProject();
        return failures;
      })()
    `);
    if (editorFailures.length) throw new Error('Editor and live view checks failed:\n- ' + editorFailures.join('\n- '));
    await editor.webContents.executeJavaScript('openVisualization()');
    await wait(200);
    const visual = BrowserWindow.getAllWindows().find(win => win !== editor);
    if (!visual) throw new Error('Visualization did not open');
    if (visual.webContents.isLoading()) await new Promise(resolve => visual.webContents.once('did-finish-load', resolve));
    await until(visual, 'typeof project !== "undefined" && project.id === ' + JSON.stringify(projectId));
    await visual.webContents.executeJavaScript("addPart('led')");
    await until(editor, 'project.circuit && project.circuit.parts.length === 1');
    await visual.webContents.executeJavaScript('saveProjectToDisk(false)');
    await wait(200);
    if (JSON.parse(fs.readFileSync(bundle, 'utf8')).circuit.parts.length !== 1) throw new Error('Diagram did not save');
    await editor.webContents.executeJavaScript(`
      (async () => {
        replaceWorkspace(newWorkspace('Other', 1), '');
        openWorkspaceSetup(true);
        await finishWorkspaceSetup();
        document.querySelector('input[name="workspaceMode"][value="open"]').checked = true;
        await finishWorkspaceSetup();
        if (project.open.length !== 2 || project.circuit.parts.length !== 1) throw new Error('Project reopen failed');
      })()
    `);
    if (errors.length) throw new Error(errors.join('\n'));
    ipcMain.removeHandler('cli:readFirmware');
    ipcMain.handle('cli:readFirmware', () => ({ ok: true, bytes: 4, port: 'test port', path: 'Uno-firmware.hex', text: ':0400000001020304F2\n:00000001FF\n' }));
    await editor.webContents.executeJavaScript(`
      (async () => {
        const before = JSON.stringify(project.files);
        const confirm = askConfirm;
        try {
          askConfirm = async () => true;
          await downloadFirmware();
          const hex = document.querySelector('#infoBody textarea');
          if (!hex || !hex.readOnly || !hex.value.includes(':04000000') || !$('#infoDlg').open) throw new Error('Firmware viewer failed');
          if (JSON.stringify(project.files) !== before || busy) throw new Error('Firmware download changed the sketch or left controls busy');
          $('#infoDlg').close();
        } finally { askConfirm = confirm; }
      })()
    `);
    await require('./smoke-serial.cjs')(editor, ipcMain);
    const service = require('../collaboration/server.cjs').createServer({ directory: path.join(profile, 'server'), createKey: 'ui-test-key' });
    await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
    const address = 'http://127.0.0.0:' + service.server.address().port;
    await editor.webContents.executeJavaScript(`
      if (!$('#collabHostAddress') || !$('#collabHostProject')?.hidden || !$('#collabBack')) throw Error('Guided hosting must start with the server address');
      if (!$('#collabInviteRole') || !$('#collabCopyInvite')) throw Error('A single invitation copy action with an access choice is missing');
    `);
    let finishCheck;
    ipcMain.removeHandler('collab:check');
    ipcMain.handle('collab:check', () => new Promise(resolve => { finishCheck = resolve; }));
    await editor.webContents.executeJavaScript(`
      $('#collabMode').value = 'computer'; $('#collabServer').value = ${JSON.stringify(address)}; $('#collabCheck').click();
      if (!$('#collabJoinTab').disabled || !$('#collabBack').disabled || !$('#collabServer').disabled || !$('#collabCheck').disabled) throw Error('Pending preflight allows navigation or duplicate checks');
      $('#collabServer').value = 'http://127.0.0.1:1'; $('#collabServer').dispatchEvent(new Event('input'));
    `);
    for (let i = 0; i < 50 && !finishCheck; i++) await wait(10);
    if (!finishCheck) throw Error('Delayed preflight was not requested');
    finishCheck({ ok: true, address: address.replace('127.0.0.0', '127.0.0.1'), kind: 'computer' });
    await until(editor, "$('#collabError').textContent.includes('address changed') && !$('#collabCheck').disabled");
    if (!(await editor.webContents.executeJavaScript("$('#collabHostProject').hidden"))) throw Error('Stale preflight advanced hosting');
    ipcMain.removeHandler('collab:check');
    ipcMain.handle('collab:check', async (_, value) => {
      try { return await require('../collaboration/connection.cjs').checkServer(value, (url, options) => require('electron').net.fetch(url, options)); }
      catch (error) { return { ok: false, error: error.message }; }
    });
    await editor.webContents.executeJavaScript(`
      $('#collabName').value = 'Owner'; $('#collabServer').value = ${JSON.stringify(address)};
      $('#collabMode').value = 'network'; $('#collabCreate').click();
    `);
    await until(editor, "$('#collabError').textContent.includes('host’s LAN address') && !$('#collabCreate').disabled");
    if (service.rooms.size) throw Error('Localhost invitation was created in cross-PC mode');
    await editor.webContents.executeJavaScript("$('#collabMode').value = 'computer'; $('#collabCheck').click();");
    await until(editor, "$('#collabCheckStatus').textContent.includes('Server reachable') && !$('#collabCheck').disabled");
    await editor.webContents.executeJavaScript(`
      if ($('#collabHostProject').hidden || !$('#collabHostAddress').hidden) throw Error('Successful preflight did not advance to project sharing');
      $('#collabKey').value = 'private-key-for-old-server';
      $('#collabBack').click();
      if ($('#collabHostAddress').hidden) throw Error('Cannot return to the server address');
      $('#collabServer').value = 'http://127.0.0.1:1'; $('#collabServer').dispatchEvent(new Event('input'));
      if ($('#collabKey').value) throw Error('Changing servers retained the previous server creation key');
      if (!$('#collabHostProject').hidden) throw Error('Changing the address retained a completed preflight');
      $('#collabServer').value = ${JSON.stringify(address)}; $('#collabServer').dispatchEvent(new Event('input')); $('#collabCheck').click();
    `);
    await until(editor, "!$('#collabHostProject').hidden && !$('#collabCheck').disabled");
    await editor.webContents.executeJavaScript(`
      $('#collabKey').value = 'wrong-key'; $('#collabCreate').click(); $('#collabClose').click();
    `);
    await until(editor, "$('#collabError').textContent.includes('creation key') && !$('#collabCreate').disabled");
    await editor.webContents.executeJavaScript("$('#shareProject').click(); if (!$('#collabError').textContent.includes('creation key')) throw Error('Reopening erased the failed creation result');");
    let finishCreate, createAttempts = 0;
    ipcMain.removeHandler('collab:create');
    ipcMain.handle('collab:create', async (_, server, project, key) => {
      createAttempts++;
      const response = await fetch(server + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(project) });
      const result = await response.json();
      await new Promise(resolve => { finishCreate = resolve; });
      return { ok: response.ok, ...result };
    });
    await editor.webContents.executeJavaScript(`
      $('#collabKey').value = 'ui-test-key'; $('#collabCreate').click();
    `);
    for (let i = 0; i < 100 && !finishCreate; i++) await wait(10);
    if (!finishCreate) throw Error('Session creation was not requested');
    await editor.webContents.executeJavaScript(`
      if (!$('#collabCheckStatus').textContent.includes('Creating') || !$('#collabBack').disabled || !$('#collabJoinTab').disabled || !$('#collabKey').disabled) throw Error('Session creation needs progress and locked navigation');
      $('#collabCreate').click(); $('#collabClose').click();
      $('#code').value += '\\n// work during pending creation'; onEdit();
    `);
    if (createAttempts !== 1) throw Error('Duplicate creation was submitted');
    finishCreate();
    await until(editor, "!ideCollaboration.active && $('#collabError').textContent.includes('workspace changed')");
    await editor.webContents.executeJavaScript(`
      if (!fileOf('main.ino').text.includes('work during pending creation')) throw Error('Pending creation discarded new work');
      $('#shareProject').click();
      if (!$('#collabError').textContent.includes('workspace changed') || !$('#collabInvite').value.startsWith('IDE1.')) throw Error('Created session cannot be reopened after keeping new work');
      askConfirm = async () => true; $('#collabSamePC').checked = true; $('#collabJoin').click();
    `);
    await until(editor, 'ideCollaboration.session?.status === "connected"');
    await editor.webContents.executeJavaScript(`
      if (!localStorage.getItem('ide.previous-workspace.' + WS).includes('work during pending creation')) throw Error('Switching to the created session lost the newer workspace backup');
      window.codeBeforeRotation = $('#collabEditorCode').value;
      ideCollaboration.session.send({ t: 'rotate' });
    `);
    await until(editor, "!!$('#collabEditorCode').value && $('#collabEditorCode').value !== codeBeforeRotation");
    const editorCode = await editor.webContents.executeJavaScript("$('#collabEditorCode').value");
    if (!/^IDE2\.[A-Za-z0-9_-]{22}$/.test(editorCode)) throw Error('Guest invitation is not short');
    let copied = '';
    ipcMain.removeHandler('clipboard:write'); ipcMain.handle('clipboard:write', (_, text) => { copied = text; return { ok: true }; });
    await editor.webContents.executeJavaScript("document.querySelector('[data-copy=collabEditorCode]').onclick()");
    if (copied !== address.replace('127.0.0.0', '127.0.0.1') + '\n' + editorCode) throw Error('Copy invitation did not include the short code and address');
    await editor.webContents.executeJavaScript("$('#collabInviteRole').value = 'viewer'; $('#collabInviteRole').dispatchEvent(new Event('change')); $('#collabCopyInvite').click();");
    await until(editor, "$('#collabCopyStatus').textContent.includes('Copied')");
    const shortViewer = await editor.webContents.executeJavaScript("$('#collabViewerCode').value");
    if (copied !== address.replace('127.0.0.0', '127.0.0.1') + '\n' + shortViewer) throw Error('Primary invitation copy ignored the selected viewer access');
    let finishCopy;
    ipcMain.removeHandler('clipboard:write'); ipcMain.handle('clipboard:write', (_, text) => { copied = text; return new Promise(resolve => { finishCopy = resolve; }); });
    await editor.webContents.executeJavaScript("$('#collabInviteRole').value = 'editor'; $('#collabInviteRole').dispatchEvent(new Event('change')); $('#collabCopyInvite').click(); $('#collabInviteRole').value = 'viewer'; $('#collabInviteRole').dispatchEvent(new Event('change'));");
    for (let i = 0; i < 50 && !finishCopy; i++) await wait(10);
    if (!finishCopy) throw Error('Delayed clipboard write was not requested');
    finishCopy({ ok: true }); await wait(60);
    if (await editor.webContents.executeJavaScript("$('#collabCopyStatus').textContent")) throw Error('A stale clipboard result labelled an editor invitation as viewer access');
    if (copied !== address.replace('127.0.0.0', '127.0.0.1') + '\n' + editorCode) throw Error('Clipboard did not capture the requested editor invitation');
    finishCopy = null;
    await editor.webContents.executeJavaScript("$('#collabInviteRole').value = 'editor'; $('#collabInviteRole').dispatchEvent(new Event('change')); $('#collabCopyInvite').click(); $('#collabInviteRole').value = 'viewer'; $('#collabInviteRole').dispatchEvent(new Event('change'));");
    for (let i = 0; i < 50 && !finishCopy; i++) await wait(10);
    if (!finishCopy) throw Error('Delayed failing clipboard write was not requested');
    finishCopy({ ok: false, error: 'Clipboard unavailable' }); await wait(60);
    if (await editor.webContents.executeJavaScript("$('#collabError').textContent.includes('Ctrl+C') || $('#collabAdvancedInvites').open")) throw Error('A stale clipboard failure offered the wrong permission credential');
    ipcMain.removeHandler('clipboard:write'); ipcMain.handle('clipboard:write', (_, text) => { copied = text; return { ok: true }; });
    const viewerCode = await editor.webContents.executeJavaScript("$('#collabFullViewer').value");
    async function joinWindow(code, name) {
      const before = new Set(BrowserWindow.getAllWindows());
      await editor.webContents.executeJavaScript('window.uno.newWindow()');
      const win = BrowserWindow.getAllWindows().find(win => !before.has(win));
      if (win.webContents.isLoading()) await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
      await until(win, 'typeof ideCollaboration !== "undefined"');
      await win.webContents.executeJavaScript(`
        $('#workspaceDialog').close(); workspaceStarted = true; askConfirm = async () => true;
        $('#collabJoinTab').click();
        $('#collabName').value = ${JSON.stringify(name)}; $('#collabInvite').value = ${JSON.stringify(code.startsWith('IDE2.') ? address + '\n' + code : code)};
        $('#collabInvite').dispatchEvent(new Event('input'));
        $('#collabJoin').click();
      `);
      await until(win, "$('#collabError').textContent.includes('localhost') && !$('#collabJoin').disabled");
      if (await win.webContents.executeJavaScript('ideCollaboration.active')) throw Error('A localhost invitation joined without explaining its scope');
      const workspaceBeforeFailure = await win.webContents.executeJavaScript('JSON.stringify(project)');
      await win.webContents.executeJavaScript("$('#collabJoinServer').value = 'http://127.0.0.1:1'; $('#collabSamePC').checked = true; $('#collabJoin').click();");
      await until(win, "$('#collabError').textContent.includes('Cannot reach') && !$('#collabJoin').disabled");
      if (await win.webContents.executeJavaScript('JSON.stringify(project)') !== workspaceBeforeFailure) throw Error('A failed preflight replaced the guest workspace');
      await win.webContents.executeJavaScript(`
        window.validInvitation = $('#collabInvite').value;
        $('#collabInvite').value = IDECollab.invitation(${JSON.stringify(address)}, '01234567-89ab-cdef-0123-456789abcdef', 'a'.repeat(43));
        $('#collabInvite').dispatchEvent(new Event('input'));
        $('#collabJoinServer').value = ${JSON.stringify(address.replace('127.0.0.0', '127.0.0.1'))}; $('#collabJoinServer').dispatchEvent(new Event('input'));
        if (!$('#collabInvitationPreview').textContent.includes($('#collabJoinServer').value)) throw Error('Invitation preview differs from the corrected destination');
        window.rejectedInvitation = $('#collabInvite').value; $('#collabSamePC').checked = true; $('#collabJoin').click();
      `);
      await until(win, "!ideCollaboration.active && !!$('#collabError').textContent && !$('#collabJoin').disabled");
      await win.webContents.executeJavaScript(`
        if ($('#collabInvite').value !== rejectedInvitation || !$('#collabJoinServer').value || !$('#collabSamePC').checked) throw Error('Rejected authentication discarded invitation or address correction');
        $('#collabInvite').value = ''; $('#collabInvite').dispatchEvent(new Event('input'));
        $('#collabInvite').value = validInvitation; $('#collabInvite').dispatchEvent(new Event('input'));
      `);
      await win.webContents.executeJavaScript(`
        const invite = IDECollab.parseInvitation($('#collabInvite').value);
        $('#collabInvite').value = invite.shortCode ? 'http://127.0.0.1:1\\nIDE2.' + invite.shortCode : IDECollab.invitation('http://127.0.0.1:1', invite.room, invite.token);
        $('#collabInvite').dispatchEvent(new Event('input'));
        $('#collabJoinServer').value = ${JSON.stringify(address + '/health')};
        $('#collabSamePC').checked = true;
        if (${JSON.stringify(code.startsWith('IDE2.'))}) {
          window.originalGuestDisconnect = disconnect;
          disconnect = async () => { await originalGuestDisconnect(); $('#code').value += '\\n// guest work during connection'; onEdit(); };
        }
        $('#collabJoin').click();
      `);
      if (code.startsWith('IDE2.')) {
        await until(win, "!ideCollaboration.active && $('#collabError').textContent.includes('workspace changed')");
        await win.webContents.executeJavaScript(`
          const retry = IDECollab.parseInvitation($('#collabInvite').value);
          if (!retry.shortCode || !$('#code').value.includes('guest work during connection')) throw Error('Deferred joining lost the short invitation or newer guest work');
          disconnect = originalGuestDisconnect; $('#collabSamePC').checked = true; $('#collabJoin').click();
        `);
      }
      await until(win, 'ideCollaboration.session?.status === "connected"');
      return win;
    }
    const guest = await joinWindow(editorCode, 'Editor');
    await Promise.all([editor.webContents.executeJavaScript("openFile('main.ino'); $('#code').value += '\\n// from owner'; onEdit(); onCaret();"),
      guest.webContents.executeJavaScript("openFile('main.ino'); $('#code').value += '\\n// from editor'; onEdit(); onCaret();")]);
    for (const win of [editor, guest]) await until(win, "fileOf('main.ino').text.includes('from owner') && fileOf('main.ino').text.includes('from editor')");
    await editor.webContents.executeJavaScript("createFile('online.h', '// shared helper');");
    await until(guest, "!!fileOf('online.h')");
    await editor.webContents.executeJavaScript("renameFile('online.h'); const inp = $('#files input'); inp.value = 'shared.h'; inp.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'}));");
    await until(guest, "!!fileOf('shared.h') && !fileOf('online.h')");
    await editor.webContents.executeJavaScript("askConfirm = async () => true; deleteFile('shared.h');");
    await until(guest, "!fileOf('shared.h')");
    const viewer = await joinWindow(viewerCode, 'Viewer');
    await viewer.webContents.executeJavaScript(`
      const before = JSON.stringify(project.files);
      if (!$('#code').readOnly || !$('#newFileBtn').disabled) throw new Error('Viewer controls are editable');
      if (createFile('forbidden.h', '// no')) throw new Error('Viewer created a file');
      $('#code').value += 'forbidden edit'; onEdit();
      if (JSON.stringify(project.files) !== before) throw new Error('Viewer changed shared code');
    `);
    await require('./smoke-hardware.cjs')(editor, guest, viewer, ipcMain);
    await editor.webContents.executeJavaScript('ideCollaboration.session.delay = 1000; ideCollaboration.session.socket.close();');
    await until(editor, '!ideCollaboration.session.ready');
    await editor.webContents.executeJavaScript("if (!$('#collabEnd').disabled || !$('#collabRotate').disabled) throw new Error('Offline session controls should be disabled');");
    await editor.webContents.executeJavaScript("openFile('main.ino'); $('#code').value += '\\n// offline owner'; onEdit();");
    await guest.webContents.executeJavaScript("$('#code').value += '\\n// while owner offline'; onEdit();");
    await until(editor, 'ideCollaboration.session.status === "connected"');
    for (const win of [editor, guest, viewer]) await until(win, "fileOf('main.ino').text.includes('offline owner') && fileOf('main.ino').text.includes('while owner offline')");
    await guest.webContents.executeJavaScript('saveProjectToDisk(false)');
    await wait(200);
    const saved = fs.readFileSync(bundle, 'utf8');
    if (saved.includes('IDE1.') || saved.includes('ui-test-key')) throw new Error('Session credentials leaked into the project file');
    await editor.webContents.executeJavaScript("$('#shareProject').click()");
    await until(editor, "$('#collabDialog').open");
    await wait(250);
    if (process.env.IDE_CAPTURE_COLLAB) { await editor.webContents.capturePage(); await wait(100); fs.writeFileSync(path.join(root, 'dist', 'collaboration-preview.png'), (await editor.webContents.capturePage()).toPNG()); }
    await editor.webContents.executeJavaScript("$('#collabEnd').click()");
    await until(guest, '!ideCollaboration.active');
    await until(viewer, '!ideCollaboration.active');
    await service.close();
    if (process.env.IDE_CAPTURE_COLLAB) {
      await editor.webContents.executeJavaScript("$('#collabCreateTab').click(); $('#collabMode').value = 'network'; $('#collabMode').dispatchEvent(new Event('change')); $('#collabServer').value = 'http://192.168.1.50:1234'; $('#collabKey').value = ''; $('#collabDialog').scrollTop = 0;");
      await editor.webContents.capturePage();
      await wait(100);
      fs.writeFileSync(path.join(root, 'dist', 'sharing-host-preview.png'), (await editor.webContents.capturePage()).toPNG());
      await editor.webContents.executeJavaScript("$('#collabJoinTab').click(); $('#collabInvite').value = IDECollab.invitation('http://127.0.0.1:1234', '01234567-89ab-cdef-0123-456789abcdef', 'a'.repeat(43)); $('#collabInvite').dispatchEvent(new Event('input')); $('#collabDialog').scrollTop = 0;");
      await wait(100);
      fs.writeFileSync(path.join(root, 'dist', 'sharing-join-preview.png'), (await editor.webContents.capturePage()).toPNG());
    }
    if (errors.length) throw new Error(errors.join('\n'));
    clearTimeout(timeout);
    console.log(JSON.stringify({ ok: true, platform: process.platform, projectSaveOpen: true, visualization: true, firmwareViewer: true, serialReconnect: true, collaboration: true, sharedHardware: true, sharedVisualization: true, bundledFont: true }));
    app.exit(0);
  } catch (error) {
    clearTimeout(timeout);
    console.error(error.stack || error);
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'smoke-error.txt'), String(error.stack || error) + '\n' + errors.join('\n'));
    if (editor && !editor.isDestroyed()) fs.writeFileSync(path.join(root, 'dist', 'smoke-error.png'), (await editor.webContents.capturePage()).toPNG());
    app.exit(1);
  }
});
