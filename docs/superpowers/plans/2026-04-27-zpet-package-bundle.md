# Zpet Package Bundle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a pure TypeScript `PetSuitePackageBundle` boundary that validates a `.zpet` manifest against in-memory package asset payloads before zip, Tauri filesystem, or UI work exists.

**Architecture:** Create `src/pet-suite-package-bundle.ts` as a focused validation layer above `src/pet-suite-package-manifest.ts`. It accepts a sanitized `PetSuitePackageManifest` plus in-memory payload descriptors, verifies refs and metadata consistency, and returns a deterministic bundle or `null`; it must not read files, calculate hashes, install assets, or touch suite library state.

**Tech Stack:** TypeScript, Vitest, existing Vite/Tauri project conventions.

---

## File Structure

- Create `src/pet-suite-package-bundle.ts`
  - Owns `PetSuitePackageAssetPayload`, `PetSuitePackageBundle`, `listPackageAssetRefs()`, `validatePackageAssetPayload()`, and `createPetSuitePackageBundle()`.
  - Imports only types from `src/pet-suite-package-manifest.ts`.
  - Does not import Tauri, DOM, Node filesystem, zip libraries, UI code, runtime modules, or image-manager modules.
- Create `src/pet-suite-package-bundle.test.ts`
  - Covers happy path, system refs, missing payloads, extra payloads, metadata mismatches, bytes length mismatch, and package ref listing.
- Modify `docs/architecture/assets/pet-suite-package-and-asset-store.md`
  - Adds the bundle module to “当前代码位置”.

Do not modify `src/pet-console-app.ts`, `src-tauri/src/lib.rs`, `package.json`, `src/pet-gallery-import.ts`, runtime modules, image-manager modules, or zip/package scripts in this plan.

## Commit Policy

The repository instructions say not to commit without explicit user request. Each task includes a suggested commit message for humans, but the implementing agent must not run `git commit` unless the user explicitly asks for commits.

---

### Task 1: Add bundle tests first

**Files:**
- Create: `src/pet-suite-package-bundle.test.ts`
- Later create: `src/pet-suite-package-bundle.ts`

- [ ] **Step 1: Write the failing bundle boundary tests**

Create `src/pet-suite-package-bundle.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import {
  createPetSuitePackageBundle,
  listPackageAssetRefs,
  validatePackageAssetPayload,
} from './pet-suite-package-bundle';
import type {
  PetSuitePackageManifest,
  PetSuitePackageManifestAsset,
} from './pet-suite-package-manifest';

const SHA256 = 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function createManifest(): PetSuitePackageManifest {
  return {
    format: 'z-pet-suite',
    version: 1,
    suite: {
      name: 'Bundle Pet',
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
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
      },
    },
  };
}

describe('pet-suite-package-bundle', () => {
  it('creates a bundle when manifest package refs and payloads match', () => {
    const manifest = createManifest();
    const assets = {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp' as const,
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    };

    expect(createPetSuitePackageBundle(manifest, assets)).toEqual({
      manifest,
      assets,
    });
  });

  it('lists only package asset refs from a manifest', () => {
    expect(listPackageAssetRefs(createManifest())).toEqual(['idle']);
  });

  it('does not require payloads for system-only manifests', () => {
    const manifest: PetSuitePackageManifest = {
      ...createManifest(),
      suite: {
        ...createManifest().suite,
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
      },
      assets: {},
    };

    expect(createPetSuitePackageBundle(manifest, {})).toEqual({
      manifest,
      assets: {},
    });
  });

  it('rejects bundles with missing or extra payloads', () => {
    const manifest = createManifest();

    expect(createPetSuitePackageBundle(manifest, {})).toBeNull();
    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
      unused: {
        path: 'assets/unused.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    })).toBeNull();
  });

  it('validates payload metadata against manifest asset metadata', () => {
    const asset: PetSuitePackageManifestAsset = {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
    };

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(true);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/wrong.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/png',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 5,
      bytes: new Uint8Array([1, 2, 3, 4, 5]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts
```

Expected: FAIL because `src/pet-suite-package-bundle.ts` does not exist.

Suggested commit message if the user explicitly requested commits: `test: define zpet bundle boundary`.

---

### Task 2: Implement the bundle module

**Files:**
- Create: `src/pet-suite-package-bundle.ts`
- Test: `src/pet-suite-package-bundle.test.ts`

- [ ] **Step 1: Add the bundle implementation**

Create `src/pet-suite-package-bundle.ts` with:

```ts
import type {
  PetSuitePackageAssetMime,
  PetSuitePackageManifest,
  PetSuitePackageManifestAsset,
} from './pet-suite-package-manifest';

export interface PetSuitePackageAssetPayload {
  path: string;
  mime: PetSuitePackageAssetMime;
  sha256: string;
  size: number;
  bytes: Uint8Array;
}

export type PetSuitePackageAssetPayloads = Record<string, PetSuitePackageAssetPayload>;

export interface PetSuitePackageBundle {
  manifest: PetSuitePackageManifest;
  assets: PetSuitePackageAssetPayloads;
}

export function listPackageAssetRefs(manifest: PetSuitePackageManifest): string[] {
  return Object.values(manifest.suite.appearanceRefs).reduce<string[]>((assetIds, ref) => {
    if (ref?.type === 'package' && !assetIds.includes(ref.assetId)) {
      assetIds.push(ref.assetId);
    }

    return assetIds;
  }, []);
}

export function validatePackageAssetPayload(
  asset: PetSuitePackageManifestAsset,
  payload: PetSuitePackageAssetPayload,
): boolean {
  return asset.path === payload.path
    && asset.mime === payload.mime
    && asset.sha256 === payload.sha256
    && asset.size === payload.size
    && payload.bytes.byteLength === asset.size;
}

export function createPetSuitePackageBundle(
  manifest: PetSuitePackageManifest,
  assets: PetSuitePackageAssetPayloads,
): PetSuitePackageBundle | null {
  const referencedAssetIds = listPackageAssetRefs(manifest);
  const payloadAssetIds = Object.keys(assets);

  if (referencedAssetIds.length !== payloadAssetIds.length) {
    return null;
  }

  for (const assetId of referencedAssetIds) {
    const manifestAsset = manifest.assets[assetId];
    const payload = assets[assetId];

    if (!manifestAsset || !payload || !validatePackageAssetPayload(manifestAsset, payload)) {
      return null;
    }
  }

  for (const assetId of payloadAssetIds) {
    if (!referencedAssetIds.includes(assetId)) {
      return null;
    }
  }

  return {
    manifest,
    assets,
  };
}
```

- [ ] **Step 2: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts
```

Expected: PASS for all tests in `src/pet-suite-package-bundle.test.ts`.

Suggested commit message if the user explicitly requested commits: `feat: add zpet bundle boundary`.

---

### Task 3: Add manifest integration and edge tests

**Files:**
- Modify: `src/pet-suite-package-bundle.test.ts`
- Modify: `src/pet-suite-package-bundle.ts` if the tests reveal a bug

- [ ] **Step 1: Add focused tests for duplicate refs and manifest assets without refs**

Append these tests inside `describe('pet-suite-package-bundle', () => { ... })`:

```ts
  it('deduplicates repeated package refs for the same asset', () => {
    const manifest = createManifest();
    manifest.suite.appearanceRefs = {
      idle: { type: 'package', assetId: 'idle' },
      'rest-phone': { type: 'package', assetId: 'idle' },
    };

    expect(listPackageAssetRefs(manifest)).toEqual(['idle']);
    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    })).not.toBeNull();
  });

  it('rejects manifest assets that are not referenced by the suite', () => {
    const manifest = createManifest();
    manifest.assets.unused = {
      path: 'assets/unused.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
    };

    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
      unused: {
        path: 'assets/unused.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    })).toBeNull();
  });
```

- [ ] **Step 2: Run the focused test and verify the result**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts
```

Expected: The repeated ref test should pass. The unreferenced manifest asset test may FAIL if Task 2 only compared payload ids; this exposes that manifest assets also need to match the referenced ref set.

- [ ] **Step 3: If needed, reject unreferenced manifest asset entries**

If the test fails, update `createPetSuitePackageBundle()` in `src/pet-suite-package-bundle.ts` so manifest asset ids also exactly match referenced ids:

```ts
  const manifestAssetIds = Object.keys(manifest.assets);

  if (
    referencedAssetIds.length !== payloadAssetIds.length
    || referencedAssetIds.length !== manifestAssetIds.length
  ) {
    return null;
  }
```

Then add this loop before returning the bundle:

```ts
  for (const assetId of manifestAssetIds) {
    if (!referencedAssetIds.includes(assetId)) {
      return null;
    }
  }
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts
```

Expected: PASS for all bundle tests.

Suggested commit message if the user explicitly requested commits: `fix: reject unreferenced zpet bundle assets`.

---

### Task 4: Update architecture documentation

**Files:**
- Modify: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Document the bundle boundary**

In `docs/architecture/assets/pet-suite-package-and-asset-store.md`, under `## 当前代码位置`, add this bullet after the `src/pet-suite-package-manifest.ts` bullet:

```md
- `src/pet-suite-package-bundle.ts`：portable suite package bundle 的最小纯数据边界，负责校验 manifest 中实际引用的 package asset refs 与内存素材 payload 是否一一对应，并确认 path、mime、sha256、size 与 bytes 长度一致；真实 zip I/O、hash 计算、导入 staging、Tauri app data 落盘与 package asset ref 到本机 user asset ref 的重写仍等待后续落地。
```

- [ ] **Step 2: Run focused related tests**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts src/pet-suite-package-manifest.test.ts src/pet-installed-asset-store.test.ts src/pet-asset-registry.test.ts
```

Expected: PASS for all four test files. This confirms the bundle layer does not break manifest, installed asset store, or resolver foundations.

Suggested commit message if the user explicitly requested commits: `docs: document zpet bundle boundary`.

---

### Task 5: Final verification

**Files:**
- Check: `src/pet-suite-package-bundle.ts`
- Check: `src/pet-suite-package-bundle.test.ts`
- Check: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Run language diagnostics on modified source and test files**

Run LSP diagnostics for:

```text
src/pet-suite-package-bundle.ts
src/pet-suite-package-bundle.test.ts
```

Expected: zero TypeScript errors.

- [ ] **Step 2: Run focused tests**

Run:

```bash
npx vitest run src/pet-suite-package-bundle.test.ts src/pet-suite-package-manifest.test.ts src/pet-installed-asset-store.test.ts src/pet-asset-registry.test.ts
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
git diff -- src/pet-suite-package-bundle.ts src/pet-suite-package-bundle.test.ts docs/architecture/assets/pet-suite-package-and-asset-store.md docs/superpowers/specs/2026-04-27-zpet-package-bundle-design.md docs/superpowers/plans/2026-04-27-zpet-package-bundle.md
```

Expected: Diff contains only the package bundle module, tests, architecture doc update, design spec, and this implementation plan. No UI, Tauri, package script, runtime, or unrelated formatting changes.

Final suggested commit message if the user explicitly requested commits: `feat: add zpet package bundle boundary`.

---

## Self-Review

- Spec coverage: The plan covers the approved pure `PetSuitePackageBundle` boundary, payload metadata consistency, package ref listing, rejection of missing/extra/unreferenced assets, bytes length checks, and architecture doc sync.
- Placeholder scan: No task relies on unspecified future behavior. Each code-changing step includes exact file paths, concrete test code, concrete implementation code, commands, and expected results.
- Type consistency: `PetSuitePackageAssetPayload`, `PetSuitePackageAssetPayloads`, `PetSuitePackageBundle`, `listPackageAssetRefs()`, `validatePackageAssetPayload()`, and `createPetSuitePackageBundle()` are defined before use and used consistently across tests and implementation.
- Scope check: The plan explicitly excludes zip reader/writer, Tauri app data filesystem work, hash calculation, image header/dimension validation, package ref installation, suite library writes, and UI changes.
