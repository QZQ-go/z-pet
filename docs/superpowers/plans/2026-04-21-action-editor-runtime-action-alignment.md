# Action Editor Runtime Action Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align desktop pet action editor action-group editing with runtime-applied actions so default action groups resolve to real canonical actions like `静息`, and restore reliable action switching/persistence without adding UX-scope enhancements.

**Architecture:** Keep `src/pet-applied-actions.ts` as the single fact source for selectable runtime actions, keep preferences limited to persisted user selection (`selectedAppliedActionId`), and make `src/pet-action-editor-model.ts` project explicit default/selected action facts into the console UI. The console should render empty-state copy only when runtime truly defines no actions for a slot, not when a default action group simply lacks a frontend fallback.

**Tech Stack:** Vanilla TypeScript, DOM rendering, shared preferences service, Vitest

---

### Task 1: Define canonical runtime actions for default action groups

**Files:**
- Modify: `src/pet-applied-actions.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Add a failing action-editor-model test for the idle/default group**

Add a test near the existing action editor model action-selection coverage that:

- builds the action editor model with default/empty `actionEditorActionGroupSettings`
- finds the `idle` action-group entry
- asserts `availableAppliedActions.length === 1`
- asserts the only action id is the canonical idle action id
- asserts `selectedAppliedActionLabel === "静息"`
- asserts the card is not treated as empty/no-action

Recommended assertions:

- `actionGroup.slot === "idle"`
- `actionGroup.availableAppliedActions.map((item) => item.label)` equals `["静息"]`
- `actionGroup.selectedAppliedActionId` is the canonical idle action id
- `actionGroup.selectedAppliedActionLabel === "静息"`

- [ ] **Step 2: Run the focused action-editor-model test and confirm it fails for the right reason**

Run: `npx vitest run src/pet-action-editor-model.test.ts -t "idle"`

Expected: FAIL because `getAppliedPetActionsForMode("idle")` currently returns no actions.

- [ ] **Step 3: Add canonical applied-action definitions for default slots in `src/pet-applied-actions.ts`**

Extend the applied-action registry so the runtime fact source declares at least one canonical action for each default action-group slot that should never be empty in the action editor:

- `idle` → canonical label `静息`
- if the current runtime model already treats `working` as a default action group with a concrete runtime action, define that canonical action in the same registry instead of leaving the slot action-editor-local

Implementation rules:

- keep ids stable and runtime-oriented (for example `idle-rest` / `idle-default` only if consistent with existing naming)
- keep labels user-facing and canonical
- do not invent a second action-editor-only vocabulary
- keep `getAppliedPetActionsForMode()` as the source for all action editor action options

- [ ] **Step 4: Re-run the focused action-editor-model test**

Run: `npx vitest run src/pet-action-editor-model.test.ts -t "idle"`

Expected: PASS.

### Task 2: Make action editor model expose explicit default vs selected action facts

**Files:**
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Add failing tests for default selection derivation and switchability flags**

Extend `src/pet-action-editor-model.test.ts` with coverage that verifies:

1. when no preference exists, the model selects the slot default action id
2. when a valid stored `selectedAppliedActionId` exists, the model uses it instead of the default
3. when only one action exists, the model still exposes the selected label cleanly
4. when multiple actions exist, the model exposes enough information for the UI to allow switching

Recommended coverage shape:

- one test for `idle` defaulting to `静息`
- one test for a multi-action slot such as `feedback-shy` or `feedback-head-pat`
- one test asserting invalid stored ids do not survive into the read model

- [ ] **Step 2: Run the focused action-editor-model suite and confirm the new assertions fail**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: FAIL on the new default/selected action assertions.

- [ ] **Step 3: Update `createActionEditorActionGroup()` in `src/pet-action-editor-model.ts`**

Adjust the read model so each action group explicitly derives and exposes:

- `availableAppliedActions`
- `defaultAppliedActionId`
- `selectedAppliedActionId`
- `selectedAppliedActionLabel`
- `canSwitchAction` (true only when more than one action exists)

Derivation rules:

- determine `defaultAppliedActionId` from the first canonical runtime action returned for the slot
- prefer a valid stored `selectedAppliedActionId`
- otherwise fall back to `defaultAppliedActionId`
- if neither exists, leave the selection empty and mark the slot as truly no-action

Keep the output shape DRY: do not add parallel booleans that can be derived from the same facts unless the UI already depends on them.

- [ ] **Step 4: Re-run the action editor model tests**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: PASS.

### Task 3: Align preference sanitize and migration with runtime defaults

**Files:**
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Add failing preference tests for runtime-default fallback**

Add/extend tests that verify:

1. empty `actionEditorActionGroupSettings` do not break default action groups because the model can still resolve a canonical runtime default
2. legacy `actionType` values migrate to a valid `selectedAppliedActionId`
3. invalid stored action ids sanitize back to the runtime default for that slot
4. slots with no runtime actions still sanitize to an empty selection instead of a fake id

Recommended assertions:

- the sanitized `idle` entry resolves to the canonical idle action id when an explicit per-slot setting is present but invalid
- legacy `actionType: "sway"` never survives a save round-trip

- [ ] **Step 2: Run the focused preference tests and confirm they fail where expected**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: FAIL on the new invalid-id/default-fallback assertions.

- [ ] **Step 3: Update `sanitizeActionEditorActionGroupSettings()` in `src/pet-preferences.ts`**

Adjust sanitize/migration rules so preference storage stays aligned with runtime facts:

- if a stored id is valid for the slot, keep it
- if a stored id is invalid and the slot has a runtime default, replace it with that default
- if only legacy `actionType` exists, map it to the runtime default action id
- if the slot has no runtime actions, keep `selectedAppliedActionId` absent instead of inventing a synthetic value

Saving rules:

- save only `selectedAppliedActionId`
- do not write legacy `actionType` back out

- [ ] **Step 4: Re-run the preference tests**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS.

### Task 4: Make the console render runtime-aligned action state and preserve switching

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add failing console tests for default-action rendering and switching**

Extend `src/pet-console-app.test.ts` so the action editor assets panel coverage verifies:

1. the `idle` card renders `静息` as the current action instead of `当前没有可选动作`
2. a multi-action slot renders an enabled action `<select>`
3. changing the select persists through `preferencesService.setActionEditorActionGroupSetting(...)`
4. a slot with a single canonical action renders consistently and is not mistaken for an error empty state

Use stable hooks already present in the console tests, such as:

- `[data-action-editor-action-card][data-slot="idle"]`
- `[data-action-editor-action-type]`
- the current-action summary line / helper text used by the card

- [ ] **Step 2: Run the focused console test subset and confirm it fails**

Run: `npx vitest run src/pet-console-app.test.ts -t "action editor action"`

Expected: FAIL because the idle card still renders the empty-state branch.

- [ ] **Step 3: Update action editor card rendering in `src/pet-console-app.ts`**

Keep the UI change minimal and architecture-focused:

- drive card summaries from `selectedAppliedActionLabel`
- render the select from `availableAppliedActions`
- disable switching only when `canSwitchAction === false`
- reserve `当前没有可选动作` for slots where the runtime registry truly returns zero actions
- keep duration/image editing behavior unchanged

Do not add section memory, redirect logic, or navigation polish in this task.

- [ ] **Step 4: Re-run the focused console tests**

Run: `npx vitest run src/pet-console-app.test.ts -t "action editor action"`

Expected: PASS.

### Task 5: Verify the full contract end to end

**Files:**
- Modify: `src/pet-applied-actions.ts`
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-preferences.test.ts`
- Modify: `src/pet-console-app.test.ts`

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 2: Run the production build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 3: Manually verify the action editor action cards in the app**

Run: `npm run dev`

Manual checks:

- open `?view=console`
- enter the `assets` section
- confirm the `idle` card shows `静息`
- confirm a multi-action slot still allows switching
- refresh/reopen and confirm the saved selection persists
- confirm slots with truly no runtime action still show the empty-state copy

- [ ] **Step 4: Create atomic commits during implementation**

Suggested commit boundaries:

1. `test: cover action editor runtime default actions`
2. `feat: align action editor action defaults with runtime actions`
3. `fix: preserve action editor action selection through preferences`

Only create commits if the user explicitly requests execution and commits.

---

## Self-Review

### Spec coverage

- Runtime/applied-action truth source preserved: covered by Tasks 1-3
- Default action groups resolve to real canonical actions like `静息`: covered by Tasks 1-4
- Editing/switching capability remains available for multi-action slots: covered by Tasks 2 and 4
- No UX enhancement scope creep (section memory, redirect changes): constrained explicitly in Task 4
- Verification through tests/build/manual checks: covered by Task 5

### Placeholder scan

- No `TBD` / `TODO` placeholders remain
- All tasks reference exact file paths
- Every verification step includes concrete commands and expected results

### Type consistency

- Plan consistently uses `selectedAppliedActionId` as the persisted field
- Plan consistently treats `defaultAppliedActionId` as derived runtime/read-model data, not persisted preference data
- Plan consistently treats `availableAppliedActions` as the single source for console select options
