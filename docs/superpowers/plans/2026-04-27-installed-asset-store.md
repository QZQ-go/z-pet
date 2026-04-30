# Installed Asset Store Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a pure TypeScript installed user asset store foundation that turns local user asset index data into the existing `InstalledAssetRegistry` resolver input.

**Architecture:** Add a focused `src/pet-installed-asset-store.ts` module that owns installed user asset index types, sanitization, asset id validation, supported mime checks, and registry projection. Keep `src/pet-asset-registry.ts` as the resolver and avoid Tauri filesystem, `.zpet` zip I/O, or UI changes in this increment.

**Tech Stack:** TypeScript, Vitest, existing Vite/Tauri project conventions.

---

## File Structure

- Create `src/pet-installed-asset-store.ts`
  - Owns installed asset index types and pure helpers.
  - Imports only `InstalledAssetRegistry` from `src/pet-asset-registry.ts`.
  - Does not import Tauri APIs, DOM APIs, or package reader/writer code.
- Create `src/pet-installed-asset-store.test.ts`
  - Covers default index, validation, sanitization, registry projection, and resolver integration.
- Modify `docs/architecture/assets/pet-suite-package-and-asset-store.md`
  - Adds the new code location to “当前代码位置”.

Do not modify `src/pet-console-app.ts`, `src-tauri/src/lib.rs`, package scripts, or runtime/image-manager modules in this plan.

## Commit Policy

The repository instructions say not to commit without explicit user request. Each task includes a suggested commit message for humans, but the implementing agent must not run `git commit` unless the user explicitly asks for commits.

---

### Task 1: Add installed asset store types and default index

**Files:**
- Create: `src/pet-installed-asset-store.ts`
- Test: `src/pet-installed-asset-store.test.ts`

- [ ] **Step 1: Write the failing default/type export test**

Create `src/pet-installed-asset-store.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  isSupportedInstalledAssetMime,
  isUserAssetId,
} from './pet-installed-asset-store';

describe('pet-installed-asset-store', () => {
  it('starts with an empty versioned installed asset index', () => {
    expect(DEFAULT_INSTALLED_ASSET_STORE_INDEX).toEqual({
      version: 1,
      assets: [],
    });
  });

  it('recognizes supported installed asset mime types', () => {
    expect(isSupportedInstalledAssetMime('image/png')).toBe(true);
    expect(isSupportedInstalledAssetMime('image/webp')).toBe(true);
    expect(isSupportedInstalledAssetMime('image/jpeg')).toBe(false);
    expect(isSupportedInstalledAssetMime('image/svg+xml')).toBe(false);
  });

  it('recognizes only stable user asset ids', () => {
    expect(isUserAssetId('user:upload/idle')).toBe(true);
    expect(isUserAssetId('user:imported/pkg-1/idle')).toBe(true);
    expect(isUserAssetId('default-pet/idle')).toBe(false);
    expect(isUserAssetId('user:upload/../idle')).toBe(false);
    expect(isUserAssetId('user:upload/')).toBe(false);
    expect(isUserAssetId('user:upload/file://private')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: FAIL because `src/pet-installed-asset-store.ts` does not exist.

- [ ] **Step 3: Add the minimal installed asset store module**

Create `src/pet-installed-asset-store.ts` with:

```ts
import type { InstalledAssetRegistry } from './pet-asset-registry';

export type InstalledAssetStoreVersion = 1;
export type InstalledAssetMime = 'image/png' | 'image/webp';
export type InstalledAssetSource = 'upload' | 'imported';

export interface InstalledUserAssetEntry {
  assetId: string;
  src: string;
  hitTestSrc?: string;
  originalName?: string;
  mime: InstalledAssetMime;
  size: number;
  sha256?: string;
  source: InstalledAssetSource;
  packageId?: string;
}

export interface InstalledAssetStoreIndex {
  version: InstalledAssetStoreVersion;
  assets: InstalledUserAssetEntry[];
}

export const DEFAULT_INSTALLED_ASSET_STORE_INDEX: InstalledAssetStoreIndex = {
  version: 1,
  assets: [],
};

const USER_UPLOAD_ASSET_ID_PATTERN = /^user:upload\/[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const USER_IMPORTED_ASSET_ID_PATTERN = /^user:imported\/[A-Za-z0-9][A-Za-z0-9._~-]*\/[A-Za-z0-9][A-Za-z0-9._~-]*$/;

export function isSupportedInstalledAssetMime(value: unknown): value is InstalledAssetMime {
  return value === 'image/png' || value === 'image/webp';
}

export function isUserAssetId(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const normalizedValue = value.trim();

  if (normalizedValue.length === 0 || normalizedValue.length > 256) {
    return false;
  }

  if (normalizedValue.includes('://') || normalizedValue.includes('..')) {
    return false;
  }

  if (Array.from(normalizedValue).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  })) {
    return false;
  }

  return USER_UPLOAD_ASSET_ID_PATTERN.test(normalizedValue) || USER_IMPORTED_ASSET_ID_PATTERN.test(normalizedValue);
}
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: PASS for all 3 tests.

Suggested commit message if the user explicitly requested commits: `feat: add installed asset store types`.

---

### Task 2: Add sanitization for installed asset index input

**Files:**
- Modify: `src/pet-installed-asset-store.ts`
- Modify: `src/pet-installed-asset-store.test.ts`

- [ ] **Step 1: Add failing sanitization tests**

Append these tests inside the existing `describe('pet-installed-asset-store', () => { ... })` block in `src/pet-installed-asset-store.test.ts`:

```ts
  it('sanitizes a valid installed asset index', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 1,
      assets: [
        {
          assetId: ' user:upload/idle ',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          originalName: ' Idle Pet ',
          mime: 'image/webp',
          size: 12345.7,
          sha256: 'abcdef',
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/rest-phone.png',
          mime: 'image/png',
          size: 2048,
          source: 'imported',
          packageId: ' pkg-1 ',
        },
      ],
    })).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          originalName: 'Idle Pet',
          mime: 'image/webp',
          size: 12346,
          sha256: 'abcdef',
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/rest-phone.png',
          mime: 'image/png',
          size: 2048,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    });
  });

  it('drops invalid installed asset entries during sanitization', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 1,
      assets: [
        {
          assetId: 'default-pet/idle',
          src: 'asset://local/system.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/missing-src',
          src: '',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/jpeg',
          src: 'asset://local/jpeg.jpg',
          mime: 'image/jpeg',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/zero-size',
          src: 'asset://local/zero.webp',
          mime: 'image/webp',
          size: 0,
          source: 'upload',
        },
        {
          assetId: 'user:upload/bad-source',
          src: 'asset://local/source.webp',
          mime: 'image/webp',
          size: 100,
          source: 'system',
        },
        {
          assetId: 'user:upload/valid',
          src: 'asset://local/valid.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    })).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/valid',
          src: 'asset://local/valid.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    });
  });

  it('falls back to an empty index for unsupported index versions', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 2,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    })).toEqual(DEFAULT_INSTALLED_ASSET_STORE_INDEX);
  });
```

Update the import list at the top of the test file to include `sanitizeInstalledAssetStoreIndex`:

```ts
import {
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: FAIL because `sanitizeInstalledAssetStoreIndex` is not exported.

- [ ] **Step 3: Implement sanitization**

Append these helpers to `src/pet-installed-asset-store.ts`:

```ts
interface InstalledAssetStoreIndexCandidate {
  version?: unknown;
  assets?: unknown;
}

type InstalledUserAssetEntryCandidate = Partial<Record<keyof InstalledUserAssetEntry, unknown>>;

export function sanitizeInstalledAssetStoreIndex(value: unknown): InstalledAssetStoreIndex {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  const candidate = value as InstalledAssetStoreIndexCandidate;

  if (candidate.version !== 1 || !Array.isArray(candidate.assets)) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  return {
    version: 1,
    assets: candidate.assets.flatMap((asset) => {
      const sanitizedAsset = sanitizeInstalledUserAssetEntry(asset);
      return sanitizedAsset ? [sanitizedAsset] : [];
    }),
  };
}

function sanitizeInstalledUserAssetEntry(value: unknown): InstalledUserAssetEntry | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as InstalledUserAssetEntryCandidate;
  const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
  const src = typeof candidate.src === 'string' ? candidate.src.trim() : '';
  const hitTestSrc = typeof candidate.hitTestSrc === 'string' ? candidate.hitTestSrc.trim() : '';
  const originalName = typeof candidate.originalName === 'string' ? candidate.originalName.trim() : '';
  const packageId = typeof candidate.packageId === 'string' ? candidate.packageId.trim() : '';

  if (!isUserAssetId(assetId) || src.length === 0 || !isSafeInstalledAssetSrc(src)) {
    return undefined;
  }

  if (!isSupportedInstalledAssetMime(candidate.mime)) {
    return undefined;
  }

  if (candidate.source !== 'upload' && candidate.source !== 'imported') {
    return undefined;
  }

  if (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size) || candidate.size <= 0) {
    return undefined;
  }

  return {
    assetId,
    src,
    ...(hitTestSrc.length > 0 && isSafeInstalledAssetSrc(hitTestSrc) ? { hitTestSrc } : {}),
    ...(originalName.length > 0 ? { originalName } : {}),
    mime: candidate.mime,
    size: Math.round(candidate.size),
    ...(typeof candidate.sha256 === 'string' && candidate.sha256.trim().length > 0 ? { sha256: candidate.sha256.trim() } : {}),
    source: candidate.source,
    ...(packageId.length > 0 ? { packageId } : {}),
  };
}

function isSafeInstalledAssetSrc(src: string): boolean {
  if (src.length === 0 || src.length > 2048) {
    return false;
  }

  if (src.includes('\0')) {
    return false;
  }

  return !src.startsWith('file://');
}
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: PASS for all tests in `src/pet-installed-asset-store.test.ts`.

Suggested commit message if the user explicitly requested commits: `feat: sanitize installed asset store index`.

---

### Task 3: Project installed asset index into resolver registry

**Files:**
- Modify: `src/pet-installed-asset-store.ts`
- Modify: `src/pet-installed-asset-store.test.ts`

- [ ] **Step 1: Add failing registry projection and resolver integration tests**

Update imports in `src/pet-installed-asset-store.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { resolveSuiteAppearanceSources } from './pet-asset-registry';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from './pet-bundled-assets';
import {
  buildInstalledUserAssetRegistry,
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';
```

Append these tests inside the existing describe block:

```ts
  it('builds an installed user asset registry from sanitized index entries', () => {
    expect(buildInstalledUserAssetRegistry({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/working',
          src: 'asset://local/working.png',
          mime: 'image/png',
          size: 200,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    })).toEqual({
      'user:upload/idle': {
        type: 'user',
        assetId: 'user:upload/idle',
        src: 'asset://local/idle.webp',
        hitTestSrc: 'asset://local/idle-mask.webp',
      },
      'user:imported/pkg-1/working': {
        type: 'user',
        assetId: 'user:imported/pkg-1/working',
        src: 'asset://local/working.png',
        hitTestSrc: 'asset://local/working.png',
      },
    });
  });

  it('feeds installed user asset registry into suite appearance resolution', () => {
    const installedAssetRegistry = buildInstalledUserAssetRegistry({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/working',
          src: 'asset://local/working.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    });

    expect(resolveSuiteAppearanceSources({
      appearanceSources: {
        idle: '/stale-idle.webp',
        working: '/stale-working.webp',
        'rest-phone': '/existing-rest-phone.webp',
      },
      appearanceRefs: {
        idle: { type: 'system', assetId: 'default-pet/idle' },
        working: { type: 'user', assetId: 'user:upload/working' },
        'rest-phone': { type: 'user', assetId: 'user:upload/missing' },
      },
      installedAssetRegistry,
    })).toEqual({
      idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
      working: 'asset://local/working.webp',
      'rest-phone': '/existing-rest-phone.webp',
    });
  });
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: FAIL because `buildInstalledUserAssetRegistry` is not exported.

- [ ] **Step 3: Implement registry projection**

Append this function to `src/pet-installed-asset-store.ts`:

```ts
export function buildInstalledUserAssetRegistry(index: InstalledAssetStoreIndex): InstalledAssetRegistry {
  return sanitizeInstalledAssetStoreIndex(index).assets.reduce<InstalledAssetRegistry>((registry, asset) => {
    registry[asset.assetId] = {
      type: 'user',
      assetId: asset.assetId,
      src: asset.src,
      hitTestSrc: asset.hitTestSrc ?? asset.src,
    };

    return registry;
  }, {});
}
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts
```

Expected: PASS for all tests in `src/pet-installed-asset-store.test.ts`.

Suggested commit message if the user explicitly requested commits: `feat: build installed user asset registry`.

---

### Task 4: Update architecture documentation

**Files:**
- Modify: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Update current code location list**

In `docs/architecture/assets/pet-suite-package-and-asset-store.md`, under `## 当前代码位置`, add this bullet after the existing `src/pet-asset-registry.ts` bullet:

```md
- `src/pet-installed-asset-store.ts`：installed user asset index 的最小纯数据边界，负责整理本机 user asset 条目、校验 user asset id / mime / size，并投影出 resolver 可消费的 installed user asset registry；真实 app data 文件落盘、Tauri 文件 URL 转换和引用计数仍等待后续 asset store 落地。
```

- [ ] **Step 2: Verify the documentation references an existing file**

Run:

```bash
npm test -- src/pet-installed-asset-store.test.ts
```

Expected: PASS. This confirms the documented new module exists and is covered by tests.

Suggested commit message if the user explicitly requested commits: `docs: document installed asset store boundary`.

---

### Task 5: Final verification

**Files:**
- Check: `src/pet-installed-asset-store.ts`
- Check: `src/pet-installed-asset-store.test.ts`
- Check: `docs/architecture/assets/pet-suite-package-and-asset-store.md`

- [ ] **Step 1: Run language diagnostics on modified source and test files**

Run LSP diagnostics for:

```text
src/pet-installed-asset-store.ts
src/pet-installed-asset-store.test.ts
```

Expected: zero TypeScript errors.

- [ ] **Step 2: Run focused tests**

Run:

```bash
npx vitest run src/pet-installed-asset-store.test.ts src/pet-asset-registry.test.ts
```

Expected: PASS for both test files.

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
git diff -- src/pet-installed-asset-store.ts src/pet-installed-asset-store.test.ts docs/architecture/assets/pet-suite-package-and-asset-store.md
```

Expected: Diff contains only the installed asset store foundation, tests, and the architecture doc bullet. No UI, Tauri, package script, or unrelated runtime changes.

Final suggested commit message if the user explicitly requested commits: `feat: add installed asset store foundation`.

---

## Self-Review

- Spec coverage: The plan covers installed asset index types, user asset id validation, supported mime checks, sanitization, registry projection, resolver integration, tests, and architecture doc sync.
- Scope check: The plan explicitly excludes `.zpet` zip I/O, Tauri app data filesystem work, UI entry points, file hash calculation, and reference counting.
- Placeholder scan: No task relies on TBD behavior; each code-changing step contains concrete code and each verification step has an exact command and expected result.
- Type consistency: `InstalledAssetStoreIndex`, `InstalledUserAssetEntry`, `InstalledAssetMime`, `sanitizeInstalledAssetStoreIndex`, and `buildInstalledUserAssetRegistry` are introduced before use and match the tests.
