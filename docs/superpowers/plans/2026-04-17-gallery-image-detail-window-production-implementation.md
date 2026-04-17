# Gallery Image Detail Window Production Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the real gallery preview-only flow with a single image detail window that unifies both entrypoints, preserves preview interactions, and persists edited names to `userImageName`.

**Architecture:** Repurpose the existing `pet-gallery-preview` window flow into the production detail window flow instead of creating a second gallery inspection window. Keep the existing Tauri window/capability pattern, upgrade the in-window app from preview-only to preview-plus-inspector, and add a targeted preferences-service write for updating a single gallery item’s `userImageName`.

**Tech Stack:** Vanilla TypeScript, existing console/window helpers, shared `src/styles.css`, Vitest with jsdom, Tauri `WebviewWindow` mocks.

---

### Task 1: Add targeted gallery-name persistence

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Write the failing persistence test**
- Add a test proving the service can update one gallery item’s `userImageName` without changing `name`, `originalImageName`, or unrelated gallery items.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `npx vitest run src/pet-preferences-service.test.ts`

Expected: FAIL because the targeted gallery-name update API does not exist yet.

- [ ] **Step 3: Add the minimal service method**
- Extend `PetPreferencesService` with a targeted gallery-item rename/write helper.
- Implement it by rewriting `galleryItems` through the existing `commit(...)` path.
- Save only to `userImageName` for the matching item id.

- [ ] **Step 4: Re-run the focused test to verify it passes**

Run: `npx vitest run src/pet-preferences-service.test.ts`

Expected: PASS.

### Task 2: Upgrade the window helper from preview payload to detail payload

**Files:**
- Modify: `src/pet-gallery-preview-window.ts`
- Test: `src/pet-gallery-preview-window.test.ts`

- [ ] **Step 1: Write the failing window-helper tests**
- Change the tests to expect a detail payload that can support the merged detail window, while preserving the create-or-reuse-by-label behavior.
- Keep the route/window lifecycle expectations intact unless implementation forces a route rename.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `npx vitest run src/pet-gallery-preview-window.test.ts`

Expected: FAIL because the helper still only understands the preview payload shape.

- [ ] **Step 3: Add the minimal window-helper changes**
- Expand the payload/storage contract so the detail window receives the data it needs.
- Keep the existing runtime window reuse pattern.
- Prefer repurposing the current `pet-gallery-preview` label/route instead of introducing a second gallery inspection window.

- [ ] **Step 4: Re-run the focused test to verify it passes**

Run: `npx vitest run src/pet-gallery-preview-window.test.ts`

Expected: PASS.

### Task 3: Replace the preview-only app with the real detail window app

**Files:**
- Modify: `src/pet-gallery-preview-app.ts`
- Test: `src/pet-gallery-preview-app.test.ts`
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Write the failing detail-window tests**
- Replace preview-only assertions with production detail-window assertions covering:
  - left preview pane and right inspector pane
  - Chinese actions `编辑 / 保存 / 取消`
  - default read mode
  - edit/save/cancel transitions
  - persisted display-name rendering from `userImageName`
  - observable zoom/pan behavior retained

- [ ] **Step 2: Run the focused tests to verify they fail**

Run: `npx vitest run src/pet-gallery-preview-app.test.ts src/styles.test.ts`

Expected: FAIL because the window is still preview-only and styles for the production detail surface do not exist yet.

- [ ] **Step 3: Add the minimal production detail window implementation**
- Convert the mounted app from preview-only to preview-plus-inspector.
- Keep preview zoom/pan behavior.
- Add Chinese user-visible actions and inspector sections.
- Wire save to the new targeted preferences-service path through the persisted payload contract.
- Keep metadata read-only.

- [ ] **Step 4: Re-run the focused tests to verify they pass**

Run: `npx vitest run src/pet-gallery-preview-app.test.ts src/styles.test.ts`

Expected: PASS.

### Task 4: Converge both real gallery entrypoints on the same detail window

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`
- Modify: `src/main.ts`

- [ ] **Step 1: Write the failing console integration tests**
- Add tests proving both real gallery entrypoints open the same detail-window flow:
  - preview button
  - `查看详情` menu action
- Add assertions that the old placeholder feedback path for details no longer fires.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the preview button still opens preview-only behavior and the detail menu still uses placeholder feedback.

- [ ] **Step 3: Add the minimal console integration changes**
- Add one shared gallery-detail opener resolver in `src/pet-console-app.ts`.
- Route both the preview trigger and the `查看详情` action through it.
- Keep `src/main.ts` mounted to the same dedicated window view unless the route contract must change.

- [ ] **Step 4: Re-run the focused test to verify it passes**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

### Final Verification

**Files:**
- Verify: `src/pet-preferences-service.ts`
- Verify: `src/pet-preferences-service.test.ts`
- Verify: `src/pet-gallery-preview-window.ts`
- Verify: `src/pet-gallery-preview-window.test.ts`
- Verify: `src/pet-gallery-preview-app.ts`
- Verify: `src/pet-gallery-preview-app.test.ts`
- Verify: `src/pet-console-app.ts`
- Verify: `src/pet-console-app.test.ts`
- Verify: `src/main.ts`
- Verify: `src/styles.css`
- Verify: `src/styles.test.ts`

- [ ] **Step 1: Run targeted diagnostics**

Run diagnostics on all modified files and expect zero errors.

- [ ] **Step 2: Run focused tests**

Run: `npx vitest run src/pet-preferences-service.test.ts src/pet-gallery-preview-window.test.ts src/pet-gallery-preview-app.test.ts src/pet-console-app.test.ts src/styles.test.ts`

Expected: PASS.

- [ ] **Step 3: Run full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 4: Run build**

Run: `npm run build`

Expected: PASS.
