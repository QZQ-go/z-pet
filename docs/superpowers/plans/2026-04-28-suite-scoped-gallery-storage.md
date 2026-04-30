# Suite-scoped Gallery Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move visible gallery membership out of global `localAppState.galleryItems` and into each `PetSuite`, without leaking unused gallery materials into `.zpet` exports.

**Architecture:** A suite owns visible gallery membership and runtime refs; the installed asset store owns physical files, hashes, MIME, size, and resolver URLs. Runtime continues to consume resolved `appearanceSources`, while gallery locking/deletion uses stable asset identity derived from suite refs and gallery membership.

**Tech Stack:** TypeScript, Vitest, Vite, Tauri app data asset store, existing `PetPreferences` persistence codec.

---

## Context

Read before implementation:

- `docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.md`
- `docs/architecture/state/pet-suite-profile-boundary.md`
- `docs/architecture/state/preferences-state.md`

Validated current facts:

- `src/pet-preferences.ts` currently defines `PetSuite` without `galleryItems`, `PetGalleryItem` with `src` and optional `suiteId`, and `PetPortableSuite = Omit<PetSuite, 'id'>`.
- `sanitizePetPreferences()` projects `localAppState.galleryItems` into top-level `preferences.galleryItems`; `savePetPreferences()` mirrors top-level `galleryItems` back into `localAppState`.
- `src/pet-preferences-service.ts` currently writes gallery changes globally through `setGalleryItems()` and `setGalleryItemUserImageName()`.
- `src/pet-suite-package-import.ts` installs package assets under `user:imported/<package-id>/<asset-id>`, creates suite-tagged gallery items, then appends them to global gallery arrays.
- `src/pet-console-app.ts` currently scopes gallery display by filtering global gallery items with `suiteId`, but picker apply still writes `setAppearanceSource(slot, resolvedItem.src)`.
- `src/pet-app-data-asset-store.ts` stores upload/imported files by asset/package IDs, not suite IDs.

Current stopgap commits should stay for now:

- `d4f4b7e fix: skip duplicate zpet package imports`
- `0004863 fix: hide duplicate gallery system assets`

They reduce ongoing damage, but this plan replaces the underlying model instead of relying on `src` de-duplication.

## Non-negotiable implementation constraints

- Do not treat `src` as the primary identity for lock/delete semantics. Keep `src` as render output only.
- Do not let suite gallery membership enter portable package exports. `.zpet` exports only assets actually referenced by active suite runtime refs.
- Do not make `localAppState.galleryItems` canonical again. It can exist only as a temporary compatibility projection.
- Do not implement physical asset deletion until membership and reference scanning both use stable asset identity.
- Do not remove the existing duplicate-import stopgap until suite-owned membership tests cover the same behavior.

## File Structure

- Modify `src/pet-preferences.ts`: add suite-owned gallery membership, add stable gallery asset identity, make portable suite export explicit, migrate legacy global gallery items, and keep compatibility projections.
- Modify `src/pet-preferences-service.ts`: write gallery edits to the active suite instead of global local app state; keep projection sync in saved snapshots.
- Modify `src/pet-suite-package-import.ts`: attach imported package gallery items to the imported suite and preserve duplicate import idempotency.
- Modify `src/pet-suite-package-export.ts`: prove export still packs only active suite refs, not suite gallery membership.
- Modify `src/pet-console-app.ts`: build gallery from active suite membership; stop using active appearance fallback as normal gallery content; render active/locked state from usage metadata.
- Create `src/pet-gallery-usage.ts`: compute gallery item usage and deletion locks from stable asset IDs, `appearanceRefs`, and legacy `appearanceSources` fallback.
- Update `src/pet-preferences.test.ts`, `src/pet-preferences-service.test.ts`, `src/pet-suite-package-import.test.ts`, `src/pet-suite-package-export.test.ts`, `src/pet-console-app.test.ts`, and add `src/pet-gallery-usage.test.ts`.

---

### Task 1: Add suite-owned gallery membership without export leakage

**Files:**
- Modify: `src/pet-preferences.ts`
- Test: `src/pet-preferences.test.ts`
- Test: `src/pet-suite-package-export.test.ts`

- [ ] **Step 1: Write failing tests for suite gallery ownership and export exclusion**

Add tests proving legacy suite-tagged gallery items migrate into suites, compatibility projection follows the active suite, and exported portable suites do not include gallery membership:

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
        assetId: 'user:imported/pkg-1/idle',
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
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
      ],
    },
  });

  expect(preferences.suiteLibrary.suites[0].galleryItems).toEqual([
    expect.objectContaining({
      id: 'suite-1-gallery-idle',
      assetId: 'user:imported/pkg-1/idle',
      suiteId: 'suite-1',
    }),
  ]);
  expect(preferences.galleryItems).toEqual(preferences.suiteLibrary.suites[0].galleryItems);
  expect(preferences.localAppState.galleryItems).toEqual(preferences.suiteLibrary.suites[0].galleryItems);
});

it('does not include suite gallery membership in portable package exports', () => {
  const preferences = sanitizePetPreferences({
    suiteLibrary: {
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Imported Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: {},
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [
            {
              id: 'unused-material',
              name: 'unused',
              originalImageName: 'unused.webp',
              userImageName: '',
              src: 'asset://local/imported/pkg-1/unused.webp',
              assetId: 'user:imported/pkg-1/unused',
              suiteId: 'suite-1',
            },
          ],
        },
      ],
    },
  });

  const packageData = exportActivePetSuitePackage(preferences);

  expect('galleryItems' in packageData.suite).toBe(false);
});
```

- [ ] **Step 2: Run focused tests and verify they fail**

Run:

```bash
npx vitest run src/pet-preferences.test.ts src/pet-suite-package-export.test.ts --testNamePattern "gallery|portable package"
```

Expected: FAIL because `PetSuite` has no `galleryItems`, `PetGalleryItem` has no `assetId`, and portable suite typing currently follows `PetSuite` by `Omit<PetSuite, 'id'>`.

- [ ] **Step 3: Add stable asset identity to gallery items**

Update `PetGalleryItem` to keep `src` as render output and add optional stable identity for user assets:

```ts
export interface PetGalleryItem {
  id: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  src: string;
  assetId?: string;
  suiteId?: string;
}
```

Sanitize `assetId` only when it is a non-empty string:

```ts
function sanitizeGalleryItem(value: unknown): PetGalleryItem | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetGalleryItem>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const src = typeof candidate.src === 'string' ? candidate.src.trim() : '';

  if (!id || !src) {
    return null;
  }

  const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
  const suiteId = typeof candidate.suiteId === 'string' ? candidate.suiteId.trim() : '';

  return {
    id,
    name: typeof candidate.name === 'string' ? candidate.name.trim() : '',
    originalImageName: typeof candidate.originalImageName === 'string' ? candidate.originalImageName.trim() : '',
    userImageName: typeof candidate.userImageName === 'string' ? candidate.userImageName.trim() : '',
    src,
    ...(assetId ? { assetId } : {}),
    ...(suiteId ? { suiteId } : {}),
  };
}
```

- [ ] **Step 4: Add suite gallery membership to `PetSuite`**

Update `PetSuite`:

```ts
export interface PetSuite {
  id: string;
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  galleryItems: PetGalleryItem[];
}
```

In `sanitizeSuite()`, read `candidate.galleryItems` and fall back to `fallback.galleryItems`:

```ts
galleryItems: sanitizeGalleryItems(candidate.galleryItems ?? fallback.galleryItems),
```

Also update every suite creation/copy path to carry this field:

- `createFallbackSuite()` uses `galleryItems: []`.
- `createBlankSuite()` uses `galleryItems: []`.
- `cloneSuite()` copies `suite.galleryItems.map((item) => ({ ...item }))`.
- `updateActiveSuite()` preserves untouched suite gallery membership.

- [ ] **Step 5: Make portable suite schema explicit**

Replace the implicit type alias:

```ts
export type PetPortableSuite = Omit<PetSuite, 'id'>;
```

with an explicit export-safe shape:

```ts
export interface PetPortableSuite {
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
}
```

Keep `createPortableSuite()` explicit and do not include `galleryItems`:

```ts
function createPortableSuite(suite: PetSuite): PetPortableSuite {
  return {
    name: suite.name,
    restConfig: { ...suite.restConfig },
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(suite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    createdActionGroups: suite.createdActionGroups.map((group) => ({ ...group })),
  };
}
```

- [ ] **Step 6: Migrate legacy global gallery items into suite membership**

Inside `sanitizePetPreferences()`, after `suiteLibrary` is sanitized, merge legacy top-level and local-app gallery items into suite membership:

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
        galleryItems: [
          ...suite.galleryItems,
          ...migratedItems.map((item) => ({ ...item, suiteId: suite.id })),
        ],
      };
    }),
  };
}
```

Use both possible legacy sources:

```ts
const legacyGalleryItems = [
  ...sanitizeGalleryItems(preferences.galleryItems),
  ...sanitizeGalleryItems(
    typeof preferences.localAppState === 'object' && preferences.localAppState !== null
      ? (preferences.localAppState as Partial<PetLocalAppState>).galleryItems
      : undefined,
  ),
];
const suiteLibraryWithGallery = attachLegacyGalleryItemsToSuites(suiteLibrary, legacyGalleryItems);
const activeSuite = suiteLibraryWithGallery.suites.find((suite) => suite.id === suiteLibraryWithGallery.activeSuiteId)
  ?? suiteLibraryWithGallery.suites[0];
const activeSuiteGalleryItems = activeSuite.galleryItems.map((item) => ({ ...item, suiteId: activeSuite.id }));
```

Return the active suite projection only for compatibility:

```ts
galleryItems: activeSuiteGalleryItems,
localAppState: {
  ...localAppState,
  galleryItems: activeSuiteGalleryItems,
},
suiteLibrary: suiteLibraryWithGallery,
```

- [ ] **Step 7: Update save synchronization**

Update `synchronizeSuiteLibraryInput()` so active suite gallery membership is preserved from `preferences.suiteLibrary`, not overwritten by the root compatibility projection:

```ts
suites: preferences.suiteLibrary.suites.map((suite) =>
  suite.id === preferences.suiteLibrary?.activeSuiteId
    ? {
        ...suite,
        restConfig: preferences.restConfig,
        appearanceSources: preferences.appearanceSources,
        appearanceRefs: preferences.appearanceRefs ?? suite.appearanceRefs,
        actionEditorActionGroupSettings: preferences.actionEditorActionGroupSettings ?? {},
        createdActionGroups,
        galleryItems: suite.galleryItems.map((item) => ({ ...item, suiteId: suite.id })),
      }
    : suite,
),
```

Keep `synchronizeLocalAppStateInput()` as projection only:

```ts
galleryItems: preferences.galleryItems ?? [],
```

- [ ] **Step 8: Run preferences and export tests**

Run:

```bash
npx vitest run src/pet-preferences.test.ts src/pet-suite-package-export.test.ts
```

Expected: PASS.

---

### Task 2: Route gallery writes through the active suite

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Write failing tests for active-suite gallery writes**

Add tests proving gallery edits only affect the active suite and root/local gallery arrays are compatibility projections:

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
      assetId: 'user:imported/pkg-1/idle',
      suiteId: 'suite-1',
    },
  ]);

  const activeSuite = nextPreferences.suiteLibrary.suites.find(
    (suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId,
  );
  const inactiveSuite = nextPreferences.suiteLibrary.suites.find((suite) => suite.id === DEFAULT_PET_SUITE_ID);

  expect(activeSuite?.galleryItems).toEqual([
    expect.objectContaining({ id: 'suite-1-gallery-idle', assetId: 'user:imported/pkg-1/idle', suiteId: activeSuite?.id }),
  ]);
  expect(inactiveSuite?.galleryItems).toEqual([]);
  expect(nextPreferences.galleryItems).toEqual(activeSuite?.galleryItems);
  expect(nextPreferences.localAppState.galleryItems).toEqual(activeSuite?.galleryItems);
});

it('renames a gallery item inside the active suite membership', () => {
  const storage = createStorageStub();
  const service = createPetPreferencesService({ storage });
  service.createSuite('Imported Pet');
  service.setGalleryItems([
    {
      id: 'suite-1-gallery-idle',
      name: 'idle',
      originalImageName: 'idle.webp',
      userImageName: '',
      src: 'asset://local/imported/pkg-1/idle.webp',
      assetId: 'user:imported/pkg-1/idle',
      suiteId: 'suite-1',
    },
  ]);

  const nextPreferences = service.setGalleryItemUserImageName('suite-1-gallery-idle', '安静待机');
  const activeSuite = nextPreferences.suiteLibrary.suites.find(
    (suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId,
  );

  expect(activeSuite?.galleryItems[0]?.userImageName).toBe('安静待机');
  expect(nextPreferences.galleryItems[0]?.userImageName).toBe('安静待机');
});
```

- [ ] **Step 2: Run focused tests and verify they fail**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts --testNamePattern "gallery items"
```

Expected: FAIL because service currently writes global `galleryItems/localAppState.galleryItems`.

- [ ] **Step 3: Add active-suite gallery helper**

Add helper:

```ts
function updateActiveSuiteGalleryItems(
  preferences: PetPreferences,
  galleryItems: PetGalleryItem[],
): PetPreferences {
  const activeSuiteId = preferences.suiteLibrary.activeSuiteId;
  const nextPreferences = updateActiveSuite(preferences, {
    galleryItems: galleryItems.map((item) => ({ ...item, suiteId: activeSuiteId })),
  });
  const activeSuite = getActiveSuite(nextPreferences);
  const projectedGalleryItems = activeSuite.galleryItems.map((item) => ({ ...item, suiteId: activeSuite.id }));

  return {
    ...nextPreferences,
    galleryItems: projectedGalleryItems,
    localAppState: {
      ...nextPreferences.localAppState,
      galleryItems: projectedGalleryItems,
    },
  };
}
```

Change `setGalleryItems()` to call `updateActiveSuiteGalleryItems()`.

- [ ] **Step 4: Update gallery item rename path**

Change `setGalleryItemUserImageName()` to map over the active suite's `galleryItems`:

```ts
setGalleryItemUserImageName(itemId, userImageName) {
  return commit((currentSnapshot) => {
    const activeSuite = getActiveSuite(currentSnapshot);
    return updateActiveSuiteGalleryItems(
      currentSnapshot,
      activeSuite.galleryItems.map((item) =>
        item.id === itemId
          ? { ...item, userImageName }
          : item,
      ),
    );
  });
},
```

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
    expect.objectContaining({
      id: 'suite-1-gallery-idle',
      assetId: 'user:imported/pkg-1/idle',
      suiteId: 'suite-1',
    }),
  ]);
  expect(importedPreferences?.galleryItems).toEqual([]);
  expect(importedPreferences?.localAppState.galleryItems).toEqual([]);
});
```

- [ ] **Step 2: Run focused import test and verify it fails**

Run:

```bash
npx vitest run src/pet-suite-package-import.test.ts --testNamePattern "stores imported package gallery items"
```

Expected: FAIL until import writes suite-owned gallery membership and stops appending to global arrays.

- [ ] **Step 3: Add stable asset IDs to imported gallery items**

Update `createImportedSuiteGalleryItems()`:

```ts
return Object.entries(installedAssets).map(([packageAssetId, installedAsset]) => {
  const originalImageName = packageAssets[packageAssetId]?.path.split('/').pop() ?? `${packageAssetId}.webp`;

  return {
    id: `${suiteId}-gallery-${packageAssetId}`,
    name: packageAssetId,
    originalImageName,
    userImageName: '',
    src: installedAsset.src,
    assetId: installedAsset.assetId,
    suiteId,
  };
});
```

- [ ] **Step 4: Update `importPetSuitePackageArchive()`**

After creating `importedGalleryItems`, update only the imported suite:

```ts
return sanitizePetPreferences({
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
});
```

Do not append imported gallery items to `importedPreferences.galleryItems` or `importedPreferences.localAppState.galleryItems`.

- [ ] **Step 5: Preserve duplicate import idempotency**

Keep the existing package duplicate detection from `d4f4b7e`. The same archive should return the original preferences when matching installed assets and suite refs already exist.

- [ ] **Step 6: Run package import tests**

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
    actionEditorActionGroupSettings: {},
    dividerPercent: 50,
    suiteLibrary: {
      activeSuiteId: 'suite-b',
      suites: [
        createTestSuite({
          id: 'suite-a',
          galleryItems: [
            { id: 'a-idle', name: 'idle', originalImageName: 'a.webp', userImageName: '', src: '/a.webp', assetId: 'user:imported/pkg-a/idle', suiteId: 'suite-a' },
          ],
        }),
        createTestSuite({
          id: 'suite-b',
          galleryItems: [
            { id: 'b-idle', name: 'idle', originalImageName: 'b.webp', userImageName: '', src: '/b.webp', assetId: 'user:imported/pkg-b/idle', suiteId: 'suite-b' },
          ],
        }),
      ],
    },
  });

  mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
  openGalleryPanel(root);

  expect(root.querySelector('[data-gallery-item-id="b-idle"]')).not.toBeNull();
  expect(root.querySelector('[data-gallery-item-id="a-idle"]')).toBeNull();
});
```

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

Keep `createSystemGalleryItems()` for action editor picker fallback, but pass an empty `systemItems` list to the main gallery panel for imported/user suites:

```ts
const galleryPanelSystemItems = isDefaultPetSuite(activeSuite) ? systemGalleryItems : [];
```

Then call:

```ts
renderGalleryPanel({
  systemItems: galleryPanelSystemItems,
  galleryItems: scopedGalleryItems,
  openMenuId: openGalleryMenuId,
  preferencesSnapshot: { gallerySystemItemNames },
})
```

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
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [],
        },
      ],
    });

    expect(usage.byAssetId['user:imported/pkg-1/idle']).toEqual({ active: true, locked: true });
  });

  it('marks legacy active suite appearance sources as active by src', () => {
    const usage = collectGalleryAssetUsage({
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Imported Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: { idle: 'asset://local/imported/pkg-1/idle.webp' },
          appearanceRefs: {},
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [],
        },
      ],
    });

    expect(usage.bySrc['asset://local/imported/pkg-1/idle.webp']).toEqual({ active: true, locked: true });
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
import type { PetGalleryItem, PetSuiteLibrary } from './pet-preferences';

export interface GalleryAssetUsageState {
  active: boolean;
  locked: boolean;
}

export interface GalleryAssetUsageMap {
  byAssetId: Record<string, GalleryAssetUsageState>;
  bySrc: Record<string, GalleryAssetUsageState>;
}

export function collectGalleryAssetUsage(suiteLibrary: PetSuiteLibrary): GalleryAssetUsageMap {
  return suiteLibrary.suites.reduce<GalleryAssetUsageMap>((usage, suite) => {
    const isActiveSuite = suite.id === suiteLibrary.activeSuiteId;

    Object.values(suite.appearanceRefs).forEach((ref) => {
      if (!ref) {
        return;
      }

      usage.byAssetId[ref.assetId] = {
        active: (usage.byAssetId[ref.assetId]?.active ?? false) || isActiveSuite,
        locked: true,
      };
    });

    Object.values(suite.appearanceSources).forEach((src) => {
      if (!src) {
        return;
      }

      usage.bySrc[src] = {
        active: (usage.bySrc[src]?.active ?? false) || isActiveSuite,
        locked: true,
      };
    });

    return usage;
  }, { byAssetId: {}, bySrc: {} });
}

export function resolveGalleryItemUsage(
  item: PetGalleryItem,
  usage: GalleryAssetUsageMap,
): GalleryAssetUsageState {
  if (item.assetId && usage.byAssetId[item.assetId]) {
    return usage.byAssetId[item.assetId];
  }

  return usage.bySrc[item.src] ?? { active: false, locked: false };
}
```

- [ ] **Step 4: Render active/locked badge metadata**

In `renderGalleryCards()`, accept usage metadata and render a badge for active/locked items:

```html
<span class="pet-gallery-card__lock-badge" data-gallery-lock-badge>active</span>
```

Use `resolveGalleryItemUsage(item, usage)` for each card.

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
    {
      id: 'unused',
      name: 'unused',
      originalImageName: 'unused.webp',
      userImageName: '',
      src: '/unused.webp',
      assetId: 'user:imported/pkg-1/unused',
      suiteId: 'suite-1',
    },
  ]);

  const nextPreferences = service.deleteGalleryItem('unused');
  const activeSuite = nextPreferences.suiteLibrary.suites.find((suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId);

  expect(activeSuite?.galleryItems).toEqual([]);
  expect(nextPreferences.galleryItems).toEqual([]);
  expect(nextPreferences.localAppState.galleryItems).toEqual([]);
});

it('does not remove a locked gallery item from the active suite membership', () => {
  const storage = createStorageStub();
  const service = createPetPreferencesService({ storage });
  service.createSuite('Imported Pet');
  service.setGalleryItems([
    {
      id: 'idle',
      name: 'idle',
      originalImageName: 'idle.webp',
      userImageName: '',
      src: '/idle.webp',
      assetId: 'user:imported/pkg-1/idle',
      suiteId: 'suite-1',
    },
  ]);
  service.setAppearanceSource('idle', '/idle.webp');

  const nextPreferences = service.deleteGalleryItem('idle');
  const activeSuite = nextPreferences.suiteLibrary.suites.find((suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId);

  expect(activeSuite?.galleryItems).toHaveLength(1);
});
```

- [ ] **Step 2: Extend service interface**

Add to `PetPreferencesService`:

```ts
deleteGalleryItem(itemId: string): PetPreferences;
```

Implement it by resolving the active suite item, collecting usage with `collectGalleryAssetUsage()`, and removing membership only when `resolveGalleryItemUsage(item, usage).locked` is false:

```ts
deleteGalleryItem(itemId) {
  return commit((currentSnapshot) => {
    const activeSuite = getActiveSuite(currentSnapshot);
    const item = activeSuite.galleryItems.find((galleryItem) => galleryItem.id === itemId);

    if (!item) {
      return currentSnapshot;
    }

    const usage = collectGalleryAssetUsage(currentSnapshot.suiteLibrary);
    if (resolveGalleryItemUsage(item, usage).locked) {
      return currentSnapshot;
    }

    return updateActiveSuiteGalleryItems(
      currentSnapshot,
      activeSuite.galleryItems.filter((galleryItem) => galleryItem.id !== itemId),
    );
  });
},
```

This task deletes suite membership only. It does not delete files from app data asset store.

- [ ] **Step 3: Update console delete action**

Replace the placeholder toast with real behavior:

```ts
if (actionType === 'delete') {
  applyLocalPreferenceUpdate(() => preferencesService.deleteGalleryItem(action.dataset.galleryItemId ?? ''));
  syncMarkup();
  return;
}
```

For locked cards, render the delete button disabled with a title explaining `先解除动作组引用`.

- [ ] **Step 4: Write UI tests for locked delete**

Add test asserting locked item delete action is disabled:

```ts
expect(
  root.querySelector<HTMLButtonElement>(
    '[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-idle"]',
  )?.disabled,
).toBe(true);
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
- Modify: `docs/architecture/assets/pet-suite-package-and-asset-store.md` if exported package/gallery boundary text changes during implementation
- Modify: `docs/architecture/state/preferences-state.md` if `localAppState.galleryItems` is fully removed rather than retained as projection

- [ ] **Step 1: Update issue with implemented phases**

Add an `已落地阶段` section listing completed phases and the verified behavior:

```md
## 已落地阶段

- Phase 2：`PetSuite.galleryItems` now owns visible gallery membership. `PetPreferences.galleryItems` and `localAppState.galleryItems` are compatibility projections of the active suite only.
- Phase 3：Imported/user suite gallery panels no longer render active appearance fallback as normal gallery materials.
- Phase 4：Gallery membership deletion removes only unlocked active-suite membership and does not delete app data files.
```

- [ ] **Step 2: Run full verification**

Run:

```bash
npm test
npm run build
```

Expected:

- `npm test`: all Vitest files pass.
- `npm run build`: `tsc && vite build` exits 0.

- [ ] **Step 3: Verify export boundary explicitly**

Confirm the final test suite includes an assertion equivalent to:

```ts
const packageData = exportActivePetSuitePackage(preferences);
expect('galleryItems' in packageData.suite).toBe(false);
```

Expected: The assertion passes, proving unused suite gallery membership does not leak into `.zpet` packages.

---

## Self-review

- Spec coverage: covers duplicate import, suite-owned gallery membership, active-suite-only gallery writes, export boundary safety, active/locked deletion semantics, visible fallback removal, and migration direction from the issue document.
- Placeholder scan: no placeholder markers remain; implementation snippets specify exact files, functions, and expected test commands.
- Type consistency: uses `PetSuite`, `PetGalleryItem.assetId`, `PetSuiteLibrary`, `SuiteAssetRef`, `PetPortableSuite`, and `DEFAULT_PET_REST_CONFIG` consistently.
