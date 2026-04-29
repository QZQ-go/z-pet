# Preferences / App State Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the current preferences flow so persisted configuration has a single in-memory service boundary, while control surfaces remain UI entrypoints and runtime only consumes resolved configuration.

**Architecture:** Keep the persisted schema and storage key stable in the first pass, but insert a `PetPreferencesService` between `src/pet-preferences.ts` and the UI roots. `src/pet-preferences.ts` remains the codec/sanitize boundary, while `src/pet-app.ts`, `src/pet-console-app.ts`, and `src/pet-control-surface-settings.ts` stop co-owning ad hoc slices of the full preferences blob. The service owns the current snapshot, targeted updates, external reload, and subscriber fan-out.

**Tech Stack:** Vanilla TypeScript, Vitest, Vite, DOM APIs, existing Tauri frontend shell.

---

## Scope and Non-Goals

### In Scope

- Keep `PREFERENCES_KEY = 'z-pet:preferences'` and the current stored JSON shape
- Add a `PetPreferencesService` with a typed update API and subscription model
- Move main-window and console-window preference orchestration to that service
- Remove the manual “read old blob and preserve unrelated fields” behavior from `src/pet-control-surface-settings.ts`
- Preserve current visible behavior, current tests, and current settings surfaces

### Out of Scope

- UI redesign of the console or context menu
- Removing the embedded settings panel in this pass
- Introducing a new storage backend or Tauri store migration
- Breaking up `PetPreferences` into multiple persisted files or keys
- Reworking runtime scheduler/orchestrator architecture in this plan

## File Responsibilities

- `src/pet-preferences.ts` — persistence codec only: types, storage key, defaults, sanitize, load/save
- `src/pet-preferences-service.ts` — in-memory snapshot owner, subscription API, typed update methods, reload-from-storage flow
- `src/pet-preferences-service.test.ts` — lock in service notification, preservation, and reload behavior
- `src/pet-control-surface-settings.ts` — bridge local embedded settings UI to the service instead of reading/writing the whole blob manually
- `src/pet-control-surface-settings.test.ts` — verify embedded settings mutate only their owned fields through the service
- `src/pet-app.ts` — create one service instance for the main window, subscribe runtime/layout/appearance updates to it, route resize/settings writes through it
- `src/pet-app.test.ts` — verify main window still responds to external preference updates and persisted remount state
- `src/pet-console-app.ts` — treat console-only section state as local UI state while preference edits go through the service
- `src/pet-console-app.test.ts` — verify reset/preserve behavior and preference writes still match existing expectations

---

### Task 1: Add an in-memory preferences service boundary

**Files:**
- Create: `src/pet-preferences-service.ts`
- Create: `src/pet-preferences-service.test.ts`
- Modify: `src/pet-preferences.ts`

- [ ] **Step 1: Write the failing service tests**

```ts
import { describe, expect, it, vi } from 'vitest';
import {
  createPetPreferencesService,
  type PetPreferencesService,
} from './pet-preferences-service';
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig } from './pet-runtime-contract';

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

describe('createPetPreferencesService', () => {
  it('loads the sanitized snapshot once and exposes it to consumers', () => {
    const service = createPetPreferencesService({
      storage: createStorageStub(),
    });

    expect(service.getSnapshot()).toEqual({
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [],
      dividerPercent: 50,
    });
  });

  it('notifies subscribers after targeted writes while preserving unrelated fields', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    service.setGalleryItems([
      { id: 'gallery-1', name: 'Quiet idle', src: 'data:image/png;base64,gallery-idle' },
    ]);
    service.setDividerPercent(35);
    service.setRestConfig({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    });

    expect(service.getSnapshot().galleryItems).toEqual([
      { id: 'gallery-1', name: 'Quiet idle', src: 'data:image/png;base64,gallery-idle' },
    ]);
    expect(service.getSnapshot().dividerPercent).toBe(35);
    expect(service.getSnapshot().restConfig).toEqual({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });

  it('reloads from storage after an external write and emits the fresh snapshot', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();
    service.subscribe(listener);

    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        petScale: 1.5,
        restConfig: {
          ...DEFAULT_PET_REST_CONFIG,
          idleRestDelayMs: 15_000,
          restDurationMs: 6_000,
        },
        appearanceSources: {
          idle: 'data:image/png;base64,external-idle',
        },
        dividerPercent: 25,
      }),
    );

    const reloaded = service.reloadFromStorage();

    expect(reloaded.petScale).toBe(1.5);
    expect(reloaded.appearanceSources.idle).toBe('data:image/png;base64,external-idle');
    expect(reloaded.dividerPercent).toBe(25);
    expect(listener).toHaveBeenCalledWith(reloaded);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-preferences-service.test.ts`
Expected: FAIL because `src/pet-preferences-service.ts` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
import type { PetVisualSlot } from './pet-appearance';
import {
  DEFAULT_PET_REST_CONFIG,
  loadPetPreferences,
  savePetPreferences,
  type PetGalleryItem,
  type PetPreferences,
} from './pet-preferences';
import type { PetRuntimeRestConfig } from './pet-runtime-contract';
import type { PetActionGroupSetting } from './pet-action-editor-model';

export interface PetPreferencesService {
  getSnapshot(): PetPreferences;
  subscribe(listener: (snapshot: PetPreferences) => void): () => void;
  reloadFromStorage(): PetPreferences;
  setPetScale(petScale: number): PetPreferences;
  setRestConfig(restConfig: PetRuntimeRestConfig): PetPreferences;
  setAppearanceSource(slot: PetVisualSlot, source: string): PetPreferences;
  resetAppearanceSource(slot: PetVisualSlot): PetPreferences;
  setDividerPercent(dividerPercent: number): PetPreferences;
  setActionEditorActionGroupSetting(slot: PetVisualSlot, setting: PetActionGroupSetting): PetPreferences;
  resetActionEditorActionGroupSetting(slot: PetVisualSlot): PetPreferences;
  setGalleryItems(galleryItems: PetGalleryItem[]): PetPreferences;
  resetSurfaceEditablePreferences(): PetPreferences;
}

export function createPetPreferencesService({
  storage,
}: {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}): PetPreferencesService {
  let snapshot = loadPetPreferences(storage);
  const listeners = new Set<(snapshot: PetPreferences) => void>();

  function emit(): void {
    listeners.forEach((listener) => {
      listener(snapshot);
    });
  }

  function commit(nextSnapshot: PetPreferences): PetPreferences {
    savePetPreferences(storage, nextSnapshot);
    snapshot = loadPetPreferences(storage);
    emit();
    return snapshot;
  }

  function replace(nextSnapshot: PetPreferences): PetPreferences {
    snapshot = nextSnapshot;
    emit();
    return snapshot;
  }

  return {
    getSnapshot(): PetPreferences {
      return {
        ...snapshot,
        restConfig: { ...snapshot.restConfig },
        appearanceSources: { ...snapshot.appearanceSources },
        actionEditorActionGroupSettings: { ...snapshot.actionEditorActionGroupSettings },
        galleryItems: [...snapshot.galleryItems],
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reloadFromStorage(): PetPreferences {
      return replace(loadPetPreferences(storage));
    },
    setPetScale(petScale) {
      return commit({ ...snapshot, petScale });
    },
    setRestConfig(restConfig) {
      return commit({ ...snapshot, restConfig: { ...restConfig } });
    },
    setAppearanceSource(slot, source) {
      return commit({
        ...snapshot,
        appearanceSources: {
          ...snapshot.appearanceSources,
          [slot]: source,
        },
      });
    },
    resetAppearanceSource(slot) {
      return commit({
        ...snapshot,
        appearanceSources: Object.fromEntries(
          Object.entries(snapshot.appearanceSources).filter(([currentSlot]) => currentSlot !== slot),
        ) as Partial<Record<PetVisualSlot, string>>,
      });
    },
    setDividerPercent(dividerPercent) {
      return commit({ ...snapshot, dividerPercent });
    },
    setActionEditorActionGroupSetting(slot, setting) {
      return commit({
        ...snapshot,
        actionEditorActionGroupSettings: {
          ...snapshot.actionEditorActionGroupSettings,
          [slot]: setting,
        },
      });
    },
    resetActionEditorActionGroupSetting(slot) {
      return commit({
        ...snapshot,
        actionEditorActionGroupSettings: Object.fromEntries(
          Object.entries(snapshot.actionEditorActionGroupSettings).filter(([currentSlot]) => currentSlot !== slot),
        ) as Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
      });
    },
    setGalleryItems(galleryItems) {
      return commit({ ...snapshot, galleryItems: [...galleryItems] });
    },
    resetSurfaceEditablePreferences() {
      return commit({
        ...snapshot,
        restConfig: { ...DEFAULT_PET_REST_CONFIG },
        appearanceSources: {},
        actionEditorActionGroupSettings: {},
      });
    },
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-preferences-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pet-preferences.ts src/pet-preferences-service.ts src/pet-preferences-service.test.ts
git commit -m "refactor: add preferences service boundary"
```

### Task 2: Route embedded settings through the service instead of manual blob merges

**Files:**
- Modify: `src/pet-control-surface-settings.ts`
- Modify: `src/pet-control-surface-settings.test.ts`
- Modify: `src/pet-app.ts`

- [ ] **Step 1: Write the failing embedded-settings tests**

```ts
import { describe, expect, it } from 'vitest';
import { createPetControlSurfaceSettings } from './pet-control-surface-settings';
import { createPetPreferencesService } from './pet-preferences-service';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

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

describe('pet-control-surface-settings', () => {
  it('uses the service to preserve unrelated fields during reset', () => {
    const storage = createStorageStub();
    const preferencesService = createPetPreferencesService({ storage });
    preferencesService.setDividerPercent(35);
    preferencesService.setGalleryItems([
      { id: 'gallery-1', name: 'Quiet idle', src: 'data:image/png;base64,gallery-idle' },
    ]);

    const settings = createPetControlSurfaceSettings({
      preferencesService,
      initialRestConfig: {
        ...DEFAULT_PET_REST_CONFIG,
        idleRestDelayMs: 12_000,
        restDurationMs: 4_500,
      },
      initialAppearanceSources: {
        idle: 'data:image/png;base64,idle',
      },
      initialAppearancePreviewSources: {
        idle: '/idle.webp',
        working: '/working.webp',
        'rest-phone': '/rest-phone.webp',
        'rest-tiptoe': '/rest-tiptoe.webp',
        'rest-popsicle': '/rest-popsicle.webp',
        'rest-looking': '/rest-looking.webp',
        'feedback-head-pat': '/feedback-head-pat.webp',
        'feedback-shy': '/feedback-shy.webp',
        'feedback-phone-call': '/feedback-phone-call.webp',
      },
    });

    settings.reset();

    expect(preferencesService.getSnapshot().dividerPercent).toBe(35);
    expect(preferencesService.getSnapshot().galleryItems).toHaveLength(1);
    expect(preferencesService.getSnapshot().restConfig).toEqual(DEFAULT_PET_REST_CONFIG);
    expect(preferencesService.getSnapshot().appearanceSources).toEqual({});
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-control-surface-settings.test.ts`
Expected: FAIL because `createPetControlSurfaceSettings()` still expects `preferencesStorage` instead of `preferencesService`.

- [ ] **Step 3: Write the minimal implementation**

```ts
import type { PetVisualSlot } from './pet-appearance';
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig } from './pet-runtime-contract';
import type { PetPreferencesService } from './pet-preferences-service';

interface CreatePetControlSurfaceSettingsOptions {
  preferencesService: PetPreferencesService;
  initialRestConfig: PetRuntimeRestConfig;
  initialAppearanceSources: Partial<Record<PetVisualSlot, string>>;
  initialAppearancePreviewSources: Partial<Record<PetVisualSlot, string>>;
}

export function createPetControlSurfaceSettings({
  preferencesService,
  initialRestConfig,
  initialAppearanceSources,
  initialAppearancePreviewSources,
}: CreatePetControlSurfaceSettingsOptions) {
  let activeRestConfig: PetRuntimeRestConfig = { ...initialRestConfig };
  let activeAppearanceSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearanceSources };
  let currentAppearancePreviewSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearancePreviewSources };

  function persistScale(petScale: number): void {
    preferencesService.setPetScale(petScale);
  }

  function persistEditableFields(): void {
    preferencesService.setRestConfig(activeRestConfig);
    Object.keys(preferencesService.getSnapshot().appearanceSources).forEach((slot) => {
      preferencesService.resetAppearanceSource(slot as PetVisualSlot);
    });
    Object.entries(activeAppearanceSources).forEach(([slot, source]) => {
      preferencesService.setAppearanceSource(slot as PetVisualSlot, source);
    });
  }

  return {
    getRestConfig(): PetRuntimeRestConfig {
      return { ...activeRestConfig };
    },
    getAppearanceSources(): Partial<Record<PetVisualSlot, string>> {
      return { ...activeAppearanceSources };
    },
    getAppearancePreviewSources(): Partial<Record<PetVisualSlot, string>> {
      return { ...currentAppearancePreviewSources };
    },
    persistScale,
    updateRestConfig(restConfig: PetRuntimeRestConfig): void {
      activeRestConfig = { ...restConfig };
      persistEditableFields();
    },
    setAppearanceSource(slot: PetVisualSlot, source: string): void {
      activeAppearanceSources = { ...activeAppearanceSources, [slot]: source };
      currentAppearancePreviewSources = { ...currentAppearancePreviewSources, [slot]: source };
      persistEditableFields();
    },
    resetAppearanceSource(slot: PetVisualSlot): void {
      activeAppearanceSources = Object.fromEntries(
        Object.entries(activeAppearanceSources).filter(([currentSlot]) => currentSlot !== slot),
      ) as Partial<Record<PetVisualSlot, string>>;
      currentAppearancePreviewSources = {
        ...currentAppearancePreviewSources,
        [slot]: initialAppearancePreviewSources[slot] ?? '',
      };
      persistEditableFields();
    },
    reset(): void {
      activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
      activeAppearanceSources = {};
      currentAppearancePreviewSources = { ...initialAppearancePreviewSources };
      persistEditableFields();
    },
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-control-surface-settings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pet-control-surface-settings.ts src/pet-control-surface-settings.test.ts src/pet-app.ts
git commit -m "refactor: route embedded settings through preferences service"
```

### Task 3: Make the console app an editor of shared preferences, not an owner of the blob

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/pet-preferences-service.ts`

- [ ] **Step 1: Write the failing console tests**

```ts
it('reset-all still preserves scale, divider percent, and gallery items through the preferences service', () => {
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
      working: 'data:image/png;base64,working',
    },
    actionEditorActionGroupSettings: {},
    galleryItems: [
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        src: 'data:image/png;base64,gallery-idle',
      },
    ],
    dividerPercent: 35,
  });

  mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });

  root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();
  root.querySelector<HTMLDetailsElement>('[data-console-advanced="parameters"]')!.open = true;
  root.querySelector<HTMLButtonElement>('[data-action="reset-all"]')!.click();

  expect(loadPetPreferences(storage)).toEqual({
    petScale: 1.5,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    actionEditorActionGroupSettings: {},
    galleryItems: [
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        src: 'data:image/png;base64,gallery-idle',
      },
    ],
    dividerPercent: 35,
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts -t "reset-all still preserves scale, divider percent, and gallery items through the preferences service"`
Expected: FAIL while `mountPetConsoleApp()` still mutates the full `preferences` object directly.

- [ ] **Step 3: Write the minimal implementation**

```ts
const preferencesService = createPetPreferencesService({ storage: preferencesStorage });
let preferences = preferencesService.getSnapshot();

const unsubscribePreferences = preferencesService.subscribe((nextPreferences) => {
  preferences = nextPreferences;
  appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);
  syncMarkup();
});

function persistRestConfig(): void {
  preferencesService.setRestConfig(preferences.restConfig);
}

function resetConsoleEditablePreferences(): void {
  preferencesService.resetSurfaceEditablePreferences();
}

function handleStorage(event: StorageEvent): void {
  if (event.key && event.key !== PREFERENCES_KEY) {
    return;
  }

  preferencesService.reloadFromStorage();
}

// Example replacements inside UI handlers:
preferences = {
  ...preferences,
  restConfig: {
    ...preferences.restConfig,
    idleRestDelayMs: clampIdleRestDelayMs(Number(idleRestDelayInput.value)),
    restDurationMs: clampRestDurationMs(Number(restDurationInput.value)),
  },
};
persistRestConfig();

preferencesService.setDividerPercent(clampDividerPercent(Number(dividerInput.value)));
preferencesService.setGalleryItems([...preferences.galleryItems, ...nextGalleryItems]);
preferencesService.setActionEditorActionGroupSetting(slot, {
  durationMs: clampRestDurationMs(Number(durationInput.value)),
  actionType: actionTypeSelect.value === 'sway' ? 'sway' : 'sway',
});

return () => {
  galleryRootEventsController?.abort();
  unsubscribePreferences();
  window.removeEventListener('storage', handleStorage);
};
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-console-app.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts src/pet-preferences-service.ts
git commit -m "refactor: make console consume shared preferences service"
```

### Task 4: Make the main app subscribe to the service and push resolved config into runtime

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`
- Modify: `src/pet-control-surface.ts`

- [ ] **Step 1: Write the failing main-app regression tests**

```ts
it('syncs appearance updates pushed from external console storage through the preferences service', async () => {
  const storage = createStorageStub();
  const root = document.createElement('div');

  await mountPetApp(root, {
    appearance: createTestAppearance(),
    storage,
    windowController: createWindowControllerSpy(),
  });

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 5000,
      restDurationMs: 2500,
    },
    appearanceSources: {
      idle: 'data:image/png;base64,custom-idle',
    },
    dividerPercent: 50,
  });

  window.dispatchEvent(new StorageEvent('storage', {
    key: 'z-pet:preferences',
    newValue: storage.getItem('z-pet:preferences'),
  }));

  await flushMicrotasks(4);

  expect(root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image')?.getAttribute('src')).toBe(
    'data:image/png;base64,custom-idle',
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-app.test.ts -t "syncs appearance updates pushed from external console storage through the preferences service"`
Expected: FAIL until `mountPetApp()` uses the new service and subscription flow end to end.

- [ ] **Step 3: Write the minimal implementation**

```ts
const preferencesService = createPetPreferencesService({ storage: preferencesStorage });
const initialPreferences = preferencesService.getSnapshot();

function applyPreferences(nextPreferences: PetPreferences): void {
  activeRestConfig = { ...nextPreferences.restConfig };
  activeAppearanceSources = { ...nextPreferences.appearanceSources };
  const nextAppearance = applySavedAppearanceSources(appearance, nextPreferences.appearanceSources);

  activeAppearance = nextAppearance;
  activeImageManager.updateAppearance(nextAppearance);

  if (!hitTester) {
    activeHitTester = createAlphaHitTester({
      resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
    });
  }

  void runtime.dispatch({ type: 'update-rest-config', restConfig: nextPreferences.restConfig });
  void runtime.dispatch({ type: 'update-divider-percent', dividerPercent: nextPreferences.dividerPercent });
  void runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });
  refreshVisualBounds(currentMode);

  const nextScale = clampPetScale(nextPreferences.petScale, { max: maxPetScale });
  if (Math.abs(nextScale - currentPetScale) > 0.0001) {
    applyPetScale(nextScale);
    syncWindowLayout({
      petScale: nextScale,
      isEditing: false,
      wasEditing: false,
      activeResizeCorner: null,
    });
  }
}

const unsubscribePreferences = preferencesService.subscribe(applyPreferences);

window.addEventListener('storage', (event) => {
  if (event.key && event.key !== PREFERENCES_KEY) {
    return;
  }

  preferencesService.reloadFromStorage();
});

// Example call sites:
preferencesService.setRestConfig(restConfig);
preferencesService.setAppearanceSource(slot, source);
preferencesService.resetSurfaceEditablePreferences();
preferencesService.setPetScale(nextScale);
```

- [ ] **Step 4: Run the focused and full verification commands**

Run: `npx vitest run src/pet-app.test.ts src/pet-console-app.test.ts src/pet-control-surface-settings.test.ts src/pet-preferences-service.test.ts`
Expected: PASS.

Run: `npm test`
Expected: PASS.

Run: `npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pet-app.ts src/pet-app.test.ts src/pet-control-surface.ts src/pet-console-app.ts src/pet-console-app.test.ts src/pet-control-surface-settings.ts src/pet-control-surface-settings.test.ts src/pet-preferences-service.ts src/pet-preferences-service.test.ts
git commit -m "refactor: centralize shared preferences orchestration"
```

---

## Self-Review Checklist

- **Spec coverage:**
  - Preferences persistence stays centralized in `src/pet-preferences.ts` → covered by Task 1
  - App-state/service boundary becomes explicit → covered by Task 1 and Task 4
  - Embedded settings stop manually preserving unrelated fields → covered by Task 2
  - Console becomes an editor of shared config, not the owner of the blob → covered by Task 3
  - Runtime consumes resolved config updates only → covered by Task 4

- **Placeholder scan:**
  - No placeholder markers or shortcut references remain
  - Every task includes file paths, code, commands, and expected outcomes

- **Type consistency:**
  - `PetPreferencesService` is the single service name used across all tasks
  - `resetSurfaceEditablePreferences()` is the reset method name used consistently in Tasks 1, 3, and 4
  - `reloadFromStorage()` is the single external-refresh method used by both app roots
