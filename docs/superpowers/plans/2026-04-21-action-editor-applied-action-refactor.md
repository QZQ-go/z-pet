# Action Editor Applied Action Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the action editor's legacy `actionType='sway'` editing path with a runtime-backed applied-action selection model that persists selected applied action ids and displays correct action information everywhere in the action editor.

**Architecture:** Runtime action facts continue to come from `src/pet-applied-actions.ts`. Preferences migrate old action editor action settings into a new `selectedAppliedActionId` field and persist only that new structure. The action editor view model projects available actions and current selection into the console UI, which renders and edits real actions instead of the old compatibility field.

**Tech Stack:** TypeScript, Vitest, Vite, Tauri frontend, localStorage-backed preferences

---

### Task 1: Upgrade the persisted action editor action model

**Files:**
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`

- [ ] **Step 1: Write the failing preference migration test**

Add a test in `src/pet-preferences.test.ts` that loads old action editor settings with `actionType: 'sway'` and expects the loaded preferences to expose `selectedAppliedActionId` for slots with available runtime actions.

```ts
it('migrates legacy sway action editor settings to selected applied action ids', () => {
  const storage = createStorageStub();

  storage.setItem(
    PREFERENCES_KEY,
    JSON.stringify({
      actionEditorActionGroupSettings: {
        'rest-tiptoe': {
          durationMs: 6500,
          actionType: 'sway',
        },
      },
    }),
  );

  expect(loadPetPreferences(storage).actionEditorActionGroupSettings['rest-tiptoe']).toEqual({
    durationMs: 6500,
    selectedAppliedActionId: 'stretch-pop',
  });
});
```

- [ ] **Step 2: Run the preference migration test to verify it fails**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: FAIL because `selectedAppliedActionId` does not exist yet.

- [ ] **Step 3: Replace the action editor action setting type and sanitization**

Update `src/pet-action-editor-model.ts` so `PetActionGroupSetting` becomes:

```ts
export interface PetActionGroupSetting {
  durationMs: number;
  selectedAppliedActionId: string | null;
}
```

Update `src/pet-preferences.ts` to:

- remove `SUPPORTED_ACTION_EDITOR_ACTION_TYPES`
- accept legacy `actionType` during load only
- resolve slot defaults from `getAppliedPetActionsForMode(slot)`
- sanitize invalid ids back to the slot default or `null`
- save only `selectedAppliedActionId`

- [ ] **Step 4: Re-run the preference migration test**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS for the migration test.

- [ ] **Step 5: Add a regression for invalid stored ids**

Add a second test in `src/pet-preferences.test.ts`:

```ts
it('sanitizes invalid stored applied action ids back to the slot default', () => {
  const storage = createStorageStub();

  storage.setItem(
    PREFERENCES_KEY,
    JSON.stringify({
      actionEditorActionGroupSettings: {
        'feedback-shy': {
          durationMs: 7000,
          selectedAppliedActionId: 'missing-action',
        },
      },
    }),
  );

  expect(loadPetPreferences(storage).actionEditorActionGroupSettings['feedback-shy']).toEqual({
    durationMs: 7000,
    selectedAppliedActionId: 'smug-tilt',
  });
});
```

- [ ] **Step 6: Run preference tests again**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS.

### Task 2: Build a runtime-backed action editor action selection view model

**Files:**
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Write the failing action editor model test**

Add a test proving the action editor model exposes real available actions and the selected action label:

```ts
it('projects available applied actions and the selected action for a slot', () => {
  const model = createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {
      'feedback-shy': {
        durationMs: 7000,
        selectedAppliedActionId: 'panic-shake',
      },
    },
  });

  const shyGroup = model.stateGroups
    .find((group) => group.id === 'user-feedback')
    ?.actionGroups.find((group) => group.slot === 'feedback-shy');

  expect(shyGroup?.availableAppliedActions).toEqual([
    { id: 'smug-tilt', label: '得意歪头' },
    { id: 'panic-shake', label: '害羞抖动' },
  ]);
  expect(shyGroup?.selectedAppliedActionId).toBe('panic-shake');
  expect(shyGroup?.selectedAppliedActionLabel).toBe('害羞抖动');
});
```

- [ ] **Step 2: Run the action editor model test to verify it fails**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: FAIL because those fields do not exist yet.

- [ ] **Step 3: Add available/selected action projection to the action editor model**

Update `src/pet-action-editor-model.ts` so each `PetActionEditorActionGroup` includes:

```ts
availableAppliedActions: Array<{ id: string; label: string }>;
selectedAppliedActionId: string | null;
selectedAppliedActionLabel: string | null;
```

Derive these from:

- `getAppliedPetActionsForMode(slot)`
- the sanitized `selectedAppliedActionId`

Also update group-level summaries to prioritize selected action labels when available.

- [ ] **Step 4: Re-run the action editor model tests**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: PASS.

### Task 3: Replace the action editor dropdown UI with real actions

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing console UI test for real action options**

Add a test in `src/pet-console-app.test.ts` that opens the user-feedback group and asserts the dropdown options are real actions, not `静息`.

```ts
it('renders real applied actions in the action editor dropdown', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
  root.querySelector<HTMLElement>('[data-action-editor-open-group="user-feedback"]')?.click();

  const select = root.querySelector<HTMLSelectElement>('[data-action-editor-action-type="feedback-shy"]');

  expect(Array.from(select?.options ?? []).map((option) => option.textContent?.trim())).toEqual([
    '得意歪头',
    '害羞抖动',
  ]);
  expect(root.textContent).not.toContain('动作类型（兼容字段）');
  expect(root.textContent).not.toContain('静息');
});
```

- [ ] **Step 2: Run the console UI test to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the UI still renders the old select.

- [ ] **Step 3: Replace the select rendering and write-back path**

Update `src/pet-console-app.ts` to:

- rename the field label to `当前动作`
- render options from `actionGroup.availableAppliedActions`
- select `actionGroup.selectedAppliedActionId`
- hide or disable the control when no actions exist
- persist `selectedAppliedActionId` instead of `actionType`

Update the change handler from:

```ts
actionType: actionTypeSelect.value === 'sway' ? 'sway' : 'sway'
```

to:

```ts
selectedAppliedActionId: actionSelect.value || null
```

- [ ] **Step 4: Add a persistence regression test**

Add a console test that changes the dropdown and verifies storage writes the selected applied action id.

```ts
it('persists the selected applied action id when the action editor dropdown changes', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
  root.querySelector<HTMLElement>('[data-action-editor-open-group="user-feedback"]')?.click();

  const select = root.querySelector<HTMLSelectElement>('[data-action-editor-action-type="feedback-shy"]');
  if (!select) throw new Error('Expected feedback-shy select to mount');

  select.value = 'panic-shake';
  select.dispatchEvent(new Event('change', { bubbles: true }));

  expect(loadPetPreferences(storage).actionEditorActionGroupSettings['feedback-shy']).toEqual({
    durationMs: 5000,
    selectedAppliedActionId: 'panic-shake',
  });
});
```

- [ ] **Step 5: Re-run the console UI tests**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

### Task 4: Make all action editor summaries use the selected action consistently

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing picker-context test**

Add a test asserting the picker page carries the selected runtime action context into its header or caption.

```ts
it('shows the selected action context on the action editor picker page', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    actionEditorActionGroupSettings: {
      'feedback-shy': {
        durationMs: 7000,
        selectedAppliedActionId: 'panic-shake',
      },
    },
    dividerPercent: 50,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
  root.querySelector<HTMLElement>('[data-action-editor-open-group="user-feedback"]')?.click();
  root.querySelector<HTMLElement>('[data-action-editor-choose-library="feedback-shy"]')?.click();

  expect(root.textContent).toContain('当前动作：害羞抖动');
});
```

- [ ] **Step 2: Run the picker-context test to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the picker page is still generic.

- [ ] **Step 3: Update overview/detail/picker summaries**

Ensure `src/pet-console-app.ts` consistently uses selected action labels in:

- `renderActionEditorOverview`
- `renderActionEditorStateGroupDetail`
- `renderActionEditorPickerPage`
- any sync helpers that update action-group summary text

The user-visible truth should be the selected applied action label, never `sway`.

- [ ] **Step 4: Re-run console tests**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

### Task 5: Full verification

**Files:**
- Modify: none

- [ ] **Step 1: Run all directly related tests**

Run: `npx vitest run src/pet-preferences.test.ts src/pet-action-editor-model.test.ts src/pet-console-app.test.ts`

Expected: PASS.

- [ ] **Step 2: Run the full build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 3: Review for legacy leakage**

Manually confirm these strings are no longer used as action editor action truth:

- `动作类型（兼容字段）`
- `仅保留在旧偏好结构中`
- `静息` as the current action label for runtime-backed slots

- [ ] **Step 4: Commit**

```bash
git add src/pet-action-editor-model.ts src/pet-preferences.ts src/pet-preferences.test.ts src/pet-console-app.ts src/pet-console-app.test.ts docs/superpowers/specs/2026-04-21-action-editor-applied-action-refactor-design.md docs/superpowers/plans/2026-04-21-action-editor-applied-action-refactor.md
git commit -m "refactor: align action editor action selection with applied actions"
```

Only perform this step if the user explicitly asks for a commit.
