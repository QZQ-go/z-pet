# Desktop Pet Centered Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the desktop pet window from a bottom-anchored layout to a centered-layout contract with a 72px safe area, centered subject frame, and overlay/geometry logic that all share the same subject-frame coordinates.

**Architecture:** Keep the existing frontend structure, but introduce an explicit layout-contract layer in `pet-app.ts`/`pet-stage.ts`/`pet-window.ts` that computes a centered subject frame and safe-area-aware overlay anchors. Migrate geometry, hit-testing, drag affordances, and resize behavior to consume the same subject-frame rect instead of inferring pet position from bottom-aligned CSS.

**Tech Stack:** Vanilla TypeScript, Vitest with jsdom, Vite, existing Tauri frontend APIs.

---

## File Responsibilities

- `src/pet-stage.ts` — render the centered shell/stage/subject-frame structure and expose layout hooks needed by overlays
- `src/pet-stage.test.ts` — verify markup and inline style hooks for centered layout
- `src/styles.css` — implement the safe area, centered subject frame, and overlay anchoring styles
- `src/pet-app.ts` — compute centered layout metrics, apply layout CSS vars, and drive resize sync from the new contract
- `src/pet-app.test.ts` — verify centered layout behavior, overlay behavior, and resize sync expectations
- `src/pet-geometry.ts` — compute contained image rects relative to subject frame instead of bottom-aligned stage bounds
- `src/pet-hit-test.ts` — map viewport points into image pixels using subject-frame-aligned geometry
- `src/pet-hit-test.test.ts` — lock in the new centered geometry mapping
- `src/pet-control-surface.ts` — keep drag/resize/menu interactions stable when the pet is centered and stage whitespace changes
- `src/pet-control-surface.test.ts` — verify edit-mode UI and drag behavior still work under the new layout
- `src/pet-window.ts` — add a center-stable resize sync path for window resizing
- `src/pet-window.test.ts` — verify resize sync keeps the centered subject visually stable
- `src/styles.test.ts` — assert the new CSS contract for safe area, centered subject frame, and overlay placement

## Task 1: Add centered layout contract primitives

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing layout-contract tests**

```ts
it('computes a centered subject frame and 72px safe area for the default scale', () => {
  const layout = resolvePetLayoutContract(1, false);

  expect(layout.safeInsets).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
  expect(layout.windowSize).toEqual({ width: 464, height: 584 });
  expect(layout.subjectFrameSize).toEqual({ width: 320, height: 440 });
  expect(layout.subjectFrameOffset).toEqual({ x: 72, y: 72 });
});

it('adds edit-mode control allowance without moving the subject frame off center', () => {
  const layout = resolvePetLayoutContract(1, true);

  expect(layout.windowSize.height).toBeGreaterThan(584);
  expect(layout.subjectFrameOffset.x).toBe(72);
  expect(layout.subjectFrameCenter.x).toBe(layout.windowSize.width / 2);
  expect(layout.subjectFrameCenter.y).toBe(layout.windowSize.height / 2);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-app.test.ts`
Expected: FAIL because `resolvePetLayoutContract()` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
const PET_SAFE_INSET_PX = 72;
const PET_SUBJECT_BASE_WIDTH_PX = 320;
const PET_SUBJECT_BASE_HEIGHT_PX = 440;
const PET_EDIT_CONTROL_ALLOWANCE_PX = 44;

export interface PetLayoutContract {
  safeInsets: { top: number; right: number; bottom: number; left: number };
  subjectFrameSize: LogicalSizeValue;
  subjectFrameOffset: LogicalPointValue;
  subjectFrameCenter: LogicalPointValue;
  windowSize: LogicalSizeValue;
}

export function resolvePetLayoutContract(petScale: number, isEditing: boolean): PetLayoutContract {
  const subjectFrameSize = {
    width: Math.round(PET_SUBJECT_BASE_WIDTH_PX * petScale),
    height: Math.round(PET_SUBJECT_BASE_HEIGHT_PX * petScale),
  };

  const controlAllowance = isEditing ? PET_EDIT_CONTROL_ALLOWANCE_PX : 0;
  const windowSize = {
    width: subjectFrameSize.width + (PET_SAFE_INSET_PX * 2),
    height: subjectFrameSize.height + (PET_SAFE_INSET_PX * 2) + controlAllowance,
  };

  const subjectFrameOffset = {
    x: Math.round((windowSize.width - subjectFrameSize.width) / 2),
    y: Math.round((windowSize.height - subjectFrameSize.height) / 2),
  };

  return {
    safeInsets: { top: 72, right: 72, bottom: 72, left: 72 },
    subjectFrameSize,
    subjectFrameOffset,
    subjectFrameCenter: {
      x: subjectFrameOffset.x + (subjectFrameSize.width / 2),
      y: subjectFrameOffset.y + (subjectFrameSize.height / 2),
    },
    windowSize,
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-app.test.ts`
Expected: PASS for the new layout-contract cases.

## Task 2: Restructure stage markup around a centered subject frame

**Files:**
- Modify: `src/pet-stage.ts`
- Modify: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing markup tests**

```ts
it('renders a central stage and subject frame shell for the pet card', () => {
  const markup = renderPetStage({
    visualSnapshot: createPetStageVisualSnapshot({ mode: 'idle', frontAssetSrc: '/idle.png', backAssetSrc: '/idle.png' }),
    petScale: 1,
  });

  expect(markup).toContain('class="pet-central-stage"');
  expect(markup).toContain('class="pet-subject-frame"');
  expect(markup).toContain('data-pet-subject-frame');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-stage.test.ts`
Expected: FAIL because the new markup does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
return `
  <div class="pet-shell">
    <div class="pet-central-stage" data-pet-central-stage>
      <div class="pet-subject-frame" data-pet-subject-frame>
        <button class="${petCardClass}" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
          <div class="pet-card__flip-layer">
            <div class="pet-card__face pet-card__face--front pet-card__face--idle">
              <img class="pet-image pet-card__image pet-card__image--front" src="${visualSnapshot.frontAssetSrc}" alt="Desktop pet" draggable="false" />
            </div>
            <div class="pet-card__face pet-card__face--back pet-card__face--working">
              <img class="pet-image pet-card__image pet-card__image--back" src="${visualSnapshot.backAssetSrc}" alt="Desktop pet" draggable="false" />
            </div>
          </div>
        </button>
      </div>
      <div class="pet-resize-overlay"${isEditing ? '' : ' hidden'}>
        <div class="pet-visual-frame"></div>
        <div class="pet-resize-actions">
          <div class="pet-resize-scale-label" data-resize-scale-label>${scaleLabel}</div>
          <button class="pet-resize-action" type="button" data-action="save-resize">保存</button>
          <button class="pet-resize-action" type="button" data-action="cancel-resize">取消</button>
        </div>
      </div>
    </div>
  </div>
`.trim();
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-stage.test.ts`
Expected: PASS.

## Task 3: Replace bottom-aligned CSS with safe-area-centered layout styles

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Write the failing CSS assertions**

```ts
it('defines a 72px safe area and centers the subject frame', () => {
  expect(styles).toMatch(/--pet-safe-inset:
\s*72px;/);
  expect(styles).toMatch(/\.pet-central-stage\s*{[\s\S]*display:\s*grid;[\s\S]*place-items:\s*center;/);
  expect(styles).toMatch(/\.pet-subject-frame\s*{[\s\S]*position:\s*relative;[\s\S]*width:\s*calc\(320px\s*\*\s*var\(--pet-scale\)\);/);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/styles.test.ts`
Expected: FAIL because the new centered layout rules are absent.

- [ ] **Step 3: Write the minimal implementation**

```css
:root {
  --pet-safe-inset: 72px;
  --pet-subject-base-width: 320px;
  --pet-subject-base-height: 440px;
}

.pet-shell {
  position: relative;
  width: 100%;
  height: 100%;
  padding: var(--pet-safe-inset);
  display: grid;
  place-items: center;
}

.pet-central-stage {
  position: relative;
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}

.pet-subject-frame {
  position: relative;
  width: calc(var(--pet-subject-base-width) * var(--pet-scale));
  height: calc(var(--pet-subject-base-height) * var(--pet-scale));
}

.pet-card__face,
.pet-image {
  align-items: center;
  object-position: center center;
  transform-origin: center center;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/styles.test.ts`
Expected: PASS.

## Task 4: Move geometry mapping from bottom alignment to subject-frame alignment

**Files:**
- Modify: `src/pet-geometry.ts`
- Modify: `src/pet-hit-test.ts`
- Modify: `src/pet-hit-test.test.ts`

- [ ] **Step 1: Write the failing hit-test geometry tests**

```ts
it('maps a viewport point to the correct source pixel in a centered contained image', () => {
  const pixel = mapViewportPointToImagePixel({ x: 50, y: 100 }, {
    left: 0,
    top: 0,
    width: 100,
    height: 200,
    right: 100,
    bottom: 200,
  }, {
    width: 100,
    height: 100,
  });

  expect(pixel).toEqual({ x: 50, y: 50 });
});

it('returns null for points outside the centered rendered image bounds', () => {
  const pixel = mapViewportPointToImagePixel({ x: 50, y: 10 }, {
    left: 0,
    top: 0,
    width: 100,
    height: 200,
    right: 100,
    bottom: 200,
  }, {
    width: 100,
    height: 100,
  });

  expect(pixel).toBeNull();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-hit-test.test.ts`
Expected: FAIL because the mapper still assumes bottom alignment.

- [ ] **Step 3: Write the minimal implementation**

```ts
const scale = Math.min(cardRect.width / imageSize.width, cardRect.height / imageSize.height);
const renderedWidth = imageSize.width * scale;
const renderedHeight = imageSize.height * scale;
const renderedLeft = cardRect.left + ((cardRect.width - renderedWidth) / 2);
const renderedTop = cardRect.top + ((cardRect.height - renderedHeight) / 2);
```

Use the same centered contained-rect math in `resolveContainedImageRect()` so CSS variables and hit testing share one interpretation.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-hit-test.test.ts`
Expected: PASS.

## Task 5: Re-anchor overlay and resize controls to the subject frame

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-control-surface.ts`
- Modify: `src/pet-control-surface.test.ts`
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Write the failing interaction and style tests**

```ts
it('keeps resize actions outside the centered subject frame while editing', () => {
  expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*position:\s*absolute;[\s\S]*left:\s*50%;/);
  expect(styles).toMatch(/\.pet-visual-frame\s*{[\s\S]*inset:\s*0;/);
});

it('shows resize overlay controls when entering edit mode in the centered layout', () => {
  const elements = createElements();
  const windowController = createWindowControllerSpy();
  const controlSurface = createPetControlSurface({
    card: elements.card,
    contextMenu: elements.contextMenu,
    resizeAction: elements.resizeAction,
    settingsAction: elements.settingsAction,
    closeWindowAction: elements.closeWindowAction,
    resizeOverlay: elements.resizeOverlay,
    resizeScaleLabel: elements.resizeScaleLabel,
    saveResizeAction: elements.saveResizeAction,
    cancelResizeAction: elements.cancelResizeAction,
    resizeHandles: elements.resizeHandles,
    initialPetScale: 1,
    maxPetScale: 1.5,
    preferencesStorage: createStorageStub(),
    windowController,
    applyPetScale() {},
    openSettingsWindow() {},
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
  elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(elements.resizeOverlay.hidden).toBe(false);
  expect(elements.resizeScaleLabel.hidden).toBe(false);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- src/pet-control-surface.test.ts src/styles.test.ts`
Expected: FAIL because overlay layout still assumes a bottom-aligned pet.

- [ ] **Step 3: Write the minimal implementation**

```css
.pet-resize-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.pet-visual-frame {
  position: absolute;
  inset: 0;
}

.pet-resize-actions {
  position: absolute;
  left: 50%;
  top: calc(100% + 18px);
  transform: translateX(-50%);
}
```

```ts
function applySubjectFrameLayout(layout: PetLayoutContract): void {
  root.style.setProperty('--pet-safe-inset', `${layout.safeInsets.top}px`);
  root.style.setProperty('--pet-subject-offset-x', `${layout.subjectFrameOffset.x}px`);
  root.style.setProperty('--pet-subject-offset-y', `${layout.subjectFrameOffset.y}px`);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-control-surface.test.ts src/styles.test.ts`
Expected: PASS.

## Task 6: Switch window resize syncing from bottom-center to center-stable behavior

**Files:**
- Modify: `src/pet-window.ts`
- Modify: `src/pet-window.test.ts`
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing resize-sync tests**

```ts
it('keeps the window center stable when syncing to a new centered layout size', async () => {
  await controller.syncWindowSizeKeepingCenter?.({ width: 520, height: 640 });

  expect(setPosition).toHaveBeenCalledOnce();
  expect(setSize).toHaveBeenCalledOnce();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-window.test.ts src/pet-app.test.ts`
Expected: FAIL because no center-stable sync exists yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
async syncWindowSizeKeepingCenter(size: LogicalSizeValue): Promise<void> {
  await resizeWindow(size, (currentSize, nextSize) => ({
    current: { x: currentSize.width / 2, y: currentSize.height / 2 },
    next: { x: nextSize.width / 2, y: nextSize.height / 2 },
  }));
}
```

Update `syncWindowLayout()` in `src/pet-app.ts` to use `syncWindowSizeKeepingCenter()` as the default non-corner resize path.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-window.test.ts src/pet-app.test.ts`
Expected: PASS.

## Task 7: Recalibrate drag behavior for centered whitespace

**Files:**
- Modify: `src/pet-control-surface.ts`
- Modify: `src/pet-control-surface.test.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing drag-behavior tests**

```ts
it('does not start dragging from non-interactive overlay whitespace in the centered layout', () => {
  const elements = createElements();
  const windowController = createWindowControllerSpy();
  const controlSurface = createPetControlSurface({
    card: elements.card,
    contextMenu: elements.contextMenu,
    resizeAction: elements.resizeAction,
    settingsAction: elements.settingsAction,
    closeWindowAction: elements.closeWindowAction,
    resizeOverlay: elements.resizeOverlay,
    resizeScaleLabel: elements.resizeScaleLabel,
    saveResizeAction: elements.saveResizeAction,
    cancelResizeAction: elements.cancelResizeAction,
    resizeHandles: elements.resizeHandles,
    initialPetScale: 1,
    preferencesStorage: createStorageStub(),
    windowController,
    applyPetScale() {},
    openSettingsWindow() {},
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.resizeOverlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 20, clientY: 20 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 40, clientY: 40 }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 40, clientY: 40 }));
  expect(windowController.startDraggingCalls).toBe(0);
});

it('still starts dragging after threshold when pressing on the pet card', () => {
  const elements = createElements();
  const windowController = createWindowControllerSpy();
  const controlSurface = createPetControlSurface({
    card: elements.card,
    contextMenu: elements.contextMenu,
    resizeAction: elements.resizeAction,
    settingsAction: elements.settingsAction,
    closeWindowAction: elements.closeWindowAction,
    resizeOverlay: elements.resizeOverlay,
    resizeScaleLabel: elements.resizeScaleLabel,
    saveResizeAction: elements.saveResizeAction,
    cancelResizeAction: elements.cancelResizeAction,
    resizeHandles: elements.resizeHandles,
    initialPetScale: 1,
    preferencesStorage: createStorageStub(),
    windowController,
    applyPetScale() {},
    openSettingsWindow() {},
    dispatchRuntimeCommand() {},
  });

  controlSurface.attach();
  elements.card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 20, clientY: 20 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 40, clientY: 40 }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 40, clientY: 40 }));
  expect(windowController.startDraggingCalls).toBe(1);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-control-surface.test.ts src/pet-app.test.ts`
Expected: FAIL until drag start is limited to the intended centered subject interaction region.

- [ ] **Step 3: Write the minimal implementation**

```ts
function isDragOriginAllowed(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('.pet-card'));
}

function handleCardMouseDown(event: MouseEvent): void {
  if (!isDragOriginAllowed(event.target) || isResizeEditing || event.button !== 0) {
    return;
  }

  dragStartPoint = { x: event.clientX, y: event.clientY };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-control-surface.test.ts src/pet-app.test.ts`
Expected: PASS.

## Task 8: Run full verification and update docs adjacency if needed

**Files:**
- Modify: `docs/architecture/state/control-surface.md`
- Modify: `docs/architecture/runtime/pet-runtime.md`

- [ ] **Step 1: Update the architecture docs if implementation changed their stated contracts**

```md
- 主窗口布局改为中央舞台 + 安全区，不再假设桌宠贴底
- 命中检测与编辑控件统一依赖主体视觉框坐标
```

- [ ] **Step 2: Run targeted tests**

Run: `npm test -- src/pet-stage.test.ts src/pet-hit-test.test.ts src/pet-control-surface.test.ts src/pet-window.test.ts src/pet-app.test.ts src/styles.test.ts`
Expected: PASS.

- [ ] **Step 3: Run the full verification suite**

Run: `npm test && npm run build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/pet-stage.ts src/pet-stage.test.ts src/styles.css src/styles.test.ts src/pet-app.ts src/pet-app.test.ts src/pet-geometry.ts src/pet-hit-test.ts src/pet-hit-test.test.ts src/pet-control-surface.ts src/pet-control-surface.test.ts src/pet-window.ts src/pet-window.test.ts docs/architecture/state/control-surface.md docs/architecture/runtime/pet-runtime.md
git commit -m "refactor: center desktop pet layout contract"
```

## Self-Review

- **Spec coverage:** Tasks 1-3 cover the centered stage + safe area contract, Tasks 4-5 cover geometry/hit-testing and overlay anchoring, Tasks 6-7 cover resize/drag behavior, and Task 8 covers verification and doc alignment.
- **Placeholder scan:** Removed prior shorthand markup placeholders and inline “mount/dispatch” comments; each code step now includes concrete sample code.
- **Type consistency:** `PetLayoutContract`, `subjectFrame`, `safeInsets`, and `syncWindowSizeKeepingCenter()` use the same names throughout the plan.
