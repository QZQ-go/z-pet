# Desktop Pet Resize Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a right-click resize flow for the desktop pet with a custom menu, proportional drag resizing, save/cancel behavior, and persisted `petScale` restoration on startup.

**Architecture:** Keep the feature inside the existing frontend structure. Add a small preferences helper for reading/writing `petScale`, extend `renderPetStage()` to render resize UI affordances, and extend `mountPetApp()` with menu/edit/drag state while continuing to use the current DOM-imperative event model.

**Tech Stack:** Vanilla TypeScript, Vitest with jsdom, Vite, existing Tauri frontend APIs.

---

## File Responsibilities

- `src/pet-preferences.ts` — validate, load, and save `petScale`
- `src/pet-preferences.test.ts` — unit tests for defaulting, clamping, and persistence round-trips
- `src/pet-stage.ts` — render stage markup, custom menu UI, resize controls, and stage-scale style hook
- `src/pet-stage.test.ts` — markup-level tests for the new resize/menu UI
- `src/pet-app.ts` — event wiring and runtime state for menu open/close, edit mode, draft scale, save/cancel, and resize dragging
- `src/pet-app.test.ts` — interaction tests for right-click, resize mode, save/cancel, and persisted restore
- `src/styles.css` — stage scaling and styling for menu, resize affordances, and edit controls

## Task 1: Add preferences persistence helper

**Files:**
- Create: `src/pet-preferences.ts`
- Create: `src/pet-preferences.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { loadPetPreferences, savePetPreferences } from './pet-preferences';

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('pet-preferences', () => {
  it('returns the default scale when storage is empty', () => {
    expect(loadPetPreferences(createStorageStub())).toEqual({ petScale: 1 });
  });

  it('clamps invalid stored values back into the safe range', () => {
    const storage = createStorageStub();
    storage.setItem('z-pet:preferences', JSON.stringify({ petScale: 5 }));

    expect(loadPetPreferences(storage)).toEqual({ petScale: 2 });
  });

  it('saves and reloads a valid scale value', () => {
    const storage = createStorageStub();
    savePetPreferences(storage, { petScale: 1.25 });

    expect(loadPetPreferences(storage)).toEqual({ petScale: 1.25 });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-preferences.test.ts`
Expected: FAIL because `src/pet-preferences.ts` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
export interface PetPreferences {
  petScale: number;
}

const PREFERENCES_KEY = 'z-pet:preferences';
const DEFAULT_PET_SCALE = 1;
const MIN_PET_SCALE = 0.5;
const MAX_PET_SCALE = 2;

function clampPetScale(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_SCALE;
  }

  return Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, value));
}

export function loadPetPreferences(storage: Pick<Storage, 'getItem'>): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return { petScale: DEFAULT_PET_SCALE };
  }

  try {
    const parsed = JSON.parse(rawValue) as { petScale?: unknown };
    return { petScale: clampPetScale(parsed.petScale) };
  } catch {
    return { petScale: DEFAULT_PET_SCALE };
  }
}

export function savePetPreferences(
  storage: Pick<Storage, 'setItem'>,
  preferences: PetPreferences,
): void {
  storage.setItem(PREFERENCES_KEY, JSON.stringify({ petScale: clampPetScale(preferences.petScale) }));
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-preferences.test.ts`
Expected: PASS.

## Task 2: Extend stage markup for menu and resize controls

**Files:**
- Modify: `src/pet-stage.ts`
- Modify: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing markup tests**

```ts
it('renders the resize menu and edit controls when enabled', () => {
  const markup = renderPetStage({
    state: createPetState(),
    idleAssetUrl: '/src/assets/pet-idle.png',
    workingAssetUrl: '/src/assets/pet-working.png',
    petScale: 1.25,
    resizeUi: {
      isMenuOpen: true,
      menuX: 24,
      menuY: 36,
      isEditing: true,
    },
  });

  expect(markup).toContain('调整大小');
  expect(markup).toContain('保存');
  expect(markup).toContain('取消');
  expect(markup).toContain('pet-resize-handle');
  expect(markup).toContain('--pet-scale: 1.25');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-stage.test.ts`
Expected: FAIL because `renderPetStage()` does not accept resize UI props yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
interface RenderPetStageOptions {
  state: PetState;
  idleAssetUrl: string;
  workingAssetUrl: string;
  petScale?: number;
  resizeUi?: {
    isMenuOpen: boolean;
    menuX: number;
    menuY: number;
    isEditing: boolean;
  };
}

const stageStyle = `--pet-scale: ${petScale}`;
const menuMarkup = isMenuOpen
  ? `<div class="pet-context-menu" style="left:${menuX}px;top:${menuY}px"><button type="button" data-action="resize">调整大小</button></div>`
  : '';
const resizeControls = isEditing
  ? `<div class="pet-resize-controls"><button type="button" data-action="save-resize">保存</button><button type="button" data-action="cancel-resize">取消</button><button class="pet-resize-handle" type="button" aria-label="Resize pet"></button></div>`
  : '';
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-stage.test.ts`
Expected: PASS.

## Task 3: Implement resize interaction flow in pet-app

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing interaction tests**

```ts
it('opens the custom menu on right click and enters resize mode', () => {
  const root = document.createElement('div');

  mountPetApp(root, {
    idleAssetUrl: '/src/assets/pet-idle.png',
    workingAssetUrl: '/src/assets/pet-working.png',
  });

  const card = root.querySelector<HTMLElement>('.pet-card');
  card?.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true,
    clientX: 80,
    clientY: 120,
  }));

  const resizeAction = root.querySelector<HTMLElement>('[data-action="resize"]');
  expect(resizeAction).not.toBeNull();

  resizeAction?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(root.querySelector('.pet-resize-handle')).not.toBeNull();
});

it('saves a resized scale and restores it on remount', () => {
  const storage = window.localStorage;
  const root = document.createElement('div');

  mountPetApp(root, {
    idleAssetUrl: '/src/assets/pet-idle.png',
    workingAssetUrl: '/src/assets/pet-working.png',
  });

  // open menu -> edit mode -> drag handle -> save
  // assert root style uses updated --pet-scale
  // remount and assert same scale is restored
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/pet-app.test.ts`
Expected: FAIL because menu/edit/save behavior does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
let savedPetScale = loadPetPreferences(window.localStorage).petScale;
let draftPetScale = savedPetScale;
let isContextMenuOpen = false;
let isResizeEditing = false;
let resizeDragStart: { x: number; y: number; scale: number } | null = null;

function applyPetScale(scale: number): void {
  root.style.setProperty('--pet-scale', String(scale));
}

function openContextMenu(event: MouseEvent): void {
  event.preventDefault();
  isContextMenuOpen = true;
  // position menu
}

function enterResizeMode(): void {
  isContextMenuOpen = false;
  isResizeEditing = true;
  draftPetScale = savedPetScale;
}

function saveResize(): void {
  savedPetScale = draftPetScale;
  savePetPreferences(window.localStorage, { petScale: savedPetScale });
  applyPetScale(savedPetScale);
  isResizeEditing = false;
}

function cancelResize(): void {
  draftPetScale = savedPetScale;
  applyPetScale(savedPetScale);
  isResizeEditing = false;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/pet-app.test.ts`
Expected: PASS.

## Task 4: Add styling and run full verification

**Files:**
- Modify: `src/styles.css`

- [ ] **Step 1: Add stage scaling and resize/menu styles**

```css
:root {
  --pet-scale: 1;
}

.pet-stage {
  width: calc(var(--pet-stage-width) * var(--pet-scale));
  height: calc(var(--pet-stage-height) * var(--pet-scale));
}

.pet-context-menu {
  position: fixed;
}

.pet-resize-controls {
  position: absolute;
  inset: auto 0 0 auto;
}

.pet-resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
}
```

- [ ] **Step 2: Run the full verification suite**

Run: `npm test`
Expected: PASS.

Run: `npm run build`
Expected: PASS.
