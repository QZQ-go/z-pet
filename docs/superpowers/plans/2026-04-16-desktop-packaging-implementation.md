# Desktop Packaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add local packaging entry points for macOS and Windows so this repo can produce `.app` + `.dmg` on macOS and an NSIS `setup.exe` on Windows, without adding CI or signing automation.

**Architecture:** Keep packaging fully inside the existing Tauri + Vite flow. Lock the packaging contract with tests first, then update `src-tauri/tauri.conf.json` and `package.json`, and finally document the local host-specific workflow in `README.md`.

**Tech Stack:** Tauri v2 config, npm scripts, Vitest, TypeScript/Vite build.

---

## File Structure

- **Modify:** `src/tauri-config.test.ts`
  - Expand the existing config contract so it also pins the required bundle targets.
- **Create:** `src/package-scripts.test.ts`
  - Lock the new local packaging scripts before changing `package.json`.
- **Modify:** `src-tauri/tauri.conf.json`
  - Expand bundle targets from `["app"]` to `["app", "dmg", "nsis"]`.
- **Modify:** `package.json`
  - Add the generic and host-specific packaging scripts.
- **Modify:** `README.md`
  - Document the local packaging commands, platform restrictions, and non-goals.

## Scope Guardrails

- In scope: local packaging only.
- Out of scope: GitHub Actions, signing, notarization, publishing, auto-update, cross-compilation workflows.
- Host limitation: run macOS packaging on macOS and Windows packaging on Windows.
- Artifact contract from the spec:
  - macOS: `.app` and `.dmg`
  - Windows: NSIS `setup.exe`

## Task 1: Lock the packaging contract in tests first

**Files:**
- Modify: `src/tauri-config.test.ts`
- Create: `src/package-scripts.test.ts`
- Test: `src/tauri-config.test.ts`
- Test: `src/package-scripts.test.ts`

- [ ] **Step 1: Extend `src/tauri-config.test.ts` to pin bundle targets**
  - Keep the existing window-shell assertions.
  - Add assertions that `bundle.active` stays `true`.
  - Add assertions that `bundle.targets` equals `['app', 'dmg', 'nsis']`.

- [ ] **Step 2: Add `src/package-scripts.test.ts` for the local packaging entry points**
  - Import `../package.json`.
  - Assert these exact scripts exist:
    - `tauri:build`: `tauri build`
    - `tauri:build:macos`: `npm run tauri:build -- --bundles app,dmg`
    - `tauri:build:windows`: `npm run tauri:build -- --bundles nsis`

- [ ] **Step 3: Run the focused tests and confirm they fail for the expected reason**
  - Run: `npx vitest run src/tauri-config.test.ts src/package-scripts.test.ts`
  - Expected: FAIL because `src-tauri/tauri.conf.json` still has only `app` and `package.json` has no packaging scripts.

- [ ] **Step 4: Commit the test contract**
  - Commit: `test: pin desktop packaging contract`

## Task 2: Add the local packaging configuration

**Files:**
- Modify: `src-tauri/tauri.conf.json`
- Modify: `package.json`
- Test: `src/tauri-config.test.ts`
- Test: `src/package-scripts.test.ts`

- [ ] **Step 1: Expand Tauri bundle targets**
  - Change `src-tauri/tauri.conf.json` `bundle.targets` from `["app"]` to `["app", "dmg", "nsis"]`.
  - Keep identifier, icons, `beforeBuildCommand`, `beforeDevCommand`, and window config unchanged.

- [ ] **Step 2: Add the local packaging scripts in `package.json`**
  - Add:
    - `tauri:build`
    - `tauri:build:macos`
    - `tauri:build:windows`
  - Keep existing `dev`, `build`, `preview`, `tauri`, and `test` scripts intact.

- [ ] **Step 3: Re-run the focused packaging tests**
  - Run: `npx vitest run src/tauri-config.test.ts src/package-scripts.test.ts`
  - Expected: PASS.

- [ ] **Step 4: Commit the config change**
  - Commit: `feat: add local desktop packaging scripts`

## Task 3: Document the local packaging workflow

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Add a packaging section to `README.md`**
  - Document:
    - `npm run tauri:build:macos`
    - `npm run tauri:build:windows`
  - State explicitly:
    - macOS packaging must be run on macOS
    - Windows packaging must be run on Windows
    - this pass does not include signing, notarization, or CI

- [ ] **Step 2: Keep the README change scoped to packaging**
  - Do not broaden into unrelated distribution workflow or CI docs.
  - If touching nearby wording, avoid contradicting the tested Tauri config.

- [ ] **Step 3: Commit the docs update**
  - Commit: `docs: document local packaging commands`

## Task 4: Verify the full repo contract

**Files:**
- Modify: `src/tauri-config.test.ts`
- Create: `src/package-scripts.test.ts`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `package.json`
- Modify: `README.md`

- [ ] **Step 1: Run the full test suite**
  - Run: `npm test`
  - Expected: PASS.

- [ ] **Step 2: Run the frontend build**
  - Run: `npm run build`
  - Expected: PASS.

- [ ] **Step 3: Run host-specific packaging smoke verification on the matching OS only**
  - macOS host: `npm run tauri:build:macos`
  - Windows host: `npm run tauri:build:windows`
  - Expected:
    - macOS produces `.app` and `.dmg`
    - Windows produces NSIS `setup.exe`

## Atomic Commit Strategy

1. `test: pin desktop packaging contract`
2. `feat: add local desktop packaging scripts`
3. `docs: document local packaging commands`

## Host-OS Limitations To Note

- No cross-compilation workflow is part of this pass.
- macOS packaging is verified only on macOS.
- Windows packaging is verified only on Windows.
- Unsigned / unnotarized distribution concerns remain follow-up work, not part of this setup pass.

## Verification Summary

- Focused contract tests first:
  - `npx vitest run src/tauri-config.test.ts src/package-scripts.test.ts`
- Full repo verification:
  - `npm test`
  - `npm run build`
- Host-specific packaging verification:
  - `npm run tauri:build:macos`
  - `npm run tauri:build:windows`
