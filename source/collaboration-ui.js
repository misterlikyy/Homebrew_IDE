/* Shared code and visualization; opt-in Arduino hosting uses the session relay. */
(() => {
  if (VIEW) { $('#shareProject').hidden = true; return; }
  const style = document.createElement('style');
  style.textContent = `
    #collabDialog{width:min(650px,94vw);max-height:88vh;overflow:auto;padding:24px;border-radius:16px}
    #collabDialog [hidden]{display:none!important}#collabDialog section{border:1px solid var(--line);border-radius:12px;padding:18px;margin:14px 0}
    #collabDialog .collab-step{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--accent);margin:0 0 8px}
    #collabDialog details{margin:14px 0}#collabDialog summary{cursor:pointer;color:var(--mute);font-size:12px}#collabDialog button:disabled{opacity:.55;cursor:wait}
    #collabDialog .collab-primary-copy{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:end}#collabDialog .collab-primary-copy label{margin-top:0}
    #collabDialog button{min-height:34px}#collabDialog .collab-state{padding:10px 12px;border:1px solid var(--line);border-radius:8px;font-size:12px;line-height:1.6}
    #collabDialog h2{margin:0 0 8px}#collabDialog h3{margin:20px 0 8px;font-size:14px}
    #collabDialog label{display:block;margin:12px 0 5px;font-size:12px;color:var(--mute)}
    #collabDialog input,#collabDialog textarea,#collabDialog select{width:100%;box-sizing:border-box;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:9px;font:12px var(--mono)}
    #collabDialog input[type=checkbox]{width:auto}#collabDialog .collab-warning{border-left:3px solid var(--accent);padding-left:10px}#collabCheckStatus{font-size:12px;line-height:1.6;color:var(--accent)}
    #collabDialog textarea{resize:vertical;min-height:70px}#collabDialog .collab-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
    #collabDialog .collab-note{color:var(--mute);font-size:12px;line-height:1.6}#collabError{color:var(--err);white-space:pre-wrap}
    #collabPeople{display:grid;gap:8px;padding:0;list-style:none}#collabPeople li{border-left:3px solid;padding-left:9px;font-size:12px}
    #collabCursors{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:5}.collab-caret{position:absolute;border-left:2px solid;height:20px}
    .collab-caret span{position:absolute;bottom:100%;left:-2px;font:10px var(--mono);color:#fff;padding:2px 4px;border-radius:3px;white-space:nowrap}
    #shareProject[data-live="true"]{border-color:var(--accent);color:var(--accent)}
    #collabDialog .collab-switch{display:flex;gap:8px;margin:18px 0 8px}#collabDialog .collab-switch button{flex:1}#collabDialog .collab-switch [aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
  `;
  document.head.appendChild(style);
  const dialog = document.createElement('dialog'); dialog.id = 'collabDialog'; dialog.className = 'wdlg';
  dialog.setAttribute('aria-labelledby', 'collabHeading');
  dialog.innerHTML = `
    <h2 id="collabHeading">Share project</h2>
    <p class="collab-note">Edit code and visualization together. Share an Arduino for uploads and live views from another PC.</p>
    <label for="collabName">Your display name</label><input id="collabName" maxlength="40" autocomplete="nickname" placeholder="Your name">
    <div id="collabSetup">
      <div class="collab-switch" aria-label="Share or join"><button id="collabCreateTab" aria-pressed="true">Host a project</button><button id="collabJoinTab" aria-pressed="false">Join a project</button></div>
      <div id="collabCreateSection">
      <section id="collabHostAddress"><p class="collab-step">Step 1 of 2 · Connect your server</p>
      <label for="collabServer">Server address</label><input id="collabServer" placeholder="http://192.168.1.50:1234" spellcheck="false" autocomplete="off">
      <p class="collab-note">Use the “Address for all PCs” from your server setup. We remember your last working address.</p>
      <details id="collabConnectionOptions"><summary>Connection options</summary>
      <label for="collabMode">Where are you collaborating?</label><select id="collabMode"><option value="network">PCs on the same network</option><option value="computer">Only on this PC</option><option value="internet">Over the internet with HTTPS</option></select></details>
      <p id="collabAddressHint" class="collab-note collab-warning"></p>
      <button id="collabCheck" class="primary">Continue — check connection</button></section>
      <section id="collabHostProject" hidden><p class="collab-step">Step 2 of 2 · Share your project</p>
      <p id="collabProjectSummary" class="collab-state"></p>
      <label for="collabKey">Private creation key</label><input id="collabKey" type="password" autocomplete="off" placeholder="Paste the key from server setup">
      <p class="collab-note">Only the session owner needs this key. Find it on the server PC with <code>bash server.sh key</code>. Guests use an invitation instead.</p>
      <div class="collab-actions"><button id="collabBack">Back</button><button id="collabCreate" class="primary">Share this project</button></div></section>
      </div><div id="collabJoinSection" hidden>
      <section><p class="collab-step">Paste once · Join together</p><label for="collabInvite">Invitation from your host</label><textarea id="collabInvite" spellcheck="false" placeholder="Paste the copied invitation here — address and code together"></textarea>
      <p id="collabInvitationPreview" class="collab-note" role="status">Short and older full invitations both work. You do not need the creation key.</p>
      <details id="collabJoinDetails" hidden><summary>Server address and connection options</summary><label for="collabJoinServer">Connect to this server</label><input id="collabJoinServer" spellcheck="false">
      <p id="collabJoinHint" class="collab-note collab-warning"></p><label id="collabSameLabel"><input type="checkbox" id="collabSamePC"> I am joining on the PC that runs the server</label><button id="collabJoinCheck">Test connection again</button></details>
      <div class="collab-actions"><button id="collabJoin" class="primary">Join project</button></div>
      <p class="collab-note">We check the connection automatically and back up your current workspace before switching.</p></section>
      </div>
      <details class="collab-note"><summary>Server setup and connection help</summary><p>No public server is provided. Run your own on Linux Mint, Ubuntu, Debian or Fedora.</p><ol><li>Extract the server ZIP, open its folder in a terminal and run <code>bash server.sh</code>. First launch starts setup. Choose 1 for local-network sharing.</li><li>Copy the <strong>Address for all PCs</strong> here, including on the host PC. Keep the creation key private.</li><li>Choose Continue, enter the key, then Share this project. Copy an invitation and send it to your guest.</li><li>Guests paste everything and choose Join project. They do not need server setup or the creation key.</li></ol><p>Localhost or 127.0.0.1 points to the PC using it. For another PC, open the invitation’s connection options and enter the server’s LAN address.</p><p>If connection fails, open the address followed by <code>/health</code> in this PC’s browser. <code>"ok":true</code> confirms server access. Otherwise check the server PC, network and firewall.</p><button id="collabRecover">Open recovered local draft</button></details>
    </div>
    <div id="collabSession" hidden>
      <h3 id="collabState" role="status">Connecting…</h3><p class="collab-note" id="collabDetail"></p><p id="collabAccessNote" class="collab-note"></p>
      <ul id="collabPeople" aria-label="Session participants"></ul>
      <p id="collabHardwareStatus" class="collab-note"></p>
      <div id="collabOwner" hidden>
        <section><h3 style="margin-top:0">Invite someone</h3>
        <div class="collab-primary-copy"><div><label for="collabInviteRole">Their access</label><select id="collabInviteRole"><option value="editor">Editor — edit code and use the shared Arduino</option><option value="viewer">Viewer — watch without making changes</option></select></div><button id="collabCopyInvite" class="primary">Copy invitation</button></div>
        <p id="collabCopyStatus" class="collab-note" role="status"></p><p id="collabInviteHint" class="collab-note"></p>
        <label><input type="checkbox" id="collabHardware" aria-describedby="collabHardwareStatus"> Share my Arduino with editors</label><p class="collab-note">Uploads and serial commands run on this PC. Guests see its live Dashboard, Board, Monitor and Visualization.</p></section>
      </div>
      <div class="collab-actions"><button data-shared-view="dash">Dashboard</button><button data-shared-view="board">Board</button><button data-shared-view="mon">Monitor</button><button data-shared-view="proj">Visualization</button></div>
      <details id="collabDiagnostics"><summary>Connection details and Arduino help</summary><button id="collabHardwareCheck">Check Arduino sharing support</button>
      <p id="collabHardwareCheckResult" class="collab-note" role="status"></p>
      <details id="collabHardwareHelp" class="collab-note"><summary>Enable sharing on an older server</summary><p>Update the app and Linux server. On the server PC, open its existing folder and run <code>bash server.sh update</code>. Keep that folder, its <code>.env</code>, and Docker volumes.</p><p>Missing server.sh or update-server.sh? In that existing server folder, run these two commands:</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">curl -fL https://raw.githubusercontent.com/misterlikyy/Homebrew_IDE/main/source/hosting/linux/update-server.sh -o /tmp/ide-beta-update.sh
bash /tmp/ide-beta-update.sh "$PWD"</pre><p>The app reconnects after the update. Enable Arduino sharing in the owner’s window on the PC with the Arduino.</p></details></details>
      <details id="collabAdvancedInvites" hidden><summary>Invitation details and owner recovery</summary>
        <label for="collabShareServer">Server address — included when you copy a short invitation</label><input id="collabShareServer" readonly><button data-copy="collabShareServer">Copy server address</button>
        <label for="collabEditorCode">Editor invitation — can change code</label><input id="collabEditorCode" readonly aria-label="Editor invitation"><button data-copy="collabEditorCode">Copy editor invitation</button>
        <label for="collabViewerCode">Viewer invitation — can read code</label><input id="collabViewerCode" readonly aria-label="Viewer invitation"><button data-copy="collabViewerCode">Copy viewer invitation</button>
        <details><summary>Full invitations for older apps</summary><label for="collabFullEditor">Full editor invitation</label><textarea id="collabFullEditor" readonly></textarea><button data-copy="collabFullEditor">Copy full editor invitation</button><label for="collabFullViewer">Full viewer invitation</label><textarea id="collabFullViewer" readonly></textarea><button data-copy="collabFullViewer">Copy full viewer invitation</button></details>
        <details><summary>Owner recovery code — keep private</summary><p class="collab-note">Keep this code to reopen the session as its owner. Credentials are not stored in your sketch or project file.</p><textarea id="collabOwnerCode" readonly aria-label="Owner recovery invitation"></textarea><button data-copy="collabOwnerCode">Copy owner recovery code</button></details>
      </details>
      <details id="collabManage" hidden><summary>Manage this session</summary><p class="collab-note">Replacing invitations disconnects guests. Ending a session deletes its server copy.</p><div class="collab-actions"><button id="collabRotate" hidden>Replace guest invitations</button><button id="collabEnd" hidden>End session for everyone</button></div></details>
      <div class="collab-actions"><button id="collabLeave">Leave session</button></div>
      <p class="collab-note">Leaving keeps a local copy. File → Restore Previous Workspace returns to your previous project. Sessions expire after 7 days without changes. Keep your owner recovery code to reopen your session.</p>
    </div>
    <p id="collabCheckStatus" role="status"></p><p id="collabError" role="status"></p><div class="collab-actions"><button id="collabClose">Close</button></div>`;
  document.body.appendChild(dialog);
  const overlay = document.createElement('div'); overlay.id = 'collabCursors'; overlay.setAttribute('aria-hidden', 'true'); $('.codewrap').appendChild(overlay);
  let session = null, applying = false, keys = {}, people = [], statusMessage = '', presenceTimer, changing = false, firstApply = false, joining = false;
  let initialAttempt = null, pendingOwner = null, copyVersion = 0;
  const workspaceStamp = () => JSON.stringify({ id: project.id, name: project.name, files: filesPayload(), circuit: project.circuit });
  const palette = ['#df547b', '#00a893', '#9873e6', '#d78422', '#348ee4', '#a967a2'];
  const color = id => palette[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
  const error = message => { $('#collabError').textContent = message || ''; if (message && dialog.open) $('#collabError').scrollIntoView({ block: 'nearest' }); };
  const backup = () => { try { localStorage.setItem('ide.collab-recovery.' + WS, JSON.stringify(project)); } catch { error('Local draft storage is full. Save a project copy to disk.'); } };
  const cursor = () => session?.cursor(curFile()?.collabId, $('#code').selectionStart, $('#code').selectionEnd);
  const controller = window.ideCollaboration = {
    get active() { return !!session; }, get applying() { return applying; },
    get session() { return session; }, get readOnly() { return !!session && !['owner', 'editor'].includes(session.role); },
    onLocalChange() {
      if (!session || applying || changing) return;
      if (controller.readOnly) return;
      try { changing = true; session.sync(session.sharedVisualization ? project : { ...project, circuit: undefined }); backup(); } catch (e) { backup(); error(e.message); } finally { changing = false; }
    },
    onCaret() {
      renderCursors(); clearTimeout(presenceTimer);
      presenceTimer = setTimeout(() => session?.send({ t: 'presence', cursor: cursor() }), 80);
    },
    undo(command) { if (session) { if (!controller.readOnly) session[command](); return true; } return false; }
  };
  function render() {
    $('#collabSetup').hidden = !!session; $('#collabSession').hidden = !session;
    $('#collabName').disabled = !!session; $('#shareProject').dataset.live = String(!!session);
    $('#code').readOnly = controller.readOnly; $('#newFileBtn').disabled = controller.readOnly;
    sharedViewReadOnly = controller.readOnly;
    const owner = session?.role === 'owner';
    $('#collabOwner').hidden = !owner; $('#collabRotate').hidden = !owner; $('#collabEnd').hidden = !owner;
    $('#collabAdvancedInvites').hidden = $('#collabManage').hidden = !owner;
    $('#collabCopyInvite').disabled = !session?.ready || !keys[$('#collabInviteRole').value];
    $('#collabRotate').disabled = $('#collabEnd').disabled = !session?.ready;
    $('#collabInviteHint').textContent = owner && !keys.editor ? 'Owner session recovered. Open Manage this session → Replace guest invitations to create fresh guest codes.' : 'Send the copied invitation to your guest. It includes the server address; they paste everything at once.';
    if (session && IDECollab.addressKind(session.server) === 'computer') $('#collabInviteHint').textContent = 'This PC only: this session uses localhost. For another PC, reopen this session using the server’s LAN address before copying invitations.';
    else if (owner && keys.editor && !session.shortInvitations) $('#collabInviteHint').textContent += ' This server uses full invitations. Update it for short codes.';
    if (!session) { $('#shareProject').textContent = 'Share project'; overlay.replaceChildren(); return; }
    $('#collabShareServer').value = session.server;
    $('#collabAccessNote').textContent = session.role === 'viewer' ? 'Viewer access: watch code and live views. Editing, uploads and serial commands are disabled.' : session.role === 'editor' ? 'Editor access: edit together. When the owner shares an Arduino, your uploads and serial commands run on their PC.' : 'You own this session. Choose guest access below; Arduino control is off until you enable it.';
    const labels = { connecting: 'Connecting…', reconnecting: 'Reconnecting…', connected: 'Connected · saved', saving: 'Saving changes…', offline: 'Offline · local draft', ended: 'Session ended' };
    $('#collabState').textContent = labels[session.status] || session.status;
    $('#shareProject').textContent = session.status === 'connected' ? 'Sharing · ' + session.role : 'Sharing · ' + session.status;
    $('#collabDetail').textContent = session.server + ' · ' + (statusMessage || ('Access: ' + (session.role || 'checking invitation')));
    $('#collabPeople').replaceChildren();
    for (const person of people) {
      const row = document.createElement('li'); row.style.borderColor = color(person.id);
      const position = session.resolve(person.cursor), file = project.files.find(file => file.collabId === position?.file);
      const line = file && position ? file.text.slice(0, position.start).split('\n').length : null;
      row.textContent = person.name + (person.id === session.id ? ' (you)' : '') + ' · ' + person.role + (line ? ' · ' + file.name + ':' + line : '');
      $('#collabPeople').appendChild(row);
    }
    for (const [role, target] of [['editor', 'collabEditorCode'], ['viewer', 'collabViewerCode'], ['owner', 'collabOwnerCode']]) {
      $( '#' + target).value = keys[role] ? (role !== 'owner' && session.shortInvitations ? IDECollab.shortInvitation(keys[role]) : IDECollab.invitation(session.server, session.room, keys[role])) : '';
    }
    for (const [role, target] of [['editor', 'collabFullEditor'], ['viewer', 'collabFullViewer']]) $('#' + target).value = keys[role] ? IDECollab.invitation(session.server, session.room, keys[role]) : '';
    renderCursors();
  }
  function renderCursors() {
    overlay.replaceChildren(); if (!session) return;
    const text = $('#code'), font = getComputedStyle(text), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    ctx.font = font.font; const width = ctx.measureText('M').width, lineHeight = parseFloat(font.lineHeight) || 20;
    for (const person of people) {
      if (person.id === session.id) continue;
      const position = session.resolve(person.cursor); if (!position || position.file !== curFile()?.collabId) continue;
      const lines = text.value.slice(0, position.start).split('\n'), column = lines.at(-1).replace(/\t/g, '  ').length;
      const caret = document.createElement('div'); caret.className = 'collab-caret'; caret.style.borderColor = color(person.id);
      caret.style.left = (parseFloat(font.paddingLeft) + column * width - text.scrollLeft) + 'px';
      caret.style.top = (parseFloat(font.paddingTop) + (lines.length - 1) * lineHeight - text.scrollTop) + 'px';
      const label = document.createElement('span'); label.textContent = person.name; label.style.background = color(person.id); caret.appendChild(label); overlay.appendChild(caret);
    }
  }
  function apply(value, selection) {
    if (!session) return;
    if (firstApply && initialAttempt && workspaceStamp() !== initialAttempt.stamp) {
      if (!initialAttempt.aborted) {
        const attempt = initialAttempt, current = session; attempt.aborted = true;
        queueMicrotask(() => {
          if (session !== current) return;
          leave(); deferOpening(attempt.invite, attempt.ownerKeys);
        });
      }
      return;
    }
    applying = true;
    try {
      if (firstApply) {
        if (joining) { project.projectPath = ''; project.circuit = { parts: [] }; resetView(); setBoardCode(null, ''); for (const file of project.files) delete file.path; }
        project.id = session.room; firstApply = false;
      }
      const previous = project.files, activeId = curFile()?.collabId, oldActive = project.active, ta = $('#code');
      const top = ta.scrollTop, left = ta.scrollLeft, focused = document.activeElement === ta;
      const next = value.files.map(file => ({ name: file.name, text: file.text, collabId: file.id, path: previous.find(old => old.collabId === file.id || (!old.collabId && old.name === file.name))?.path }));
      const namesById = new Map(next.map(file => [file.collabId, file.name]));
      const structureChanged = previous.length !== next.length || previous.some((file, index) => file.name !== next[index]?.name || file.collabId !== next[index]?.collabId);
      const open = project.open.map(name => namesById.get(previous.find(file => file.name === name)?.collabId) || (next.some(file => file.name === name) ? name : '')).filter(Boolean);
      project.files = next; project.name = value.name; project.open = open.length ? [...new Set(open)] : [next[0].name];
      if (session.sharedVisualization && value.circuit) project.circuit = value.circuit;
      project.active = namesById.get(activeId) || (next.some(file => file.name === oldActive) ? oldActive : project.open[0]);
      if (!project.open.includes(project.active)) project.open.push(project.active);
      const resolved = selection && session.resolve(selection);
      if (structureChanged || oldActive !== project.active) { renderTabs(); renderExplorer(); }
      if (ta.value !== curFile().text || oldActive !== project.active) loadEditor();
      ta.scrollTop = top; ta.scrollLeft = left; syncScroll();
      if (resolved?.file === curFile()?.collabId) ta.setSelectionRange(resolved.start, resolved.end);
      if (focused) ta.focus();
      compileProblems = []; queueLint(); saveProject(); broadcastProject(true); controller.onCaret();
      if (currentView === 'proj') { projRender(); projPanes(); }
    } finally { applying = false; render(); }
  }
  function deferOpening(invite, ownerKeys = {}) {
    pendingOwner = ownerKeys.owner ? { invite, keys: ownerKeys } : null;
    showSetupTab(false); previewCode = '';
    $('#collabInvite').value = /^[A-Za-z0-9_-]{22}$/.test(invite.token) ? invite.server + '\nIDE2.' + invite.token : IDECollab.invitation(invite.server, invite.room, invite.token); previewInvitation();
    error('Your workspace changed while connecting. Your newer work stays open. The created or requested session invitation is ready under Join a project; join when you want to switch.');
  }
  function start(invite, ownerKeys = {}, isJoin = false, stamp = workspaceStamp()) {
    firstApply = true; joining = isJoin;
    initialAttempt = { stamp, invite, ownerKeys, aborted: false };
    keys = ownerKeys; people = []; error(''); statusMessage = ''; $('#collabCheckStatus').textContent = '';
    session = new IDECollab.Session({ ...invite, name: $('#collabName').value,
      beforeRemote: cursor, onProject: apply, beforeReject: backup,
      onReady: () => { if (!session || initialAttempt?.aborted) return; if (isJoin) { if (session.role === 'owner') keys.owner = invite.token; $('#collabInvite').value = ''; previewCode = ''; previewInvitation(); } try { localStorage.setItem('ide.collab-server', session.server); } catch {} render(); if (!session.sharedHardware) { $('#collabDiagnostics').open = true; $('#collabHardwareHelp').open = true; } controller.hardwareReady?.(); }, onPeople: value => { people = value; render(); },
      onInvites: value => { keys = { ...keys, ...value }; render(); },
      onStatus: (status, message) => { statusMessage = message || ''; if (['offline', 'ended'].includes(status)) controller.hardwareOffline?.(); render(); },
      onHardware: message => controller.onHardware?.(message),
      onError: (message, scope) => { error(message); if (scope === 'hardware-host') controller.hardwareHostError?.(message); }, onEnded: () => { backup(); const ended = statusMessage; leave(isJoin && firstApply); error(ended); }
    });
    render(); session.connect();
  }
  function rememberDraft() {
    try { localStorage.setItem('ide.previous-workspace.' + WS, JSON.stringify(project)); } catch { throw Error('Could not back up the current workspace. Save it to disk before joining.'); }
    backup();
  }
  function leave(keepInvitation = false) {
    controller.hardwareLeave?.();
    backup(); session?.close(); session = null; keys = {}; people = []; clearTimeout(presenceTimer); render(); saveProject(); broadcastProject(true);
    initialAttempt = null; pendingOwner = null; copyVersion++;
    $('#collabKey').value = ''; if (!keepInvitation) { $('#collabInvite').value = ''; previewCode = ''; } for (const id of ['collabOwnerCode', 'collabEditorCode', 'collabViewerCode', 'collabFullEditor', 'collabFullViewer']) $('#' + id).value = '';
    checkedConnection = ''; hostStep(false); previewInvitation(); $('#collabCopyStatus').textContent = '';
  }
  let working = false, previewCode = '', checkedConnection = '';
  function hostStep(ready) {
    $('#collabHostAddress').hidden = ready; $('#collabHostProject').hidden = !ready;
    $('#collabProjectSummary').textContent = '“' + project.name + '” · ' + project.files.length + ' file(s) · ' + checkedConnection;
    if (dialog.open) (ready ? $('#collabKey') : $('#collabServer')).focus();
  }
  function invalidateConnection() { checkedConnection = ''; $('#collabKey').value = ''; hostStep(false); $('#collabCheckStatus').textContent = ''; addressHint(); }
  function showSetupTab(host) {
    $('#collabCreateSection').hidden = !host; $('#collabJoinSection').hidden = host;
    $('#collabCreateTab').setAttribute('aria-pressed', String(host)); $('#collabJoinTab').setAttribute('aria-pressed', String(!host));
    error(''); $('#collabCheckStatus').textContent = '';
  }
  for (const [id, host] of [['collabCreateTab', true], ['collabJoinTab', false]]) $('#' + id).onclick = () => { if (!working) showSetupTab(host); };
  function addressHint() {
    const mode = $('#collabMode').value;
    $('#collabServer').placeholder = mode === 'computer' ? 'http://127.0.0.1:1234' : mode === 'internet' ? 'https://collab.example.com' : 'http://192.168.1.50:1234';
    $('#collabAddressHint').textContent = mode === 'computer' ? 'Localhost means this PC. Invitations will work here only.' : mode === 'internet' ? 'Use your configured HTTPS server. The local-network setup does not provide internet hosting.' : 'Use the host PC’s LAN address on every PC, including the host. Localhost and 127.0.0.1 point to each person’s own PC.';
  }
  function creationAddress() {
    const address = IDECollab.serverUrl($('#collabServer').value), kind = IDECollab.addressKind(address), mode = $('#collabMode').value;
    if (mode === 'network' && kind === 'computer') throw Error('For sharing across PCs, enter the host’s LAN address, such as http://192.168.1.50:1234. To test on this PC only, choose Only on this PC.');
    if (mode === 'computer' && kind !== 'computer') throw Error('Choose PCs on the same network for a LAN address, or Over the internet for an HTTPS server.');
    if (mode === 'internet' && (!address.startsWith('https:') || kind === 'computer')) throw Error('Internet sharing needs your own HTTPS server address. Use the same-network option for a local HTTP server.');
    return address;
  }
  function joinHint() {
    let local = false;
    try { local = IDECollab.addressKind($('#collabJoinServer').value) === 'computer'; } catch {}
    $('#collabSameLabel').hidden = !local;
    if (local || !$('#collabJoinServer').value.trim()) $('#collabJoinDetails').open = true;
    $('#collabJoinHint').textContent = local ? 'This invitation points to this PC. If the server runs on another PC, replace the address above with its LAN address. Ask the host to run hostname -I.' : 'The room and access code stay the same when you correct the server address. Local-network servers need both PCs on the same network.';
  }
  function previewInvitation() {
    try {
      const code = $('#collabInvite').value.trim(), invite = IDECollab.parseInvitation(code);
      if (code !== previewCode) { previewCode = code; $('#collabJoinServer').value = invite.server || localStorage.getItem('ide.collab-server') || ''; $('#collabSamePC').checked = false; }
      $('#collabJoinDetails').hidden = false; joinHint();
      $('#collabInvitationPreview').textContent = $('#collabJoinServer').value ? 'Server to use: ' + $('#collabJoinServer').value + (invite.server ? '' : '. Check this remembered or entered address against the one from your host.') : 'Code recognized. Enter the server address from your host in connection options below.';
      return invite;
    } catch { if (!$('#collabInvite').value.trim()) { previewCode = ''; $('#collabJoinServer').value = ''; $('#collabSamePC').checked = false; } $('#collabJoinDetails').hidden = true; $('#collabInvitationPreview').textContent = 'Paste the complete invitation from your host. It normally includes an address and a code.'; return null; }
  }
  function joiningInvitation() {
    const invite = previewInvitation(); if (!invite) throw Error('Paste a complete short invitation or an older IDE1 invitation from the host.');
    if (!$('#collabJoinServer').value.trim()) throw Error('Enter the server address from your host. Copy invitation includes both the address and short code.');
    invite.server = IDECollab.serverUrl($('#collabJoinServer').value);
    if (IDECollab.addressKind(invite.server) === 'computer' && !$('#collabSamePC').checked) throw Error('This invitation uses localhost. Enter the host’s LAN address above, or confirm that the server runs on this PC.');
    return invite;
  }
  async function checkConnection(address) {
    if (needApp()) throw Error('Use the desktop app to check the server.');
    $('#collabCheckStatus').textContent = 'Checking ' + address + '…';
    const result = await window.uno.checkServer(address);
    $('#collabCheckStatus').textContent = '';
    if (!result.ok) throw Error(result.error);
    $('#collabCheckStatus').textContent = 'Server reachable at ' + result.address + '. ' + (result.kind === 'computer' ? 'This checks this PC only. ' : '') + 'Creation keys and invitations are checked when you create or join a session.';
    if (dialog.open) $('#collabCheckStatus').scrollIntoView({ block: 'nearest' });
    return result.address;
  }
  async function action(fn, requireName = true) {
    if (working) return; working = true;
    error(''); $('#collabCheckStatus').textContent = '';
    const controls = ['collabCreate', 'collabJoin', 'collabCheck', 'collabJoinCheck', 'collabBack', 'collabCreateTab', 'collabJoinTab', 'collabName', 'collabServer', 'collabMode', 'collabKey', 'collabInvite', 'collabJoinServer', 'collabSamePC', 'collabRecover'];
    for (const id of controls) $('#' + id).disabled = true;
    dialog.setAttribute('aria-busy', 'true');
    try {
      if (requireName && !$('#collabName').value.trim()) throw Error('Enter a display name.');
      localStorage.setItem('ide.collab-name', $('#collabName').value.trim()); await fn();
    } catch (e) { error(e.message); if (!$('#collabJoinSection').hidden && !$('#collabJoinDetails').hidden) $('#collabJoinDetails').open = true; }
    finally { working = false; for (const id of controls) $('#' + id).disabled = false; $('#collabName').disabled = !!session; dialog.removeAttribute('aria-busy'); }
  }
  $('#collabMode').onchange = invalidateConnection; $('#collabServer').oninput = invalidateConnection;
  $('#collabInvite').oninput = () => { error(''); $('#collabCheckStatus').textContent = ''; previewInvitation(); }; $('#collabJoinServer').oninput = previewInvitation;
  $('#collabBack').onclick = () => { if (!working) { $('#collabKey').value = ''; hostStep(false); error(''); } };
  $('#collabCheck').onclick = () => action(async () => {
    const address = creationAddress(), mode = $('#collabMode').value;
    const checked = await checkConnection(address);
    if (creationAddress() !== address || $('#collabMode').value !== mode) throw Error('The address changed during the check. Check the current address again.');
    checkedConnection = checked; hostStep(true);
  }, false);
  $('#collabJoinCheck').onclick = () => action(() => checkConnection(joiningInvitation().server), false);
  $('#collabCreate').onclick = () => action(async () => {
    if (needApp()) throw Error('Use the desktop app to create a session.');
    const address = creationAddress();
    if (checkedConnection !== address) { await checkConnection(address); checkedConnection = address; hostStep(true); }
    if (!$('#collabKey').value.trim()) throw Error('Paste the private creation key from server setup. Guests use Join a project with an invitation.');
    const stamp = workspaceStamp(); rememberDraft(); localStorage.setItem('ide.collab-server', address);
    $('#collabCheckStatus').textContent = 'Creating your session… You can close this panel; creation continues in this app window.';
    let result;
    try { result = await window.uno.createSession(address, { name: project.name, files: filesPayload(), circuit: project.circuit || { parts: [] } }, $('#collabKey').value); }
    finally { $('#collabKey').value = ''; $('#collabCheckStatus').textContent = ''; }
    if (!result.ok) throw Error('Session creation was not confirmed. ' + result.error + ' Retry when you are ready; no automatic retry was sent.');
    $('#collabCopyStatus').textContent = '';
    const invite = { server: address, room: result.room, token: result.keys.owner };
    if (workspaceStamp() !== stamp) { deferOpening(invite, result.keys); return; }
    start(invite, result.keys, false, stamp);
  });
  $('#collabJoin').onclick = () => action(async () => {
    let invite = joiningInvitation(); await checkConnection(invite.server);
    if (invite.shortCode) {
      const result = await window.uno.resolveInvitation(invite.server, invite.shortCode);
      if (!result.ok) throw Error(result.error);
      invite = { server: result.server, room: result.room, token: result.token };
    }
    if (!(await askConfirm('Join this shared project on ' + invite.server + '? Your current workspace will be backed up, then the session code will open here.', 'Join session'))) return;
    const ownerKeys = pendingOwner?.invite.room === invite.room && pendingOwner.invite.token === invite.token ? pendingOwner.keys : {};
    const stamp = workspaceStamp(); rememberDraft(); await disconnect(); start(invite, ownerKeys, true, stamp); pendingOwner = null;
  });
  $('#collabRecover').onclick = () => {
    try { const draft = JSON.parse(localStorage.getItem('ide.collab-recovery.' + WS)); if (!draft) throw Error('No recovered draft is available.'); replaceWorkspace(draft, draft.projectPath); dialog.close(); }
    catch (e) { error(e.message); }
  };
  $('#collabLeave').onclick = async () => { if (await askConfirm('Leave this session? A local copy of the code will stay open. Unsent edits are backed up locally.' + (session?.role === 'owner' ? ' Keep your owner recovery code if you want to reopen this session later.' : ''), 'Leave session')) leave(); };
  $('#collabRotate').onclick = async () => { if (await askConfirm('Replace both guest invitations? Current editors and viewers will be disconnected and need the new codes.', 'Replace invitations')) session?.send({ t: 'rotate' }); };
  $('#collabEnd').onclick = async () => { if (await askConfirm('End this session for everyone and delete its server copy? Each participant keeps their local draft.', 'End session')) session?.send({ t: 'end' }); };
  async function copyInvitation(target, primary = false) {
    const role = $('#collabInviteRole').value, version = ++copyVersion, current = session;
    const field = $('#' + target);
    if (!field.value || !session) { error('No invitation is available. The owner can replace guest invitations under Manage this session.'); return; }
    const value = field.value.startsWith('IDE2.') ? session.server + '\n' + field.value : field.value;
    try {
      if (window.uno?.copyText) { const result = await window.uno.copyText(value); if (!result.ok) throw Error(result.error); }
      else await navigator.clipboard.writeText(value);
      flash('Copied');
      if (primary && version === copyVersion && session === current && $('#collabInviteRole').value === role) $('#collabCopyStatus').textContent = 'Copied ' + role + ' invitation with its server address. Send it to your guest.';
    } catch { if (version !== copyVersion || session !== current || (primary && $('#collabInviteRole').value !== role)) return; for (let parent = field.parentElement; parent && parent !== dialog; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true; field.focus(); field.select(); error('Press Ctrl+C to copy the selected code. Send the server address too.'); }
  }
  dialog.querySelectorAll('[data-copy]').forEach(button => { button.onclick = () => copyInvitation(button.dataset.copy); });
  $('#collabCopyInvite').onclick = () => copyInvitation($('#collabInviteRole').value === 'viewer' ? 'collabViewerCode' : 'collabEditorCode', true);
  $('#collabInviteRole').onchange = () => { copyVersion++; $('#collabCopyStatus').textContent = ''; render(); };
  $('#shareProject').onclick = () => { render(); if (!dialog.open) dialog.showModal(); };
  $('#collabClose').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.target.type === 'checkbox' || session || working) return;
    event.preventDefault();
    if (!$('#collabJoinSection').hidden) $('#collabJoin').click();
    else if ($('#collabHostProject').hidden) $('#collabCheck').click(); else $('#collabCreate').click();
  });
  dialog.querySelectorAll('[data-shared-view]').forEach(button => { button.onclick = () => {
    const view = button.dataset.sharedView; dialog.close();
    if (view === 'proj') openVisualization();
    else { applyWorkspaceViews([...new Set([...(project.visibleViews || ['code']), view])]); show(view); }
  }; });
  $('#code').addEventListener('scroll', renderCursors);
  $('#code').addEventListener('beforeinput', event => { if (controller.readOnly) event.preventDefault(); });
  $('#code').addEventListener('compositionstart', () => { if (session) session.composing = true; });
  $('#code').addEventListener('compositionend', () => { setTimeout(() => session?.resumeUpdates(), 0); });
  document.addEventListener('keydown', event => {
    if (!session || event.target !== $('#code') || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') { event.preventDefault(); event.stopImmediatePropagation(); controller.undo(key === 'y' || event.shiftKey ? 'redo' : 'undo'); }
  }, true);
  window.addEventListener('beforeunload', () => { if (session) { controller.onLocalChange(); backup(); session.flush(); } });
  try {
    $('#collabName').value = localStorage.getItem('ide.collab-name') || ''; $('#collabServer').value = localStorage.getItem('ide.collab-server') || '';
    if ($('#collabServer').value) $('#collabMode').value = IDECollab.addressKind($('#collabServer').value);
  } catch {}
  addressHint();
})();
