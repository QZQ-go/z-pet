# Control Panel UI Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the standalone control panel into a calmer Apple-leaning settings surface with a quiet sidebar, summary-first sections, and progressive disclosure for lower-frequency controls.

**Architecture:** Keep the existing control-surface boundary intact by preserving `src/pet-console-app.ts` as the console entry and `src/styles.css` as the styling layer, but replace the current split-workspace/card-wall markup with a single-column content flow plus lightweight section navigation. Preserve persisted behavior and section routing while introducing new structural primitives (`summary`, `section-group`, `details`-based advanced blocks) that can absorb future sections without reintroducing high-density cards.

**Tech Stack:** Vanilla TypeScript, DOM string rendering, CSS, Vitest, Vite build.

---

## File Structure

- **Modify:** `src/pet-console-app.ts`
  - Replace the current overview-card/workspace markup with summary-first section markup.
  - Keep persisted section switching and preference syncing intact.
  - Introduce explicit testable hooks for summary rows and advanced disclosure blocks.
- **Modify:** `src/styles.css`
  - Replace the Cursor-heavy console tokens and card treatments with lighter Apple-leaning console tokens and layout rules.
  - Add section-summary, overview, action-row, and advanced disclosure classes.
- **Modify:** `src/pet-console-app.test.ts`
  - Update expectations from “overview dashboard” to the new summary-first layout.
  - Add regression coverage for advanced disclosure and quieter section structure.
- **Modify:** `src/styles.test.ts`
  - Replace Cursor-themed console assertions with the new light/neutral console contract.

## Task 1: Pin the new information architecture in tests first

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing overview-structure test**

```ts
it('renders a summary-first overview with lightweight navigation and no overview card grid', () => {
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

  expect(root.querySelectorAll('[data-console-nav]')).toHaveLength(4);
  expect(root.querySelector('[data-console-panel="overview"]')).not.toBeNull();
  expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
  expect(root.querySelectorAll('[data-console-summary-row]')).toHaveLength(4);
  expect(root.querySelector('[data-console-overview-grid]')).toBeNull();
  expect(root.textContent).toContain('Control Panel');
});
```

- [ ] **Step 2: Write the failing progressive-disclosure test for rhythm and advanced controls**

```ts
it('shows rhythm controls first and keeps advanced actions inside collapsed details', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

  expect(root.querySelector('[data-console-panel="parameters"]')).not.toBeNull();
  expect(root.querySelector('[data-console-primary-controls="parameters"]')).not.toBeNull();

  const advanced = root.querySelector<HTMLDetailsElement>('[data-console-advanced="parameters"]');
  expect(advanced).not.toBeNull();
  expect(advanced?.open).toBe(false);
  expect(advanced?.querySelector('[data-action="reset-all"]')).not.toBeNull();
});
```

- [ ] **Step 3: Run the targeted console tests to verify they fail for the right reason**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: FAIL with missing selectors like `data-console-summary`, `data-console-summary-row`, or `data-console-advanced` because the old console still renders overview cards and exposed controls directly.

- [ ] **Step 4: Add the divider demotion expectation in the same test file**

```ts
it('renders the divider section as an advanced settings panel with persisted values', () => {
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
  expect(root.querySelector('[data-console-panel-tone="advanced"]')).not.toBeNull();
  expect(root.querySelector('[data-setting-output="divider-head"]')?.textContent).toBe('头部区域：35%');
});
```

- [ ] **Step 5: Commit the test contract changes**

```bash
git add src/pet-console-app.test.ts
git commit -m "test: pin minimal control panel layout"
```

## Task 2: Restructure `pet-console-app.ts` around summary-first sections

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Replace the section metadata and overview copy model**

```ts
const PET_CONSOLE_SECTIONS = [
  {
    id: 'overview',
    title: '概览',
    eyebrow: 'Overview',
    summary: '当前状态、覆盖情况与关键入口。',
  },
  {
    id: 'assets',
    title: '图片管理',
    eyebrow: 'Assets',
    summary: '管理素材覆盖与恢复默认。',
  },
  {
    id: 'parameters',
    title: '节奏控制',
    eyebrow: 'Rhythm',
    summary: '调整待机与摸鱼节奏。',
  },
  {
    id: 'divider',
    title: '高级设置',
    eyebrow: 'Advanced',
    summary: '低频技术项与分割线调整。',
  },
] as const;
```

- [ ] **Step 2: Replace the current overview-card panel with summary hero + summary rows**

```ts
const overviewMarkup = `
  <section class="pet-console-panel pet-console-panel--overview" data-console-panel="overview">
    <div class="pet-console-summary-hero" data-console-summary="hero">
      <p class="pet-console-section__eyebrow">Overview</p>
      <h2>Control Panel</h2>
      <p class="pet-console-section__caption">先看当前状态，再进入图片、节奏或高级设置。</p>
    </div>
    <div class="pet-console-summary-list" aria-label="Current configuration summary">
      ${PET_CONSOLE_SECTIONS.map(
        (section) => `
          <button
            class="pet-console-summary-row"
            type="button"
            data-console-target="${section.id}"
            data-console-summary-row
          >
            <span>
              <strong>${section.title}</strong>
              <small>${section.summary}</small>
            </span>
            <span class="pet-console-summary-row__meta">${section.id === 'assets'
              ? overrideSummary
              : section.id === 'parameters'
                ? `Idle ${formatDuration(idleRestDelayMs)} · Break ${formatDuration(restDurationMs)}`
                : section.id === 'divider'
                  ? `Head ${dividerPercent}% · Other ${100 - dividerPercent}%`
                  : `Scale ${petScale.toFixed(2)}x`}</span>
          </button>
        `,
      ).join('')}
    </div>
  </section>
`.trim();
```

- [ ] **Step 3: Simplify the sidebar into a quiet locator instead of a highlighted workspace rail**

```ts
<aside class="pet-console-sidebar">
  <div class="pet-console-sidebar__intro">
    <p class="pet-console-sidebar__eyebrow">z-pet</p>
    <h1 class="pet-console-sidebar__title">Control Panel</h1>
    <p class="pet-console-sidebar__lead">轻量导航，只负责在各设置区之间跳转。</p>
  </div>
  <nav class="pet-console-nav" aria-label="Control panel sections">
    ${PET_CONSOLE_SECTIONS.map(
      (section) => `
        <button
          class="pet-console-nav__action"
          type="button"
          data-console-nav="${section.id}"
          data-console-target="${section.id}"
          aria-current="${activeSection === section.id ? 'page' : 'false'}"
        >
          <span data-console-nav-label>${section.title}</span>
        </button>
      `,
    ).join('')}
  </nav>
</aside>
```

- [ ] **Step 4: Run the console test file and make the overview/navigation contract pass**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS for the new overview structure assertions while any remaining failures point to the still-old assets/parameters/divider markup.

- [ ] **Step 5: Commit the summary-first markup refactor**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "refactor: simplify control panel information architecture"
```

## Task 3: Add progressive disclosure to assets, rhythm, and advanced settings

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Group the rhythm section into primary controls plus advanced details**

```ts
<section class="pet-console-panel" data-console-panel="parameters">
  <div class="pet-console-section__header">
    <div class="pet-console-section__heading">
      <p class="pet-console-section__eyebrow">Rhythm</p>
      <h2>节奏控制</h2>
      <p class="pet-console-section__caption">优先展示最常调整的两个节奏控制项。</p>
    </div>
  </div>
  <div class="pet-console-section-summary">
    <p>当前节奏：待机 ${formatDuration(idleRestDelayMs)}，摸鱼 ${formatDuration(restDurationMs)}。</p>
  </div>
  <div class="pet-console-slider-grid" data-console-primary-controls="parameters">
    <label class="pet-console-field" for="console-idle-rest-delay">
      <div class="pet-console-field__header">
        <span class="pet-console-field__title">空闲切换频率</span>
        <output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
      </div>
      <input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
      <span class="pet-console-field__hint">控制桌宠从待机切换到休息循环的节奏。</span>
    </label>
    <label class="pet-console-field" for="console-rest-duration">
      <div class="pet-console-field__header">
        <span class="pet-console-field__title">摸鱼停留时长</span>
        <output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
      </div>
      <input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
      <span class="pet-console-field__hint">决定每次摸鱼动作维持多久后再回到待机姿态。</span>
    </label>
  </div>
  <details class="pet-console-advanced" data-console-advanced="parameters">
    <summary>高级操作</summary>
    <div class="pet-console-action-row">
      <button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
    </div>
  </details>
</section>
```

- [ ] **Step 2: Demote the divider page into an explicit advanced tone and keep its persisted slider behavior**

```ts
<section class="pet-console-panel pet-console-panel--advanced" data-console-panel="divider" data-console-panel-tone="advanced">
  <div class="pet-console-section__header">
    <div class="pet-console-section__heading">
      <p class="pet-console-section__eyebrow">Advanced</p>
      <h2>分割线调整</h2>
      <p class="pet-console-section__caption">低频设置，保留入口但降低默认视觉权重。</p>
    </div>
  </div>
  <div class="pet-console-section-summary">
    <p>当前分界：头部 ${dividerPercent}% ，其他区域 ${100 - dividerPercent}% 。</p>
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
```

- [ ] **Step 3: Add an assets summary row before the asset grid and keep uploads/resets intact**

```ts
<section class="pet-console-panel" data-console-panel="assets">
  <div class="pet-console-section__header">
    <div class="pet-console-section__heading">
      <p class="pet-console-section__eyebrow">Assets</p>
      <h2>图片管理</h2>
      <p class="pet-console-section__caption">先看当前覆盖情况，再处理单个素材槽位。</p>
    </div>
  </div>
  <div class="pet-console-section-summary">
    <p>${overrideSummary}</p>
  </div>
  <div class="pet-console-asset-grid">
    ${PET_VISUAL_SLOTS.map(
      ({ slot, title, description }) => `
        <article class="pet-console-asset-card">
          <div class="pet-console-asset-card__preview-wrap">
            <p class="pet-console-asset-card__preview-label">Preview</p>
            <img class="pet-console-asset-card__preview" data-settings-preview="${slot}" src="${resolveAssetForSlot(appearance, slot).src}" alt="${title}" />
          </div>
          <div class="pet-console-asset-card__body">
            <div class="pet-console-asset-card__copy">
              <div class="pet-console-asset-card__copy-head">
                <h3>${title}</h3>
                <strong data-settings-status="${slot}">${appearanceSources[slot] ? 'Custom' : 'Default'}</strong>
              </div>
              <p>${description}</p>
            </div>
            <div class="pet-console-asset-card__actions">
              <label class="pet-console-button pet-console-button--primary">
                <span>导入图片</span>
                <input data-settings-input="${slot}" type="file" accept="image/*" />
              </label>
              <button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-asset" data-slot="${slot}"${appearanceSources[slot] ? '' : ' disabled'}>恢复默认</button>
            </div>
          </div>
        </article>
      `,
    ).join('')}
  </div>
</section>
```

- [ ] **Step 4: Run the console tests again to verify interaction behavior still passes after the markup moves**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS including navigation, slider persistence, divider persistence, and asset upload behavior.

- [ ] **Step 5: Commit the progressive-disclosure behavior changes**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "refactor: add progressive disclosure to control panel sections"
```

## Task 4: Rewrite the console CSS contract to match the approved visual system

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Replace the console tokens with lighter Apple-leaning values**

```css
.pet-console-shell {
  --pet-console-bg: #f5f5f7;
  --pet-console-sidebar-bg: #fbfbfd;
  --pet-console-surface: #ffffff;
  --pet-console-surface-strong: #ededf2;
  --pet-console-surface-soft: #f5f5f7;
  --pet-console-border: rgba(29, 29, 31, 0.08);
  --pet-console-border-strong: rgba(29, 29, 31, 0.14);
  --pet-console-text: #1d1d1f;
  --pet-console-muted: rgba(29, 29, 31, 0.68);
  --pet-console-subtle: rgba(29, 29, 31, 0.48);
  --pet-console-accent: #0071e3;
  --pet-console-hover: #0066cc;
  --pet-console-shadow: rgba(0, 0, 0, 0.08) 0 12px 32px;
  --pet-console-font-display: 'SF Pro Display', 'SF Pro Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --pet-console-font-body: 'SF Pro Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --pet-console-font-mono: 'SFMono-Regular', Menlo, Monaco, Consolas, monospace;
  --pet-console-font-ui: 'SF Pro Text', -apple-system, BlinkMacSystemFont, sans-serif;
}
```

- [ ] **Step 2: Remove the heavy card-wall treatments and add the new summary/advanced primitives**

```css
.pet-console-main {
  padding: 40px;
  gap: 24px;
}

.pet-console-panel {
  gap: 24px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.pet-console-summary-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 8px;
}

.pet-console-summary-list,
.pet-console-section-summary,
.pet-console-action-row,
.pet-console-advanced {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pet-console-summary-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 20px 0;
  border: 0;
  border-top: 1px solid var(--pet-console-border);
  background: transparent;
}
```

- [ ] **Step 3: Update the style test contract to assert the new visual direction instead of Cursor-era values**

```ts
it('styles the console as a quiet Apple-leaning settings surface', () => {
  expect(styles).toMatch(/--pet-console-bg:\s*#f5f5f7;/);
  expect(styles).toMatch(/--pet-console-sidebar-bg:\s*#fbfbfd;/);
  expect(styles).toMatch(/--pet-console-accent:\s*#0071e3;/);
  expect(styles).toMatch(/\.pet-console-shell\s*{[^}]*grid-template-columns:\s*220px\s+minmax\(0,\s*1fr\);/);
  expect(styles).toMatch(/\.pet-console-panel\s*{[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*box-shadow:\s*none;/);
  expect(styles).toMatch(/\.pet-console-summary-row\s*{[^}]*border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/);
  expect(styles).not.toMatch(/--pet-console-accent:\s*#f54e00;/);
});
```

- [ ] **Step 4: Run the style and console tests together to validate the structural and visual contract**

Run: `npx vitest run src/styles.test.ts src/pet-console-app.test.ts`

Expected: PASS with the updated console token assertions and DOM structure assertions.

- [ ] **Step 5: Commit the styling refactor**

```bash
git add src/styles.css src/styles.test.ts src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "feat: redesign control panel UI"
```

## Task 5: Full verification and cleanup

**Files:**
- Modify: `src/pet-console-app.ts` (only if verification reveals regressions)
- Modify: `src/styles.css` (only if verification reveals regressions)
- Test: `src/pet-console-app.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Run the focused verification suite**

Run: `npx vitest run src/pet-console-app.test.ts src/styles.test.ts`

Expected: PASS.

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 3: Run the production build**

Run: `npm run build`

Expected: PASS with `tsc && vite build` exiting 0.

- [ ] **Step 4: If verification uncovers regressions, fix only the affected console/layout code and re-run the same commands**

```ts
// Allowed fix scope during verification:
// - selectors and structure in src/pet-console-app.ts
// - console-specific rules in src/styles.css
// - matching assertions in src/pet-console-app.test.ts or src/styles.test.ts
```

- [ ] **Step 5: Commit the verified final state**

```bash
git add src/pet-console-app.ts src/styles.css src/pet-console-app.test.ts src/styles.test.ts
git commit -m "chore: verify control panel redesign"
```
