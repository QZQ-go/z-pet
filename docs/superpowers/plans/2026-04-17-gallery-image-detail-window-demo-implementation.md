# Gallery Image Detail Window Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a new playground demo that presents a merged gallery image detail window with a preview-first left pane and a quiet inspector on the right.

**Architecture:** Keep this work playground-only. Add a dedicated demo module with its own render/setup pair and demo-specific selectors, register it in the existing playground registry, and keep all image metadata/edit state local to the demo. Mirror the current preview app’s pan/zoom interaction model conceptually without coupling the new surface to production preview-window selectors.

**Tech Stack:** Vanilla TypeScript, existing playground registry/app pattern, shared `src/styles.css`, Vitest with jsdom.

---

### Task 1: Register the new playground demo contract

**Files:**
- Modify: `src/pet-playground-registry.ts`
- Test: `src/pet-playground-registry.test.ts`
- Test: `src/pet-playground-app.test.ts`

- [ ] **Step 1: Write the failing registry/app tests**
- Expand the registry test to expect two demos instead of one.
- Assert the new demo can be resolved by a stable id.
- Expand the playground app test to expect two nav items and to confirm the new demo can be selected via `?demo=`.

- [ ] **Step 2: Run the focused tests and verify they fail**

Run: `npx vitest run src/pet-playground-registry.test.ts src/pet-playground-app.test.ts`

Expected: FAIL because the new demo id is not registered yet.

- [ ] **Step 3: Register the new demo in the registry**
- Import the new demo definition from a dedicated demo module.
- Append it to `PET_PLAYGROUND_DEMOS` with a stable id, label, and description.
- Keep `starter-counter` as the default demo.

- [ ] **Step 4: Re-run the focused tests and verify they pass**

Run: `npx vitest run src/pet-playground-registry.test.ts src/pet-playground-app.test.ts`

Expected: PASS with updated registry/nav expectations.

### Task 2: Implement the gallery image detail playground demo

**Files:**
- Create: `src/pet-playground-gallery-image-detail-window-demo.ts`
- Test: `src/pet-playground-gallery-image-detail-window-demo.test.ts`

- [ ] **Step 1: Write the failing demo test**
- Cover these behaviors:
  - renders left preview region and right inspector region
  - defaults to read mode
  - enters edit mode from the inspector action
  - allows editing `name`
  - supports save/cancel without touching metadata rows
  - supports preview zoom and drag state transitions in observable DOM output

- [ ] **Step 2: Run the focused demo test and verify it fails**

Run: `npx vitest run src/pet-playground-gallery-image-detail-window-demo.test.ts`

Expected: FAIL because the demo module does not exist yet.

- [ ] **Step 3: Add the minimal demo module**
- Build a dedicated `PetPlaygroundDemoDefinition` export for the new demo.
- Use a bundled sample image asset already in the repo.
- Keep demo data local: current name, draft name, metadata, scale, offsets, dragging flag.
- Render a two-pane layout with demo-specific data attributes.
- Implement `Edit`, `Save`, and `Cancel` only for `name`.
- Implement wheel zoom, drag-to-pan when zoomed, and reset offsets when scale returns to `1`.

- [ ] **Step 4: Re-run the focused demo test and verify it passes**

Run: `npx vitest run src/pet-playground-gallery-image-detail-window-demo.test.ts`

Expected: PASS with the new demo behavior locked in.

### Task 3: Style and verify the demo surface

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Write/adjust the failing style assertions**
- Add narrow assertions for the new `.pet-playground-gallery-detail-*` selectors only.
- Do not broaden or weaken existing playground/preview assertions.

- [ ] **Step 2: Run the style test and verify it fails**

Run: `npx vitest run src/styles.test.ts`

Expected: FAIL because the new demo selectors are not present yet.

- [ ] **Step 3: Add the demo styling**
- Add a calm two-pane layout.
- Make the left side image-first and the right side a quiet inspector.
- Keep the edit form lightweight and reserve stronger accent treatment for interactive controls.
- Avoid reusing `.pet-gallery-preview-window__*` selectors so this demo stays isolated from production preview styling.

- [ ] **Step 4: Re-run the style test and verify it passes**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS with the new selector coverage in place.

### Final Verification

**Files:**
- Verify: `src/pet-playground-gallery-image-detail-window-demo.ts`
- Verify: `src/pet-playground-gallery-image-detail-window-demo.test.ts`
- Verify: `src/pet-playground-registry.ts`
- Verify: `src/pet-playground-registry.test.ts`
- Verify: `src/pet-playground-app.test.ts`
- Verify: `src/styles.css`
- Verify: `src/styles.test.ts`

- [ ] **Step 1: Run targeted diagnostics**

Run diagnostics on all modified files and expect zero errors.

- [ ] **Step 2: Run focused tests**

Run: `npx vitest run src/pet-playground-gallery-image-detail-window-demo.test.ts src/pet-playground-registry.test.ts src/pet-playground-app.test.ts src/styles.test.ts`

Expected: PASS.

- [ ] **Step 3: Run full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 4: Run build**

Run: `npm run build`

Expected: PASS.
