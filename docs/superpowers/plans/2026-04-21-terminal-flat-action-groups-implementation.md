# Terminal Flat Action Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the terminal’s `状态组 -> 动作组` browsing flow with a true flat `动作组` list, while keeping state-group meaning as attached metadata and preserving the current picker, persistence, and live-update behavior.

**Architecture:** Refactor `src/pet-terminal-model.ts` so it returns an action-group-first read model with state-group metadata attached to each item, then simplify `src/pet-console-app.ts` so the assets panel renders those flat cards directly instead of navigating through overview/detail pages. Keep `src/pet-preferences.ts` and `src/pet-preferences-service.ts` unchanged as the persistence boundary because terminal edits already persist by slot; only the read model, console rendering, tests, and CSS contracts should move.

**Tech Stack:** Vanilla TypeScript, DOM string rendering, CSS, Vitest, Vite build.

---

## File Structure

- **Modify:** `src/pet-terminal-model.ts:1-160`
  - Replace the root `stateGroups` output with a flat action-group list.
  - Attach state-group id/name/tag/rule metadata to each action group.
- **Modify:** `src/pet-terminal-model.test.ts:1-62`
  - Replace state-group-root assertions with flat action-group assertions.
- **Modify:** `src/pet-console-app.ts:805-1246`
  - Remove state-group overview/detail rendering.
  - Render default-open flat action-group cards and keep picker flow card-scoped.
- **Modify:** `src/pet-console-app.test.ts:56-96,1086-1490`
  - Replace state-group navigation helpers and assertions with flat-list behavior tests.
- **Modify:** `src/styles.css:1467-1765,3934-3949`
  - Remove the old state-group entry/detail accordion styling.
  - Add flat terminal list card and state-tag rules.
- **Modify:** `src/styles.test.ts`
  - Replace CSS contract checks that assume state-group entry/detail structure.

## Scope Guardrails

- **In scope:** flat terminal read model, flat assets panel, default-open list cards, state-group tags/context, picker entry from cards, existing image replacement/duration/action-type editing, test updates, CSS contract updates.
- **Out of scope:** new persistence schema, state-group filters, sorting, duplication, advanced orchestration-rule editing, runtime scheduler changes, gallery redesign.
- **Boundary rule:** keep `appearanceSources[slot]` and `terminalActionGroupSettings[slot]` as the saved source of truth. This change is about read-model/UI shape, not a new persistence contract.

## Task 1: Pin the new flat terminal model contract in tests first

**Files:**
- Modify: `src/pet-terminal-model.test.ts:1-62`
- Test: `src/pet-terminal-model.test.ts`

- [ ] **Step 1: Replace the root-shape test with a flat action-group contract**

```ts
import { describe, expect, it } from 'vitest';
import { createDesktopPetTerminalModel } from './pet-terminal-model';

describe('pet-terminal-model', () => {
  it('returns flat action groups with attached state-group metadata', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    expect(model.actionGroups.map((group) => group.slot)).toEqual([
      'idle',
      'rest-phone',
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
      'feedback-head-pat',
      'feedback-shy',
      'feedback-phone-call',
      'working',
    ]);

    expect(model.actionGroups.find((group) => group.slot === 'rest-phone')).toMatchObject({
      stateGroupId: 'free-activity',
      stateGroupName: '自由活动状态组',
      stateGroupTag: '自由活动',
    });

    expect(model.actionGroups.find((group) => group.slot === 'feedback-shy')).toMatchObject({
      stateGroupId: 'user-feedback',
      stateGroupName: '用户反馈状态组',
      stateGroupTag: '用户反馈',
    });
  });
});
```

- [ ] **Step 2: Add a summary/metadata regression test for customization and rule context**

```ts
it('derives status and state-group context for each flat action group', () => {
  const model = createDesktopPetTerminalModel({
    appearanceSources: {
      idle: 'data:image/png;base64,idle',
      'rest-phone': 'data:image/png;base64,phone',
    },
    actionGroupSettings: {
      'rest-phone': { durationMs: 6500, actionType: 'sway' },
    },
  });

  const restPhone = model.actionGroups.find((group) => group.slot === 'rest-phone');
  const idle = model.actionGroups.find((group) => group.slot === 'idle');

  expect(restPhone).toMatchObject({
    durationMs: 6500,
    actionType: 'sway',
    isCustomized: true,
    stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
  });

  expect(idle).toMatchObject({
    isCustomized: true,
    stateGroupRuleSummary: '其他状态结束后默认回到这里。',
  });
});
```

- [ ] **Step 3: Run the model tests to verify they fail against the current state-group-root implementation**

Run: `npx vitest run src/pet-terminal-model.test.ts`

Expected: FAIL with assertions referencing `model.actionGroups` because the current implementation still returns `stateGroups`.

- [ ] **Step 4: Commit the flat-model test contract**

```bash
git add src/pet-terminal-model.test.ts
git commit -m "test: pin flat terminal action groups"
```

## Task 2: Refactor the terminal model to return flat action groups with state metadata

**Files:**
- Modify: `src/pet-terminal-model.ts:1-160`
- Test: `src/pet-terminal-model.test.ts`

- [ ] **Step 1: Replace the exported model types with an action-group-first shape**

```ts
import type { PetVisualSlot } from './pet-appearance';

export type PetActionType = 'sway';
export type PetTerminalStateGroupId = 'idle' | 'free-activity' | 'user-feedback' | 'working';

export interface PetActionGroupSetting {
  durationMs: number;
  actionType: PetActionType;
}

export interface PetTerminalModelInput {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}

export interface PetTerminalActionGroup {
  slot: PetVisualSlot;
  name: string;
  description: string;
  durationMs: number;
  actionType: PetActionType;
  isCustomized: boolean;
  stateGroupId: PetTerminalStateGroupId;
  stateGroupName: string;
  stateGroupTag: string;
  stateGroupRuleSummary: string;
}

export interface PetTerminalModel {
  actionGroups: PetTerminalActionGroup[];
}
```

- [ ] **Step 2: Replace the nested group definition with flat-capable metadata**

```ts
const TERMINAL_GROUP_DEFINITIONS = [
  {
    id: 'idle',
    name: '静息状态组',
    tag: '静息',
    ruleSummary: '其他状态结束后默认回到这里。',
    slots: ['idle'],
  },
  {
    id: 'free-activity',
    name: '自由活动状态组',
    tag: '自由活动',
    ruleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
    slots: ['rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking'],
  },
  {
    id: 'user-feedback',
    name: '用户反馈状态组',
    tag: '用户反馈',
    ruleSummary: '可打断当前状态，结束后回到原状态。',
    slots: ['feedback-head-pat', 'feedback-shy', 'feedback-phone-call'],
  },
  {
    id: 'working',
    name: '工作状态组',
    tag: '工作',
    ruleSummary: '由外部工作信号驱动。',
    slots: ['working'],
  },
] as const;
```

- [ ] **Step 3: Replace `createTerminalStateGroup` with a flat mapping helper and root builder**

```ts
function createTerminalActionGroup(
  definition: TerminalGroupDefinition,
  slot: PetVisualSlot,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalActionGroup {
  const setting = actionGroupSettings[slot];
  const presentation = TERMINAL_ACTION_GROUP_COPY[slot];

  return {
    slot,
    name: presentation.name,
    description: presentation.description,
    durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
    actionType: setting?.actionType ?? DEFAULT_ACTION_TYPE,
    isCustomized: typeof appearanceSources[slot] === 'string',
    stateGroupId: definition.id,
    stateGroupName: definition.name,
    stateGroupTag: definition.tag,
    stateGroupRuleSummary: definition.ruleSummary,
  };
}

export function createDesktopPetTerminalModel({
  appearanceSources,
  actionGroupSettings,
}: PetTerminalModelInput): PetTerminalModel {
  return {
    actionGroups: TERMINAL_GROUP_DEFINITIONS.flatMap((definition) =>
      definition.slots.map((slot) =>
        createTerminalActionGroup(definition, slot, appearanceSources, actionGroupSettings),
      ),
    ),
  };
}
```

- [ ] **Step 4: Run the flat-model tests and make them pass**

Run: `npx vitest run src/pet-terminal-model.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the flat model refactor**

```bash
git add src/pet-terminal-model.ts src/pet-terminal-model.test.ts
git commit -m "feat: flatten terminal action group model"
```

## Task 3: Replace the console terminal contract with a flat card list in tests first

**Files:**
- Modify: `src/pet-console-app.test.ts:56-96,1086-1490`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Replace the state-group navigation helper with a flat-card helper**

```ts
function openTerminalAssetsPanel(root: HTMLElement): void {
  root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
}

function openRestPhoneTerminalPicker(
  root: HTMLElement,
  triggerType: 'choose-library' | 'preview' = 'choose-library',
): HTMLButtonElement {
  openTerminalAssetsPanel(root);

  const selector =
    triggerType === 'preview'
      ? '[data-terminal-preview-trigger="rest-phone"]'
      : '[data-terminal-choose-library="rest-phone"]';
  const trigger = root.querySelector<HTMLButtonElement>(selector);

  if (!trigger) {
    throw new Error(`Expected rest-phone terminal ${triggerType} trigger to mount`);
  }

  trigger.click();
  return trigger;
}
```

- [ ] **Step 2: Replace the assets landing-page test with a flat-card assertion**

```ts
it('renders 桌宠终端 as a flat action-group card list with state tags', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  openTerminalAssetsPanel(root);

  expect(root.textContent).toContain('桌宠终端');
  expect(root.querySelector('[data-terminal-state-group-entry]')).toBeNull();
  expect(root.querySelector('[data-terminal-state-group-detail="free-activity"]')).toBeNull();
  expect(root.querySelectorAll('[data-terminal-action-card]')).toHaveLength(9);
  expect(root.querySelector('[data-terminal-action-card="rest-phone"] [data-terminal-state-tag="free-activity"]')).not.toBeNull();
  expect(root.querySelector('[data-terminal-action-card="rest-phone"] [data-terminal-duration="rest-phone"]')).not.toBeNull();
});
```

- [ ] **Step 3: Replace the old detail-page test with a default-open card-body test**

```ts
it('renders terminal action cards with always-visible controls instead of collapsed details', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  openTerminalAssetsPanel(root);

  expect(root.querySelectorAll('[data-terminal-action-group]')).toHaveLength(0);
  expect(root.querySelector('[data-terminal-action-card="rest-phone"]')).not.toBeNull();
  expect(root.querySelector('[data-terminal-action-card="rest-phone"] details')).toBeNull();
  expect(root.querySelector('[data-terminal-action-card="rest-phone"] [data-terminal-choose-library="rest-phone"]')).not.toBeNull();
  expect(root.querySelector('[data-terminal-action-card="rest-phone"] [data-terminal-action-type="rest-phone"]')).not.toBeNull();
});
```

- [ ] **Step 4: Update the picker navigation assertions so they return to the flat list instead of a state-group detail page**

```ts
it('returns from the terminal picker child page to the flat terminal action list', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    terminalActionGroupSettings: {},
    galleryItems: [
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        originalImageName: 'quiet-idle.png',
        userImageName: '',
        src: 'data:image/png;base64,gallery-idle',
      },
    ],
    dividerPercent: 50,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  openRestPhoneTerminalPicker(root);

  const backAction = root.querySelector<HTMLElement>('[data-terminal-back]');
  if (!backAction) {
    throw new Error('Expected terminal picker back action to mount');
  }

  backAction.click();

  expect(root.querySelector('[data-terminal-picker]')).toBeNull();
  expect(root.querySelector('[data-terminal-action-card="rest-phone"]')).not.toBeNull();
  expect(root.querySelector('[data-terminal-state-group-detail="free-activity"]')).toBeNull();
});
```

- [ ] **Step 5: Run the console tests to verify the current state-group UI fails the new flat contract**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the current assets panel still renders state-group entries, `<details>` cards, and detail-page back navigation.

- [ ] **Step 6: Commit the flat-console test contract**

```bash
git add src/pet-console-app.test.ts
git commit -m "test: pin flat terminal console flow"
```

## Task 4: Implement the flat terminal assets panel in `pet-console-app.ts`

**Files:**
- Modify: `src/pet-console-app.ts:24-31,805-1246`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Replace the imported terminal types and page state so assets only has `list` and `picker` modes**

```ts
import {
  createDesktopPetTerminalModel,
  type PetTerminalActionGroup,
} from './pet-terminal-model';

type PetTerminalAssetsPage = 'list' | 'picker';
```

- [ ] **Step 2: Replace `renderTerminalOverview` and `renderTerminalStateGroupDetail` with one flat-card renderer**

```ts
function renderTerminalActionGroupList({
  actionGroups,
  appearance,
  appearanceSources,
}: {
  actionGroups: PetTerminalActionGroup[];
  appearance: PetAppearanceConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
}): string {
  return `
    <div class="pet-terminal-action-card-list" aria-label="Terminal action groups">
      ${actionGroups
        .map((actionGroup) => {
          const previewSrc = resolveAssetForSlot(appearance, actionGroup.slot).src;
          const statusLabel = appearanceSources[actionGroup.slot] ? 'Custom' : 'Default';

          return `
            <article class="pet-terminal-action-card" data-terminal-action-card="${actionGroup.slot}">
              <div class="pet-terminal-action-card__header">
                <div class="pet-terminal-action-card__copy">
                  <span
                    class="pet-terminal-action-card__tag"
                    data-terminal-state-tag="${actionGroup.stateGroupId}"
                  >${actionGroup.stateGroupTag}</span>
                  <strong>${actionGroup.name}</strong>
                  <small>${actionGroup.description}</small>
                </div>
                <div class="pet-terminal-action-card__meta">
                  <span>${formatDuration(actionGroup.durationMs)}</span>
                  <span>${actionGroup.actionType}</span>
                  <span data-settings-status="${actionGroup.slot}">${statusLabel}</span>
                </div>
              </div>
              <p class="pet-terminal-action-card__rule">${actionGroup.stateGroupRuleSummary}</p>
              <div class="pet-terminal-action-card__body">
                <button
                  class="pet-console-asset-card__preview-button pet-terminal-action-card__preview-trigger"
                  type="button"
                  data-terminal-preview-trigger="${actionGroup.slot}"
                  aria-label="更换图片：${actionGroup.name}"
                >
                  <span class="pet-console-asset-card__preview-wrap pet-terminal-action-card__preview-wrap">
                    <span class="pet-console-asset-card__preview-label">Preview</span>
                    <img class="pet-console-asset-card__preview pet-terminal-action-card__preview" data-settings-preview="${actionGroup.slot}" src="${previewSrc}" alt="${actionGroup.name}" />
                    <span class="pet-terminal-action-card__preview-overlay" data-terminal-preview-overlay="${actionGroup.slot}" aria-hidden="true">更换图片</span>
                  </span>
                </button>
                <div class="pet-terminal-action-card__controls">
                  <div class="pet-terminal-action-card__toolbar">
                    <button class="pet-console-button pet-console-button--primary" type="button" data-terminal-choose-library="${actionGroup.slot}">从图片库选择</button>
                    <button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-terminal-asset" data-slot="${actionGroup.slot}"${appearanceSources[actionGroup.slot] ? '' : ' disabled'}>恢复默认</button>
                  </div>
                  <div class="pet-terminal-action-card__field-grid">
                    <label class="pet-console-field" for="terminal-duration-${actionGroup.slot}">
                      <div class="pet-console-field__header">
                        <span class="pet-console-field__title">停留时长</span>
                        <output data-terminal-duration-output="${actionGroup.slot}">${formatDuration(actionGroup.durationMs)}</output>
                      </div>
                      <input id="terminal-duration-${actionGroup.slot}" data-terminal-duration="${actionGroup.slot}" type="range" min="2000" max="20000" step="500" value="${actionGroup.durationMs}" />
                    </label>
                    <label class="pet-console-field" for="terminal-action-type-${actionGroup.slot}">
                      <div class="pet-console-field__header">
                        <span class="pet-console-field__title">动作类型</span>
                      </div>
                      <select id="terminal-action-type-${actionGroup.slot}" class="pet-terminal-action-card__select" data-terminal-action-type="${actionGroup.slot}">
                        <option value="sway"${actionGroup.actionType === 'sway' ? ' selected' : ''}>静息</option>
                      </select>
                    </label>
                  </div>
                </div>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `.trim();
}
```

- [ ] **Step 3: Replace the assets-panel state derivation and summary text to use the flat model**

```ts
const terminalModel = createDesktopPetTerminalModel({
  appearanceSources,
  actionGroupSettings: terminalActionGroupSettings,
});
const terminalOverrideSummary = `${terminalModel.actionGroups.length} 个动作组 · ${customizedCount} 个图片覆盖`;
const overrideSummary = customizedCount === 0 ? 'Ready with default kit' : terminalOverrideSummary;
```

- [ ] **Step 4: Replace the assets-panel branch so the default page is the flat list and picker returns there**

```ts
: activeSection === 'assets'
  ? `
      <section class="pet-console-panel" data-console-panel="assets">
        <div class="pet-console-section__header">
          <div class="pet-console-section__heading">
            <p class="pet-console-section__eyebrow">Assets</p>
            <h2>桌宠终端</h2>
            <p class="pet-console-section__caption">直接浏览动作组卡片；状态组只作为 tag 与规则上下文保留。图片覆盖继续即时写入偏好并同步到当前桌宠外观。</p>
          </div>
        </div>
        ${activeTerminalAssetsPage === 'picker' && activeTerminalPickerSlot
          ? renderTerminalPickerPage({
              slot: activeTerminalPickerSlot,
              actionGroup: terminalModel.actionGroups.find((group) => group.slot === activeTerminalPickerSlot)!,
              appearance,
              systemItems: systemGalleryItems,
              galleryItems,
              searchQuery: terminalPickerSearchQuery,
              feedbackMessage: terminalPickerFeedbackMessage,
              currentItemId: terminalPickerCurrentItemId,
              preferencesSnapshot: { gallerySystemItemNames },
            })
          : renderTerminalActionGroupList({
              actionGroups: terminalModel.actionGroups,
              appearance,
              appearanceSources,
            })}
      </section>
    `.trim()
```

- [ ] **Step 5: Remove obsolete state-group local state and back-navigation resets from the mount logic**

```ts
let activeTerminalAssetsPage: PetTerminalAssetsPage = 'list';
let activeTerminalPickerSlot: PetVisualSlot | null = null;

function closeTerminalPicker(): void {
  activeTerminalAssetsPage = 'list';
  activeTerminalPickerSlot = null;
  terminalPickerSearchQuery = '';
  terminalPickerFeedbackMessage = DEFAULT_TERMINAL_PICKER_FEEDBACK;
  terminalPickerCurrentItemId = null;
}
```

- [ ] **Step 6: Run the console tests and make them pass**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS

- [ ] **Step 7: Commit the flat console implementation**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "feat: flatten terminal action cards"
```

## Task 5: Replace the old state-group CSS contract with flat action-card styling

**Files:**
- Modify: `src/styles.css:1467-1765,3934-3949`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Replace the old state-group and `<details>` selectors with flat-card selectors**

```css
.pet-terminal-action-card-list {
  display: grid;
  gap: 16px;
}

.pet-terminal-action-card {
  display: grid;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--pet-console-border);
  border-radius: 18px;
  background: var(--pet-console-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.pet-terminal-action-card__header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  align-items: start;
}

.pet-terminal-action-card__tag {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--pet-console-surface-soft);
  color: var(--pet-console-muted);
  font-size: 12px;
  font-weight: 600;
}
```

- [ ] **Step 2: Move the existing preview/field styles to the new card class names**

```css
.pet-terminal-action-card__body {
  display: grid;
  grid-template-columns: minmax(180px, 220px) minmax(0, 1fr);
  align-items: start;
  gap: 16px;
}

.pet-terminal-action-card__preview-trigger {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 18px;
  background: transparent;
}

.pet-terminal-action-card__controls {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pet-terminal-action-card__field-grid {
  display: grid;
  gap: 12px;
}

.pet-terminal-action-card__select {
  width: 100%;
}
```

- [ ] **Step 3: Replace the style tests that currently assert state-group entry/detail selectors**

```ts
it('styles the terminal as flat action-group cards with quiet state tags', () => {
  expectRuleContains('.pet-terminal-action-card-list', [
    /display:\s*grid;/,
    /gap:\s*16px;/,
  ]);
  expectRuleContains('.pet-terminal-action-card', [
    /padding:\s*18px;/,
    /border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
    /border-radius:\s*18px;/,
    /background:\s*var\(--pet-console-surface\);/,
  ]);
  expectRuleContains('.pet-terminal-action-card__tag', [
    /border-radius:\s*999px;/,
    /background:\s*var\(--pet-console-surface-soft\);/,
    /font-size:\s*12px;/,
  ]);
  expectNoRule('.pet-terminal-state-group-entry');
  expectNoRule('.pet-terminal-state-group-detail');
  expectNoRule('.pet-terminal-action-group > summary');
});
```

- [ ] **Step 4: Run the CSS contract tests and make them pass**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS

- [ ] **Step 5: Commit the flat terminal styles**

```bash
git add src/styles.css src/styles.test.ts
git commit -m "style: flatten terminal action group cards"
```

## Task 6: Full verification and cleanup

**Files:**
- Test: `src/pet-terminal-model.test.ts`
- Test: `src/pet-console-app.test.ts`
- Test: `src/styles.test.ts`
- Test: `src/pet-preferences.test.ts`
- Build: repository root

- [ ] **Step 1: Run the focused regression suite for the changed terminal surface**

Run: `npx vitest run src/pet-terminal-model.test.ts src/pet-console-app.test.ts src/styles.test.ts src/pet-preferences.test.ts`

Expected: PASS

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: PASS

- [ ] **Step 3: Run the production build and typecheck path**

Run: `npm run build`

Expected: PASS (`tsc && vite build` exits 0)

- [ ] **Step 4: Commit the verified terminal flattening work**

```bash
git add src/pet-terminal-model.ts src/pet-terminal-model.test.ts src/pet-console-app.ts src/pet-console-app.test.ts src/styles.css src/styles.test.ts docs/superpowers/specs/2026-04-20-terminal-flat-action-groups-design.md docs/superpowers/plans/2026-04-21-terminal-flat-action-groups-implementation.md
git commit -m "feat: flatten terminal action group flow"
```

## Self-Review

- **Spec coverage:** This plan covers the flat model, flat assets-panel navigation, default-open list cards, state-group metadata retention, picker preservation, CSS contract updates, and verification. No spec requirement is left without a task.
- **Placeholder scan:** No `TODO`, `TBD`, or vague “implement later” instructions remain.
- **Type consistency:** The plan consistently uses `actionGroups`, `PetTerminalActionGroup`, `stateGroupId`, `stateGroupName`, `stateGroupTag`, and `stateGroupRuleSummary` across model, console, and tests.
