/* Runs before the interface in every window and gives it window.uno, its only way to the engine. */
(() => {
  const call = (name, ...args) => (window.__ideInvoke || window.__TAURI_INTERNALS__.invoke)('call', { name, args });
  const command = name => (...args) => call(name, ...args);
  const loaded = call('window:loaded');        // a reloaded page lets go of its old serial connection first
  const serial = new Set(), output = new Set();
  const edit = {
    paste: async () => { const text = await call('clipboard:read'); if (text) document.execCommand('insertText', false, text); }
  };
  window.uno = {
    platform: "__PLATFORM__", nativeSerial: true,
    nativeSerialPorts: command('serial:native:ports'), nativeSerialOpen: async (...args) => { await loaded; return call('serial:native:open', ...args); },
    nativeSerialWrite: (token, data) => call('serial:native:write', token, Array.from(data)), nativeSerialClose: command('serial:native:close'),
    onNativeSerial: fn => { serial.add(fn); return () => serial.delete(fn); },
    createSession: command('collab:create'), checkServer: command('collab:check'), resolveInvitation: command('collab:resolve'),
    copyText: command('clipboard:write'),
    cliCheck: command('cli:check'), installCore: command('cli:installCore'), compile: command('cli:compile'), upload: command('cli:upload'), readFirmware: command('cli:readFirmware'),
    pkgSearch: command('pkg:search'), pkgInstalled: command('pkg:installed'), pkgInstall: command('pkg:install'), pkgUpgrade: command('pkg:upgrade'),
    pkgRemove: command('pkg:remove'), pkgUrls: command('pkg:urls'), listBoards: command('pkg:boards'),
    writeFile: command('file:write'), openFile: command('file:open'), saveFile: command('file:save'), openProject: command('project:open'), saveProject: command('project:save'),
    edit: name => { if (edit[name]) edit[name](); else document.execCommand(name); },
    checkForUpdates: command('app:checkUpdates'), uiInfo: command('ui:info'), installUi: command('ui:install'), resetUi: command('ui:reset'),
    newWindow: command('window:new'), focusWindow: command('window:focus'), closeWindow: command('window:close'),
    describePorts: command('serial:describe'), setPreferredPort: command('serial:prefer'),
    onOutput: fn => { output.add(fn); }
  };

  /* A question from the engine, in the style of the app's own dialogs. */
  function question({ id, message, detail, buttons, focus }) {
    const dialog = document.createElement('dialog'); dialog.className = 'wdlg'; dialog.style.width = 'min(480px,94vw)';
    const add = (parent, tag, text, css) => { const element = document.createElement(tag); element.textContent = text; element.style.cssText = css; parent.append(element); return element; };
    const body = add(dialog, 'div', '', 'padding:22px');
    add(body, 'h2', message, 'margin:0 0 10px;font-size:16px;line-height:1.4');
    if (detail) add(body, 'p', detail, 'margin:0;white-space:pre-line;color:var(--mute);font-size:13px');
    const row = add(body, 'div', '', 'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:20px');
    const answer = index => { call('answer', id, index); dialog.close(); dialog.remove(); };
    const all = buttons.map((text, index) => { const button = add(row, 'button', text, ''); button.type = 'button'; if (!index) button.className = 'primary'; button.onclick = () => answer(index); return button; });
    dialog.addEventListener('cancel', event => { event.preventDefault(); answer(buttons.length - 1); });
    document.body.append(dialog); dialog.showModal(); all[focus]?.focus();
  }
  window.__ide = {
    event(name, value) { if (name === 'question') question(value); else (name === 'serial' ? serial : output).forEach(fn => fn(value)); },
    close() { try { window.dispatchEvent(new Event('beforeunload')); } finally { call('window:closed'); } }
  };
  // On Windows the browser's own close() ends only the page and leaves an empty window behind.
  window.close = () => window.__ide.close();

  /* Work saved by the Electron versions, brought over once before the interface starts. */
  const before = "__BEFORE__";
  if (before && !localStorage.getItem('ide.moved')) {
    const missing = [], names = Object.keys(before).sort((a, b) => b.startsWith('ide.project.') - a.startsWith('ide.project.'));
    for (const name of names) { try { localStorage.setItem(name, before[name]); } catch { missing.push(name); } }
    try { localStorage.setItem('ide.moved', '1'); } catch {}
    addEventListener('load', () => call('storage:moved', missing));
  }

  /* The window is an app, not a web page. */
  addEventListener('contextmenu', event => event.preventDefault());
  for (const name of ['dragover', 'drop']) addEventListener(name, event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  addEventListener('keydown', event => {
    const key = event.key.toLowerCase(), control = event.ctrlKey || event.metaKey;
    if (!event.defaultPrevented && (['f3', 'f5', 'f7'].includes(key) || control && ['r', 'p', 'f', 'g', 'j', 'u'].includes(key) || event.altKey && ['arrowleft', 'arrowright'].includes(key))) event.preventDefault();
  });

  if ("__CHECK__") addEventListener('load', () => setTimeout(() => call('startup',
    !!(window.IDESerial && window.IDECollab && window.ideCollaboration?.requestHardware && typeof openWorkspaceSetup === 'function' && document.querySelector('#workspaceDialog').open && localStorage)), 200));
})();
