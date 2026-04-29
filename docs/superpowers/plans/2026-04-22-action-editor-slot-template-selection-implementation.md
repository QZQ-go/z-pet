# Action Editor Slot Template Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make action-group template selection real: each action editor action group reads slot-scoped templates, persists the selected template ID, and affects desktop-pet behavior on the next entry into that action group.

**Architecture:** Reuse the existing pipeline instead of adding a new authoring model. Keep the template registry in `src/pet-applied-actions.ts`, keep `selectedAppliedActionId` as the single persisted binding fact, tighten the action editor read model in `src/pet-action-editor-model.ts`, and change runtime/orchestrator consumption so binding updates apply only when the group is entered again.

**Tech Stack:** Vanilla TypeScript, Vitest, existing pet action editor/read-model/runtime architecture.

---

## File map

### Modify

- `src/pet-applied-actions.ts` — slot-scoped applied-action registry and default ordering
- `src/pet-applied-actions.test.ts` — registry coverage and slot alignment
- `src/pet-action-editor-model.ts` — template summary, slot-scoped options, effective fallback behavior
- `src/pet-action-editor-model.test.ts` — model expectations for newly-covered slots and fallback states
- `src/pet-preferences.ts` — sanitize persisted template IDs against slot registry membership
- `src/pet-preferences.test.ts` — stored selection fallback and slot-local validation
- `src/pet-console-app.ts` — action editor UI copy and template selector behavior
- `src/pet-console-app.test.ts` — template selector rendering, empty state, and persistence behavior
- `src/pet-orchestrator.ts` — delay binding effect until next action-group entry
- `src/pet-orchestrator.test.ts` — no hot-switch regression coverage
- `src/pet-runtime.ts` — stop immediate stage rerender on binding update
- `src/pet-runtime.test.ts` — next-entry-only runtime effect regression coverage
- `src/pet-app.test.ts` — integration coverage for preference reload and next-entry behavior

### Audit only

- `src/pet-app.ts` — keep existing selected-applied-action wiring unless tests force a small change
- `src/pet-preferences-service.ts` — existing setter API should remain sufficient
- `src/pet-runtime-contract.ts` — existing `update-selected-applied-actions` command should remain sufficient
- `src/pet-playground-action-review-model.ts` — source of reviewed definitions for missing slots

## Task 1: Fill the slot template registry

**Files:**
- Modify: `src/pet-applied-actions.ts`
- Test: `src/pet-applied-actions.test.ts`
- Audit: `src/pet-playground-action-review-model.ts`

- [ ] **Step 1: Write a failing registry coverage test for missing action editor slots**

```ts
it('registers applied actions for every action-editor-visible slot that should expose templates', () => {
  expect(getAppliedPetActionsForMode('rest-phone').map((action) => action.reviewActionId)).toEqual(['paw-tap']);
  expect(getAppliedPetActionsForMode('rest-looking').map((action) => action.reviewActionId)).toEqual([
    'drowsy-drop',
    'follow-look',
    'edge-peek',
  ]);
  expect(getAppliedPetActionsForMode('rest-popsicle').map((action) => action.reviewActionId)).toEqual(['sleepy-float']);
  expect(getAppliedPetActionsForMode('working').map((action) => action.reviewActionId)).toEqual([
    'stumble-bounce',
    'thinking-tilt',
  ]);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `npx vitest run src/pet-applied-actions.test.ts`

Expected: FAIL because the missing slots currently return empty arrays.

- [ ] **Step 3: Add slot-local templates to the applied-action registry**

```ts
const PET_APPLIED_PET_ACTION_INPUTS = [
  {
    reviewActionId: 'soft-breath',
    mode: 'idle',
    triggerType: 'automatic',
    runtimeLabelOverride: '静息',
  },
  { reviewActionId: 'paw-tap', mode: 'rest-phone', triggerType: 'automatic' },
  { reviewActionId: 'stretch-pop', mode: 'rest-tiptoe', triggerType: 'automatic' },
  { reviewActionId: 'sleepy-float', mode: 'rest-popsicle', triggerType: 'automatic' },
  { reviewActionId: 'drowsy-drop', mode: 'rest-looking', triggerType: 'automatic' },
  { reviewActionId: 'follow-look', mode: 'rest-looking', triggerType: 'automatic' },
  { reviewActionId: 'edge-peek', mode: 'rest-looking', triggerType: 'automatic' },
  { reviewActionId: 'peek-out', mode: 'feedback-head-pat', triggerType: 'manual' },
  { reviewActionId: 'notice-pop', mode: 'feedback-head-pat', triggerType: 'manual' },
  { reviewActionId: 'double-take', mode: 'feedback-phone-call', triggerType: 'manual' },
  { reviewActionId: 'smug-tilt', mode: 'feedback-shy', triggerType: 'manual' },
  { reviewActionId: 'panic-shake', mode: 'feedback-shy', triggerType: 'manual' },
  { reviewActionId: 'stumble-bounce', mode: 'working', triggerType: 'automatic' },
  { reviewActionId: 'thinking-tilt', mode: 'working', triggerType: 'automatic' },
] as const satisfies readonly PetAppliedPetActionInput[];
```

- [ ] **Step 4: Run the registry tests again**

Run: `npx vitest run src/pet-applied-actions.test.ts`

Expected: PASS.

## Task 2: Align action editor model and preference fallback semantics

**Files:**
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-preferences.ts`
- Test: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Write failing tests for newly-covered slots and slot-local fallback**

```ts
it('exposes a registered template for rest-phone instead of the old empty runtime summary', () => {
  const restPhone = createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {},
  }).actionGroups.find((group) => group.slot === 'rest-phone');

  expect(restPhone).toMatchObject({
    editable: { selectedAppliedActionId: 'paw-tap' },
    summary: {
      hasRuntimeAction: true,
      selectedAppliedActionLabel: '爪爪轻点',
    },
  });
});

it('falls back invalid stored working template ids to the working default template', () => {
  expect(loadPetPreferences(storage).actionEditorActionGroupSettings.working).toEqual({
    durationMs: 5000,
    selectedAppliedActionId: 'stumble-bounce',
  });
});
```

- [ ] **Step 2: Run the focused model and preference tests**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: FAIL because older expectations still assume some slots have no templates and sanitize to `null`.

- [ ] **Step 3: Update tests and code so the effective binding is consistent everywhere**

```ts
return {
  durationMs,
  selectedAppliedActionId: resolvedSelectedAppliedActionId,
};
```

```ts
const selectedAppliedAction = editable.selectedAppliedActionId
  ? appliedActions.find((action) => action.reviewActionId === editable.selectedAppliedActionId) ?? defaultAppliedAction
  : defaultAppliedAction;
```

Implementation note: preserve the existing shape; most of the work here is updating the fallback expectations to match the richer registry.

- [ ] **Step 4: Re-run the focused model and preference tests**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts`

Expected: PASS.

## Task 3: Reframe action editor UI to template binding, not runtime placeholder text

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing UI tests for template wording and slot states**

```ts
it('renders 动作模板 copy and shows rest-phone templates instead of the old empty-action placeholder', () => {
  renderConsoleApp();

  expect(screen.getByText('动作模板')).toBeInTheDocument();
  expect(screen.queryByText('当前没有可选动作')).not.toBeInTheDocument();
  expect(screen.getByDisplayValue('爪爪轻点')).toBeDisabled();
});

it('renders an explicit unregistered-template empty state when a card has no available templates', () => {
  renderConsoleAppWithActionGroup({
    summary: {
      availableAppliedActions: [],
      selectedAppliedActionId: null,
      selectedAppliedActionLabel: null,
      hasRuntimeAction: false,
      runtimeActionSummary: '该动作组尚未注册模板',
      canSwitchAction: false,
    },
  });

  expect(screen.getByText('该动作组尚未注册模板')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the console test file and verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the UI still uses “当前动作” / old placeholder wording and older rest-phone assumptions.

- [ ] **Step 3: Update console copy and selector behavior**

```ts
const selectedActionLabel = actionGroup.summary.selectedAppliedActionLabel ?? '该动作组尚未注册模板';
const actionFieldLabel = '动作模板';
const actionHint = actionGroup.summary.hasRuntimeAction
  ? '修改后会在下次进入该动作组时生效。'
  : '该动作组尚未注册模板';
```

Implementation note: keep single-template slots visible and disabled; keep explicit empty-state rendering when `availableAppliedActions.length === 0`.

- [ ] **Step 4: Re-run the console tests**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

## Task 4: Make runtime updates apply on next entry only

**Files:**
- Modify: `src/pet-orchestrator.ts`
- Modify: `src/pet-runtime.ts`
- Test: `src/pet-orchestrator.test.ts`
- Test: `src/pet-runtime.test.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Write a failing regression test for no hot-switch behavior**

```ts
it('does not replace the current applied action when selected bindings update mid-state', () => {
  const orchestrator = createPetOrchestrator();
  orchestrator.handleIntent('feedback-shy');
  const before = orchestrator.getCurrentState().currentAppliedAction?.reviewActionId;

  orchestrator.updateSelectedAppliedActionIds({ 'feedback-shy': 'panic-shake' });

  expect(orchestrator.getCurrentState().currentAppliedAction?.reviewActionId).toBe(before);
});
```

```ts
it('applies a new selected template on the next entry instead of rerendering immediately', () => {
  const harness = createRuntimeHarness();
  const runtime = createPetRuntime({
    stage: harness.stage,
    card: harness.card,
    image: harness.image,
    frontFace: harness.frontFace,
    backFace: harness.backFace,
    controlSurface: harness.controlSurface,
    hitTester: harness.hitTester,
    windowController: harness.windowController,
    state: { mode: 'feedback-head-pat', selectedAppliedActionIds: { 'feedback-head-pat': 'peek-out' } },
    appearance: createTestAppearance(),
  });

  expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');

  runtime.dispatchCommand({
    type: 'update-selected-applied-actions',
    selectedAppliedActionIds: { 'feedback-head-pat': 'notice-pop' },
  });

  expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');
});

it('uses the updated template after the next entry into the same group', async () => {
  const storage = createStorageStub();
  const root = document.createElement('div');

  await mountPetApp(root, {
    appearance: createTestAppearance(),
    storage,
    windowController: createWindowControllerSpy(),
  });

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    actionEditorActionGroupSettings: {
      'feedback-head-pat': {
        durationMs: 5000,
        selectedAppliedActionId: 'notice-pop',
      },
    },
    dividerPercent: 50,
  });

  window.dispatchEvent(new StorageEvent('storage', {
    key: 'z-pet:preferences',
    newValue: storage.getItem('z-pet:preferences'),
  }));

  await flushMicrotasks(4);
  root.querySelector<HTMLElement>('.pet-card')?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));

  expect(root.querySelector<HTMLElement>('.pet-stage')?.dataset.petAppliedActionId).toBe('notice-pop');
});
```

- [ ] **Step 2: Run the runtime/orchestrator/app tests and verify failure**

Run: `npx vitest run src/pet-orchestrator.test.ts src/pet-runtime.test.ts src/pet-app.test.ts`

Expected: FAIL because the current implementation mutates `currentAppliedAction` and rerenders immediately.

- [ ] **Step 3: Implement next-entry-only binding semantics**

```ts
updateSelectedAppliedActionIds(nextSelectedAppliedActionIds: Partial<Record<PetMode, string | null>>) {
  selectedAppliedActionIds = {
    ...selectedAppliedActionIds,
    ...nextSelectedAppliedActionIds,
  };

  return getCurrentPetState();
}
```

```ts
case 'update-selected-applied-actions': {
  orchestrator.updateSelectedAppliedActionIds(command.selectedAppliedActionIds);
  return;
}
```

Implementation note: the point is to stop mutating the current live stage from this command; the new binding should be picked up naturally by the next `handleIntent()` / next state entry.

- [ ] **Step 4: Re-run the runtime/orchestrator/app tests**

Run: `npx vitest run src/pet-orchestrator.test.ts src/pet-runtime.test.ts src/pet-app.test.ts`

Expected: PASS.

## Task 5: Run the full targeted verification set

**Files:**
- Test: `src/pet-applied-actions.test.ts`
- Test: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-preferences.test.ts`
- Test: `src/pet-console-app.test.ts`
- Test: `src/pet-orchestrator.test.ts`
- Test: `src/pet-runtime.test.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Run the full targeted feature test suite**

Run: `npx vitest run src/pet-applied-actions.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-console-app.test.ts src/pet-orchestrator.test.ts src/pet-runtime.test.ts src/pet-app.test.ts`

Expected: PASS.

- [ ] **Step 2: Run the build for final typecheck and bundle validation**

Run: `npm run build`

Expected: PASS with `tsc` and `vite build` both succeeding.

## Spec coverage check

- Slot-scoped template choices: Task 1 + Task 2 + Task 3
- Persisted `selectedAppliedActionId` binding: Task 2
- “动作模板” action editor expression instead of placeholder summary: Task 3
- Next-entry-only runtime effect: Task 4
- Empty-state and invalid-ID fallback rules: Task 2 + Task 3
- Verification and regression coverage: Task 5

## Pitfalls to watch

- Registry order defines default template fallback behavior.
- `selectedAppliedActionId` must remain the single binding fact across preferences, model, UI, and runtime.
- Do not accidentally remove empty-state coverage just because production registry coverage improves; keep a mocked UI test for unregistered-template state.
- Fix both sides of the hot-switch bug: orchestrator state mutation and runtime rerender.
