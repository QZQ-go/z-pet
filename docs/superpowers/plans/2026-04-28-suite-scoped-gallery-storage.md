# Suite-scoped Gallery Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the visible material library from global `localAppState.galleryItems` into each `PetSuite`, while keeping installed asset files in the app data asset store and deriving active/locked deletion state from suite references.

**Architecture:** A suite owns gallery membership; the installed asset store owns physical files and resolver data. Runtime continues to consume resolved `appearanceSources`, while the gallery UI reads only the active suite's membership plus explicit fallback/locked state.

**Tech Stack:** TypeScript, Vitest, Vite, Tauri app data asset store, existing `PetPreferences` persistence codec.

---

## Context

Read before implementation:

- `docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`
- `docs/architecture/pet-suite-package-and-asset-store.md`
- `docs/architecture/pet-suite-profile-boundary.md`
- `docs/architecture/preferences-state.md`

Current stopgap commits should stay for now:

- `d4f4b7e fix: skip duplicate zpet package imports`
- `0004863 fix: hide duplicate gallery system assets`

They reduce ongoing damage, but this plan replaces the underlying model instead of relying on `src` de-duplication.

## File Structure

- Modify `src/pet-preferences.ts`: add suite-owned gallery membership and migrate legacy global gallery items.
- Modify `src/pet-preferences-service.ts`: write gallery edits to the active suite instead of global local app state.
- Modify `src/pet-suite-package-import.ts`: attach imported package gallery items to the imported suite.
- Modify `src/pet-suite-package-export.ts`: continue exporting only assets actually referenced by the active suite runtime facts.
- Modify `src/pet-console-app.ts`: build gallery from active suite membership; show active/locked metadata; remove visible active-appearance fallback from the main gallery.
- Create `src/pet-gallery-usage.ts`: compute gallery item usage and deletion locks from suite refs.
- Update `src/pet-preferences.test.ts`, `src/pet-preferences-service.test.ts`, `src/pet-suite-package-import.test.ts`, `src/pet-console-app.test.ts`, and add `src/pet-gallery-usage.test.ts`.

---

### Task 1: Add suite-owned gallery membership to preferences

**Files:**
- Modify: `src/pet-preferences.ts`
- Test: `src/pet-preferences.test.ts`

- [ ] **Step 1: Write failing tests for suite gallery ownership**

Add tests proving imported or tagged gallery items live under their suite after sanitization:

```ts
it('migrates suite-tagged gallery items into their owning suites', () => {
  const preferences = sanitizePetPreferences({
    galleryItems: [
      {
        id: 'suite-1-gallery-idle',
        name: 'idle',
        originalImageName: 'idle.webp',
        userImageName: '',
        src: 'asset://local/imported/pkg-1/idle.webp',
        suiteId: 'suite-1',
      },
    ],
    suiteLibrary: {
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Imported Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: {},
          terminalActionGroupSettings: {},
          createdActionGroups: [],
        },
      ],
    },
  });

  expect(preferences.suiteLibrary.suites[0].galleryItems).toEqual([
    expect.objectContaining({ id: 'suite-1-gallery-idle', suiteId: 'suite-1' }),
  ]);
  expect(preferences.galleryItems).toEqual(preferences.suiteLibrary.suites[0].galleryItems);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-preferences.test.ts --testNamePattern "migrates suite-tagged gallery items"
```

Expected: FAIL because `PetSuite` has no `galleryItems` field yet.

- [ ] **Step 3: Add `galleryItems` to `PetSuite` and sanitize it**

Update `PetSuite`:

```ts
export interface PetSuite {
  id: string;
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  terminalActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: PetTerminalCreatedActionGroupInput[];
  galleryItems: PetGalleryItem[];
}
```

In `sanitizeSuite()`, sanitize `candidate.galleryItems` and default to `fallback.galleryItems`.

- [ ] **Step 4: Migrate legacy top-level gallery items into suites**

Inside `sanitizePetPreferences()`, after `suiteLibrary` is sanitized, distribute legacy `preferences.galleryItems` and `preferences.localAppState.galleryItems`:

```ts
function attachLegacyGalleryItemsToSuites(
  suiteLibrary: PetSuiteLibrary,
  legacyGalleryItems: PetGalleryItem[],
): PetSuiteLibrary {
  return {
    ...suiteLibrary,
    suites: suiteLibrary.suites.map((suite) => {
      const existingIds = new Set(suite.galleryItems.map((item) => item.id));
      const migratedItems = legacyGalleryItems.filter((item) => {
        if (existingIds.has(item.id)) {
          return false;
        }

        return item.suiteId === suite.id || (!item.suiteId && suite.id === DEFAULT_PET_SUITE_ID);
      });

      return {
        ...suite,
        galleryItems: [...suite.galleryItems, ...migratedItems],
      };
    }),
  };
}
```

- [ ] **Step 5: Keep compatibility projection temporary**

Return `preferences.galleryItems` as a projection of the active suite during transition:

```ts
galleryItems: activeSuite.galleryItems.map((item) => ({ ...item })),
```

Set `localAppState.galleryItems` to the active suite projection only for old consumers, not as the canonical source.

- [ ] **Step 6: Run preferences tests**

Run:

```bash
npx vitest run src/pet-preferences.test.ts
```

Expected: PASS.

---

### Task 2: Route gallery writes through the active suite

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Write failing tests for active-suite gallery writes**

Add tests proving `setGalleryItems()` edits only the active suite:

```ts
it('stores gallery items on the active suite only', () => {
  const storage = createStorageStub();
  const service = createPetPreferencesService({ storage });
  service.createSuite('Imported Pet');

  const nextPreferences = service.setGalleryItems([
    {
      id: 'suite-1-gallery-idle',
      name: 'idle',
      originalImageName: 'idle.webp',
      userImageName: '',
      src: 'asset://local/imported/pkg-1/idle.webp',
      suiteId: 'suite-1',
    },
  ]);

  const activeSuite = nextPreferences.suiteLibrary.suites.find(
    (suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId,
  );

  expect(activeSuite?.galleryItems).toHaveLength(1);
  expect(nextPreferences.suiteLibrary.suites[0].galleryItems).toHaveLength(0);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts --testNamePattern "stores gallery items on the active suite only"
```

Expected: FAIL because service currently writes global `galleryItems/localAppState.galleryItems`.

- [ ] **Step 3: Update service helpers**

Add helper:

```ts
function updateActiveSuiteGalleryItems(
  preferences: PetPreferences,
  galleryItems: PetGalleryItem[],
): PetPreferences {
  return updateActiveSuite(preferences, {
    galleryItems: galleryItems.map((item) => ({ ...item, suiteId: preferences.suiteLibrary.activeSuiteId })),
  });
}
```

Change `setGalleryItems()` to call `updateActiveSuiteGalleryItems()` and stop treating `localAppState.galleryItems` as canonical.

- [ ] **Step 4: Update gallery item rename path**

Change `setGalleryItemUserImageName()` to map over the active suite's `galleryItems` and persist the edited suite.

- [ ] **Step 5: Run service tests**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts
```

Expected: PASS.

---

### Task 3: Attach imported package gallery items to the imported suite

**Files:**
- Modify: `src/pet-suite-package-import.ts`
- Test: `src/pet-suite-package-import.test.ts`

- [ ] **Step 1: Write failing import ownership test**

Add test:

```ts
it('stores imported package gallery items inside the imported suite', async () => {
  const preferences = sanitizePetPreferences({});
  const driver = createDriver();
  const archiveBytes = await serializePetSuitePackageArchive(createBundle());

  const importedPreferences = await importPetSuitePackageArchive(preferences, archiveBytes, driver, {
    packageId: 'pkg-1',
  });

  const importedSuite = importedPreferences?.suiteLibrary.suites.find((suite) => suite.id === 'suite-1');

  expect(importedSuite?.galleryItems).toEqual([
    expect.objectContaining({ id: 'suite-1-gallery-idle', suiteId: 'suite-1' }),
  ]);
});
```

- [ ] **Step 2: Run focused import test and verify it fails**

Run:

```bash
npx vitest run src/pet-suite-package-import.test.ts --testNamePattern "stores imported package gallery items inside the imported suite"
```

Expected: FAIL until import writes suite-owned gallery membership.

- [ ] **Step 3: Update `importPetSuitePackageArchive()`**

After creating `importedGalleryItems`, update the imported suite instead of appending global gallery items:

```ts
return {
  ...importedPreferences,
  suiteLibrary: {
    ...importedPreferences.suiteLibrary,
    suites: importedPreferences.suiteLibrary.suites.map((suite) =>
      suite.id === importedSuite.id
        ? { ...suite, galleryItems: importedGalleryItems }
        : suite,
    ),
  },
  galleryItems: importedPreferences.galleryItems,
  localAppState: importedPreferences.localAppState,
};
```

- [ ] **Step 4: Preserve duplicate import idempotency**

Keep the existing package duplicate detection from `d4f4b7e`, but compare against suite-owned gallery membership instead of global `galleryItems`.

- [ ] **Step 5: Run package import tests**

Run:

```bash
npx vitest run src/pet-suite-package-import.test.ts
```

Expected: PASS.

---

### Task 4: Build gallery UI from active suite membership only

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing UI test**

Add test:

```ts
it('renders the gallery from the active suite material library only', () => {
  const root = document.createElement('div');
  const storage = createStorageStub();

  savePetPreferences(storage, {
    petScale: 1,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    terminalActionGroupSettings: {},
    dividerPercent: 50,
    suiteLibrary: {
      activeSuiteId: 'suite-b',
      suites: [
        createTestSuite({ id: 'suite-a', galleryItems: [{ id: 'a-idle', src: '/a.webp' }] }),
        createTestSuite({ id: 'suite-b', galleryItems: [{ id: 'b-idle', src: '/b.webp' }] }),
      ],
    },
  });

  mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
  openGalleryPanel(root);

  expect(root.querySelector('[data-gallery-item-id="b-idle"]')).not.toBeNull();
  expect(root.querySelector('[data-gallery-item-id="a-idle"]')).toBeNull();
});
```

Use an existing test helper or add a local `createTestSuite()` helper in the test file.

- [ ] **Step 2: Run focused UI test and verify it fails**

Run:

```bash
npx vitest run src/pet-console-app.test.ts --testNamePattern "renders the gallery from the active suite material library only"
```

Expected: FAIL until gallery catalog reads `activeSuite.galleryItems` directly.

- [ ] **Step 3: Replace `createSuiteScopedGalleryItems()` logic**

Change it to use the active suite's owned gallery list:

```ts
function createSuiteScopedGalleryItems(activeSuite: PetSuite): PetGalleryItem[] {
  return activeSuite.galleryItems.map((item) => ({ ...item, suiteId: activeSuite.id }));
}
```

Remove Ganyu-specific name/id fallback from this function after migration tests pass.

- [ ] **Step 4: Stop rendering active appearance fallback in the main gallery list**

Keep `createSystemGalleryItems()` for terminal picker fallback, but pass `systemItems: []` to `renderGalleryPanel()` unless the item is an explicit built-in/default library item for the active suite.

- [ ] **Step 5: Run console tests**

Run:

```bash
npx vitest run src/pet-console-app.test.ts
```

Expected: PASS.

---

### Task 5: Add gallery usage and lock computation

**Files:**
- Create: `src/pet-gallery-usage.ts`
- Test: `src/pet-gallery-usage.test.ts`
- Modify: `src/pet-console-app.ts`

- [ ] **Step 1: Write usage tests**

Create `src/pet-gallery-usage.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { collectGalleryAssetUsage } from './pet-gallery-usage';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

describe('pet-gallery-usage', () => {
  it('marks active suite appearance refs as active and locked', () => {
    const usage = collectGalleryAssetUsage({
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Imported Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'user', assetId: 'user:imported/pkg-1/idle' } },
          terminalActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [],
        },
      ],
    });

    expect(usage['user:imported/pkg-1/idle']).toEqual({ active: true, locked: true });
  });
});
```

- [ ] **Step 2: Run usage test and verify it fails**

Run:

```bash
npx vitest run src/pet-gallery-usage.test.ts
```

Expected: FAIL because `pet-gallery-usage.ts` does not exist.

- [ ] **Step 3: Implement usage collector**

Create `src/pet-gallery-usage.ts`:

```ts
import type { PetSuiteLibrary } from './pet-preferences';

export interface GalleryAssetUsageState {
  active: boolean;
  locked: boolean;
}

export type GalleryAssetUsageMap = Record<string, GalleryAssetUsageState>;

export function collectGalleryAssetUsage(suiteLibrary: PetSuiteLibrary): GalleryAssetUsageMap {
  return suiteLibrary.suites.reduce<GalleryAssetUsageMap>((usage, suite) => {
    const isActiveSuite = suite.id === suiteLibrary.activeSuiteId;

    Object.values(suite.appearanceRefs).forEach((ref) => {
      if (!ref) {
        return;
      }

      usage[ref.assetId] = {
        active: (usage[ref.assetId]?.active ?? false) || isActiveSuite,
        locked: true,
      };
    });

    return usage;
  }, {});
}
```

- [ ] **Step 4: Render active/locked badge metadata**

In `renderGalleryCards()`, accept usage metadata and render a badge for active/locked items:

```html
<span class="pet-gallery-card__lock-badge" data-gallery-lock-badge>active</span>
```

Use `assetRef.assetId` from suite gallery items when computing card state.

- [ ] **Step 5: Run usage and console tests**

Run:

```bash
npx vitest run src/pet-gallery-usage.test.ts src/pet-console-app.test.ts
```

Expected: PASS.

---

### Task 6: Implement safe gallery membership deletion

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-preferences-service.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write deletion service tests**

Add service tests:

```ts
it('removes an unlocked gallery item from the active suite membership', () => {
  const storage = createStorageStub();
  const service = createPetPreferencesService({ storage });
  service.createSuite('Imported Pet');
  service.setGalleryItems([
    { id: 'unused', name: 'unused', originalImageName: 'unused.webp', userImageName: '', src: '/unused.webp', suiteId: 'suite-1' },
  ]);

  const nextPreferences = service.deleteGalleryItem('unused');
  const activeSuite = nextPreferences.suiteLibrary.suites.find((suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId);

  expect(activeSuite?.galleryItems).toEqual([]);
});
```

- [ ] **Step 2: Extend service interface**

Add to `PetPreferencesService`:

```ts
deleteGalleryItem(itemId: string): PetPreferences;
```

Implement it by removing membership from the active suite only when the item is not locked by `collectGalleryAssetUsage()`.

- [ ] **Step 3: Update console delete action**

Replace the placeholder toast with real behavior:

```ts
if (actionType === 'delete') {
  applyLocalPreferenceUpdate(() => preferencesService.deleteGalleryItem(action.dataset.galleryItemId ?? ''));
  syncMarkup();
  return;
}
```

For locked cards, render the delete button disabled with a title explaining “先解除动作组引用”。

- [ ] **Step 4: Write UI tests for locked delete**

Add test asserting locked item delete action is disabled:

```ts
expect(root.querySelector<HTMLButtonElement>('[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-idle"]')?.disabled).toBe(true);
```

- [ ] **Step 5: Run tests**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts src/pet-console-app.test.ts
```

Expected: PASS.

---

### Task 7: Final verification and documentation update

**Files:**
- Modify: `docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`

- [ ] **Step 1: Update issue with implemented phases**

Add an “已落地阶段” section listing completed phases and commit hashes.

- [ ] **Step 2: Run full verification**

Run:

```bash
npm test
npm run build
```

Expected:

- `npm test`: all Vitest files pass.
- `npm run build`: `tsc && vite build` exits 0.

- [ ] **Step 3: Commit in small commits**

Use repository style:

```bash
git add src/pet-preferences.ts src/pet-preferences.test.ts
git commit -m "feat: store gallery items on pet suites"

git add src/pet-preferences-service.ts src/pet-preferences-service.test.ts src/pet-suite-package-import.ts src/pet-suite-package-import.test.ts
git commit -m "fix: import zpet assets into suite galleries"

git add src/pet-gallery-usage.ts src/pet-gallery-usage.test.ts src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "feat: lock referenced suite gallery assets"

git add docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md
git commit -m "docs: document suite gallery storage progress"
```

---

## Self-review

- Spec coverage: covers duplicate import, suite-owned gallery membership, active/locked deletion semantics, visible fallback removal, and migration direction from the issue document.
- Placeholder scan: no TBD/TODO placeholders remain; implementation snippets specify exact files, functions, and expected test commands.
- Type consistency: uses existing `PetSuite`, `PetGalleryItem`, `PetSuiteLibrary`, `SuiteAssetRef`, and `DEFAULT_PET_REST_CONFIG` names.
