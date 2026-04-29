# Action Editor Controlled Action-Group Creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the first controlled action-group creation flow to the desktop-pet action editor by allowing user-created `free-activity` action groups that persist through preferences and participate in the runtime candidate projection.

**Architecture:** Keep the action editor as a projection layer and preferences as the persistence boundary. Extend the action editor model so `free-activity` merges built-in and user-created action-group instances, then feed a sanitized runtime-facing candidate list into the existing pet-app/runtime path without handing scheduler ownership to the console.

**Tech Stack:** Vanilla TypeScript, DOM string rendering, CSS, Vitest, Vite build.

---

## File Structure

- **Modify:** `src/pet-action-editor-model.ts`
  - Extend the model from fixed free-activity definitions to merged built-in plus user-created `free-activity` action groups.
  - Introduce explicit source/ownership metadata and helper functions for stable ordering.
- **Modify:** `src/pet-action-editor-model.test.ts`
  - Pin merging, ordering, and identity rules for created free-activity items.
- **Modify:** `src/pet-preferences.ts`
  - Add a persisted collection for user-created action-group instances.
  - Sanitize malformed items and preserve backward compatibility with old saved preferences.
- **Modify:** `src/pet-preferences.test.ts`
  - Verify load/save/sanitize behavior for created instances and regression coverage for unrelated saves.
- **Modify:** `src/pet-console-app.ts`
  - Add the `新增动作组` entry in `free-activity` detail, render created cards, and support create/edit/delete flows.
- **Modify:** `src/pet-console-app.test.ts`
  - Pin the action editor UI contract for add/create/delete and context scoping.
- **Modify:** `src/pet-app.ts`
  - Feed the sanitized created free-activity items into the runtime-facing action projection.
- **Modify:** `src/pet-app.test.ts`
  - Verify created free-activity items influence the prepared runtime candidate set while default behavior stays stable without created items.
- **Modify (if needed):** `src/pet-applied-actions.ts` or adjacent runtime projection helpers
  - Only if the current runtime projection needs a focused helper for merging built-in and created candidates.

## Scope Guardrails

- **In scope:** one addable context (`free-activity`), create/edit/delete lifecycle, preferences persistence, action editor model merge, runtime candidate projection, and regression-safe tests.
- **Out of scope:** add support in other state groups, sort/duplicate/toggle controls, scheduler rule editing, weights/probabilities, AI generation, or generic orchestration editing.
- **Critical boundary:** the console may define user-created free-activity items, but scheduling, eligibility, and return policy remain runtime/orchestrator concerns.

## Task 1: Pin the created-instance action editor model contract in tests first

**Files:**
- Modify: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Add a failing merge test for created free-activity items**

```ts
it('merges user-created free-activity items after built-in free-activity groups', () => {
  const model = createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {},
    createdActionGroups: [
      {
        id: 'user-rest-1',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-phone',
        durationMs: 6400,
        selectedAppliedActionId: null,
      },
    ],
  });

  const freeActivity = model.stateGroups.find((group) => group.id === 'free-activity');

  expect(freeActivity?.actionGroups.map((group) => group.id)).toEqual([
    'rest-phone',
    'rest-tiptoe',
    'rest-popsicle',
    'rest-looking',
    'user-rest-1',
  ]);
  expect(freeActivity?.actionGroups.at(-1)?.source).toBe('user');
});
```

- [ ] **Step 2: Add a failing scoping test so non-free-activity created items are ignored**

```ts
it('ignores created action-group instances outside approved free-activity scope', () => {
  const model = createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {},
    createdActionGroups: [
      {
        id: 'bad-working-1',
        stateGroupId: 'working',
        visualSlot: 'working',
        durationMs: 5000,
        selectedAppliedActionId: null,
      },
    ],
  });

  expect(model.stateGroups.find((group) => group.id === 'working')?.actionGroups).toHaveLength(1);
});
```

- [ ] **Step 3: Run the model test file and verify the new cases fail**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: FAIL because `createdActionGroups` and `source` are not implemented yet.

- [ ] **Step 4: Commit the test contract**

```bash
git add src/pet-action-editor-model.test.ts
git commit -m "test: pin created action editor action-group model"
```

## Task 2: Extend the action editor model for created free-activity instances

**Files:**
- Modify: `src/pet-action-editor-model.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Add created-instance types and ownership metadata**

```ts
export interface PetCreatedActionGroup {
  id: string;
  stateGroupId: PetActionEditorStateGroupId;
  visualSlot: PetVisualSlot;
  durationMs: number;
  selectedAppliedActionId: string | null;
}

export interface PetActionEditorActionGroup {
  id: PetActionEditorActionGroupId | string;
  slot: PetVisualSlot;
  source: 'system' | 'user';
  definition: PetActionEditorActionGroupDefinition | null;
  editable: PetActionEditorActionGroupEditableProjection;
  summary: PetActionEditorActionGroupSummary;
}
```

- [ ] **Step 2: Extend the model input and merge helper**

```ts
export interface PetActionEditorModelInput {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups?: readonly PetCreatedActionGroup[];
}

function resolveFreeActivityActionGroups(input: PetActionEditorModelInput): PetActionEditorActionGroup[] {
  const systemGroups = ACTION_EDITOR_ACTION_GROUP_DEFINITIONS
    .filter((definition) => definition.behaviorState === 'free-activity')
    .map((definition) => createActionEditorActionGroup(definition, input.appearanceSources, input.actionGroupSettings));

  const createdGroups = (input.createdActionGroups ?? [])
    .filter((group) => group.stateGroupId === 'free-activity')
    .map((group) => createCreatedActionEditorActionGroup(group, input.appearanceSources));

  return [...systemGroups, ...createdGroups];
}
```

- [ ] **Step 3: Implement `createCreatedActionEditorActionGroup` with safe defaults**

```ts
function createCreatedActionEditorActionGroup(
  group: PetCreatedActionGroup,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetActionEditorActionGroup {
  return {
    id: group.id,
    slot: group.visualSlot,
    source: 'user',
    definition: null,
    editable: {
      durationMs: group.durationMs,
      selectedAppliedActionId: group.selectedAppliedActionId,
      isCustomized: typeof appearanceSources[group.visualSlot] === 'string',
    },
    summary: createActionGroupSummary(
      group.visualSlot,
      {
        id: 'rest-phone',
        behaviorState: 'free-activity',
        visualSlot: group.visualSlot,
        name: '自定义动作组',
        description: '用户新增的自由活动动作。',
        stateGroupName: '自由活动状态组',
        stateGroupTag: '自由活动',
        stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
      },
      {
        durationMs: group.durationMs,
        selectedAppliedActionId: group.selectedAppliedActionId,
        isCustomized: typeof appearanceSources[group.visualSlot] === 'string',
      },
    ),
  };
}
```

- [ ] **Step 4: Run the action editor model tests and make them pass**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the model implementation**

```bash
git add src/pet-action-editor-model.ts src/pet-action-editor-model.test.ts
git commit -m "feat: merge created free-activity action editor groups"
```

## Task 3: Extend preferences for created action-group instances

**Files:**
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Add the persisted preferences field**

```ts
import type { PetCreatedActionGroup } from './pet-action-editor-model';

export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionEditorCreatedActionGroups: PetCreatedActionGroup[];
  galleryItems: PetGalleryItem[];
  gallerySystemItemNames: Partial<Record<string, string>>;
  dividerPercent: number;
}
```

- [ ] **Step 2: Add sanitize helpers for created instances**

```ts
function sanitizeCreatedActionGroups(input: unknown): PetCreatedActionGroup[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.flatMap((value) => {
    if (!value || typeof value !== 'object') {
      return [];
    }

    const candidate = value as Record<string, unknown>;

    if (
      typeof candidate.id !== 'string' ||
      candidate.stateGroupId !== 'free-activity' ||
      typeof candidate.visualSlot !== 'string' ||
      typeof candidate.durationMs !== 'number'
    ) {
      return [];
    }

    return [{
      id: candidate.id,
      stateGroupId: 'free-activity',
      visualSlot: candidate.visualSlot as PetVisualSlot,
      durationMs: clampRestDurationMs(candidate.durationMs),
      selectedAppliedActionId:
        typeof candidate.selectedAppliedActionId === 'string' ? candidate.selectedAppliedActionId : null,
    }];
  });
}
```

- [ ] **Step 3: Add a failing regression test for load/save preservation**

```ts
it('preserves created action editor action groups when saving unrelated preference fields', () => {
  const storage = createStorageStub();

  savePetPreferences(storage, {
    ...createDefaultPetPreferences(),
    actionEditorCreatedActionGroups: [{
      id: 'user-rest-1',
      stateGroupId: 'free-activity',
      visualSlot: 'rest-phone',
      durationMs: 6200,
      selectedAppliedActionId: null,
    }],
  });

  savePetPreferences(storage, {
    ...loadPetPreferences(storage),
    petScale: 1.25,
  });

  expect(loadPetPreferences(storage).actionEditorCreatedActionGroups).toHaveLength(1);
});
```

- [ ] **Step 4: Run the preferences tests and make them pass**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the preferences update**

```bash
git add src/pet-preferences.ts src/pet-preferences.test.ts
git commit -m "feat: persist created action editor action groups"
```

## Task 4: Add the action editor create/delete flow in the free-activity detail page

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add a failing UI test for the free-activity-only add control**

```ts
it('shows an add-action-group control only inside the free-activity state group detail', () => {
  const root = document.createElement('div');
  mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub() });

  openActionEditorAssetsPanel(root);
  root.querySelector<HTMLElement>('[data-action-editor-state-group="free-activity"]')?.click();

  expect(root.querySelector('[data-action-editor-add-action-group="free-activity"]')).not.toBeNull();
  expect(root.querySelector('[data-action-editor-add-action-group="working"]')).toBeNull();
});
```

- [ ] **Step 2: Add a failing UI test for create and delete lifecycle**

```ts
it('creates and deletes a user action-group card inside free-activity', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
  openActionEditorAssetsPanel(root);
  root.querySelector<HTMLElement>('[data-action-editor-state-group="free-activity"]')?.click();
  root.querySelector<HTMLButtonElement>('[data-action-editor-add-action-group="free-activity"]')?.click();

  expect(root.querySelectorAll('[data-action-editor-action-card-source="user"]')).toHaveLength(1);

  root.querySelector<HTMLButtonElement>('[data-action-editor-delete-created-action-group]')?.click();

  expect(root.querySelectorAll('[data-action-editor-action-card-source="user"]')).toHaveLength(0);
});
```

- [ ] **Step 3: Implement the minimal create/delete handlers and persistence wiring**

```ts
function createDefaultFreeActivityActionGroup(): PetCreatedActionGroup {
  return {
    id: `user-rest-${Date.now().toString(16)}`,
    stateGroupId: 'free-activity',
    visualSlot: 'rest-phone',
    durationMs: 5000,
    selectedAppliedActionId: null,
  };
}

function appendCreatedFreeActivityActionGroup(preferences: PetPreferences): PetPreferences {
  return {
    ...preferences,
      actionEditorCreatedActionGroups: [
        ...preferences.actionEditorCreatedActionGroups,
      createDefaultFreeActivityActionGroup(),
    ],
  };
}
```

- [ ] **Step 4: Run the console tests and make them pass**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the console flow**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "feat: add free-activity action-group creation flow"
```

## Task 5: Feed created free-activity groups into the runtime-facing app projection

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Add a failing app test for a prepared free-activity projection helper**

```ts
it('includes created free-activity items in the prepared runtime candidate projection', () => {
  const candidates = resolveFreeActivityRuntimeCandidates({
    appearanceSources: {},
    actionGroupSettings: {},
    createdActionGroups: [{
      id: 'user-rest-1',
      stateGroupId: 'free-activity',
      visualSlot: 'rest-phone',
      durationMs: 7000,
      selectedAppliedActionId: null,
    }],
  });

  expect(candidates.some((group) => group.id === 'user-rest-1')).toBe(true);
  expect(candidates.at(-1)?.source).toBe('user');
});
```

- [ ] **Step 2: Implement the prepared projection helper and use it in the app/runtime handoff**

```ts
export function resolveFreeActivityRuntimeCandidates(input: {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: readonly PetCreatedActionGroup[];
}) {
  return createDesktopPetActionEditorModel(input)
    .stateGroups.find((group) => group.id === 'free-activity')
    ?.actionGroups.map((group) => ({
      id: String(group.id),
      slot: group.slot,
      durationMs: group.editable.durationMs,
      selectedAppliedActionId: group.editable.selectedAppliedActionId,
      source: group.source,
    })) ?? [];
}
```

- [ ] **Step 3: Run the app tests and make them pass**

Run: `npx vitest run src/pet-app.test.ts`

Expected: PASS

- [ ] **Step 4: Commit the runtime-facing projection update**

```bash
git add src/pet-app.ts src/pet-app.test.ts
git commit -m "feat: project created free-activity groups into app runtime input"
```

## Task 6: Full verification and documentation sync check

**Files:**
- Test: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-preferences.test.ts`
- Test: `src/pet-console-app.test.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Run the focused regression suite**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-console-app.test.ts src/pet-app.test.ts`

Expected: PASS

- [ ] **Step 2: Run the full project test suite**

Run: `npm test`

Expected: PASS

- [ ] **Step 3: Run the production build**

Run: `npm run build`

Expected: PASS (`tsc && vite build` exits 0)

- [ ] **Step 4: Commit the verified feature slice**

```bash
git add src/pet-action-editor-model.ts src/pet-action-editor-model.test.ts src/pet-preferences.ts src/pet-preferences.test.ts src/pet-console-app.ts src/pet-console-app.test.ts src/pet-app.ts src/pet-app.test.ts
git commit -m "feat: support controlled free-activity action-group creation"
```

## Self-Review

- **Spec coverage:** The plan covers the approved free-activity-only add flow, persistence changes, action editor model changes, console create/delete behavior, and runtime-facing projection updates. It intentionally omits scheduler-rule editing, cross-context creation, and advanced orchestration controls because those are outside the spec.
- **Placeholder scan:** No `TBD`, `TODO`, or hand-wavy “handle appropriately” steps remain. Every task names exact files, concrete commands, and the expected pass/fail result.
- **Type consistency:** The same names are used throughout for the new persisted collection (`actionEditorCreatedActionGroups`) and the created-item type (`PetCreatedActionGroup`). The plan consistently scopes created instances to `free-activity`.
