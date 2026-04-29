# Action Editor Picker Production Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the action editor action-group gallery jump with a lightweight production picker that uses the approved Floating Glass · Quiet Search visual direction, shows a larger in-panel hover preview, and applies a chosen image immediately on click.

**Architecture:** Keep the production change concentrated in the console flow. `src/pet-console-app.ts` should own picker open/close state, slot targeting, hover-preview state, search query state, and immediate-apply behavior, while persistence continues to flow through `appearanceSources[slot]`. Reuse the approved visual language from the demo as production CSS hooks inside `src/styles.css`, but do not route through the demo page or add a second app surface.

**Tech Stack:** Vanilla TypeScript, DOM rendering, shared app CSS, Vitest

---

### Task 1: Lock the new action editor picker entry behavior with failing tests

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add a focused test for opening the lightweight picker instead of switching sections**

Add a new test near the existing action-editor-library replacement coverage that:

- mounts the console app in the action editor settings flow
- opens a action editor state group
- clicks `data-action-editor-choose-library="rest-phone"`
- asserts the action editor detail context still exists
- asserts the gallery section is not used as the main replacement surface anymore
- asserts the new lightweight picker root exists

Recommended assertions:

- `[data-action-editor-state-group-detail="free-activity"]` still exists
- `[data-action-editor-picker]` exists
- `[data-gallery-selection-slot]` is `null` if the heavy gallery surface is no longer active
- `root.querySelector('[data-console-panel="gallery"]')` is either absent or not the active replacement UI for this interaction

- [ ] **Step 2: Add hover-preview and immediate-apply expectations**

Add tests that assert:

- the picker shows a larger preview region
- hovering a thumbnail updates that preview region
- clicking a thumbnail writes the selected source into `appearanceSources[rest-phone]`
- successful apply closes the picker and leaves the action editor detail visible

Use stable hooks such as:

- `[data-action-editor-picker-preview]`
- `[data-action-editor-picker-item]`
- `[data-action-editor-picker-item][data-hovered="true"]`
- `[data-action-editor-picker-search]`

- [ ] **Step 3: Add a failure-path test for invalid apply**

Add a test that mutates or targets an invalid picker item ID, then asserts:

- the current slot source is unchanged
- the picker remains open
- a lightweight failure message or failure state is visible

- [ ] **Step 4: Run the focused action editor picker tests and confirm they fail for the expected reason**

Run: `npx vitest run src/pet-console-app.test.ts -t "action editor picker"`

Expected: FAIL because the current production code still routes through the heavier gallery selection flow and has no dedicated action editor picker surface or hover preview.

### Task 2: Add action editor picker state and production markup in the console app

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add local action editor picker UI state to `src/pet-console-app.ts`**

Introduce the minimum additional local state needed for the production picker:

- whether the picker is open
- current target slot
- current hover-preview item ID
- current picker query
- lightweight picker feedback/error state if needed

Keep this state local to the console app and do not move persistence responsibilities out of preferences.

- [ ] **Step 2: Replace the current choose-library transition with picker-open behavior**

Update the `data-action-editor-choose-library` click behavior so it opens the lightweight picker for the chosen slot instead of switching the user into the heavier gallery selection surface.

The resulting UX should keep the action editor detail context visible while the picker is open.

- [ ] **Step 3: Render the production picker markup inside the action editor detail flow**

Add markup for a lightweight picker panel that includes:

- a compact floating-glass panel shell
- a Quiet Search row
- a larger preview region
- a compact grid of image cards
- stable `data-*` hooks for tests and styling

The preview should default to the currently selected or highlighted item and update on hover.

- [ ] **Step 4: Run the focused action editor picker test again**

Run: `npx vitest run src/pet-console-app.test.ts -t "opens the lightweight picker"`

Expected: PASS.

### Task 3: Implement hover preview and immediate apply behavior

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Implement hover-preview updates**

When the user hovers a picker thumbnail:

- update the larger preview region to that item
- expose a stable hovered state hook if useful for testing or styling
- fall back to the current selected or default highlighted item when hover ends

Do not add extra buttons or a second confirmation step.

- [ ] **Step 2: Implement immediate apply on click**

Clicking a picker thumbnail should:

- resolve the target item source
- write it through the existing `appearanceSources[slot]` update path
- refresh the visible action editor preview
- close the picker
- return the user to the updated action editor detail context

- [ ] **Step 3: Implement failure handling for invalid picker items**

If item resolution fails:

- keep the current slot unchanged
- keep the picker open
- show a lightweight failure cue

- [ ] **Step 4: Re-run the focused interaction tests**

Run: `npx vitest run src/pet-console-app.test.ts -t "hovering a thumbnail"`

Expected: PASS.

Run: `npx vitest run src/pet-console-app.test.ts -t "clicking a thumbnail"`

Expected: PASS.

### Task 4: Apply the Floating Glass · Quiet Search production styling

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Add production action editor picker shell styles**

Add selectors for the production action editor picker surface, including:

- picker root
- panel shell
- preview region
- search row
- thumbnail grid
- selected/hovered states

Keep the panel visually lighter than the heavy gallery page framing.

- [ ] **Step 2: Apply the approved Floating Glass · Quiet Search token mix**

The production picker should explicitly combine:

- Floating Glass panel treatment for the shell/cards/overall surface
- Quiet Search treatment for the search row

The larger preview region should feel integrated into the same panel and not read like a separate inspector.

- [ ] **Step 3: Add style-contract tests for the new production picker hooks**

Update `src/styles.test.ts` so it asserts:

- presence of action editor picker selectors
- presence of production picker preview selectors
- presence of the mixed glass shell + quiet search contract

Avoid pixel-perfect coupling where the contract can be expressed through hook/variable presence.

- [ ] **Step 4: Run the style test**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS.

### Task 5: Verify the production picker end to end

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

- [ ] **Step 3: Manually review the real action editor picker in the browser**

Run: `npm run dev`

Open the real console flow and verify:

- `从图片库选择` opens the lightweight picker instead of moving into the heavy gallery flow
- the panel reads as Floating Glass overall
- the search row reads as Quiet Search
- hovering a thumbnail updates the larger in-panel preview
- clicking a thumbnail immediately applies the replacement and closes the picker
- the updated action editor slot preview is visible in the detail context

- [ ] **Step 4: Check diagnostics on changed files**

Run language-server diagnostics on:

- `src/pet-console-app.ts`
- `src/pet-console-app.test.ts`
- `src/styles.css`
- `src/styles.test.ts`

Fix any issues introduced by the production picker work before considering the task complete.
