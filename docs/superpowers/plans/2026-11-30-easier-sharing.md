# Easier Sharing Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline execution. The user explicitly waived further design approvals and asked to build.

**Goal:** Guide hosting and joining while making invitations, hardware state and Linux server management easier.

**Architecture:** Keep the existing collaboration protocol and renderer controller. Add guided presentation around their existing actions, lock navigation while requests run, and make the server menu and documentation match the app.

**Tech Stack:** Electron, JavaScript, Node tests, Bash, Docker Compose.

**Spec:** ../specs/2026-11-30-project-sharing-design.md

## Global Constraints

- No new dependency, service, credential persistence or automatic Arduino opt-in.
- Preserve existing invitation formats, workspace backups, roles and upload snapshots.
- Keep private keys out of public connection instructions; preserve .env and volumes.
- Publish Windows and all existing Linux formats; copy only Windows downloads locally.
- Ruling: use a codex branch in the existing checkout, preserving untracked user files and cached build dependencies. No extra worktree is needed for this isolated change.

## Review Focus

- Address edits invalidate successful preflight; stale checks cannot advance steps.
- Pending create/join actions prevent duplicate submissions and navigation.
- Short-code-only invitations identify any remembered server clearly.
- Localhost sessions prominently remain restricted to this PC.
- Missing Linux helpers explain recovery without exposing keys or changing folders.

### Task 1: Guided hosting, joining and invitation copying

**Files:** source/collaboration-ui.js, source/scripts/smoke.cjs.

**Interfaces:** Preserve existing DOM identifiers used by collaboration-hardware.js and IDECollab.Session. Add collabBack, collabHostAddress, collabHostProject, collabInviteRole and collabCopyInvite controls.

- [ ] Extend the Electron smoke check to assert address-first hosting, back navigation, invalidated preflight, pending controls, role-selected invitation copying and guest preflight. Run the hidden Electron runtime; expect failure at missing guided controls.
- [ ] Implement the host steps, input locking, inline notices and selected invitation copying. Keep legacy fields inside advanced disclosure and maintain hardware identifiers.
- [ ] Run npm test and the Electron smoke check. Expect zero failures, including host uploads, live views and viewers.
- [ ] Commit the coherent app change.

### Task 2: Linux menu, setup and recovery

**Files:** source/hosting/linux/server.sh, server-addresses.sh, setup-server.sh, source/scripts/hosting.test.cjs, source/collaboration/landing.cjs; docs/collaboration.md, server/README.md, source/hosting/linux/README.md.

**Interfaces:** Keep server.sh status/start/restart/stop/key/setup/update and existing .env/Compose layout.

- [ ] Add failing harness checks for first-run menu setup and missing-helper recovery from a spaced folder. Run node --test scripts/hosting.test.cjs; expect the new assertions to fail.
- [ ] Implement friendly first-run handling and helper dispatch validation. Align public instructions and bootstrap recovery with the guided flow; no secret in public files.
- [ ] Run hosting tests and full npm test; expect zero failures. Commit scripts and guides.

### Task 3: Review, release and delivery

**Files:** source/package.json, package-lock.json, source/main.js, source/index.html, downloads/latest/IDE-beta-README.txt.

**Interfaces:** Version 1.0.0-beta.17; existing build-desktop workflow and latest release assets.

- [ ] Update version and UI cache identifiers; build the collaboration bundle. Run npm test, Electron UI smoke and git diff --check; expect zero failures.
- [ ] Request a fresh whole-change review, resolve material findings and re-run affected checks.
- [ ] Build Windows from the tested source, verify packaged startup, and create its ZIP. Merge the reviewed branch into main and push under the user's standing authorization.
- [ ] Follow GitHub Actions until all Linux packages and server ZIP publish. Verify release source and asset presence.
- [ ] Check the Desktop EXE is not running, copy Windows EXE and ZIP, and verify hashes. If locked, request save/close without terminating the app.

## Execution record

- Baseline: npm test, 40 passed, one Linux-only test skipped, zero failures.
- Pre-flight: Task 1 retains the DOM identifiers consumed by hardware; Task 2 changes labels in the app guide and homepage to match Task 1. Task 3 releases both deliverables together.
- Tasks 1 and 2 complete: guided flow, role-selected copying, aligned server menu and guides. Regression tests were observed failing before the changes and passing afterward.
- Review fixes: clear keys when changing servers; preserve errors and rejected invitations; preserve work edited during pending creation or authentication; show the actual corrected destination; suppress stale clipboard permission notices; distinguish incomplete first-time server packages from configured updates.
- Verification: 44 Node tests passed, one Linux-only test skipped locally; hidden Electron sharing/serial/hardware/visualization checks passed. Packaged Windows startup reports 1.0.0-beta.17. Package checks are repeated for the final recovery fixes.
- Windows EXE and ZIP copied to Desktop and SHA-256 verified. Linux assets remain on GitHub.
- Ruling: app and server presentation changes were committed together because their labels and instructions form one user journey. No protocol or new dependency was needed.
- Final review recovery cases: retain IDE2 format when deferring a guest join; suppress stale clipboard failures as well as successes; preserve the original configured server folder when Compose files need restoring. These cases have regression coverage.
