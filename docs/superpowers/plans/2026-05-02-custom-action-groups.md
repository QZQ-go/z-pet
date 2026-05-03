# Custom Action Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a controlled custom action group form to the action editor so users can create named free-activity action groups from existing runtime-supported slots, current image-group materials, and templates.

**Architecture:** Extend the existing `assets` action editor subpage state in `src/pet-console-app.ts` with a `create-group` page. Persist submitted groups as `PetActionEditorCreatedActionGroupInput` in the active suite’s `createdActionGroups`, then reuse existing model insertion and runtime projection paths.

**Tech Stack:** Vanilla TypeScript, Vite, jsdom Vitest tests, existing localStorage-backed preferences.

---

## File Structure

- Modify: `src/pet-console-app.ts`
  - Add `create-group` to the action editor assets page union.
  - Render a top “自定义动作组” button in the assets section header.
  - Render the custom action group form page.
  - Bind open, back/cancel, name/slot/image preview/template/duration, image-picker, and submit events.
- Modify: `src/pet-console-app.test.ts`
  - Add jsdom tests for opening the form, canceling, and submitting a valid custom action group.
- Modify: `src/pet-action-editor-model.test.ts`
  - Add or extend model tests to prove submitted free-activity groups appear as `source: "user"` and unsupported groups are ignored.
- Modify: `src/pet-app.test.ts` or existing runtime projection test file if present
  - Add a projection test for created group template/duration consistency through `createPetRuntimeProjection()`.

---

### Task 1: Console Form Entry

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-console-app.ts`

- [ ] **Step 1: Write failing test for top button opening the form**

Add a jsdom test that mounts the console on `assets`, clicks `[data-action-editor-create-group-open]`, and expects `[data-action-editor-create-group-form]` to exist with a free-activity slot select.

- [ ] **Step 2: Run test to verify RED**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the top button/form does not exist.

- [ ] **Step 3: Implement minimal UI entry**

In `src/pet-console-app.ts`, extend `PetActionEditorAssetsPage` to include `"create-group"`, render the top button in the assets header, and switch to a minimal form shell containing `[data-action-editor-create-group-form]` and `[data-action-editor-create-group-slot]` on click.

- [ ] **Step 4: Run test to verify GREEN**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS for the new entry test.

---

### Task 2: Form Controls and Submit Persistence

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-console-app.ts`

- [ ] **Step 1: Write failing submit test**

Add a test that enters a custom name, selects a free-activity slot, opens the image picker from the form preview, clicks an image material from the current image group, selects an available template, changes duration, submits, and expects `loadPetPreferences(storage).createdActionGroups` to contain a new `PetActionEditorCreatedActionGroupInput` with `name`, `imageSrc`, and `stateGroupId: "free-activity"`.

- [ ] **Step 2: Run test to verify RED**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because submit persistence is not wired.

- [ ] **Step 3: Implement minimal persistence**

Add the real form fields, draft image picker, and submit handler. Generate a unique id from current `createdActionGroups`, append the new input including `name` and `imageSrc`, call `savePetPreferences()`, then return to the list.

---

### Task 2b: Name and Image Material Ownership

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-preferences.test.ts`
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-preferences.ts`

- [ ] **Step 1: Write failing ownership tests**

Add tests proving the form requires/saves a user-facing name, exposes current image-group material choices through the preview-click secondary picker, displays the selected image on the created user card, and does not write the chosen image to slot-level `appearanceSources`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run src/pet-console-app.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: FAIL because `createdActionGroups` does not yet preserve custom names/images and the form has no preview-click image picker.

- [ ] **Step 3: Implement name/image fields**

Extend `PetActionEditorCreatedActionGroupInput`, sanitization, model projection, form rendering, draft picker state, and submit persistence. Store image material on the created group itself, not in `appearanceSources`.

### Task 2c: Reuse Action Picker for Custom Group Images

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-console-app.ts`

- [x] **Step 1: Write failing preview-picker test**

Update the submit test so the form no longer queries `[data-action-editor-create-group-image]`; it clicks `[data-action-editor-create-group-image-preview-trigger]`, expects `[data-action-editor-picker]`, clicks `[data-action-editor-picker-item]`, returns to `[data-action-editor-create-group-form]`, and verifies the preview and submitted `imageSrc`.

- [x] **Step 2: Run test to verify RED**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the create-group form still uses a dropdown instead of the picker subpage.

- [x] **Step 3: Implement draft-backed picker reuse**

Add a `create-group-picker` assets subpage, keep a `CustomActionGroupDraft` while navigating, render the existing action-editor picker grid for the draft image, and make image-item clicks update only the draft `imageSrc` before returning to the form.

- [x] **Step 4: Run test to verify GREEN**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `npx vitest run src/pet-console-app.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: PASS.

- [ ] **Step 4: Run test to verify GREEN**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS for entry and submit tests.

---

### Task 3: Cancel/Back and Controlled Scope

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-console-app.ts`

- [ ] **Step 1: Write failing cancel/scope tests**

Add tests that canceling returns to the action group list without changing `createdActionGroups`, and that the slot select only includes free-activity slots.

- [ ] **Step 2: Run test to verify RED**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL until cancel/scope behavior is implemented.

- [ ] **Step 3: Implement cancel and slot filtering**

Ensure the form’s back/cancel buttons set page back to `list` without saving and that options are limited to free-activity action groups.

- [ ] **Step 4: Run test to verify GREEN**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS for all console form tests.

---

### Task 4: Model and Runtime Projection Coverage

**Files:**
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-app.test.ts` if it already covers `createPetRuntimeProjection`; otherwise add to the closest existing test file for `createPetRuntimeProjection`.

- [ ] **Step 1: Write failing model/projection tests**

Add tests proving a submitted free-activity group appears as `source: "user"` in `createDesktopPetActionEditorModel()` and that `createPetRuntimeProjection()` reflects the chosen template/duration for the selected slot.

- [ ] **Step 2: Run tests to verify RED or existing coverage**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-app.test.ts`

Expected: New assertions should initially fail only if the existing behavior is incomplete; if already passing, confirm they cover the intended behavior.

- [ ] **Step 3: Implement only missing projection fixes**

If the tests expose gaps, update the projection code without changing arbitrary runtime modes.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-app.test.ts`

Expected: PASS.

---

### Task 5: Verification

**Files:**
- All modified source and test files.

- [ ] **Step 1: LSP diagnostics**

Run diagnostics on modified TypeScript files and fix all errors.

- [ ] **Step 2: Related tests**

Run: `npx vitest run src/pet-console-app.test.ts src/pet-action-editor-model.test.ts src/pet-app.test.ts`

Expected: PASS.

- [ ] **Step 3: Full tests**

Run: `npm test`

Expected: PASS.

- [ ] **Step 4: Build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 5: Oracle review**

Consult Oracle for post-implementation review before claiming completion.
