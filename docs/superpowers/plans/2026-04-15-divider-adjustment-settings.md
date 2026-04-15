# Divider Adjustment Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local "分割线调整" settings section with a single persisted percentage slider, live derived labels, reset support, and stage-panel wiring in the main pet window.

**Architecture:** Extend `PetPreferences` with one persisted `dividerPercent` field, render the new section in `renderPetStage()`, and wire the stage-local settings panel through `mountPetApp()` into `createPetControlSurface()`. Because the embedded settings panel has no separate save button, local settings changes must persist immediately through the existing preference helpers and continue dispatching the same rest/appearance runtime updates they already represent; the new feature remains strictly UI-only with no divider runtime behavior changes.

**Tech Stack:** Vanilla TypeScript, template-string DOM rendering, Vitest, jsdom

---

## File Structure

- Modify: `src/pet-preferences.ts`
  - Add `dividerPercent` to `PetPreferences`
  - Add `DEFAULT_DIVIDER_PERCENT`, min/max constants, and clamp logic
  - Load/save the field alongside the existing rest and appearance preferences
- Modify: `src/pet-preferences.test.ts`
  - Cover default load, sanitize/clamp behavior, and round-trip persistence for `dividerPercent`
- Modify: `src/pet-stage.ts`
  - Extend `settingsUi` with `dividerPercent`
  - Render the new “分割线调整” section between rest config and asset config
  - Render the slider, helper text, and both derived percentage outputs
- Modify: `src/pet-stage.test.ts`
  - Assert the new section appears in the correct order with the correct labels and default values
- Modify: `src/pet-control-surface.ts`
  - Accept new divider slider/output elements and initial value
  - Track active divider state, sync live labels, persist through `savePetPreferences()`, and reset to default
  - Persist local settings changes immediately so the embedded stage panel actually records edits
- Modify: `src/pet-control-surface.test.ts`
  - Add a DOM fixture for the local settings panel
  - Verify local settings opening, live label updates, persistence, and reset behavior
- Modify: `src/pet-app.ts`
  - Render the stage with `settingsUi`
  - Query the local settings panel elements and pass them into `createPetControlSurface()`
  - Stop opening the console window from the context menu for this path; the context-menu settings action should open the local panel
  - Pass `applyRestConfig` and `applyAppearanceSource` handlers so the embedded panel keeps existing live-update semantics
  - Keep storage re-sync behavior aligned with the new field
- Modify: `src/pet-app.test.ts`
  - Replace the old “opens management console” expectation with local-panel behavior
  - Verify saved divider state is rendered and restored inside the main pet window

## Task 1: Extend the persisted preferences model

**Files:**
- Modify: `src/pet-preferences.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Write the failing preferences tests**

Add these assertions to `src/pet-preferences.test.ts`.

```ts
import {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_PET_SCALE,
  MAX_DIVIDER_PERCENT,
  MAX_PET_SCALE,
  loadPetPreferences,
  savePetPreferences,
} from './pet-preferences';

it('returns the default divider percentage when storage is empty', () => {
  expect(loadPetPreferences(createStorageStub())).toEqual({
    petScale: DEFAULT_PET_SCALE,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    dividerPercent: DEFAULT_DIVIDER_PERCENT,
  });
});

it('clamps invalid stored divider values back into range', () => {
  const storage = createStorageStub();
  storage.setItem('z-pet:preferences', JSON.stringify({
    petScale: 99,
    dividerPercent: 999,
    restConfig: {
      idleRestDelayMs: 999_999,
      restDurationMs: 100,
    },
    appearanceSources: {
      idle: '/custom-idle.png',
    },
  }));

  expect(loadPetPreferences(storage)).toEqual({
    petScale: MAX_PET_SCALE,
    restConfig: {
      idleRestDelayMs: 60_000,
      idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
      restDurationMs: 2_000,
      restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
    },
    appearanceSources: {
      idle: '/custom-idle.png',
    },
    dividerPercent: MAX_DIVIDER_PERCENT,
  });
});

it('saves and reloads a valid divider percentage', () => {
  const storage = createStorageStub();
  savePetPreferences(storage, {
    petScale: 1.25,
    restConfig: {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    },
    appearanceSources: {
      working: 'data:image/png;base64,abc',
    },
    dividerPercent: 35,
  });

  expect(loadPetPreferences(storage)).toEqual({
    petScale: 1.25,
    restConfig: {
      idleRestDelayMs: 12_000,
      idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
      restDurationMs: 4_500,
      restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
    },
    appearanceSources: {
      working: 'data:image/png;base64,abc',
    },
    dividerPercent: 35,
  });
});
```

- [ ] **Step 2: Run the preferences test file to verify it fails**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: FAIL because `DEFAULT_DIVIDER_PERCENT`, `MAX_DIVIDER_PERCENT`, and `dividerPercent` do not exist yet.

- [ ] **Step 3: Implement the minimal preferences changes**

Update `src/pet-preferences.ts` with these additions.

```ts
export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  dividerPercent: number;
}

export const DEFAULT_DIVIDER_PERCENT = 50;
export const MIN_DIVIDER_PERCENT = 0;
export const MAX_DIVIDER_PERCENT = 100;

export function clampDividerPercent(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_DIVIDER_PERCENT;
  }

  return Math.min(MAX_DIVIDER_PERCENT, Math.max(MIN_DIVIDER_PERCENT, Math.round(value)));
}
```

Then update both default-return branches and the load/save payloads.

```ts
return {
  petScale: DEFAULT_PET_SCALE,
  restConfig: { ...DEFAULT_PET_REST_CONFIG },
  appearanceSources: {},
  dividerPercent: DEFAULT_DIVIDER_PERCENT,
};
```

```ts
const parsed = JSON.parse(rawValue) as {
  petScale?: unknown;
  restConfig?: unknown;
  idleRestDelayMs?: unknown;
  restDurationMs?: unknown;
  appearanceSources?: unknown;
  dividerPercent?: unknown;
};

return {
  petScale: clampPetScale(parsed.petScale),
  restConfig: sanitizeRestConfig(
    parsed.restConfig ?? {
      idleRestDelayMs: parsed.idleRestDelayMs,
      restDurationMs: parsed.restDurationMs,
    },
  ),
  appearanceSources: sanitizeAppearanceSources(parsed.appearanceSources),
  dividerPercent: clampDividerPercent(parsed.dividerPercent),
};
```

```ts
storage.setItem(PREFERENCES_KEY, JSON.stringify({
  petScale: clampPetScale(preferences.petScale),
  restConfig: sanitizeRestConfig(preferences.restConfig),
  appearanceSources: sanitizeAppearanceSources(preferences.appearanceSources),
  dividerPercent: clampDividerPercent(preferences.dividerPercent),
}));
```

- [ ] **Step 4: Re-run the preferences tests**

Run: `npx vitest run src/pet-preferences.test.ts`

Expected: PASS with 3 tests passing for defaults, clamping, and round-trip save/load.

## Task 2: Render the divider section in stage markup

**Files:**
- Modify: `src/pet-stage.ts`
- Test: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing stage markup test**

Add this test to `src/pet-stage.test.ts`.

```ts
it('renders the divider adjustment section between rest controls and asset controls', () => {
  const markup = renderPetStage({
    visualSnapshot: createPetStageVisualSnapshot({
      mode: 'idle',
      frontAssetSrc: '/src/assets/pet-idle.webp',
      backAssetSrc: '/src/assets/pet-working.webp',
    }),
    settingsUi: {
      isOpen: true,
      idleRestDelayMs: 20_000,
      restDurationMs: 5_000,
      dividerPercent: 35,
      appearancePreviewSources: {
        idle: '/src/assets/pet-idle.webp',
        working: '/src/assets/pet-working.webp',
        'rest-phone': '/src/assets/pet-rest-phone.webp',
        'rest-tiptoe': '/src/assets/pet-rest-tiptoe.webp',
      },
      customizedSlots: {},
    },
  });

  const restIndex = markup.indexOf('<h3>摸鱼节奏</h3>');
  const dividerIndex = markup.indexOf('<h3>分割线调整</h3>');
  const assetsIndex = markup.indexOf('<h3>角色素材</h3>');

  expect(dividerIndex).toBeGreaterThan(restIndex);
  expect(assetsIndex).toBeGreaterThan(dividerIndex);
  expect(markup).toContain('data-setting="divider-percent"');
  expect(markup).toContain('data-setting-output="divider-head"');
  expect(markup).toContain('data-setting-output="divider-body"');
  expect(markup).toContain('头部区域：35%');
  expect(markup).toContain('其他区域：65%');
  expect(markup).toContain('当前仅保存本地设置');
});
```

- [ ] **Step 2: Run the stage test file to verify it fails**

Run: `npx vitest run src/pet-stage.test.ts`

Expected: FAIL because `settingsUi.dividerPercent` is not defined and the new markup is missing.

- [ ] **Step 3: Implement the stage markup changes**

Extend the `settingsUi` type in `src/pet-stage.ts`.

```ts
  settingsUi?: {
    isOpen: boolean;
    idleRestDelayMs: number;
    restDurationMs: number;
    dividerPercent: number;
    appearancePreviewSources: Record<PetVisualSlot, string>;
    customizedSlots: Partial<Record<PetVisualSlot, boolean>>;
  };
```

Add a helper near `formatDurationLabel()`.

```ts
function formatDividerPercentLabel(label: string, value: number): string {
  return `${label}：${value}%`;
}
```

Insert this new section between the existing rest section and asset section.

```ts
          <section class="pet-settings-panel__section">
            <div class="pet-settings-panel__section-copy">
              <h3>分割线调整</h3>
              <p>调整桌宠身上的分割线位置。当前仅保存本地设置，暂未接入其他功能。</p>
            </div>
            <label class="pet-settings-field">
              <span>分割线位置</span>
              <span class="pet-settings-field__control">
                <input data-setting="divider-percent" type="range" min="0" max="100" step="1" value="${settingsUi?.dividerPercent ?? 50}" />
                <output data-setting-output="divider-head">${formatDividerPercentLabel('头部区域', settingsUi?.dividerPercent ?? 50)}</output>
                <output data-setting-output="divider-body">${formatDividerPercentLabel('其他区域', 100 - (settingsUi?.dividerPercent ?? 50))}</output>
              </span>
            </label>
          </section>
```

- [ ] **Step 4: Re-run the stage test file**

Run: `npx vitest run src/pet-stage.test.ts`

Expected: PASS with the new divider section rendered in the correct order and with the correct derived labels.

## Task 3: Wire divider state through the local control surface

**Files:**
- Modify: `src/pet-control-surface.ts`
- Test: `src/pet-control-surface.test.ts`

- [ ] **Step 1: Add a failing local-settings control-surface test**

Expand the DOM fixture in `src/pet-control-surface.test.ts` so `createElements()` includes a local settings panel:

```ts
        <section class="pet-settings-panel" hidden>
          <button type="button" data-action="close-settings">完成</button>
          <input data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="20000" />
          <output data-setting-output="idle-rest-delay">20 秒</output>
          <input data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="5000" />
          <output data-setting-output="rest-duration">5 秒</output>
          <input data-setting="divider-percent" type="range" min="0" max="100" step="1" value="50" />
          <output data-setting-output="divider-head">头部区域：50%</output>
          <output data-setting-output="divider-body">其他区域：50%</output>
          <button type="button" data-action="reset-settings">恢复全部默认</button>
        </section>
```

Then add this test.

```ts
it('opens the local settings panel, updates divider labels, and persists the divider preference immediately', () => {
  const elements = createElements();
  const storage = createStorageStub();

  const controlSurface = createPetControlSurface({
    ...elements,
    initialPetScale: 1,
    initialRestConfig: DEFAULT_PET_REST_CONFIG,
    initialDividerPercent: 50,
    preferencesStorage: storage,
    windowController: createWindowControllerSpy(),
    applyPetScale() {},
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(elements.settingsPanel?.hidden).toBe(false);

  elements.dividerPercentInput!.value = '35';
  elements.dividerPercentInput!.dispatchEvent(new Event('input', { bubbles: true }));

  expect(elements.dividerHeadOutput?.textContent).toBe('头部区域：35%');
  expect(elements.dividerBodyOutput?.textContent).toBe('其他区域：65%');

  expect(loadPetPreferences(storage as Storage).dividerPercent).toBe(35);
});
```

Add one more reset-focused test:

```ts
it('restores the default divider percentage when reset settings is clicked', () => {
  const elements = createElements();
  const storage = createStorageStub();

  const controlSurface = createPetControlSurface({
    ...elements,
    initialPetScale: 1,
    initialRestConfig: DEFAULT_PET_REST_CONFIG,
    initialDividerPercent: 35,
    preferencesStorage: storage,
    windowController: createWindowControllerSpy(),
    applyPetScale() {},
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  elements.resetSettingsAction?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(elements.dividerPercentInput?.value).toBe('50');
  expect(elements.dividerHeadOutput?.textContent).toBe('头部区域：50%');
  expect(elements.dividerBodyOutput?.textContent).toBe('其他区域：50%');
  expect(loadPetPreferences(storage as Storage).dividerPercent).toBe(50);
});
```

- [ ] **Step 2: Run the control-surface tests to verify they fail**

Run: `npx vitest run src/pet-control-surface.test.ts`

Expected: FAIL because the elements, options, and divider sync logic do not exist yet.

- [ ] **Step 3: Implement divider state in `src/pet-control-surface.ts`**

Update imports:

```ts
import {
  clampDividerPercent,
  clampIdleRestDelayMs,
  clampPetScale,
  clampRestDurationMs,
  DEFAULT_DIVIDER_PERCENT,
  MAX_PET_SCALE,
  MIN_PET_SCALE,
  savePetPreferences,
} from './pet-preferences';
```

Extend the element and options interfaces.

```ts
  dividerPercentInput?: HTMLInputElement;
  dividerHeadOutput?: HTMLOutputElement;
  dividerBodyOutput?: HTMLOutputElement;
```

```ts
  initialDividerPercent?: number;
```

Initialize and sync divider state.

```ts
  let activeDividerPercent = clampDividerPercent(initialDividerPercent ?? DEFAULT_DIVIDER_PERCENT);

  function syncDividerUi(): void {
    if (dividerPercentInput) {
      dividerPercentInput.value = String(activeDividerPercent);
    }

    if (dividerHeadOutput) {
      dividerHeadOutput.textContent = `头部区域：${activeDividerPercent}%`;
    }

    if (dividerBodyOutput) {
      dividerBodyOutput.textContent = `其他区域：${100 - activeDividerPercent}%`;
    }
  }
```

Call `syncDividerUi()` from `syncSettingsUi()`, persist the field, and reset it.

```ts
function persistPreferences(): void {
  savePetPreferences(preferencesStorage, {
    petScale: savedPetScale,
    restConfig: activeRestConfig,
    appearanceSources: activeAppearanceSources,
    dividerPercent: activeDividerPercent,
  });
}

function resetLocalSettingsState(): void {
  activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
  activeAppearanceSources = {};
  currentAppearancePreviewSources = { ...initialAppearancePreviewSources };
  activeDividerPercent = DEFAULT_DIVIDER_PERCENT;
  persistPreferences();
  syncSettingsUi();
}
```

Make local settings actually persist on change and keep their live runtime updates.

```ts
function persistLocalSettings(): void {
  persistPreferences();
}

dividerPercentInput?.addEventListener('input', () => {
  activeDividerPercent = clampDividerPercent(Number(dividerPercentInput.value));
  syncSettingsUi();
  persistLocalSettings();
});

idleRestDelayInput?.addEventListener('input', () => {
  updateRestConfig({ idleRestDelayMs: clampIdleRestDelayMs(Number(idleRestDelayInput.value)) });
  persistLocalSettings();
});

restDurationInput?.addEventListener('input', () => {
  updateRestConfig({ restDurationMs: clampRestDurationMs(Number(restDurationInput.value)) });
  persistLocalSettings();
});
```

Inside the appearance handlers, persist after updating the active source.

```ts
async function handleAppearanceInputChange(slot: PetVisualSlot): Promise<void> {
  // ...existing file read logic...
  syncSettingsUi();
  applyAppearanceSource?.(slot, dataUrl);
  persistLocalSettings();
}

function handleAppearanceReset(slot: PetVisualSlot): void {
  // ...existing reset logic...
  syncSettingsUi();
  applyAppearanceSource?.(slot, null);
  persistLocalSettings();
}
```

- [ ] **Step 4: Re-run the control-surface tests**

Run: `npx vitest run src/pet-control-surface.test.ts`

Expected: PASS with the local settings panel updating live labels, persisting the divider value on input, and resetting to default.

## Task 4: Wire the local settings panel into the main pet app

**Files:**
- Modify: `src/pet-app.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Write failing app-integration tests**

Replace the old console-window test in `src/pet-app.test.ts` with this local-panel test.

```ts
it('opens the local settings panel from the custom menu instead of the console window', async () => {
  const root = document.createElement('div');

  await mountPetApp(root, {
    appearance: createTestAppearance(),
    storage: createStorageStub(),
    windowController: createWindowControllerSpy(),
  });

  openSettingsConsole(root);

  expect(openPetConsoleWindowMock).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLElement>('.pet-settings-panel')?.hidden).toBe(false);
});
```

Add a saved-preference regression test.

```ts
it('renders the saved divider percentage in the local settings panel', async () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    dividerPercent: 35,
  });

  await mountPetApp(root, {
    appearance: createTestAppearance(),
    storage,
    windowController: createWindowControllerSpy(),
  });

  openSettingsConsole(root);

  expect(root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]')?.value).toBe('35');
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]')?.textContent).toBe('头部区域：35%');
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]')?.textContent).toBe('其他区域：65%');
});
```

- [ ] **Step 2: Run the app test file to verify it fails**

Run: `npx vitest run src/pet-app.test.ts`

Expected: FAIL because `mountPetApp()` does not pass `settingsUi` into `renderPetStage()` and does not wire local settings elements into `createPetControlSurface()`.

- [ ] **Step 3: Implement the app wiring**

Update the initial `renderPetStage()` call in `src/pet-app.ts`.

```ts
  root.innerHTML = renderPetStage({
    visualSnapshot: createPetStageVisualSnapshot({
      mode: state.mode,
      frontAssetSrc: initialAsset.src,
      backAssetSrc: initialAsset.src,
    }),
    petScale: initialPetScale,
    resizeUi: {
      isMenuOpen: false,
      menuX: 0,
      menuY: 0,
      isEditing: false,
      scaleLabel: '100%',
    },
    settingsUi: {
      isOpen: false,
      idleRestDelayMs: initialPreferences.restConfig.idleRestDelayMs,
      restDurationMs: initialPreferences.restConfig.restDurationMs,
      dividerPercent: initialPreferences.dividerPercent,
      appearancePreviewSources: {
        idle: resolveAssetForSlot(activeAppearance, 'idle').src,
        working: resolveAssetForSlot(activeAppearance, 'working').src,
        'rest-phone': resolveAssetForSlot(activeAppearance, 'rest-phone').src,
        'rest-tiptoe': resolveAssetForSlot(activeAppearance, 'rest-tiptoe').src,
      },
      customizedSlots: Object.fromEntries(
        Object.keys(initialPreferences.appearanceSources).map((slot) => [slot, true]),
      ),
    },
  });
```

Query and validate the local settings nodes.

```ts
  const settingsPanel = root.querySelector<HTMLElement>('.pet-settings-panel');
  const closeSettingsAction = root.querySelector<HTMLElement>('[data-action="close-settings"]');
  const resetSettingsAction = root.querySelector<HTMLElement>('[data-action="reset-settings"]');
  const idleRestDelayInput = root.querySelector<HTMLInputElement>('[data-setting="idle-rest-delay"]');
  const idleRestDelayOutput = root.querySelector<HTMLOutputElement>('[data-setting-output="idle-rest-delay"]');
  const restDurationInput = root.querySelector<HTMLInputElement>('[data-setting="rest-duration"]');
  const restDurationOutput = root.querySelector<HTMLOutputElement>('[data-setting-output="rest-duration"]');
  const dividerPercentInput = root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]');
  const dividerHeadOutput = root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]');
  const dividerBodyOutput = root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]');
```

Pass the local settings elements into `createPetControlSurface()` and remove the `openSettingsWindow()` fallback from this path.

```ts
  const controlSurface = createPetControlSurface({
    card: mountedCard,
    contextMenu: mountedContextMenu,
    resizeAction: mountedResizeAction,
    settingsAction: mountedSettingsAction,
    closeWindowAction: mountedCloseWindowAction,
    resizeOverlay: mountedResizeOverlay,
    resizeScaleLabel,
    saveResizeAction: mountedSaveResizeAction,
    cancelResizeAction: mountedCancelResizeAction,
    resizeHandles: mountedResizeHandles,
    settingsPanel,
    closeSettingsAction,
    resetSettingsAction,
    idleRestDelayInput,
    idleRestDelayOutput,
    restDurationInput,
    restDurationOutput,
    dividerPercentInput,
    dividerHeadOutput,
    dividerBodyOutput,
    initialPetScale,
    initialRestConfig: initialPreferences.restConfig,
    initialAppearanceSources: initialPreferences.appearanceSources,
    initialAppearancePreviewSources: {
      idle: resolveAssetForSlot(activeAppearance, 'idle').src,
      working: resolveAssetForSlot(activeAppearance, 'working').src,
      'rest-phone': resolveAssetForSlot(activeAppearance, 'rest-phone').src,
      'rest-tiptoe': resolveAssetForSlot(activeAppearance, 'rest-tiptoe').src,
    },
    initialDividerPercent: initialPreferences.dividerPercent,
    maxPetScale,
    preferencesStorage,
    windowController,
    applyPetScale,
    syncWindowLayout,
    applyRestConfig(restConfig) {
      void runtime.dispatch({ type: 'update-rest-config', restConfig });
    },
    applyAppearanceSource(slot, source) {
      const nextAppearanceSources = source
        ? { ...loadPetPreferences(preferencesStorage).appearanceSources, [slot]: source }
        : Object.fromEntries(
          Object.entries(loadPetPreferences(preferencesStorage).appearanceSources).filter(([currentSlot]) => currentSlot !== slot),
        ) as Partial<Record<PetVisualSlot, string>>;

      activeAppearance = applySavedAppearanceSources(appearance, nextAppearanceSources);
      void runtime.dispatch({ type: 'update-appearance', appearance: activeAppearance });
      refreshVisualBounds(currentMode);
    },
    dispatchRuntimeCommand(command) {
      void runtime.dispatch(command);
    },
  });
```

- [ ] **Step 4: Re-run the app tests**

Run: `npx vitest run src/pet-app.test.ts`

Expected: PASS with the settings action opening the local panel and the saved divider percentage rendered correctly.

## Task 5: Full verification

**Files:**
- Modify: none
- Test: `src/pet-preferences.test.ts`, `src/pet-stage.test.ts`, `src/pet-control-surface.test.ts`, `src/pet-app.test.ts`

- [ ] **Step 1: Run the focused test cluster**

Run: `npx vitest run src/pet-preferences.test.ts src/pet-stage.test.ts src/pet-control-surface.test.ts src/pet-app.test.ts`

Expected: PASS with all divider-adjustment and local-settings integration tests green.

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 3: Run the production build**

Run: `npm run build`

Expected: PASS with `tsc && vite build` completing successfully.

- [ ] **Step 4: Manual QA in the main pet window**

Run: `npm run dev`

Then verify these behaviors manually in the browser app:

```text
1. Right-click the pet and choose “设置”.
2. Confirm the local settings panel opens inside the stage.
3. Confirm the “分割线调整” section appears between “摸鱼节奏” and “角色素材”.
4. Drag the slider to 35 and confirm the labels show “头部区域：35%” and “其他区域：65%”.
5. Reload the page and confirm the slider still shows 35.
6. Click “恢复全部默认” and confirm the slider and labels return to 50/50.
```

Expected: All manual checks pass, and no console errors appear.

## Notes

- Do **not** modify `src/pet-console-app.ts` or the console window navigation for this feature.
- Do **not** hook `dividerPercent` into runtime hit testing, rendering, or geometry logic in this change.
- Do **not** create git commits unless the user explicitly asks for them.
