# Easier project sharing

## Intent and chosen approach

Make the complete sharing journey understandable for someone who has already
struggled with localhost invitations, missing server scripts, updates and Arduino
sharing. The user confirms the current installation works and asks to improve
every step. They chose both a guided Host/Join flow and clearer labels, errors and
troubleshooting in the existing functionality.

Approaches considered:

1. Improve the current form alone. This is a smaller change, but keeps competing
   settings and troubleshooting visible at once.
2. Introduce guided Host/Join steps alone. This improves the normal journey, but
   leaves unclear server updates and failure messages.
3. Combine both, as requested: guide the normal journey and explain problems at
   the step where they occur. Keep existing advanced controls accessible.

## Host journey

- Start with two clear choices: Host a project or Join a project. Remember the
  display name and last successful server address; never remember private keys.
- Host first enters or confirms the server address. The same-network choice is
  the default. Internet and this-PC-only modes remain available under connection
  options, with their actual limitations explained.
- A Continue action checks the server automatically. Show checking, success,
  retry and actionable failure states beside the address. An edited address
  invalidates the previous result. Prevent stale asynchronous results from
  advancing the user or overwriting newer results.
- After a successful check, request the private creation key and show which
  project will be shared. Provide a clear way back to edit the server address.
  Explain where the key comes from, distinguish it from invitations, and retain
  the existing server-side validation of the key.
- Create the session using the current project. Show progress, prevent duplicate
  submissions, and clear the private key after the request as today.
- Builder decision: hold Back and Host/Join switching while a create request is
  pending. Closing the dialog need not cancel it; retain its result in this app
  window. A lost response must report that creation was not confirmed, with an
  explicit retry rather than an automatic duplicate request. Closing the whole
  app can leave an inaccessible room to expire under existing server policy;
  durable creation recovery and protocol changes are outside this improvement.

## Guest journey

- Ask for a name and a pasted invitation. Continue accepts the existing address
  plus short code format, a full invitation, or a code with a separately entered
  server address. Keep all existing invitation formats compatible.
- Automatically extract the address when supplied. Place address correction in
  an accessible connection-details area; show it immediately when missing or
  when the invitation uses localhost. Do not silently substitute a guessed LAN
  address. A code without an address may use the remembered address, clearly
  identified for confirmation.
- Join checks the server and invitation automatically. There is no separate
  mandatory Check button. Preserve the workspace backup, explicit workspace
  replacement confirmation and local USB disconnection before opening the
  shared workspace.
- Show a concise failure and relevant next action: missing address, wrong
  localhost scope, unreachable server, invalid invitation or unsupported server.
  Keep the pasted invitation available after failure. Do not expose credentials
  in diagnostics or links.

## Connected session

- Lead with connection state, participant names, access level and shared Arduino
  state. Distinguish connecting, saving, reconnecting and offline drafts.
- Owner chooses Editor or Viewer access and uses one primary Copy invitation
  action. Copy includes both address and code. Explain the chosen permission.
  Keep legacy invitation fields and copying available in an advanced area for
  compatibility; do not remove owner recovery or invitation replacement.
- Builder decision: this-PC-only sessions stay this-PC-only. The main invitation
  control must prominently say so. To invite another PC, use the existing ability
  to join the same session through its LAN address, or create through that address.
  Do not introduce a separate advertised-address setting or imply that localhost
  becomes remotely reachable by copying an invitation.
- Arduino sharing remains an explicit owner opt-in. Show whether sharing is off,
  starting, enabled, disconnected or blocked by an older server. Guest copy
  explains that uploads run on the owner's PC and viewers cannot upload.
- Keep direct Dashboard, Board, Monitor and Visualization actions. Move
  diagnostics, full invitations, recovery and destructive session management
  below the main workflow. Show update help automatically when support is absent.
- Preserve server acknowledgement of Arduino sharing, single-host ownership,
  upload request snapshots, viewer permissions and reconnect behavior.

## Server setup, updates and guide

- Keep one Linux server package supporting Mint, Ubuntu, Debian and Fedora.
  The working server remains self-hosted; no public server is introduced.
- Make the existing menu the obvious entry point for setup, status and updates.
  Give missing-settings and missing-file cases explicit next steps instead of
  an unexplained shell failure. Support paths containing spaces throughout.
- Setup completion and CONNECT.txt lead with the address for all PCs, then the
  exact next action in the app. Keep the creation key out of CONNECT.txt and the
  public server page. Include an absolute, quoted menu command usable from any
  folder. Keep the existing LAN address detection and localhost warnings.
- Make the old-package update instructions use a downloaded bootstrap script
  with an explicit target folder. Retain updater archive validation, dotfile
  support, backup, .env, Docker volumes and the existing Compose project folder.
  Never replace a working installation by silently creating another directory.
- Update the friendly server homepage, app help and collaboration guide to use
  the same short steps and labels. Keep detailed troubleshooting expandable and
  root repository documentation short.

## Acceptance and verification

1. A returning host can check the remembered address, enter their key, create a
   session and copy a usable invitation without opening troubleshooting.
2. A guest pastes one copied invitation and joins with automatic preflight and
   the existing workspace confirmation. Invalid input cannot replace a workspace.
3. Back, retry, tab switching and address edits leave the flow consistent; slow
   or failed requests cannot advance obsolete steps or create duplicate sessions.
4. Localhost is never presented as an address usable from another PC. Public
   HTTP remains rejected and private-network HTTP remains supported.
5. Sharing state and host-upload permissions remain accurate for owners, editors,
   viewers, reconnects and servers without hardware-sharing support.
6. Server instructions work with spaces in the folder name and give useful
   missing-file guidance. Updates preserve settings, projects and packaged files.
7. Extend the existing Electron sharing smoke coverage for the user-facing flow
   and focused server-script tests. Run existing sharing and hardware tests.
8. Release the Windows EXE and ZIP plus Linux AppImage, tar.gz, DEB, RPM and server
   package to GitHub. Put only Windows EXE and ZIP on the user's Desktop, after
   checking the app is closed; never terminate it without saving their work.

## Constraints and builder decisions

Reuse the current Electron UI, collaboration protocol and server scripts. No new
service, dependency, account, auto-discovery protocol, credential persistence,
automatic invitation sending or automatic hardware opt-in. No unattended remote
server installation: the user still runs setup or update on their Linux machine.

The builder chooses spacing, responsive layout, step indicators, concise copy and
test organization. Preserve accessible labels, keyboard navigation, focus and
status announcements. Retain existing element identifiers where this avoids
breaking hardware integration and tests. Any necessary changes to those seams
must be covered by their callers and smoke checks.

The user authorized implementation and explicitly waived further design approvals
on 30 November 2026.
