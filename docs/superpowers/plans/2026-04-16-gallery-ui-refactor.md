# Gallery UI Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the console gallery into a minimal image-first tiled library with a per-card overflow menu while keeping uploads local and UI-only.

**Architecture:** Keep all behavior inside the existing console gallery section in `src/pet-console-app.ts`. Replace the old shelf-style card markup and inline delete affordance with a flatter grid, lightweight card metadata, and local menu state, then restyle the surface in `src/styles.css` and lock the new contract in tests.

**Tech Stack:** Vanilla TypeScript, DOM event wiring, Vitest, CSS

---

### Task 1: Lock the gallery contract with failing tests

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Replace the old gallery assertions with the new UI contract**

Add or update the gallery test so it asserts:

- the gallery still mounts from the `gallery` section
- the upload action remains present at the top
- cards render inside a flat gallery grid
- each card renders a three-dots trigger
- user cards expose a menu path for delete while system cards stay read-only
- image click stays inert / placeholder-only

- [ ] **Step 2: Run the focused gallery test and confirm it fails for the expected reason**

Run: `npx vitest run src/pet-console-app.test.ts -t "gallery"`

Expected: FAIL because the current markup still uses inline delete actions and does not expose the new overflow-menu structure.

### Task 2: Refactor gallery markup and local UI state

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Refactor `renderGalleryCards(...)` into image-first cards**

Implement card markup that includes:

- a preview button or inert hit target for the image area
- a top-right overflow trigger
- quiet metadata
- per-origin card attributes for tests and styling

- [ ] **Step 2: Refactor `renderGalleryPanel(...)` into a flatter gallery surface**

Keep:

- section heading
- upload button
- user/system distinction

Remove:

- shelf-like management feel
- inline destructive action row in the card body

- [ ] **Step 3: Add local gallery menu / placeholder state in `mountPetConsoleApp(...)`**

Add state for:

- which card menu is open
- placeholder affordance for the inert preview action

Wire click handlers so:

- upload still persists files into `preferences.galleryItems`
- image clicks do not mutate persistent state
- menu actions stay UI-only for now

- [ ] **Step 4: Re-run the focused gallery test**

Run: `npx vitest run src/pet-console-app.test.ts -t "gallery"`

Expected: PASS.

### Task 3: Restyle the gallery to match the approved design

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Replace the old gallery shelf/card rules with a flat tiled gallery language**

Add or adjust selectors for:

- gallery header row
- gallery summary/meta
- flat responsive image grid
- image-first card shell
- top-right overflow trigger
- quiet metadata row
- lightweight placeholder/menu surface

- [ ] **Step 2: Update the CSS contract test to assert the new selectors**

Remove expectations for the old shelf-oriented gallery rules and assert the new flat-grid / overflow-menu structure.

- [ ] **Step 3: Run the style test**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS.

### Task 4: Full verification

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 2: Run the build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 3: Check changed files for diagnostics issues if needed**

Run language-server diagnostics on changed files and fix any issues introduced by the refactor.
