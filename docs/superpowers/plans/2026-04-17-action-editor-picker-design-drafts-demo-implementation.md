# Action Editor Picker Design Drafts Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a standalone `?view=design-drafts` review page that renders three visual draft variants of the future lightweight action editor picker so the user can compare and choose a direction before production implementation.

**Architecture:** Reuse the repo’s existing lightweight view-routing pattern in `src/main.ts` and add one isolated mount module for the demo page. Keep the data model local to that page, render the same picker skeleton three times with different class modifiers, and implement all visual differentiation in `src/styles.css` so the production console flow remains untouched.

**Tech Stack:** Vanilla TypeScript, DOM rendering, shared app CSS, Vitest

---

### Task 1: Lock the new standalone review route with failing tests

**Files:**
- Modify: `src/main.ts`
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add a route-level test for `?view=design-drafts`**

Add a new test near the existing `view=console` / `view=gallery-preview` routing assertions that:

- sets the URL to `http://localhost:3000/?view=design-drafts`
- mounts the app entry path
- asserts the demo page root renders
- asserts the normal console shell does not render
- asserts the main pet app shell does not render instead

Recommended assertions:

- `[data-design-drafts-page]` exists
- `[data-console-panel="overview"]` is `null`
- `.pet-stage` or other main-pet-only root markers are absent if that is the cleanest stable signal

- [ ] **Step 2: Add draft-presence assertions to the same test file**

Assert that the review page renders all three approved variants:

- `[data-design-draft="apple-quiet"]`
- `[data-design-draft="floating-glass"]`
- `[data-design-draft="soft-utility"]`

- [ ] **Step 3: Run the focused route test and confirm it fails for the expected reason**

Run: `npx vitest run src/pet-console-app.test.ts -t "design-drafts"`

Expected: FAIL because `src/main.ts` does not yet recognize `view=design-drafts` and no demo page mount exists.

### Task 2: Add the standalone demo page mount module

**Files:**
- Create: `src/pet-picker-design-drafts-app.ts`
- Modify: `src/main.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Create the local demo data model in `src/pet-picker-design-drafts-app.ts`**

Define one shared sample image array for all three drafts. Reuse stable bundled image URLs from `DEFAULT_BUNDLED_PET_ASSET_SOURCES` / bundled gallery assets if that keeps the demo grounded in real project imagery; otherwise define a narrow local sample array that still uses real asset URLs already available in the app.

The local model should support:

- stable draft IDs
- short draft title
- one-line draft intent copy
- shared picker item list
- one preselected item per draft for visible selected-state styling

- [ ] **Step 2: Implement `mountPetPickerDesignDraftsApp(root)`**

Render a standalone page shell containing:

- page title
- one short explanatory paragraph
- three review columns

Each column should render the same picker skeleton:

- search input row
- minimal helper copy
- thumbnail grid
- visible selected item

Use per-draft modifiers such as:

- `data-design-draft="apple-quiet"`
- `data-design-draft="floating-glass"`
- `data-design-draft="soft-utility"`

and/or matching BEM-style classes so CSS can vary the visual language without changing structure.

- [ ] **Step 3: Wire the new route in `src/main.ts`**

Import the new mount function and add a branch before the main pet app mount:

- if `view === "design-drafts"`, mount the demo page and return

This branch should follow the same lightweight pattern already used for `view=console` and `view=gallery-preview`.

- [ ] **Step 4: Re-run the focused route test**

Run: `npx vitest run src/pet-console-app.test.ts -t "design-drafts"`

Expected: PASS.

### Task 3: Make the demo inspectable without production behavior

**Files:**
- Modify: `src/pet-picker-design-drafts-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add lightweight demo-only interaction state**

Keep all state local to the page module. Support only inspectable review behavior:

- focusable search inputs
- a stable selected card in each draft
- optional click-to-select behavior inside the demo page only
- no persistence
- no real slot application
- no full gallery launch path

If click-to-select is added, keep it self-contained and purely visual so reviewers can inspect selected states without mutating app preferences.

- [ ] **Step 2: Add test coverage for the shared picker skeleton**

Extend the new test coverage so it asserts each draft includes:

- a search field
- at least one thumbnail card
- a selected-state marker

Use stable hooks such as:

- `[data-design-draft-search]`
- `[data-design-draft-grid]`
- `[data-design-draft-item][data-selected="true"]`

- [ ] **Step 3: Run the focused demo-page test again**

Run: `npx vitest run src/pet-console-app.test.ts -t "design-drafts"`

Expected: PASS.

### Task 4: Implement the page shell and three visual treatments in CSS

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Add review-page shell styles**

Add selectors for the standalone review surface, including:

- page root
- title and intro copy
- responsive comparison grid
- draft column framing

The shell should stay neutral and low-noise so the mockups remain the focus.

- [ ] **Step 2: Add one shared picker base style plus three draft modifiers**

Create a shared base for the picker anatomy:

- floating panel shell
- search row
- thumbnail grid
- card image frame
- selected state

Then add draft-specific modifiers for:

- Apple Quiet
- Floating Glass
- Soft Utility

Vary the approved axes only:

- translucency vs solidity
- frame strength
- density
- selection contrast
- overall quietness vs explicitness

- [ ] **Step 3: Update the style contract test**

Add CSS expectations for the new review page selectors and the three draft modifiers. Assert the presence of the shared review shell and the per-draft class hooks instead of testing pixel-perfect values.

- [ ] **Step 4: Run the style test**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS.

### Task 5: Verify the standalone demo end to end

**Files:**
- Modify: `src/main.ts`
- Create: `src/pet-picker-design-drafts-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 2: Run the build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 3: Manually review the standalone page in the browser**

Run: `npm run dev`

Open: `http://localhost:1420/?view=design-drafts`

Verify:

- the page mounts cleanly
- all three drafts are visible at once on desktop
- narrower widths stack gracefully
- the three draft treatments feel materially different while preserving the same picker skeleton
- no console navigation or production gallery UI leaks into the page

- [ ] **Step 4: Check diagnostics on changed files if needed**

Run language-server diagnostics on:

- `src/main.ts`
- `src/pet-picker-design-drafts-app.ts`
- `src/pet-console-app.test.ts`
- `src/styles.css`
- `src/styles.test.ts`

Fix any issues introduced by the demo-page work before considering the task complete.
