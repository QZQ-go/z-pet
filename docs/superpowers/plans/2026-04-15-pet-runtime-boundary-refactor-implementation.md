# Pet Runtime Boundary Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the current pet runtime so scheduler, orchestrator, and image-manager responsibilities are separated without changing visible behavior, existing modes, preferences semantics, or control-surface results.

**Architecture:** Keep `mountPetApp()` and the current UI/window shell intact, but split the logic now embedded in `src/pet-runtime.ts` into three focused modules: `pet-scheduler.ts` for timing/eligibility, `pet-orchestrator.ts` for behavior/transition planning, and `pet-image-manager.ts` for resolving visual snapshots from semantic slots. Let `pet-runtime.ts` become the façade that wires these modules to DOM rendering, hit-testing, and external commands.

**Tech Stack:** Vanilla TypeScript, Vitest, Vite, existing Tauri frontend APIs.

---

## File Responsibilities

- `src/pet-scheduler.ts` — timer lifecycle, eligibility checks, interrupt/refresh behavior, scheduler intents
- `src/pet-scheduler.test.ts` — lock in delay, return, interrupt, and refresh behavior
- `src/pet-orchestrator.ts` — behavior-state transitions, return context, transition plans
- `src/pet-orchestrator.test.ts` — verify click toggles and scheduler-driven transitions
- `src/pet-image-manager.ts` — appearance snapshot resolution, current appearance source of truth for render and hit-test
- `src/pet-image-manager.test.ts` — verify snapshot resolution and appearance updates
- `src/pet-runtime.ts` — façade that composes the three modules and applies plans to the DOM
- `src/pet-runtime.test.ts` — verify runtime wiring still preserves visible behavior
- `src/pet-hit-test.ts` — consume image-manager-provided appearance facts instead of resolving assets ad hoc
- `src/pet-hit-test.test.ts` — lock in shared appearance-fact usage
- `src/pet-runtime-contract.ts` — keep external command contract stable while adding any minimal internal types needed for composition
- `src/pet-app.ts` — adapt runtime construction only if constructor signatures change

## Task 1: Add scheduler module and lock in current rest-cycle behavior

**Files:**
- Create: `src/pet-scheduler.ts`
- Create: `src/pet-scheduler.test.ts`

- [ ] **Step 1: Write the failing scheduler tests**

```ts
import { describe, expect, it, vi } from 'vitest';
import { createPetScheduler } from './pet-scheduler';

describe('createPetScheduler', () => {
  it('requests rest when idle and eligible after the idle delay', () => {
    vi.useFakeTimers();
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: () => 0,
    });

    scheduler.refresh();
    vi.advanceTimersByTime(20_000);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-rest', target: 'rest-phone' });
  });

  it('requests idle return after rest duration when a rest mode is active', () => {
    vi.useFakeTimers();
    const onIntent = vi.fn();
    let mode: 'idle' | 'rest-phone' | 'rest-tiptoe' = 'rest-phone';
    const scheduler = createPetScheduler({
      getMode: () => mode,
      isEligibleForRest: () => true,
      onIntent,
      random: () => 0.5,
    });

    scheduler.refresh();
    vi.advanceTimersByTime(5_000);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-return-idle' });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-scheduler.test.ts`
Expected: FAIL because `src/pet-scheduler.ts` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig } from './pet-runtime-contract';
import { isRestMode, type PetMode } from './pet-state';

export type PetSchedulerIntent =
  | { type: 'request-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' }
  | { type: 'request-return-idle' };

export function createPetScheduler({
  getMode,
  isEligibleForRest,
  onIntent,
  random = Math.random,
}: {
  getMode: () => PetMode;
  isEligibleForRest: () => boolean;
  onIntent: (intent: PetSchedulerIntent) => void;
  random?: () => number;
  restConfig?: PetRuntimeRestConfig;
}) {
  let config = { ...DEFAULT_PET_REST_CONFIG };
  let idleTimeoutId: number | null = null;
  let returnTimeoutId: number | null = null;

  function clearAll(): void {
    if (idleTimeoutId !== null) window.clearTimeout(idleTimeoutId);
    if (returnTimeoutId !== null) window.clearTimeout(returnTimeoutId);
    idleTimeoutId = null;
    returnTimeoutId = null;
  }

  function chooseRestTarget(): 'rest-phone' | 'rest-tiptoe' {
    return random() < 0.5 ? 'rest-phone' : 'rest-tiptoe';
  }

  function refresh(): void {
    clearAll();
    const mode = getMode();

    if (mode === 'idle' && isEligibleForRest()) {
      idleTimeoutId = window.setTimeout(() => {
        if (getMode() === 'idle' && isEligibleForRest()) {
          onIntent({ type: 'request-enter-rest', target: chooseRestTarget() });
        }
      }, config.idleRestDelayMs);
      return;
    }

    if (isRestMode(mode)) {
      returnTimeoutId = window.setTimeout(() => {
        onIntent({ type: 'request-return-idle' });
      }, config.restDurationMs);
    }
  }

  return {
    refresh,
    interrupt(): void { clearAll(); },
    updateConfig(nextConfig: PetRuntimeRestConfig): void {
      config = { ...nextConfig };
      refresh();
    },
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-scheduler.test.ts`
Expected: PASS.

## Task 2: Add orchestrator module for transition planning

**Files:**
- Create: `src/pet-orchestrator.ts`
- Create: `src/pet-orchestrator.test.ts`

- [ ] **Step 1: Write the failing orchestrator tests**

```ts
import { describe, expect, it } from 'vitest';
import { createPetOrchestrator } from './pet-orchestrator';

describe('createPetOrchestrator', () => {
  it('toggles idle to working on user toggle intent', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    const plan = orchestrator.handleIntent({ type: 'toggle-working' });

    expect(plan).toMatchObject({ from: 'idle', to: 'working', visualSlot: 'working', animateFlip: true, returnTo: null });
  });

  it('returns idle when scheduler requests return-idle', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'rest-phone' });

    const plan = orchestrator.handleIntent({ type: 'scheduler-return-idle' });

    expect(plan).toMatchObject({ from: 'rest-phone', to: 'idle', visualSlot: 'idle' });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-orchestrator.test.ts`
Expected: FAIL because `src/pet-orchestrator.ts` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
import { getToggleAxisMode, type PetMode } from './pet-state';
import type { PetVisualSlot } from './pet-appearance';

export type PetOrchestratorIntent =
  | { type: 'toggle-working' }
  | { type: 'scheduler-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' }
  | { type: 'scheduler-return-idle' };

export interface PetTransitionPlan {
  from: PetMode;
  to: PetMode;
  visualSlot: PetVisualSlot;
  animateFlip: boolean;
  returnTo: PetMode | null;
}

export function createPetOrchestrator({ initialMode }: { initialMode: PetMode }) {
  let mode = initialMode;

  function buildPlan(nextMode: PetMode, returnTo: PetMode | null): PetTransitionPlan {
    const plan = { from: mode, to: nextMode, visualSlot: nextMode, animateFlip: true, returnTo } satisfies PetTransitionPlan;
    mode = nextMode;
    return plan;
  }

  return {
    getMode(): PetMode {
      return mode;
    },
    handleIntent(intent: PetOrchestratorIntent): PetTransitionPlan {
      if (intent.type === 'toggle-working') {
        return buildPlan(getToggleAxisMode(mode) === 'working' ? 'idle' : 'working', null);
      }

      if (intent.type === 'scheduler-enter-rest') {
        return buildPlan(intent.target, 'idle');
      }

      return buildPlan('idle', null);
    },
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-orchestrator.test.ts`
Expected: PASS.

## Task 3: Add image manager module around existing appearance data

**Files:**
- Create: `src/pet-image-manager.ts`
- Create: `src/pet-image-manager.test.ts`

- [ ] **Step 1: Write the failing image-manager tests**

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import { createPetImageManager } from './pet-image-manager';

describe('createPetImageManager', () => {
  it('resolves a shared snapshot for a visual slot', () => {
    const manager = createPetImageManager({
      appearance: createDefaultPetAppearanceConfig({
        idle: '/idle.png',
        working: '/working.png',
        'rest-phone': '/phone.png',
        'rest-tiptoe': '/tiptoe.png',
      }),
    });

    expect(manager.resolveSnapshot('rest-phone')).toEqual({
      slot: 'rest-phone',
      assetKey: 'rest-phone',
      src: '/phone.png',
      hitTestSrc: '/phone.png',
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-image-manager.test.ts`
Expected: FAIL because `src/pet-image-manager.ts` does not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
import { resolveAssetForSlot, type PetAppearanceConfig, type PetAssetKey, type PetVisualSlot } from './pet-appearance';

export interface PetResolvedAppearanceSnapshot {
  slot: PetVisualSlot;
  assetKey: PetAssetKey;
  src: string;
  hitTestSrc: string;
}

export function createPetImageManager({ appearance }: { appearance: PetAppearanceConfig }) {
  let activeAppearance = appearance;

  return {
    updateAppearance(nextAppearance: PetAppearanceConfig): void {
      activeAppearance = nextAppearance;
    },
    getAppearance(): PetAppearanceConfig {
      return activeAppearance;
    },
    resolveSnapshot(slot: PetVisualSlot): PetResolvedAppearanceSnapshot {
      const asset = resolveAssetForSlot(activeAppearance, slot);
      return {
        slot,
        assetKey: asset.key,
        src: asset.src,
        hitTestSrc: asset.hitTestSrc,
      };
    },
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-image-manager.test.ts`
Expected: PASS.

## Task 4: Refactor runtime to compose scheduler, orchestrator, and image manager

**Files:**
- Modify: `src/pet-runtime.ts`
- Modify: `src/pet-runtime.test.ts`
- Modify: `src/pet-runtime-contract.ts`

- [ ] **Step 1: Write the failing runtime wiring tests**

```ts
it('updates rendered images from image-manager snapshots after a scheduler rest intent', async () => {
  const runtime = createPetRuntime(/* existing fixture DOM */);

  await runtime.dispatch({ type: 'refresh-rest-cycle' });
  // advance fake timers until the scheduler issues a rest intent

  expect(frontImage.src).toContain('rest-phone');
});

it('keeps the external runtime dispatch contract stable for update-appearance', async () => {
  await runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });

  expect(frontImage.src).toContain('working-custom');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-runtime.test.ts`
Expected: FAIL while runtime still owns the old in-file timer and direct asset-resolution logic.

- [ ] **Step 3: Write the minimal implementation**

```ts
const imageManager = createPetImageManager({ appearance: activeAppearance });
const orchestrator = createPetOrchestrator({ initialMode: initialState.mode });
const scheduler = createPetScheduler({
  getMode: () => orchestrator.getMode(),
  isEligibleForRest: () => !(controlSurface.hasActivePointerGesture() || controlSurface.isContextMenuOpen() || controlSurface.isResizeEditing()),
  onIntent(intent) {
    const plan = orchestrator.handleIntent(
      intent.type === 'request-enter-rest'
        ? { type: 'scheduler-enter-rest', target: intent.target }
        : { type: 'scheduler-return-idle' },
    );
    applyTransitionPlan(plan);
  },
});

function applyTransitionPlan(plan: PetTransitionPlan): void {
  const snapshot = imageManager.resolveSnapshot(plan.visualSlot);
  state = { mode: plan.to };
  onModeChanged?.(state.mode);
  applySnapshotToFaces(snapshot, plan.animateFlip);
}
```

Move the old `setMode()`, timeout setup, and direct `resolvePetAssetUrl()` behavior behind these helpers so `pet-runtime.ts` becomes orchestration glue instead of a monolith.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-runtime.test.ts`
Expected: PASS with unchanged visible behavior.

## Task 5: Route hit-test resource facts through image manager

**Files:**
- Modify: `src/pet-hit-test.ts`
- Modify: `src/pet-hit-test.test.ts`

- [ ] **Step 1: Write the failing hit-test source-of-truth tests**

```ts
it('uses the shared resolved snapshot hitTestSrc rather than resolving assets ad hoc', async () => {
  const resolveSnapshot = vi.fn().mockReturnValue({
    slot: 'idle',
    assetKey: 'idle',
    src: '/idle.png',
    hitTestSrc: '/idle-hit.png',
  });

  const hitTester = createAlphaHitTester({ resolveSnapshot });
  await hitTester.isInteractiveAt({ mode: 'idle', cardRect, point });

  expect(resolveSnapshot).toHaveBeenCalledWith('idle');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-hit-test.test.ts`
Expected: FAIL because `createAlphaHitTester()` still accepts raw appearance config and resolves assets itself.

- [ ] **Step 3: Write the minimal implementation**

```ts
interface CreateAlphaHitTesterOptions {
  resolveSnapshot: (slot: PetState['mode']) => { assetKey: PetAssetKey; hitTestSrc: string };
  alphaThreshold?: number;
}

function getRasterPromise(mode: PetState['mode']): Promise<AlphaRaster | null> {
  const snapshot = resolveSnapshot(getHitTestTargetMode(mode));
  const existingRasterPromise = rasterPromises.get(snapshot.assetKey);
  if (existingRasterPromise) return existingRasterPromise;

  const nextRasterPromise = loadAlphaRaster(snapshot.hitTestSrc).catch(() => null);
  rasterPromises.set(snapshot.assetKey, nextRasterPromise);
  return nextRasterPromise;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-hit-test.test.ts`
Expected: PASS.

## Task 6: Adapt pet-app wiring and run full verification

**Files:**
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing integration test updates**

```ts
it('mounts the app and still refreshes visual bounds after runtime mode changes', async () => {
  mountPetApp(root, { appearance });

  frontImage.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(loadPetVisualGeometry).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-app.test.ts`
Expected: FAIL if constructor/wiring signatures changed but the app composition has not been updated.

- [ ] **Step 3: Write the minimal implementation**

```ts
const imageManager = createPetImageManager({ appearance: activeAppearance });
let activeHitTester = hitTester ?? createAlphaHitTester({
  resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
});

const runtime = createPetRuntime({
  /* existing DOM + control-surface wiring */,
  imageManager,
  appearance: activeAppearance,
});
```

When preferences update, update both the image manager and the hit tester factory path so appearance changes still propagate to render and hit-test together.

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run: `npx vitest run src/pet-app.test.ts src/pet-runtime.test.ts src/pet-hit-test.test.ts src/pet-scheduler.test.ts src/pet-orchestrator.test.ts src/pet-image-manager.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full test suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Run the production build**

Run: `npm run build`
Expected: PASS.

## Self-Review Checklist

- Scheduler tasks cover idle wait, rest window, interrupt, refresh, and config update behavior
- Orchestrator tasks cover user toggle, scheduler enter-rest, and scheduler return-idle behavior
- Image-manager tasks cover shared snapshot resolution for render and hit-test
- Runtime tasks preserve the external dispatch contract and visible behavior
- Final verification includes targeted tests, full tests, and production build

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-04-15-pet-runtime-boundary-refactor-implementation.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**
