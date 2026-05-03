# Suite Gallery Space Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `.zpet` packages preserve each suite's gallery space, including unused replacement candidate images, and restore that gallery membership on import.

**Architecture:** Treat `PetSuite.galleryItems` as suite-scoped package data, not only an active-suite UI projection. Manifest and bundle validation must count package refs from both `appearanceRefs` and `galleryItems`; export packages all non-system assets in the active suite gallery space; import rewrites package refs back to installed user refs and keeps imported gallery membership on the new suite.

**Tech Stack:** TypeScript, Vitest, existing pure package/import/export modules, existing app data asset store driver abstractions.

---

## File Structure

- Modify `src/pet-preferences.ts`: add `galleryItems` to `PetPortableSuite`, export package creation, package sanitize/import path.
- Modify `src/pet-suite-package-manifest.ts`: add manifest-level gallery item refs, sanitize package/system refs, rewrite user refs to package refs.
- Modify `src/pet-suite-package-bundle.ts`: include package refs from `manifest.suite.galleryItems` in bundle validation.
- Modify `src/pet-suite-package-export.ts`: collect assets from active suite gallery space and rewrite gallery asset refs in the manifest.
- Modify `src/pet-suite-package-import.ts`: restore manifest gallery membership instead of deriving gallery items only from every asset payload.
- Modify tests: `src/pet-preferences.test.ts`, `src/pet-suite-package-manifest.test.ts`, `src/pet-suite-package-bundle.test.ts`, `src/pet-suite-package-export.test.ts`, `src/pet-suite-package-import.test.ts`.

Do not create commits unless the user explicitly requests them.

---

### Task 1: Portable Suite Carries Gallery Items

**Files:**
- Modify: `src/pet-preferences.test.ts`
- Modify: `src/pet-preferences.ts`

- [ ] **Step 1: Write the failing test**

Add this test near existing package export/import tests in `src/pet-preferences.test.ts`:

```ts
it("exports and imports portable suite gallery membership", () => {
	const preferences = sanitizePetPreferences({
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		createdActionGroups: [],
		galleryItems: [],
		gallerySystemItemNames: {},
		dividerPercent: 50,
		suiteLibrary: {
			activeSuiteId: "suite-custom",
			suites: [
				{
					id: "suite-custom",
					name: "Custom Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [
						{
							id: "candidate-smile",
							assetId: "user:upload/smile",
							name: "Smile candidate",
							originalImageName: "smile.webp",
							userImageName: "微笑",
							src: "asset://local/uploads/smile.webp",
							suiteId: "suite-custom",
						},
					],
				},
			],
		},
	});

	const suitePackage = exportActivePetSuitePackage(preferences);

	expect(suitePackage.suite.galleryItems).toEqual([
		expect.objectContaining({
			id: "candidate-smile",
			assetId: "user:upload/smile",
			suiteId: "suite-custom",
		}),
	]);

	const imported = importPetSuitePackage(sanitizePetPreferences({}), suitePackage);

	expect(imported?.suiteLibrary.suites[1].galleryItems).toEqual([
		expect.objectContaining({
			id: "candidate-smile",
			assetId: "user:upload/smile",
		}),
	]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/pet-preferences.test.ts -t "exports and imports portable suite gallery membership"`

Expected: FAIL because `PetPortableSuite` does not include `galleryItems` and imported suites currently set `galleryItems: []`.

- [ ] **Step 3: Write minimal implementation**

In `src/pet-preferences.ts`:

```ts
export interface PetPortableSuite {
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  galleryItems: PetGalleryItem[];
  aiPersona?: PetAiPersona;
}
```

Update imported suite creation:

```ts
galleryItems: cloneGalleryItems(portableSuite.galleryItems),
```

Update `createPortableSuite()`:

```ts
galleryItems: cloneGalleryItems(suite.galleryItems),
```

Update package fallback/sanitize to include:

```ts
galleryItems: [],
```

and return sanitized portable suite with:

```ts
galleryItems: sanitizeGalleryItems(candidate.galleryItems),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/pet-preferences.test.ts -t "exports and imports portable suite gallery membership"`

Expected: PASS.

---

### Task 2: Manifest and Bundle Validate Gallery Package Refs

**Files:**
- Modify: `src/pet-suite-package-manifest.test.ts`
- Modify: `src/pet-suite-package-bundle.test.ts`
- Modify: `src/pet-suite-package-manifest.ts`
- Modify: `src/pet-suite-package-bundle.ts`

- [ ] **Step 1: Write failing manifest test**

Extend the first manifest creation test in `src/pet-suite-package-manifest.test.ts` so the input suite includes:

```ts
galleryItems: [
  {
    id: 'gallery-working',
    assetId: 'user:upload/working',
    name: 'Working candidate',
    originalImageName: 'working.webp',
    userImageName: '',
    src: 'asset://local/uploads/working.webp',
    suiteId: 'suite-custom',
  },
  {
    id: 'gallery-system-idle',
    assetId: 'system:default-pet/idle',
    name: 'System idle',
    originalImageName: 'idle.webp',
    userImageName: '',
    src: '/assets/idle.webp',
    suiteId: 'suite-custom',
  },
],
```

Expect output `manifest.suite.galleryItems` to include package/system asset refs:

```ts
galleryItems: [
  expect.objectContaining({
    id: 'gallery-working',
    assetRef: { type: 'package', assetId: 'working' },
  }),
  expect.objectContaining({
    id: 'gallery-system-idle',
    assetRef: { type: 'system', assetId: 'default-pet/idle' },
  }),
],
```

- [ ] **Step 2: Write failing bundle test**

Add to `src/pet-suite-package-bundle.test.ts`:

```ts
it('lists package asset refs from suite gallery membership', () => {
  const manifest = createManifest();
  manifest.suite.galleryItems = [
    {
      id: 'gallery-alt',
      name: 'Alt candidate',
      originalImageName: 'alt.webp',
      userImageName: '',
      src: 'asset://local/alt.webp',
      assetRef: { type: 'package', assetId: 'alt' },
    },
  ];
  manifest.assets.alt = {
    path: 'assets/alt.webp',
    mime: 'image/webp',
    sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    size: 4,
  };

  expect(listPackageAssetRefs(manifest)).toEqual(['idle', 'alt']);
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/pet-suite-package-manifest.test.ts src/pet-suite-package-bundle.test.ts -t "gallery|lists package asset refs"`

Expected: FAIL because gallery refs are not represented or counted.

- [ ] **Step 4: Implement minimal manifest support**

In `src/pet-suite-package-manifest.ts`, define manifest gallery item shape:

```ts
export interface PetSuitePackageManifestGalleryItem extends Omit<PetGalleryItem, 'assetId'> {
  assetId?: string;
  assetRef?: PetSuitePackageAssetRef;
}
```

Import `type PetGalleryItem` from `pet-preferences`, add `galleryItems` to `PetSuitePackageManifestSuite`, sanitize each item by preserving safe display fields and accepting only `package`, `system`, or `user` refs that can resolve.

- [ ] **Step 5: Implement minimal bundle support**

In `src/pet-suite-package-bundle.ts`, extend `listPackageAssetRefs()` to scan both `manifest.suite.appearanceRefs` and `manifest.suite.galleryItems`:

```ts
for (const item of manifest.suite.galleryItems ?? []) {
  const ref = item.assetRef;
  if (ref?.type === 'package' && !assetIds.includes(ref.assetId)) {
    assetIds.push(ref.assetId);
  }
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run src/pet-suite-package-manifest.test.ts src/pet-suite-package-bundle.test.ts`

Expected: PASS.

---

### Task 3: Export Packages Suite Gallery Candidate Assets

**Files:**
- Modify: `src/pet-suite-package-export.test.ts`
- Modify: `src/pet-suite-package-export.ts`

- [ ] **Step 1: Replace obsolete test expectation**

Rename the existing test `keeps unused gallery membership out of portable package manifests` to:

```ts
it('packages unused suite gallery candidate assets into portable package manifests', async () => {
```

Change expectations to:

```ts
expect(bundle?.manifest.suite.galleryItems).toEqual([
  expect.objectContaining({
    id: 'unused-gallery-idle',
    assetRef: { type: 'package', assetId: 'custom-idle' },
  }),
]);
expect(bundle?.manifest.assets).toEqual({
  'custom-idle': {
    path: 'assets/custom-idle.webp',
    mime: 'image/webp',
    sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a',
    size: 4,
  },
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/pet-suite-package-export.test.ts -t "packages unused suite gallery candidate assets"`

Expected: FAIL because export currently ignores unused gallery membership.

- [ ] **Step 3: Implement export collection**

In `src/pet-suite-package-export.ts`, collect refs from active suite gallery items:

```ts
const activeSuite = preferences.suiteLibrary.suites.find(
  (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
);
const galleryAssetRefs = activeSuite?.galleryItems.flatMap((item) =>
  item.assetId?.startsWith('user:') ? [item.assetId] : [],
) ?? [];
```

Package each gallery user asset with package asset id derived from the final path segment:

```ts
function createPackageAssetIdFromUserAssetId(assetId: string): string {
  return assetId.split('/').at(-1) ?? 'asset';
}
```

Ensure duplicate asset ids are packaged once and gallery items in the manifest receive `assetRef: { type: 'package', assetId }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/pet-suite-package-export.test.ts -t "packages unused suite gallery candidate assets"`

Expected: PASS.

---

### Task 4: Import Restores Manifest Gallery Membership

**Files:**
- Modify: `src/pet-suite-package-import.test.ts`
- Modify: `src/pet-suite-package-import.ts`

- [ ] **Step 1: Write failing import test**

Change `createBundle()` in `src/pet-suite-package-import.test.ts` so `manifest.suite.galleryItems` includes a user-facing name:

```ts
galleryItems: [
  {
    id: 'gallery-idle-candidate',
    name: 'Idle candidate',
    originalImageName: 'idle.webp',
    userImageName: '候选待机',
    src: '',
    assetRef: { type: 'package', assetId: 'idle' },
  },
],
```

Update `adds imported package assets to the new suite-scoped gallery library` expected item:

```ts
expect.objectContaining({
  id: 'gallery-idle-candidate',
  name: 'Idle candidate',
  userImageName: '候选待机',
  src: 'asset://local/imported/pkg-1/idle.webp',
  assetId: 'user:imported/pkg-1/idle',
  suiteId: 'suite-1',
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/pet-suite-package-import.test.ts -t "adds imported package assets"`

Expected: FAIL because import currently derives gallery ids/names from package assets rather than preserving manifest membership.

- [ ] **Step 3: Implement import restoration**

In `src/pet-suite-package-import.ts`, replace derived gallery item creation with manifest membership mapping:

```ts
const importedGalleryItems = createImportedSuiteGalleryItems({
  installedAssets,
  packageAssets: bundle.manifest.assets,
  manifestGalleryItems: bundle.manifest.suite.galleryItems ?? [],
  suiteId: importedSuite.id,
});
```

When a manifest gallery item has a package ref, rewrite it to `assetId: installedAssets[ref.assetId].assetId` and `src: installedAssets[ref.assetId].src`. Preserve `id`, `name`, `originalImageName`, and `userImageName`; add `suiteId`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/pet-suite-package-import.test.ts -t "adds imported package assets"`

Expected: PASS.

---

### Task 5: Full Verification

**Files:**
- Verify only.

- [ ] **Step 1: Run related package/preference tests**

Run:

```bash
npx vitest run src/pet-preferences.test.ts src/pet-preferences-service.test.ts src/pet-suite-package-manifest.test.ts src/pet-suite-package-bundle.test.ts src/pet-suite-package-export.test.ts src/pet-suite-package-import.test.ts src/pet-suite-package-archive.test.ts
```

Expected: all tests pass.

- [ ] **Step 2: Run full test suite**

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 3: Run build**

Run: `npm run build`

Expected: `tsc && vite build` exits 0.

- [ ] **Step 4: Inspect diff**

Run: `GIT_MASTER=1 git diff --stat` and `GIT_MASTER=1 git diff --check`.

Expected: changed files are limited to docs, package/preference implementation, and tests; no whitespace errors.

---

## Self-Review

- Spec coverage: Tasks cover portable suite data, manifest serialization/sanitization, bundle validation, export collection, import restoration, and verification.
- Placeholder scan: No placeholder work remains; each task names exact files, test commands, and expected failure/pass behavior.
- Type consistency: `galleryItems`, `assetId`, `assetRef`, `PetSuitePackageAssetRef`, and `PetGalleryItem` are used consistently across tasks.
