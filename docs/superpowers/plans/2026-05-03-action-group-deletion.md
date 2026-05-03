# Action Group Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make user-created free-activity action groups deletable through the action editor while protecting system groups and keeping runtime candidates consistent.

**Architecture:** Centralize deletion in `PetPreferencesService`, keep `pet-console-app.ts` as the UI trigger, and clear stale runtime active free-activity group references when candidate lists change. The delete boundary is the active suite's `createdActionGroups`; built-in action-group definitions remain system-owned.

**Tech Stack:** Vanilla TypeScript, Vitest, DOM tests with jsdom pragmas where already used, Vite/Tauri app architecture.

---

## File Structure

- Modify: `src/pet-preferences-service.ts`
  - Add `deleteCreatedActionGroup(actionGroupId: string): PetPreferences` to the interface and implementation.
  - Reuse `commit()` and `updateActiveSuite()` so active suite and top-level projection stay synchronized.
- Modify: `src/pet-console-app.ts`
  - Replace direct `persistCreatedActionGroups(preferences.createdActionGroups.filter(...))` in the delete handler with `preferencesService.deleteCreatedActionGroup(actionGroupId)`.
  - Keep delete button rendering limited to `actionGroup.source === "user"`.
- Modify: `src/pet-runtime.ts`
  - In `update-free-activity-action-groups`, clear `activeFreeActivityActionGroup` if the current id/slot is absent from the new list.
- Modify: `src/pet-preferences-service.test.ts`
  - Add service tests for deleting an existing created group and no-op missing id behavior.
- Modify: `src/pet-console-app.test.ts`
  - Add DOM tests for system cards hiding delete and user-created cards deleting through preferences.
- Modify: `src/pet-runtime.test.ts`
  - Add runtime test proving removed active custom groups stop supplying custom image/duration after candidate update.

---

### Task 1: Preferences Service Delete API

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Add failing service test for deleting a created action group**

Add this test inside `describe('createPetPreferencesService', ...)` in `src/pet-preferences-service.test.ts`:

```ts
it('deletes a user-created action group from the active suite', () => {
  const service = createPetPreferencesService({ storage: createStorageStub() });

  service.replacePreferences({
    ...service.getSnapshot(),
    createdActionGroups: [
      {
        id: 'user-rest-1',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-phone',
        imageSrc: 'data:image/png;base64,user-rest-1',
        durationMs: 6400,
        selectedAppliedActionId: null,
      },
      {
        id: 'user-rest-2',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-tiptoe',
        durationMs: 5200,
        selectedAppliedActionId: 'stretch-pop',
      },
    ],
  });

  const updated = service.deleteCreatedActionGroup('user-rest-1');

  expect(updated.createdActionGroups.map((group) => group.id)).toEqual(['user-rest-2']);
  expect(service.getSnapshot().createdActionGroups.map((group) => group.id)).toEqual(['user-rest-2']);
});
```

- [ ] **Step 2: Run the targeted failing test**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts --runInBand
```

Expected: TypeScript/Vitest fails because `deleteCreatedActionGroup` is not defined on `PetPreferencesService`.

- [ ] **Step 3: Add service interface method**

In `src/pet-preferences-service.ts`, extend `PetPreferencesService`:

```ts
deleteCreatedActionGroup(actionGroupId: string): PetPreferences;
```

Place it near the existing action editor methods, after `resetActionEditorActionGroupSetting(slot: PetVisualSlot): PetPreferences;`.

- [ ] **Step 4: Implement active-suite deletion**

In the returned service object in `src/pet-preferences-service.ts`, add this method after `resetActionEditorActionGroupSetting(slot)`:

```ts
deleteCreatedActionGroup(actionGroupId) {
  return commit((currentSnapshot) => {
    const nextCreatedActionGroups = currentSnapshot.createdActionGroups.filter(
      (actionGroup) => actionGroup.id !== actionGroupId,
    );

    if (nextCreatedActionGroups.length === currentSnapshot.createdActionGroups.length) {
      return currentSnapshot;
    }

    return updateActiveSuite(currentSnapshot, {
      createdActionGroups: nextCreatedActionGroups,
    });
  });
},
```

- [ ] **Step 5: Add missing-id no-op test**

Add this test in `src/pet-preferences-service.test.ts`:

```ts
it('keeps preferences unchanged when deleting a missing created action group', () => {
  const service = createPetPreferencesService({ storage: createStorageStub() });
  const before = service.getSnapshot();

  const updated = service.deleteCreatedActionGroup('missing-created-group');

  expect(updated).toEqual(before);
  expect(service.getSnapshot()).toEqual(before);
});
```

- [ ] **Step 6: Verify preferences service tests pass**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts --runInBand
```

Expected: PASS.

---

### Task 2: Console UI Uses Service Guard

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add failing console test for delete affordance boundaries**

Add a test near the existing custom action-group tests in `src/pet-console-app.test.ts`:

```ts
it('shows delete only for user-created action-group cards', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    actionEditorActionGroupSettings: {},
    createdActionGroups: [
      {
        id: 'user-rest-delete-test',
        name: '可删除动作组',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-phone',
        durationMs: 6400,
        selectedAppliedActionId: null,
      },
    ],
    galleryItems: [],
    gallerySystemItemNames: {},
    dividerPercent: 50,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });
  openActionEditorAssetsPanel(root);

  const systemCard = root.querySelector<HTMLElement>(
    '[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="system"]',
  );
  const userCard = root.querySelector<HTMLElement>(
    '[data-action-editor-action-card-source="user"]',
  );

  expect(systemCard?.querySelector('[data-action-editor-delete-action-group]')).toBeNull();
  expect(userCard?.querySelector('[data-action-editor-delete-action-group="user-rest-delete-test"]')).not.toBeNull();
});
```

- [ ] **Step 2: Add failing console test for deleting a user-created card**

Add this test near the same custom action-group block:

```ts
it('deletes a user-created action group through the preferences service flow', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    actionEditorActionGroupSettings: {},
    createdActionGroups: [
      {
        id: 'user-rest-delete-test',
        name: '可删除动作组',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-phone',
        imageSrc: 'data:image/png;base64,user-rest-delete-test',
        durationMs: 6400,
        selectedAppliedActionId: null,
      },
    ],
    galleryItems: [],
    gallerySystemItemNames: {},
    dividerPercent: 50,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });
  openActionEditorAssetsPanel(root);

  root
    .querySelector<HTMLButtonElement>('[data-action-editor-delete-action-group="user-rest-delete-test"]')
    ?.click();

  expect(loadPetPreferences(storage).createdActionGroups).toEqual([]);
  expect(root.querySelector('[data-action-editor-delete-action-group="user-rest-delete-test"]')).toBeNull();
  expect(root.textContent).not.toContain('可删除动作组');
});
```

- [ ] **Step 3: Run targeted console tests**

Run:

```bash
npx vitest run src/pet-console-app.test.ts --runInBand
```

Expected before implementation: the second test may pass through direct filtering; keep it as regression coverage. The code change below makes the path service-owned.

- [ ] **Step 4: Replace direct filtering with service method**

In `src/pet-console-app.ts`, replace the delete handler body:

```ts
persistCreatedActionGroups(
  preferences.createdActionGroups.filter(
    (actionGroup) => actionGroup.id !== actionGroupId,
  ),
);
```

with:

```ts
applyLocalPreferenceUpdate(() =>
  preferencesService.deleteCreatedActionGroup(actionGroupId),
);
```

Keep `syncMarkup();` after the service call.

- [ ] **Step 5: Verify console tests pass**

Run:

```bash
npx vitest run src/pet-console-app.test.ts --runInBand
```

Expected: PASS.

---

### Task 3: Runtime Clears Stale Active Free-Activity Group

**Files:**
- Modify: `src/pet-runtime.ts`
- Test: `src/pet-runtime.test.ts`

- [ ] **Step 1: Add failing runtime test for active group removal**

Add this test near the existing free-activity candidate tests in `src/pet-runtime.test.ts`:

```ts
it('clears the active custom free-activity group when candidates remove it', async () => {
  const harness = createRuntimeHarness();
  const random = vi.fn()
    .mockReturnValueOnce(1)
    .mockReturnValueOnce(0.99)
    .mockReturnValueOnce(0.5);
  const runtime = createPetRuntime({
    stage: harness.stage,
    card: harness.card,
    image: harness.image,
    frontFace: harness.frontFace,
    backFace: harness.backFace,
    controlSurface: harness.controlSurface,
    hitTester: harness.hitTester,
    windowController: harness.windowController,
    state: harness.state,
    appearance: createTestAppearance(),
    freeActivityActionGroups: createRuntimeFreeActivityGroups(),
    random,
  });
  const backImage = harness.backFace.querySelector<HTMLImageElement>('.pet-image');

  if (!backImage) {
    throw new Error('Expected card back image to exist');
  }

  runtime.attach();
  await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS);

  expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
  expect(backImage.getAttribute('src')).toBe('data:image/png;base64,user-rest-phone');

  await runtime.dispatch({
    type: 'update-free-activity-action-groups',
    freeActivityActionGroups: createRuntimeFreeActivityGroups().filter(
      (group) => group.id !== 'user-rest-phone',
    ),
  });
  await runtime.dispatch({ type: 'update-appearance', appearance: createTestAppearance() });

  expect(backImage.getAttribute('src')).toBe('/rest-phone.webp');
});
```

- [ ] **Step 2: Run targeted runtime test**

Run:

```bash
npx vitest run src/pet-runtime.test.ts --runInBand
```

Expected before implementation: FAIL because the stale active custom image remains active after candidate removal and appearance rerender.

- [ ] **Step 3: Implement stale active group clearing**

In `src/pet-runtime.ts`, inside the `update-free-activity-action-groups` command branch, replace:

```ts
freeActivityActionGroups = [...command.freeActivityActionGroups];
scheduler.updateRestTargetCandidates(createSchedulerRestTargetCandidates(freeActivityActionGroups));
return Promise.resolve();
```

with:

```ts
freeActivityActionGroups = [...command.freeActivityActionGroups];

if (
  activeFreeActivityActionGroup &&
  !freeActivityActionGroups.some(
    (group) =>
      group.id === activeFreeActivityActionGroup?.id &&
      group.slot === activeFreeActivityActionGroup.slot,
  )
) {
  activeFreeActivityActionGroup = null;
}

scheduler.updateRestTargetCandidates(createSchedulerRestTargetCandidates(freeActivityActionGroups));
return Promise.resolve();
```

- [ ] **Step 4: Verify runtime tests pass**

Run:

```bash
npx vitest run src/pet-runtime.test.ts --runInBand
```

Expected: PASS.

---

### Task 4: Full Verification

**Files:**
- Verify: all modified TypeScript files

- [ ] **Step 1: Run LSP diagnostics on modified TypeScript files**

Check diagnostics for:

```text
src/pet-preferences-service.ts
src/pet-console-app.ts
src/pet-runtime.ts
src/pet-preferences-service.test.ts
src/pet-console-app.test.ts
src/pet-runtime.test.ts
```

Expected: no TypeScript errors.

- [ ] **Step 2: Run full test suite**

Run:

```bash
npm test
```

Expected: exit code 0.

- [ ] **Step 3: Run production build**

Run:

```bash
npm run build
```

Expected: exit code 0.

- [ ] **Step 4: Manual review checklist**

Confirm:

```text
- System action cards have no delete button.
- User-created action cards have one delete button.
- Delete updates active suite createdActionGroups only.
- Missing ids are no-op.
- Runtime no longer uses removed custom group image/duration after candidates update.
- No broad scheduler/orchestrator rewrite was introduced.
```

---

## Implementation Notes

- Do not use `systemRole` as a delete permission field.
- Do not introduce a new action-group capability policy in this slice.
- Do not change the controlled creation scope beyond `free-activity`.
- Do not change package import/export schemas unless existing tests expose a required synchronization issue.
- Do not suppress TypeScript errors.
