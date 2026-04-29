# Desktop Pet Action Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the standalone control panel's flat `图片管理` surface with a `动作编辑` flow that is organized as `状态组 -> 动作组`, while keeping v1 limited to the approved must-have scope.

**Architecture:** Keep `src/pet-console-app.ts` as the standalone control-panel entry, but introduce a dedicated action editor adapter/model layer that projects the existing flat slot data into a state-group-first view model for the UI. Preserve `src/pet-preferences.ts` as the persistence boundary and keep runtime timing behavior conservative in v1: action-group durations and action types are persisted in action editor config, while the existing shared runtime rest timing remains the live runtime contract until a later runtime expansion is explicitly approved.

**Tech Stack:** Vanilla TypeScript, DOM string rendering, CSS, Vitest, Vite build.

---

## File Structure

- **Create:** `src/pet-action-editor-model.ts`
  - Define the UI-facing `状态组 -> 动作组` data model.
  - Map existing `PetVisualSlot` values into action editor state groups and action groups.
  - Derive overview summaries and detail-page structures for the console.
- **Create:** `src/pet-action-editor-model.test.ts`
  - Pin the slot-to-state-group mapping and summary behavior before UI work begins.
- **Modify:** `src/pet-preferences.ts`
  - Add persisted action editor metadata for action-group duration and action type.
  - Keep this backward-compatible with existing saved preferences.
- **Modify:** `src/pet-preferences.test.ts`
  - Add regression coverage for loading and saving action editor metadata safely.
- **Modify:** `src/pet-console-app.ts`
  - Replace the flat asset-grid experience with the two-level desktop-pet-action-editor flow.
  - Consume the new action editor model and action editor preferences metadata.
  - Keep image override persistence and live appearance sync intact.
- **Modify:** `src/pet-console-app.test.ts`
  - Replace the old `图片管理` contract with `动作编辑` overview/detail/action-group assertions.
- **Modify:** `src/styles.css`
  - Add state-group cards, action-group accordion, and action-editor-specific form styles that fit the existing summary-first console language.
- **Modify (only if needed):** `src/pet-stage.ts`, `src/pet-app.test.ts`, or `src/pet-stage.test.ts`
  - Only update embedded settings copy or hooks if the renamed module or shared preferences contract surfaces there.

## Scope Guardrails

- **In scope for v1:** module rename, state-group overview/detail UI, collapsible action-group editing, image replacement, persisted duration field, persisted action-type field, and preservation of current preference/live-sync paths.
- **Out of scope for v1:** sorting, duplication, enable/disable toggles, advanced rules editing, third-level action-group pages, and a runtime-wide orchestration rewrite.
- **Critical runtime constraint:** the current runtime contract only supports shared rest timing. In this plan, per-action duration is treated as **persisted action editor metadata in v1**, not as a fully live runtime override for every action group. Keep `idleRestDelayMs` and shared `restDurationMs` behavior intact unless the user explicitly approves a follow-up runtime expansion.

## Task 1: Pin the action editor grouping model in tests first

**Files:**
- Create: `src/pet-action-editor-model.test.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Write the failing state-group mapping test**

```ts
import { describe, expect, it } from 'vitest';
import { createDesktopPetActionEditorModel } from './pet-action-editor-model';

describe('pet-action-editor-model', () => {
  it('groups the current visual slots into the approved state groups', () => {
    const model = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    expect(model.stateGroups.map((group) => group.id)).toEqual([
      'idle',
      'free-activity',
      'user-feedback',
      'working',
    ]);

    expect(model.stateGroups.find((group) => group.id === 'free-activity')?.actionGroups.map((group) => group.slot)).toEqual([
      'rest-phone',
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
    ]);

    expect(model.stateGroups.find((group) => group.id === 'user-feedback')?.actionGroups.map((group) => group.slot)).toEqual([
      'feedback-head-pat',
      'feedback-shy',
      'feedback-phone-call',
    ]);
  });
});
```

- [ ] **Step 2: Write the failing summary test for overview cards**

```ts
it('derives overview summaries for each state group', () => {
  const model = createDesktopPetActionEditorModel({
    appearanceSources: {
      idle: 'data:image/png;base64,idle',
      'rest-phone': 'data:image/png;base64,phone',
    },
    actionGroupSettings: {
      'rest-phone': { durationMs: 6500, actionType: 'sway' },
    },
  });

  const idleGroup = model.stateGroups.find((group) => group.id === 'idle');
  const freeActivityGroup = model.stateGroups.find((group) => group.id === 'free-activity');

  expect(idleGroup?.actionGroupCount).toBe(1);
  expect(freeActivityGroup?.actionGroupCount).toBe(4);
  expect(freeActivityGroup?.resourceOverrideCount).toBe(1);
  expect(freeActivityGroup?.ruleSummary).toContain('随机');
});
```

- [ ] **Step 3: Run the new model tests to verify they fail**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: FAIL because `src/pet-action-editor-model.ts` does not exist yet.

- [ ] **Step 4: Commit the test contract for the action editor model**

```bash
git add src/pet-action-editor-model.test.ts
git commit -m "test: pin desktop pet action editor model"
```

## Task 2: Implement the action editor adapter/model layer

**Files:**
- Create: `src/pet-action-editor-model.ts`
- Test: `src/pet-action-editor-model.test.ts`

- [ ] **Step 1: Define the action editor model types**

```ts
import type { PetVisualSlot } from './pet-appearance';

export type PetActionType = 'sway';

export interface PetActionGroupSetting {
  durationMs: number;
  actionType: PetActionType;
}

export interface PetActionEditorActionGroup {
  id: string;
  slot: PetVisualSlot;
  name: string;
  description: string;
  durationMs: number;
  actionType: PetActionType;
  isCustomized: boolean;
}

export interface PetActionEditorStateGroup {
  id: 'idle' | 'free-activity' | 'user-feedback' | 'working';
  name: string;
  description: string;
  ruleSummary: string;
  actionGroupCount: number;
  resourceOverrideCount: number;
  actionGroups: PetActionEditorActionGroup[];
}
```

- [ ] **Step 2: Encode the approved slot-to-state-group mapping in one place**

```ts
const ACTION_EDITOR_GROUP_DEFINITIONS = [
  {
    id: 'idle',
    name: '静息状态组',
    description: '桌宠的默认归位状态。',
    ruleSummary: '其他状态结束后默认回到这里。',
    slots: ['idle'] as const,
  },
  {
    id: 'free-activity',
    name: '自由活动状态组',
    description: '空闲后随机触发的轻动作集合。',
    ruleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
    slots: ['rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking'] as const,
  },
  {
    id: 'user-feedback',
    name: '用户反馈状态组',
    description: '由用户交互直接触发的反馈动作集合。',
    ruleSummary: '可打断当前状态，结束后回到原状态。',
    slots: ['feedback-head-pat', 'feedback-shy', 'feedback-phone-call'] as const,
  },
  {
    id: 'working',
    name: '工作状态组',
    description: '预留给工作中的桌宠表现。',
    ruleSummary: '由外部工作信号驱动。',
    slots: ['working'] as const,
  },
] as const;
```

- [ ] **Step 3: Implement `createDesktopPetActionEditorModel` with safe defaults**

```ts
export function createDesktopPetActionEditorModel({
  appearanceSources,
  actionGroupSettings,
}: {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}): { stateGroups: PetActionEditorStateGroup[] } {
  return {
    stateGroups: ACTION_EDITOR_GROUP_DEFINITIONS.map((definition) => {
      const actionGroups = definition.slots.map((slot) => ({
        id: slot,
        slot,
        name: slot,
        description: '',
        durationMs: actionGroupSettings[slot]?.durationMs ?? 5000,
        actionType: actionGroupSettings[slot]?.actionType ?? 'sway',
        isCustomized: Boolean(appearanceSources[slot]),
      }));

      return {
        id: definition.id,
        name: definition.name,
        description: definition.description,
        ruleSummary: definition.ruleSummary,
        actionGroupCount: actionGroups.length,
        resourceOverrideCount: actionGroups.filter((group) => group.isCustomized).length,
        actionGroups,
      };
    }),
  };
}
```

- [ ] **Step 4: Run the model tests and make them pass**

Run: `npx vitest run src/pet-action-editor-model.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the action editor model implementation**

```bash
git add src/pet-action-editor-model.ts src/pet-action-editor-model.test.ts
git commit -m "feat: add desktop pet action editor model"
```

## Task 3: Extend preferences for action editor metadata without changing runtime timing behavior

**Files:**
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Add action editor metadata to the preferences contract**

```ts
import type { PetActionGroupSetting } from './pet-action-editor-model';

export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  dividerPercent: number;
}
```

- [ ] **Step 2: Add a sanitizer that only accepts current supported slots and valid values**

```ts
function sanitizeActionEditorActionGroupSettings(
  value: unknown,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, Partial<PetActionGroupSetting>>>;

  return supportedSlots.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((settings, slot) => {
    const entry = candidate[slot];
    if (!entry) {
      return settings;
    }

    settings[slot] = {
      durationMs: clampRestDurationMs(entry.durationMs),
      actionType: entry.actionType === 'sway' ? 'sway' : 'sway',
    };

    return settings;
  }, {});
}
```

- [ ] **Step 3: Add the failing persistence regression test**

```ts
it('saves and reloads action editor action-group metadata without disturbing existing rest config', () => {
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12000,
      restDurationMs: 4500,
    },
    appearanceSources: {},
    actionEditorActionGroupSettings: {
      'rest-phone': { durationMs: 6500, actionType: 'sway' },
      'feedback-shy': { durationMs: 2500, actionType: 'sway' },
    },
    dividerPercent: 50,
  });

  expect(loadPetPreferences(storage)).toMatchObject({
    restConfig: {
      idleRestDelayMs: 12000,
      restDurationMs: 4500,
    },
    actionEditorActionGroupSettings: {
      'rest-phone': { durationMs: 6500, actionType: 'sway' },
      'feedback-shy': { durationMs: 2500, actionType: 'sway' },
    },
  });
});
```

- [ ] **Step 4: Update load/save defaults without breaking old stored payloads**

```ts
return {
  petScale: DEFAULT_PET_SCALE,
  restConfig: { ...DEFAULT_PET_REST_CONFIG },
  appearanceSources: {},
  actionEditorActionGroupSettings: {},
  dividerPercent: DEFAULT_DIVIDER_PERCENT,
};
```

- [ ] **Step 5: Run the preferences tests and confirm backward-compatible behavior**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS

- [ ] **Step 6: Commit the preferences extension**

```bash
git add src/pet-preferences.ts src/pet-preferences.test.ts
git commit -m "feat: persist desktop pet action editor metadata"
```

## Task 4: Replace the flat assets panel with the desktop-pet-action-editor overview and detail flow

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/styles.css`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add the failing console test for the action editor overview page**

```ts
it('renders 动作编辑 as a state-group overview instead of a flat asset grid', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-summary-row][data-console-target="assets"]')?.click();

  expect(root.textContent).toContain('动作编辑');
  expect(root.querySelectorAll('[data-action-editor-state-group-card]')).toHaveLength(4);
  expect(root.querySelector('[data-action-editor-flat-slot-grid]')).toBeNull();
});
```

- [ ] **Step 2: Add the failing detail-page test for collapsible action groups**

```ts
it('opens a state-group detail page with collapsible action groups', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-action-editor-open-group="free-activity"]')?.click();

  expect(root.querySelector('[data-action-editor-state-group-detail="free-activity"]')).not.toBeNull();
  expect(root.querySelectorAll('[data-action-editor-action-group]')).toHaveLength(4);
  expect(root.querySelector('[data-action-editor-action-group][open]')).toBeNull();
});
```

- [ ] **Step 3: Add the failing persistence test for action-group editing**

```ts
it('persists image, duration, and action type edits for an action group', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-action-editor-open-group="free-activity"]')?.click();
  root.querySelector<HTMLDetailsElement>('[data-action-editor-action-group="rest-phone"]')!.open = true;

  const durationInput = root.querySelector<HTMLInputElement>('[data-action-editor-duration="rest-phone"]');
  const actionTypeSelect = root.querySelector<HTMLSelectElement>('[data-action-editor-action-type="rest-phone"]');

  durationInput!.value = '6500';
  durationInput!.dispatchEvent(new Event('input', { bubbles: true }));
  actionTypeSelect!.value = 'sway';
  actionTypeSelect!.dispatchEvent(new Event('change', { bubbles: true }));

  expect(loadPetPreferences(storage).actionEditorActionGroupSettings['rest-phone']).toEqual({
    durationMs: 6500,
    actionType: 'sway',
  });
});
```

- [ ] **Step 4: Refactor the console state to track action editor page state**

```ts
let activeSection: PetConsoleSection = 'overview';
let activeActionEditorGroupId: 'idle' | 'free-activity' | 'user-feedback' | 'working' | null = null;

const actionEditorModel = createDesktopPetActionEditorModel({
  appearanceSources: preferences.appearanceSources,
  actionGroupSettings: preferences.actionEditorActionGroupSettings,
});
```

- [ ] **Step 5: Replace the old assets panel with overview/detail rendering**

```ts
const actionEditorPanelMarkup = activeActionEditorGroupId
  ? renderActionEditorStateGroupDetail({
      group: actionEditorModel.stateGroups.find((group) => group.id === activeActionEditorGroupId)!,
    })
  : renderActionEditorOverview({
      stateGroups: actionEditorModel.stateGroups,
    });
```

- [ ] **Step 6: Wire action-group image, duration, and action-type edits to preferences + live appearance sync**

```ts
preferences = {
  ...preferences,
  actionEditorActionGroupSettings: {
    ...preferences.actionEditorActionGroupSettings,
    [slot]: {
      durationMs: clampRestDurationMs(Number(durationInput.value)),
      actionType: actionTypeSelect.value === 'sway' ? 'sway' : 'sway',
    },
  },
};
persist();
syncMarkup();
```

- [ ] **Step 7: Add action-editor-specific styles without reintroducing a dense card wall**

```css
.pet-action-editor-state-group-grid {
  display: grid;
  gap: 16px;
}

.pet-action-editor-state-group-card,
.pet-action-editor-action-group {
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
}

.pet-action-editor-action-group[open] {
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
}
```

- [ ] **Step 8: Run the targeted console tests until the action editor flow passes**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS

- [ ] **Step 9: Commit the desktop-pet-action-editor UI refactor**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts src/styles.css
git commit -m "feat: add desktop pet action editor flow"
```

## Task 5: Verify boundary safety and finish the v1 slice

**Files:**
- Modify if needed: `src/pet-app.test.ts`
- Modify if needed: `src/pet-stage.ts`
- Test: `src/pet-console-app.test.ts`, `src/pet-preferences.test.ts`, `src/pet-action-editor-model.test.ts`, `npm run build`

- [ ] **Step 1: Add or update any regression only if the embedded settings surface breaks from the new preferences shape**

```ts
expect(loadPetPreferences(storage).actionEditorActionGroupSettings).toEqual({});
```

- [ ] **Step 2: Run the focused unit tests for the touched modules**

Run: `npx vitest run src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-console-app.test.ts`

Expected: PASS

- [ ] **Step 3: Run the full test suite**

Run: `npm test`

Expected: PASS

- [ ] **Step 4: Run the production build**

Run: `npm run build`

Expected: PASS (`tsc && vite build` exits 0)

- [ ] **Step 5: Commit the verification-safe v1 slice**

```bash
git add src docs
git commit -m "feat: introduce desktop pet action editor"
```

## Notes for the Implementer

- Keep the runtime contract conservative in this slice. Do **not** expand scheduler behavior just to make per-action duration fully live if the existing code path does not support it yet.
- The persisted duration and action-type fields are still worth implementing now because they establish the correct product structure and keep the UI from collapsing back into a flat image editor.
- If implementation reveals that the action editor preferences shape must be mirrored somewhere else in the app for type safety, do the smallest adapter necessary rather than refactoring the whole runtime boundary.
