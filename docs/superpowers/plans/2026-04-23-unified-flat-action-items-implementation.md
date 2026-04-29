# Unified Flat Action Items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the action-template architecture so playground review, action editor preview, and runtime-facing action selection all converge on one flat action-item structure, while idle/default remains a system-owned baseline item with explicit semantic metadata instead of a separate data shape.

**Architecture:** Introduce one canonical action-item layer that keeps a uniform structural shape for ordinary templates and system baseline items. Keep special behavior in explicit role metadata and derived projections, then migrate playground review and action editor consumers to read that shared structure rather than maintaining separate baseline-vs-action branches.

**Tech Stack:** Vanilla TypeScript, DOM rendering, shared preferences service, Vitest

---

### Task 1: Introduce a canonical flat action-item contract

**Files:**
- Modify: `src/pet-playground-action-review-model.ts`
- Modify: `src/pet-playground-action-review-model.test.ts`
- Test: `src/pet-playground-action-review-model.test.ts`

- [ ] **Step 1: Add failing model tests for a flat action-item contract**

Extend `src/pet-playground-action-review-model.test.ts` with coverage that asserts:

1. the exported canonical action-item list contains both normal action templates and one idle/default system baseline item
2. the idle/default item uses the same top-level structural shape as other items
3. the idle/default item exposes explicit metadata for its role instead of relying on a separate `kind: "baseline"`-only type in downstream consumers
4. canonical idle template facts such as `soft-breath` still remain addressable as ordinary action-template entries

Recommended assertions:

- one exported collection contains an item whose `id` is the system idle/default item id
- that item carries metadata like `role` / `systemRole` / `deletable` instead of requiring a distinct object type
- the existing `soft-breath` entry still keeps `baseSlot: "idle"`

- [ ] **Step 2: Run the focused action-review model tests and confirm the new assertions fail**

Run: `npx vitest run src/pet-playground-action-review-model.test.ts`

Expected: FAIL because the current model exports separate concepts (`PET_ACTION_REVIEW_DEFINITIONS`, `PET_ACTION_REVIEW_BASE_SLOTS`) rather than one flat action-item contract.

- [ ] **Step 3: Add the canonical action-item contract in `src/pet-playground-action-review-model.ts`**

Refactor the model layer so it exposes one canonical list or registry that can represent:

- ordinary action templates
- system-owned baseline/default items

Implementation rules:

- keep ordinary template fields intact where possible (`id`, `label`, `baseSlot`, `effectPresets`, `durationMs`, `playbackType`)
- add explicit metadata for system-owned items (for example `role`, `systemRole`, `deletable`, `isFallbackAnchor`)
- do not encode special semantics via a second top-level shape if the same item can be represented structurally
- keep bilingual semantics and slot bindings centralized in this module

- [ ] **Step 4: Re-run the action-review model tests**

Run: `npx vitest run src/pet-playground-action-review-model.test.ts`

Expected: PASS.

### Task 2: Migrate playground review from baseline-vs-action branching to shared action items

**Files:**
- Modify: `src/pet-playground-action-review-demo.ts`
- Modify: `src/pet-playground-action-review-demo.test.ts`
- Test: `src/pet-playground-action-review-demo.test.ts`

- [ ] **Step 1: Add failing playground demo tests for unified item consumption**

Extend `src/pet-playground-action-review-demo.test.ts` so it verifies:

1. the system group still surfaces the idle/default item
2. the idle/default card is rendered from the shared action-item source rather than from a dedicated baseline-only branch
3. preview metadata for the idle/default item is still explicit and still shows the runtime-misalignment warning until runtime alignment work lands

Recommended assertions:

- the idle/default card still renders `默认待机`
- the system tag/warning still renders as expected
- the preview stage is still addressable through the same review-stage hooks

- [ ] **Step 2: Run the focused playground demo tests and confirm they fail**

Run: `npx vitest run src/pet-playground-action-review-demo.test.ts -t "idle-baseline"`

Expected: FAIL because the current implementation depends on dedicated baseline item types and branches.

- [ ] **Step 3: Refactor `src/pet-playground-action-review-demo.ts` to consume the new action-item contract**

Migration rules:

- remove the long-term dependency on a standalone `PetActionReviewBaselineItem` branch if the shared item contract can represent the same facts
- keep the system group concept if it still serves review UX, but populate it from the canonical action-item list
- keep preview-specific warnings and chips as derived UI behavior, not canonical shape
- preserve current review copy unless the new model makes a label materially inaccurate

- [ ] **Step 4: Re-run the playground demo tests**

Run: `npx vitest run src/pet-playground-action-review-demo.test.ts`

Expected: PASS.

### Task 3: Align action editor read model with canonical action items and explicit system-role semantics

**Files:**
- Modify: `src/pet-applied-actions.ts`
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`
- Test: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Add failing action-editor-model tests for system baseline item projection**

Extend `src/pet-action-editor-model.test.ts` so it verifies:

1. the idle group still appears in the flat `actionGroups[]` list
2. the idle group summary can expose its system baseline role explicitly
3. `selectedAppliedActionId === null` is no longer the only way to infer “default idle” semantics
4. the read model still preserves ordinary template selection behavior for non-idle slots

- [ ] **Step 2: Add failing preferences tests for explicit system-role-safe sanitize behavior**

Extend `src/pet-preferences.test.ts` so it verifies:

1. stored idle/default selection can remain intentionally empty only when that meaning is explicit in the canonical contract
2. invalid stored ids still sanitize to a valid runtime default when appropriate
3. the migration does not invent deletable/user-owned semantics for the system baseline item

- [ ] **Step 3: Run the focused action editor/preference tests and confirm they fail**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: FAIL on the new explicit-role assertions.

- [ ] **Step 4: Refactor action editor projections in `src/pet-applied-actions.ts` and `src/pet-action-editor-model.ts`**

Implementation rules:

- keep `src/pet-applied-actions.ts` as the runtime-facing applied-action registry
- teach the action editor model to derive explicit system-role facts for idle/default from the canonical action-item layer instead of slot/null special-casing alone
- preserve flat `actionGroups[]` output
- do not make the system baseline item user-deletable or user-owned
- keep `summary`, `editable`, and `definition` as separate layers if they are still useful, but ensure their facts come from the shared item contract

- [ ] **Step 5: Update sanitize/migration logic in `src/pet-preferences.ts`**

Rules:

- preferences may still store user selection/binding facts
- canonical role metadata must remain code-owned, not user-stored
- invalid ids should still recover to valid defaults where the runtime registry defines them
- intentional “use system default” should be explicit and not depend on hidden UI-only assumptions

- [ ] **Step 6: Re-run the action editor/preference tests**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: PASS.

### Task 4: Make action editor preview consume the unified action-item facts

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add failing console tests for system baseline preview rendering**

Extend `src/pet-console-app.test.ts` so it verifies:

1. the idle card still renders as a action editor action card in the flat list
2. the idle preview remains visible and uses the same high-level preview contract as other items where possible
3. the UI does not depend on the hardcoded `slot === "idle"` branch as the sole source of truth for system baseline behavior
4. non-idle preview-stage behavior remains unchanged for once/loop templates

- [ ] **Step 2: Run the focused console tests and confirm they fail**

Run: `npx vitest run src/pet-console-app.test.ts -t "idle action editor preview"`

Expected: FAIL because the current preview renderer branches directly on `slot === "idle"` and missing selected action id.

- [ ] **Step 3: Refactor action editor preview rendering in `src/pet-console-app.ts`**

Implementation rules:

- derive idle/default preview behavior from explicit item role metadata and selected/default template facts
- keep the preview markup compatible with existing selectors where possible
- avoid introducing a second action-editor-only baseline contract
- preserve non-idle preview behavior and picker interactions

- [ ] **Step 4: Re-run the console tests**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

### Task 5: Keep runtime-facing projection and app wiring aligned with the new contract

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`
- Modify: `src/pet-runtime.ts` (only if needed)
- Modify: `src/pet-runtime-contract.ts` (only if needed)
- Test: `src/pet-app.test.ts`
- Test: `src/pet-runtime.test.ts`

- [ ] **Step 1: Add failing app/runtime projection tests only if canonical facts force a contract change**

Check whether the refactor changes any of:

- `createPetRuntimeProjection()`
- runtime dispatch payloads for selected actions
- free-activity action-group preparation

If no external contract changes are needed, add regression tests that prove the app projection still behaves the same after the internal model refactor.

- [ ] **Step 2: Run focused app/runtime tests and confirm any new assertions fail**

Run: `npx vitest run src/pet-app.test.ts src/pet-runtime.test.ts`

Expected: FAIL only if the new shared contract exposes an unhandled projection gap.

- [ ] **Step 3: Make the minimal app/runtime alignment changes**

Rules:

- prefer keeping runtime command payloads stable
- do not expand runtime scope unless the new canonical action-item contract makes an implicit assumption impossible to preserve
- if runtime still does not consume `freeActivityActionGroups` semantically, do not opportunistically redesign that behavior in this refactor

- [ ] **Step 4: Re-run the focused app/runtime tests**

Run: `npx vitest run src/pet-app.test.ts src/pet-runtime.test.ts`

Expected: PASS.

### Task 6: Verify the unified contract end to end

**Files:**
- Modify: `src/pet-playground-action-review-model.ts`
- Modify: `src/pet-playground-action-review-demo.ts`
- Modify: `src/pet-applied-actions.ts`
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-preferences.ts`
- Modify: relevant test files touched above

- [ ] **Step 1: Run the full targeted test cluster**

Run: `npx vitest run src/pet-playground-action-review-model.test.ts src/pet-playground-action-review-demo.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-console-app.test.ts src/pet-app.test.ts src/pet-runtime.test.ts`

Expected: PASS.

- [ ] **Step 2: Run diagnostics/build verification**

Run: `npm run build`

Expected: PASS (`tsc && vite build`).

- [ ] **Step 3: Perform a manual smoke check in both surfaces**

Run: `npm run dev`

Then verify manually:

1. `?view=playground&demo=pet-action-review` still renders the idle/default system item and ordinary action items from one coherent source
2. `?view=console&section=assets` still renders idle plus the other action cards in one flat list
3. changing a non-idle template still updates the action editor preview and persisted selection
4. the idle/default item remains non-deletable and keeps its system-role semantics visible or enforceable

- [ ] **Step 4: Summarize remaining gaps explicitly**

If anything is still deferred, document it in the final handoff. In particular, call out whether runtime now fully consumes the unified contract or whether some runtime-facing behavior is still bridged through older applied-action helpers.

### Commit strategy

1. `refactor: add canonical flat action-item contract`
2. `refactor: migrate playground review to shared action items`
3. `refactor: align action editor model and preferences with system baseline metadata`
4. `refactor: unify action editor preview with shared action-item facts`
5. `test: verify unified action-item flow across playground action editor and runtime`

### Known migration risks

- Accidentally collapsing canonical item shape and derived preview-specific warnings into one layer
- Breaking the current idle/default UI by removing baseline branches before shared metadata is in place
- Letting preferences persist system-owned role facts that should remain code-owned
- Reaching into runtime semantics that are currently outside this refactor, especially `freeActivityActionGroups`

### Verification checklist

- playground review still exposes the idle/default system item
- action editor still exposes a flat card list including idle
- system baseline semantics are explicit in metadata, not implied only by `slot === "idle"` or `selectedAppliedActionId === null`
- non-idle template switching still persists and previews correctly
- tests pass
- build passes
