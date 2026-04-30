# Zpet Manifest Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a pure TypeScript `.zpet` manifest boundary that can parse, sanitize, serialize, and validate portable suite manifests before any zip, Tauri filesystem, or UI work exists.

**Architecture:** Create a focused `src/pet-suite-package-manifest.ts` module that owns portable manifest schema concerns: package asset refs, package asset metadata, path safety, mime allowlist, sha256 shape, manifest parsing, and JSON writing. Keep `src/pet-preferences.ts` as the current suite object import/export boundary, keep `src/pet-installed-asset-store.ts` as the installed user asset index boundary, and do not introduce zip I/O or app-data installation in this increment.

**Tech Stack:** TypeScript, Vitest, existing Vite/Tauri project conventions.

---

## File Structure

- Create `src/pet-suite-package-manifest.ts`
  - Owns portable `.zpet` `manifest.json` types and pure helpers.
  - Imports reusable sanitizers from `src/pet-preferences.ts` for suite fields.
  - Does not import Tauri APIs, DOM APIs, Node filesystem APIs, zip libraries, or UI code.
- Create `src/pet-suite-package-manifest.test.ts`
  - Covers manifest creation, parse/serialize round trip, package asset refs, asset metadata validation, safe path rejection, and unsupported version failure.
- Modify `docs/architecture/assets/pet-suite-package-and-asset-store.md`
  - Adds the new manifest module to “当前代码位置”.

Do not modify `src/pet-console-app.ts`, `src-tauri/src/lib.rs`, `package.json`, `src/pet-gallery-import.ts`, runtime modules, or image-manager modules in this plan.

## Commit Policy

The repository instructions say not to commit without explicit user request. Each task includes a suggested commit message for humans, but the implementing agent must not run `git commit` unless the user explicitly asks for commits.

---

### Task 1: Define manifest tests first

**Files:**
- Create: `src/pet-suite-package-manifest.test.ts`
- Later create: `src/pet-suite-package-manifest.ts`

- [ ] **Step 1: Write the failing manifest boundary tests**

Create `src/pet-suite-package-manifest.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import {
  createPetSuitePackageManifest,
  parsePetSuitePackageManifestJson,
  serializePetSuitePackageManifest,
} from './pet-suite-package-manifest';

describe('pet-suite-package-manifest', () => {
  it('creates a versioned manifest from a portable suite package and asset metadata', () => {
    expect(createPetSuitePackageManifest({
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Example Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {
          idle: '/local-preview.webp',
        },
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'user', assetId: 'user:upload/working' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
    }, {
      working: {
        path: 'assets/working.webp',
        mime: 'image/webp',
        sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        size: 123456,
      },
    })).toEqual({
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Example Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'package', assetId: 'working' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
      assets: {
        working: {
          path: 'assets/working.webp',
          mime: 'image/webp',
          sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          size: 123456,
        },
      },
    });
  });

  it('parses and serializes a safe manifest with package asset refs', () => {
    const json = JSON.stringify({
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: '  Imported Pet  ',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {
          idle: 'file:///private/preview.webp',
        },
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.png',
          mime: 'image/png',
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          size: 2048.4,
        },
      },
    });

    const manifest = parsePetSuitePackageManifestJson(json);

    expect(manifest).toEqual({
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Imported Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.png',
          mime: 'image/png',
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          size: 2048,
        },
      },
    });
    expect(parsePetSuitePackageManifestJson(serializePetSuitePackageManifest(manifest))).toEqual(manifest);
  });

  it('rejects unsafe manifests without producing partial data', () => {
    const unsafeManifests = [
      null,
      { format: 'wrong', version: 1, suite: {}, assets: {} },
      { format: 'z-pet-suite', version: 2, suite: {}, assets: {} },
      {
        format: 'z-pet-suite',
        version: 1,
        suite: {
          name: 'Unsafe Path',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: '../idle.png',
            mime: 'image/png',
            sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            size: 1024,
          },
        },
      },
      {
        format: 'z-pet-suite',
        version: 1,
        suite: {
          name: 'Unsupported Mime',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: 'assets/idle.jpg',
            mime: 'image/jpeg',
            sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            size: 1024,
          },
        },
      },
      {
        format: 'z-pet-suite',
        version: 1,
        suite: {
          name: 'Missing Asset',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'missing' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {},
      },
    ];

    for (const manifest of unsafeManifests) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify(manifest))).toBeNull();
    }
    expect(parsePetSuitePackageManifestJson('{')).toBeNull();
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts
```

Expected: FAIL because `src/pet-suite-package-manifest.ts` does not exist.

Suggested commit message if the user explicitly requested commits: `test: define zpet manifest boundary`.

---

### Task 2: Implement the pure manifest module

**Files:**
- Create: `src/pet-suite-package-manifest.ts`
- Test: `src/pet-suite-package-manifest.test.ts`

- [ ] **Step 1: Add the manifest module implementation**

Create `src/pet-suite-package-manifest.ts` with:

```ts
import type { PetVisualSlot } from './pet-appearance';
import {
  type PetPortableSuite,
  type PetSuitePackage,
  type SuiteAssetRef,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeRestConfig,
  sanitizeSuiteAssetRefs,
  sanitizeActionEditorActionGroupSettings,
} from './pet-preferences';

export type PetSuitePackageAssetMime = 'image/png' | 'image/webp';

export type PetSuitePackageAssetRef = SuiteAssetRef | {
  type: 'package';
  assetId: string;
};

export type PetSuitePackageAppearanceRefs = Partial<Record<PetVisualSlot, PetSuitePackageAssetRef>>;

export interface PetSuitePackageManifestAsset {
  path: string;
  mime: PetSuitePackageAssetMime;
  sha256: string;
  size: number;
}

export type PetSuitePackageManifestAssets = Record<string, PetSuitePackageManifestAsset>;

export interface PetSuitePackageManifestSuite extends Omit<PetPortableSuite, 'appearanceRefs'> {
  appearanceRefs: PetSuitePackageAppearanceRefs;
}

export interface PetSuitePackageManifest {
  format: 'z-pet-suite';
  version: 1;
  suite: PetSuitePackageManifestSuite;
  assets: PetSuitePackageManifestAssets;
}

const MANIFEST_FORMAT = 'z-pet-suite';
const MANIFEST_VERSION = 1;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/i;
const SUPPORTED_VISUAL_SLOTS = [
  'idle',
  'working',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
] as const satisfies readonly PetVisualSlot[];

export function createPetSuitePackageManifest(
  suitePackage: PetSuitePackage,
  assets: PetSuitePackageManifestAssets = {},
): PetSuitePackageManifest | null {
  return sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs: rewriteUserRefsToPackageRefs(suitePackage.suite.appearanceRefs, assets),
    },
    assets,
  });
}

export function parsePetSuitePackageManifestJson(json: string): PetSuitePackageManifest | null {
  try {
    return sanitizePetSuitePackageManifest(JSON.parse(json));
  } catch {
    return null;
  }
}

export function serializePetSuitePackageManifest(manifest: PetSuitePackageManifest): string {
  return JSON.stringify(manifest, null, 2);
}

export function sanitizePetSuitePackageManifest(value: unknown): PetSuitePackageManifest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown; assets?: unknown };
  if (candidate.format !== MANIFEST_FORMAT || candidate.version !== MANIFEST_VERSION) {
    return null;
  }

  const assets = sanitizeManifestAssets(candidate.assets);
  if (!assets) {
    return null;
  }

  const suite = sanitizeManifestSuite(candidate.suite, assets);
  if (!suite) {
    return null;
  }

  return {
    format: MANIFEST_FORMAT,
    version: MANIFEST_VERSION,
    suite,
    assets,
  };
}

function rewriteUserRefsToPackageRefs(
  refs: PetPortableSuite['appearanceRefs'],
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs {
  const assetIds = Object.keys(assets);

  return SUPPORTED_VISUAL_SLOTS.reduce<PetSuitePackageAppearanceRefs>((rewrittenRefs, slot) => {
    const ref = refs[slot];
    if (!ref) {
      return rewrittenRefs;
    }

    if (ref.type === 'system') {
      rewrittenRefs[slot] = { ...ref };
      return rewrittenRefs;
    }

    const matchingPackageAssetId = assetIds.find((assetId) => ref.assetId.endsWith(`/${assetId}`));
    if (matchingPackageAssetId) {
      rewrittenRefs[slot] = { type: 'package', assetId: matchingPackageAssetId };
    }

    return rewrittenRefs;
  }, {});
}

function sanitizeManifestSuite(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestSuite>;
  const appearanceRefs = sanitizeManifestAppearanceRefs(candidate.appearanceRefs, assets);
  if (!appearanceRefs) {
    return null;
  }

  return {
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : 'Imported Pet',
    restConfig: sanitizeRestConfig(candidate.restConfig),
    appearanceSources: sanitizeAppearanceSources(candidate.appearanceSources),
    appearanceRefs,
    actionEditorActionGroupSettings: sanitizeActionEditorActionGroupSettings(candidate.actionEditorActionGroupSettings),
    createdActionGroups: sanitizeCreatedActionGroups(candidate.createdActionGroups),
  };
}

function sanitizeManifestAppearanceRefs(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs | null {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  const sanitizedSystemAndUserRefs = sanitizeSuiteAssetRefs(value);

  return SUPPORTED_VISUAL_SLOTS.reduce<PetSuitePackageAppearanceRefs | null>((refs, slot) => {
    if (refs === null) {
      return null;
    }

    const ref = sanitizeManifestAppearanceRef(candidate[slot]);
    if (!ref) {
      return refs;
    }

    if (ref.type === 'package' && !assets[ref.assetId]) {
      return null;
    }

    refs[slot] = ref.type === 'package'
      ? ref
      : sanitizedSystemAndUserRefs[slot] ?? ref;
    return refs;
  }, {});
}

function sanitizeManifestAppearanceRef(value: unknown): PetSuitePackageAssetRef | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetSuitePackageAssetRef>;
  if (candidate.type === 'package') {
    const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
    return isSafePackageAssetId(assetId) ? { type: 'package', assetId } : undefined;
  }

  return sanitizeSuiteAssetRefs({ idle: candidate }).idle;
}

function sanitizeManifestAssets(value: unknown): PetSuitePackageManifestAssets | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return Object.entries(value as Record<string, unknown>).reduce<PetSuitePackageManifestAssets | null>((assets, [rawAssetId, rawAsset]) => {
    if (assets === null) {
      return null;
    }

    const assetId = rawAssetId.trim();
    const asset = sanitizeManifestAsset(rawAsset);
    if (!isSafePackageAssetId(assetId) || !asset) {
      return null;
    }

    assets[assetId] = asset;
    return assets;
  }, {});
}

function sanitizeManifestAsset(value: unknown): PetSuitePackageManifestAsset | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestAsset>;
  const path = typeof candidate.path === 'string' ? candidate.path.trim() : '';
  const sha256 = typeof candidate.sha256 === 'string' ? candidate.sha256.trim().toLowerCase() : '';

  if (!isSafePackageAssetPath(path)) {
    return null;
  }

  if (candidate.mime !== 'image/png' && candidate.mime !== 'image/webp') {
    return null;
  }

  if (!SHA256_PATTERN.test(sha256)) {
    return null;
  }

  if (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size) || candidate.size <= 0) {
    return null;
  }

  return {
    path,
    mime: candidate.mime,
    sha256,
    size: Math.round(candidate.size),
  };
}

function isSafePackageAssetId(assetId: string): boolean {
  if (assetId.length === 0 || assetId.length > 128) {
    return false;
  }

  return PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafePackageAssetPath(path: string): boolean {
  if (path.length === 0 || path.length > 512 || path.includes('\0')) {
    return false;
  }

  if (path.startsWith('/') || path.includes('://') || path.includes('..')) {
    return false;
  }

  return PACKAGE_ASSET_PATH_PATTERN.test(path);
}
```

- [ ] **Step 2: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts
```

Expected: PASS for all tests in `src/pet-suite-package-manifest.test.ts`.

Suggested commit message if the user explicitly requested commits: `feat: add zpet manifest boundary`.

---

### Task 3: Tighten manifest edge cases

**Files:**
- Modify: `src/pet-suite-package-manifest.test.ts`
- Modify: `src/pet-suite-package-manifest.ts`

- [ ] **Step 1: Add focused tests for path and ref safety**

Append these tests inside the existing `describe('pet-suite-package-manifest', () => { ... })` block:

```ts
  it('allows only png and webp package paths that match manifest mime', () => {
    const baseManifest = {
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Mime Match',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
    };

    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...baseManifest,
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/png',
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          size: 1024,
        },
      },
    }))).toBeNull();

    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...baseManifest,
      assets: {
        idle: {
          path: 'assets/idle.png',
          mime: 'image/png',
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          size: 1024,
        },
      },
    }))).not.toBeNull();
  });
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts
```

Expected: FAIL because the initial implementation validates extension allowlist but does not yet require path extension and manifest mime to agree.

- [ ] **Step 3: Require path extension and mime agreement**

In `src/pet-suite-package-manifest.ts`, update `sanitizeManifestAsset()` by inserting this check after the mime allowlist check:

```ts
  if (!doesPackageAssetPathMatchMime(path, candidate.mime)) {
    return null;
  }
```

Then add this helper near `isSafePackageAssetPath()`:

```ts
function doesPackageAssetPathMatchMime(path: string, mime: PetSuitePackageAssetMime): boolean {
  if (mime === 'image/png') {
    return path.toLowerCase().endsWith('.png');
  }

  return path.toLowerCase().endsWith('.webp');
}
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts
```

Expected: PASS for all manifest tests.

Suggested commit message if the user explicitly requested commits: `fix: validate zpet asset mime paths`.

---

### Task 4: Update architecture documentation

**Files:**
- Modify: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Document the new manifest boundary**

In `docs/architecture/assets/pet-suite-package-and-asset-store.md`, under `## 当前代码位置`, add this bullet after the `src/pet-installed-asset-store.ts` bullet:

```md
- `src/pet-suite-package-manifest.ts`：portable `.zpet` manifest 的最小纯数据边界，负责校验 `manifest.json` 的 format/version、package asset refs、包内相对素材路径、mime、size 与 sha256；真实 zip I/O、导入 staging、Tauri app data 落盘与 package asset ref 到本机 user asset ref 的重写仍等待后续落地。
```

- [ ] **Step 2: Run the focused tests**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts src/pet-preferences.test.ts src/pet-installed-asset-store.test.ts src/pet-asset-registry.test.ts
```

Expected: PASS for all four test files. This confirms the manifest boundary does not break the existing suite package, installed asset store, or resolver foundations.

Suggested commit message if the user explicitly requested commits: `docs: document zpet manifest boundary`.

---

### Task 5: Final verification

**Files:**
- Check: `src/pet-suite-package-manifest.ts`
- Check: `src/pet-suite-package-manifest.test.ts`
- Check: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Run language diagnostics on modified source and test files**

Run LSP diagnostics for:

```text
src/pet-suite-package-manifest.ts
src/pet-suite-package-manifest.test.ts
```

Expected: zero TypeScript errors.

- [ ] **Step 2: Run focused tests**

Run:

```bash
npx vitest run src/pet-suite-package-manifest.test.ts src/pet-preferences.test.ts src/pet-installed-asset-store.test.ts src/pet-asset-registry.test.ts
```

Expected: PASS for all four test files.

- [ ] **Step 3: Run full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 4: Run production build**

Run:

```bash
npm run build
```

Expected: PASS; `tsc && vite build` exits with code 0.

- [ ] **Step 5: Review git diff without committing**

Run:

```bash
git diff -- src/pet-suite-package-manifest.ts src/pet-suite-package-manifest.test.ts docs/architecture/assets/pet-suite-package-and-asset-store.md docs/superpowers/plans/2026-04-27-zpet-manifest-boundary.md
```

Expected: Diff contains only the manifest boundary module, tests, architecture doc update, and this implementation plan. No UI, Tauri, package script, runtime, or unrelated formatting changes.

Final suggested commit message if the user explicitly requested commits: `feat: add zpet manifest boundary`.

---

## Self-Review

- Spec coverage: The plan implements the approved next slice: pure `.zpet` manifest reader/writer boundary. It explicitly excludes zip I/O, Tauri filesystem installation, UI entry points, and app-data persistence.
- Placeholder scan: No task relies on unspecified future behavior. Each code-changing task includes exact file paths, concrete test code, concrete implementation code, commands, and expected results.
- Type consistency: `PetSuitePackageManifest`, `PetSuitePackageManifestAsset`, `PetSuitePackageAssetRef`, `parsePetSuitePackageManifestJson()`, `serializePetSuitePackageManifest()`, and `createPetSuitePackageManifest()` are defined before use and used consistently across tests and implementation.
- Safety check: The plan rejects unsupported format/version, unsafe package asset paths, unsupported mime types, invalid sha256, non-positive sizes, and package refs with no matching manifest asset.
