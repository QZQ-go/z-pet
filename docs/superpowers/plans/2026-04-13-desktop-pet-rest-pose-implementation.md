# Desktop Pet Rest Pose Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two idle-only rest poses so the desktop pet waits about 10 seconds with small jitter, randomly enters one rest pose for about 2 seconds with small jitter, then returns to normal idle while respecting existing click, drag, menu, and resize interactions.

**Architecture:** Extend the current two-mode pet model into a four-mode model, then make rendering and hit-testing select assets directly by `PetMode`. Keep all idle/rest timing inside `pet-runtime.ts`, and let the existing control-surface event handlers explicitly interrupt or refresh the rest cycle when user interaction begins or ends.

**Tech Stack:** Vanilla TypeScript, Vitest with jsdom and fake timers, Vite, existing Tauri frontend window controller.

---

## File Responsibilities

- `src/main.ts` — import the two new rest-pose assets and pass all four asset URLs into `mountPetApp()`
- `src/pet-state.ts` — define the expanded `PetMode` union and rest-mode helpers while keeping click toggling on the idle/working axis only
- `src/pet-state.test.ts` — prove the new modes, CSS class mapping, and toggle behavior
- `src/pet-stage.ts` — render one current pet image from `state.mode` while preserving resize/menu markup
- `src/pet-stage.test.ts` — prove each mode maps to the correct stage class and image source
- `src/pet-hit-test.ts` — map alpha rasters by full `PetMode`, including the two rest poses
- `src/pet-hit-test.test.ts` — prove hit-testing stays mode-aware and still falls back safely
- `src/pet-runtime-contract.ts` — define any new runtime commands needed to interrupt or refresh the idle/rest cycle
- `src/pet-runtime.ts` — own mode changes, random idle/rest timers, interruption helpers, and DOM synchronization
- `src/pet-runtime.test.ts` — prove timer scheduling, random rest selection, rest exit, and interruption behavior with fake timers
- `src/pet-control-surface.ts` — dispatch interruption/refresh commands at drag, menu, and resize boundaries
- `src/pet-control-surface.test.ts` — prove the control surface dispatches the expected runtime commands
- `src/pet-app.ts` — wire the expanded asset set into stage rendering, runtime, and hit-testing
- `src/pet-app.test.ts` — verify the mounted app uses the new render/runtime path correctly

### Task 1: Expand the state model and stage asset mapping

**Files:**
- Modify: `src/pet-state.ts`
- Modify: `src/pet-state.test.ts`
- Modify: `src/pet-stage.ts`
- Modify: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing state and stage tests**

```ts
import { createPetState, getPetModeClass, isRestMode, togglePetMode } from './pet-state';

it('identifies the two rest modes', () => {
  expect(isRestMode('rest-phone')).toBe(true);
  expect(isRestMode('rest-tiptoe')).toBe(true);
  expect(isRestMode('idle')).toBe(false);
});

it('keeps click toggling on the idle and working axis', () => {
  expect(togglePetMode({ mode: 'rest-phone' })).toEqual({ mode: 'working' });
  expect(togglePetMode({ mode: 'rest-tiptoe' })).toEqual({ mode: 'working' });
});

it('renders the rest-phone asset when the mode is rest-phone', () => {
  const markup = renderPetStage({
    state: { mode: 'rest-phone' },
    idleAssetUrl: '/idle.png',
    workingAssetUrl: '/working.png',
    restPhoneAssetUrl: '/rest-phone.webp',
    restTiptoeAssetUrl: '/rest-tiptoe.webp',
  });

  expect(markup).toContain('class="pet-stage pet--rest-phone"');
  expect(markup).toContain('src="/rest-phone.webp"');
  expect(markup).not.toContain('pet-card__face--front');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pet-state.test.ts src/pet-stage.test.ts`
Expected: FAIL because the rest modes, helper, and four-asset stage API do not exist yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
export type PetMode = 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe';

export function isRestMode(mode: PetMode): boolean {
  return mode === 'rest-phone' || mode === 'rest-tiptoe';
}

export function togglePetMode(state: PetState): PetState {
  return { mode: state.mode === 'working' ? 'idle' : 'working' };
}

function resolvePetAssetUrl(options: RenderPetStageOptions): string {
  switch (options.state.mode) {
    case 'working':
      return options.workingAssetUrl;
    case 'rest-phone':
      return options.restPhoneAssetUrl;
    case 'rest-tiptoe':
      return options.restTiptoeAssetUrl;
    default:
      return options.idleAssetUrl;
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-state.test.ts src/pet-stage.test.ts`
Expected: PASS.

### Task 2: Keep hit-testing aligned with the visible pose

**Files:**
- Modify: `src/pet-hit-test.ts`
- Modify: `src/pet-hit-test.test.ts`

- [ ] **Step 1: Write the failing hit-test tests**

```ts
it('requests the rest-phone raster when the pet is resting with the phone pose', async () => {
  const tester = createAlphaHitTester({
    idleAssetUrl: '/idle.png',
    workingAssetUrl: '/working.png',
      restPhoneAssetUrl: '/rest-phone.webp',
      restTiptoeAssetUrl: '/rest-tiptoe.webp',
  });

  await tester.isInteractiveAt({
    mode: 'rest-phone',
    cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
    point: { x: 1, y: 1 },
  });

  expect(imageLoadCalls).toContain('/rest-phone.webp');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pet-hit-test.test.ts`
Expected: FAIL because the hit-tester only accepts idle and working asset URLs.

- [ ] **Step 3: Write the minimal implementation**

```ts
interface CreateAlphaHitTesterOptions {
  idleAssetUrl: string;
  workingAssetUrl: string;
  restPhoneAssetUrl: string;
  restTiptoeAssetUrl: string;
  alphaThreshold?: number;
}

const rasterPromises: Record<PetMode, Promise<AlphaRaster | null>> = {
  idle: loadAlphaRaster(idleAssetUrl).catch(() => null),
  working: loadAlphaRaster(workingAssetUrl).catch(() => null),
  'rest-phone': loadAlphaRaster(restPhoneAssetUrl).catch(() => null),
  'rest-tiptoe': loadAlphaRaster(restTiptoeAssetUrl).catch(() => null),
};
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-hit-test.test.ts`
Expected: PASS.

### Task 3: Wire all four assets through the app entry point

**Files:**
- Modify: `src/main.ts`
- Modify: `src/pet-app.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing app wiring tests**

```ts
it('renders the idle asset into the mounted pet image element', async () => {
  const root = document.createElement('div');

  await mountPetApp(root, {
    idleAssetUrl: '/idle.png',
    workingAssetUrl: '/working.png',
    restPhoneAssetUrl: '/rest-phone.webp',
    restTiptoeAssetUrl: '/rest-tiptoe.webp',
  });

  expect(root.querySelector('.pet-image')?.getAttribute('src')).toBe('/idle.png');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pet-app.test.ts`
Expected: FAIL because `mountPetApp()` does not accept the two rest asset URLs and the stage still renders front/back faces.

- [ ] **Step 3: Write the minimal implementation**

```ts
import restPhoneUrl from './assets/pet-rest-phone.webp';
import restTiptoeUrl from './assets/pet-rest-tiptoe.webp';

await mountPetApp(app, {
  idleAssetUrl: petIdleUrl,
  workingAssetUrl: petWorkingUrl,
  restPhoneAssetUrl: restPhoneUrl,
  restTiptoeAssetUrl: restTiptoeUrl,
});
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-app.test.ts`
Expected: PASS.

### Task 4: Add runtime-owned idle/rest scheduling with deterministic tests

**Files:**
- Modify: `src/pet-runtime-contract.ts`
- Modify: `src/pet-runtime.ts`
- Modify: `src/pet-runtime.test.ts`

- [ ] **Step 1: Write the failing runtime timer tests**

```ts
it('enters a rest pose after the idle timeout elapses', async () => {
  const random = vi.fn(() => 0);
  const runtime = createPetRuntime({ ...harness, random });

  runtime.attach();
  await vi.advanceTimersByTimeAsync(12000);

  expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
});

it('returns to idle after the rest timeout elapses', async () => {
  const random = vi.fn()
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(0);
  const runtime = createPetRuntime({ ...harness, random });

  runtime.attach();
  await vi.advanceTimersByTimeAsync(12000);
  await vi.advanceTimersByTimeAsync(3000);

  expect(harness.stage.className).toBe('pet-stage pet--idle');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pet-runtime.test.ts`
Expected: FAIL because runtime has no idle/rest timers, no random injection, and no interruption commands.

- [ ] **Step 3: Write the minimal implementation**

```ts
type PetRuntimeCommand =
  | { type: 'set-interactive'; interactive: boolean }
  | { type: 'refresh-interactivity' }
  | { type: 'interrupt-rest-cycle' }
  | { type: 'refresh-rest-cycle' };

const IDLE_REST_DELAY_MS = 10_000;
const IDLE_REST_JITTER_MS = 1_500;
const REST_DURATION_MS = 2_000;
const REST_DURATION_JITTER_MS = 400;

function getJitteredDelay(baseMs: number, jitterMs: number, random: () => number): number {
  return baseMs + ((random() * 2 * jitterMs) - jitterMs);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-runtime.test.ts`
Expected: PASS.

### Task 5: Connect interaction boundaries to rest-cycle interruption

**Files:**
- Modify: `src/pet-control-surface.ts`
- Modify: `src/pet-control-surface.test.ts`
- Modify: `src/pet-app.test.ts`

- [ ] **Step 1: Write the failing control-surface and integration tests**

```ts
it('interrupts the rest cycle when the context menu opens', () => {
  card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 80, clientY: 120 }));
  expect(dispatchRuntimeCommand).toHaveBeenCalledWith({ type: 'interrupt-rest-cycle' });
});

it('restarts idle waiting after resize editing closes while the pet stays idle', () => {
  saveResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(dispatchRuntimeCommand).toHaveBeenCalledWith({ type: 'refresh-rest-cycle' });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pet-control-surface.test.ts src/pet-app.test.ts`
Expected: FAIL because the control surface does not dispatch rest-cycle interruption or refresh commands yet.

- [ ] **Step 3: Write the minimal implementation**

```ts
void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });

if (!isResizeEditing) {
  void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pet-control-surface.test.ts src/pet-app.test.ts`
Expected: PASS.

### Task 6: Run full verification for the integrated feature

**Files:**
- Verify: `src/main.ts`
- Verify: `src/pet-state.ts`
- Verify: `src/pet-stage.ts`
- Verify: `src/pet-hit-test.ts`
- Verify: `src/pet-runtime-contract.ts`
- Verify: `src/pet-runtime.ts`
- Verify: `src/pet-control-surface.ts`
- Verify: `src/pet-app.ts`

- [ ] **Step 1: Run the focused test suite for changed modules**

Run: `npx vitest run src/pet-state.test.ts src/pet-stage.test.ts src/pet-hit-test.test.ts src/pet-runtime.test.ts src/pet-control-surface.test.ts src/pet-app.test.ts`
Expected: PASS.

- [ ] **Step 2: Run workspace diagnostics and the full test suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 3: Run the production build**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 4: Review the final diff before handing off**

Run: `git diff -- src/main.ts src/pet-state.ts src/pet-stage.ts src/pet-hit-test.ts src/pet-runtime-contract.ts src/pet-runtime.ts src/pet-control-surface.ts src/pet-app.ts`
Expected: Only the approved rest-pose feature and directly related test updates are present.
