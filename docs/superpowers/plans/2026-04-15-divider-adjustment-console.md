# Divider Adjustment Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore the pet menu’s 设置 action to open the standalone console and add a new console sidebar section for divider adjustment with a persisted single-slider percentage UI.

**Architecture:** Re-route the main-window settings action back to `openPetConsoleWindow()`, keep the embedded stage settings panel out of the primary settings path, and extend `mountPetConsoleApp()` with a new `divider` section driven by the existing `dividerPercent` preference. The console remains the only user-facing surface for divider adjustment, while persistence continues to flow through `src/pet-preferences.ts` without any runtime divider behavior changes.

**Tech Stack:** Vanilla TypeScript, template-string DOM rendering, Vitest, jsdom, existing Tauri console-window wrapper

---

## File Structure

- Modify: `src/pet-control-surface.ts`
  - Change settings-click behavior so the console opener takes priority over the embedded local panel
- Modify: `src/pet-control-surface.test.ts`
  - Replace embedded-settings-primary assertions with console-opening assertions
- Modify: `src/pet-app.ts`
  - Stop wiring the embedded settings panel as the primary menu settings destination
  - Pass `openSettingsWindow` using `openPetConsoleWindow()`
- Modify: `src/pet-app.test.ts`
  - Flip the current regression tests so settings opens the console again
  - Remove app-level divider assertions that belong to the embedded panel path
- Modify: `src/pet-console-app.ts`
  - Add `divider` to `PET_CONSOLE_SECTIONS`
  - Render the new divider page and overview card
  - Bind the slider, derived labels, storage write path, and rerender persistence
- Modify: `src/pet-console-app.test.ts`
  - Update the sidebar count/order expectations
  - Add tests for divider page rendering, live updates, and persisted reload
- Modify: `src/pet-console-window.test.ts`
  - Keep existing window-opening behavior tests intact unless a small assertion update is needed for restored entry flow coverage
- Verify: `src/pet-preferences.ts`, `src/pet-preferences.test.ts`
  - No new schema work expected, but reuse `dividerPercent` and its defaults/clamping exactly as-is

## Task 1: Restore settings action to open the console

**Files:**
- Modify: `src/pet-control-surface.ts`
- Modify: `src/pet-app.ts`
- Test: `src/pet-control-surface.test.ts`
- Test: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing settings-entry tests**

Update `src/pet-control-surface.test.ts` by replacing the local-settings-primary assertion with this test:

```ts
it('opens the console window from the context menu settings action even when a local settings panel exists', () => {
  const elements = createElements();
  const openSettingsWindow = vi.fn();

  const controlSurface = createPetControlSurface({
    ...elements,
    initialPetScale: 1,
    preferencesStorage: createStorageStub(),
    windowController: createWindowControllerSpy(),
    applyPetScale() {},
    openSettingsWindow,
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(openSettingsWindow).toHaveBeenCalledTimes(1);
  expect(elements.settingsPanel.hidden).toBe(true);
});
```

Update `src/pet-app.test.ts` by replacing the embedded-panel test with:

```ts
it('opens the control console from the custom menu settings action', async () => {
  const root = document.createElement('div');

  await mountPetApp(root, {
    appearance: createTestAppearance(),
    storage: createStorageStub(),
    windowController: createWindowControllerSpy(),
  });

  openSettingsConsole(root);

  expect(openPetConsoleWindowMock).toHaveBeenCalledTimes(1);
  expect(root.querySelector<HTMLElement>('.pet-settings-panel')?.hidden).toBe(true);
});
```

Delete the current app-level test that asserts divider values inside the embedded settings panel on mount, because divider adjustment is moving into the console.

- [ ] **Step 2: Run the two test files to verify they fail**

Run: `npx vitest run src/pet-control-surface.test.ts src/pet-app.test.ts`

Expected: FAIL because the current code still opens the embedded panel instead of the console and still exposes embedded-panel divider assertions in `pet-app.test.ts`.

- [ ] **Step 3: Implement the minimal settings-entry fix**

In `src/pet-control-surface.ts`, change `handleSettingsAction()` so it prefers `openSettingsWindow` when available.

```ts
function handleSettingsAction(): void {
  if (openSettingsWindow) {
    closeContextMenu();
    void openSettingsWindow();
    return;
  }

  if (settingsPanel) {
    openLocalSettingsPanel();
  }
}
```

In `src/pet-app.ts`, import `openPetConsoleWindow` and pass it into `createPetControlSurface()`.

```ts
import { openPetConsoleWindow } from './pet-console-window';
```

```ts
    openSettingsWindow() {
      return openPetConsoleWindow();
    },
```

Do **not** remove the embedded settings panel markup in this task; only stop using it as the default settings destination.

- [ ] **Step 4: Re-run the settings-entry tests**

Run: `npx vitest run src/pet-control-surface.test.ts src/pet-app.test.ts`

Expected: PASS with the settings action opening the console path again and no app-level embedded divider expectations remaining.

## Task 2: Add the divider section to console navigation and overview

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing console-navigation test**

Replace the first test in `src/pet-console-app.test.ts` with this version:

```ts
it('defaults to the overview dashboard with exactly four navigation sections including divider adjustment', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1.5,
    restConfig: {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    },
    appearanceSources: {
      idle: 'data:image/png;base64,idle',
    },
    dividerPercent: 50,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  const navItems = Array.from(root.querySelectorAll<HTMLElement>('[data-console-nav]'));

  expect(navItems).toHaveLength(4);
  expect(
    navItems.map((item) => item.querySelector('[data-console-nav-label]')?.textContent?.trim()),
  ).toEqual(['概览', '图片管理', '参数管理', '分割线调整']);
  expect(root.querySelectorAll('[data-console-entry]')).toHaveLength(4);
  expect(root.textContent).toContain('分割线调整');
});
```

- [ ] **Step 2: Run the console test file to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because the console still only defines three sections.

- [ ] **Step 3: Implement the console registry and overview changes**

In `src/pet-console-app.ts`, extend the section registry.

```ts
const PET_CONSOLE_SECTIONS = [
  { id: 'overview', title: '概览', eyebrow: 'Home' },
  { id: 'assets', title: '图片管理', eyebrow: 'Assets' },
  { id: 'parameters', title: '参数管理', eyebrow: 'Runtime' },
  { id: 'divider', title: '分割线调整', eyebrow: 'Settings' },
] as const;
```

Update the overview-card description/meta branches so `divider` renders its own copy.

```ts
<p>${
  section.id === 'overview'
    ? '回到控制台首页，快速查看入口与当前状态。'
    : section.id === 'assets'
      ? '上传、预览并按槽位恢复默认素材。'
      : section.id === 'parameters'
        ? '调整休息节奏，并恢复整套默认配置。'
        : '设置桌宠头部与其他区域的分界比例。'
}</p>
```

Introduce a `dividerPercent` parameter in `renderConsoleMarkup()` and use it in the overview-card meta branch:

```ts
: section.id === 'divider'
  ? `Head ${dividerPercent}% · Other ${100 - dividerPercent}%`
```

- [ ] **Step 4: Re-run the console test file**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS for the updated four-item sidebar/overview assertion while existing assets/parameters tests still compile.

## Task 3: Implement the divider page and persistence inside the console

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing divider-page tests**

Add these two tests to `src/pet-console-app.test.ts`.

```ts
it('switches to the divider page and renders the persisted divider percentage', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    dividerPercent: 35,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

  expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
  expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
  expect(root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]')?.value).toBe('35');
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]')?.textContent).toBe('头部区域：35%');
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]')?.textContent).toBe('其他区域：65%');
});
```

```ts
it('persists divider changes and keeps the divider page active after rerender', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

  const input = root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]');

  if (!input) {
    throw new Error('Expected divider slider to mount');
  }

  input.value = '35';
  input.dispatchEvent(new Event('input', { bubbles: true }));

  expect(loadPetPreferences(storage).dividerPercent).toBe(35);
  expect(root.querySelector('[data-console-nav="divider"]')?.getAttribute('aria-current')).toBe('page');
  expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]')?.textContent).toBe('头部区域：35%');
  expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]')?.textContent).toBe('其他区域：65%');
});
```

- [ ] **Step 2: Run the console test file to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL because no divider console panel or slider currently exists.

- [ ] **Step 3: Implement the divider panel in `src/pet-console-app.ts`**

Import and use `clampDividerPercent`.

```ts
import {
  clampDividerPercent,
  clampIdleRestDelayMs,
  clampRestDurationMs,
  loadPetPreferences,
  PREFERENCES_KEY,
  savePetPreferences,
} from './pet-preferences';
```

Extend `renderConsoleMarkup()` to accept `dividerPercent: number`.

```ts
function renderConsoleMarkup({
  petScale,
  idleRestDelayMs,
  restDurationMs,
  dividerPercent,
  appearance,
  appearanceSources,
  activeSection,
}: {
  petScale: number;
  idleRestDelayMs: number;
  restDurationMs: number;
  dividerPercent: number;
  appearance: PetAppearanceConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  activeSection: PetConsoleSection;
}): string {
```

Add a divider branch to `panelMarkup`.

```ts
: activeSection === 'divider'
  ? `
    <section class="pet-console-panel" data-console-panel="divider">
      <div class="pet-console-section__header">
        <div class="pet-console-section__heading">
          <p class="pet-console-section__eyebrow">Settings</p>
          <h2>分割线调整</h2>
          <p class="pet-console-section__caption">定义桌宠头部与其他区域的分界比例。当前仅保存本地设置，暂未接入其他逻辑。</p>
        </div>
      </div>
      <div class="pet-console-slider-grid">
        <label class="pet-console-field" for="console-divider-percent">
          <div class="pet-console-field__header">
            <span class="pet-console-field__title">分割线位置</span>
            <output data-setting-output="divider-head">头部区域：${dividerPercent}%</output>
          </div>
          <input id="console-divider-percent" data-setting="divider-percent" type="range" min="0" max="100" step="1" value="${dividerPercent}" />
          <span class="pet-console-field__hint">其他区域：${100 - dividerPercent}%</span>
          <output data-setting-output="divider-body">其他区域：${100 - dividerPercent}%</output>
        </label>
      </div>
    </section>
  `.trim()
```

In `mountPetConsoleApp()`, keep `activeSection` through rerenders and add divider state:

```ts
  let dividerPercent = preferences.dividerPercent;
```

When rendering:

```ts
    dividerPercent,
```

In the shared input handler branch, add:

```ts
  const dividerInput = root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]');
  dividerInput?.addEventListener('input', () => {
    const nextPreferences = loadPetPreferences(preferencesStorage);
    const nextDividerPercent = clampDividerPercent(Number(dividerInput.value));
    savePetPreferences(preferencesStorage, {
      ...nextPreferences,
      dividerPercent: nextDividerPercent,
    });
    dividerPercent = nextDividerPercent;
    render();
  });
```

Use a dedicated helper if the file already centralizes rerender wiring; keep it minimal and consistent with the existing slider flow.

- [ ] **Step 4: Re-run the console test file**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS with the divider page rendering, persisting, and staying active after rerender.

## Task 4: Verify restored console entry and divider console flow end to end

**Files:**
- Modify: none
- Test: `src/pet-control-surface.test.ts`, `src/pet-app.test.ts`, `src/pet-console-app.test.ts`, `src/pet-console-window.test.ts`

- [ ] **Step 1: Run the focused regression cluster**

Run: `npx vitest run src/pet-control-surface.test.ts src/pet-app.test.ts src/pet-console-app.test.ts src/pet-console-window.test.ts src/pet-preferences.test.ts`

Expected: PASS with restored console-opening behavior and the new divider console section.

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: PASS except for any explicitly pre-existing unrelated baseline failures already known before this work. If any new failure appears in console/app files, treat it as blocking and fix it.

- [ ] **Step 3: Run the production build**

Run: `npm run build`

Expected: PASS with `tsc && vite build` completing successfully.

- [ ] **Step 4: Manual QA in the app and console**

Run: `npm run dev`

Then verify these behaviors manually:

```text
1. Right-click the pet and choose “设置”.
2. Confirm the standalone console window opens (or focuses) at ?view=console.
3. Confirm the sidebar now shows 4 items, including “分割线调整”.
4. Click “分割线调整” and confirm the dedicated page appears.
5. Drag the slider to 35 and confirm the page shows “头部区域：35%” and “其他区域：65%”.
6. Reload the console and confirm the slider still shows 35.
7. Confirm the pet runtime behavior does not change just from adjusting this setting.
```

Expected: All checks pass, and the feature is only a console-local settings surface with persisted state.

## Notes

- Do **not** reintroduce the embedded stage settings panel as the primary home for divider adjustment.
- Do **not** add divider controls to the `parameters` page; keep it a separate console section.
- Do **not** add runtime divider logic, hit-testing changes, or rendering changes in this implementation.
- Do **not** create git commits unless the user explicitly asks for them.
