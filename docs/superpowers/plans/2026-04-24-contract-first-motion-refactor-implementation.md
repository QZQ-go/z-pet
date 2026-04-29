# Contract-First Motion Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Promote pet action motion semantics into a shared contract module, move once-action lifecycle out of the renderer, and connect action editor save-time validation to the same handoff rules.

**Architecture:** The current code has already landed lightweight handoff metadata, runtime motion layer DOM, and action editor runtime-style preview markup. This plan continues from that state: extract the shared contract first, then make runtime and action editor consume it, while keeping CSS as the execution layer and renderer as an idempotent DOM sink.

**Tech Stack:** Vanilla TypeScript, Vitest, DOM tests, CSS text contract tests, Vite build.

---

## File structure

- Create `src/pet-motion-contract.ts`
  - Owns `PetActionEffectPreset`, motion layer names, handoff metadata, preset semantics, preset-to-layer mapping, unsafe runtime-once rules, once duration metadata, and validation helpers.
- Create `src/pet-motion-contract.test.ts`
  - Locks the shared contract independently from review model, renderer, CSS, and action editor.
- Modify `src/pet-playground-action-review-model.ts`
  - Imports motion types and preset semantics from `src/pet-motion-contract.ts`.
  - Keeps action catalog, base slots, groups, and runtime registration list.
- Modify `src/styles.test.ts`
  - Imports preset types/semantics from `src/pet-motion-contract.ts`.
  - Uses shared once duration metadata instead of duplicating expected durations only inside CSS regex adapters.
- Create `src/pet-motion-lifecycle.ts`
  - Owns once-action completion scheduling, stale completion token, live playback override for manual head-pat feedback, and duplicate completion-key suppression.
- Create `src/pet-motion-lifecycle.test.ts`
  - Moves lifecycle/timer behavior out of renderer-focused tests.
- Modify `src/pet-runtime-renderer.ts`
  - Removes once completion timer state and keeps only DOM synchronization, applied-action data attributes, image sync, face visibility, and flip logic.
- Modify `src/pet-runtime.ts`
  - Creates and calls the motion lifecycle helper whenever rendered applied action changes.
  - Keeps actual applied-action cleanup in runtime, because runtime knows mode, context menu state, and current action identity.
- Modify `src/pet-runtime-renderer.test.ts`
  - Removes direct expectations that renderer owns timers.
  - Keeps dataset, face visibility, image idempotence, and flip handoff tests.
- Modify `src/pet-action-editor-model.ts`
  - Uses shared contract helpers to expose minimum required preview/runtime action duration when a selected template is a safe runtime action.
- Modify `src/pet-preferences.ts`
  - Sanitizes action editor action-group duration and selected action through shared motion validation.
  - Applies the same validation to created free-activity action groups.
- Modify `src/pet-action-editor-model.test.ts` and `src/pet-preferences.test.ts`
  - Cover action editor fallback and save-time validation.
- Modify `src/pet-console-app.test.ts`
  - Preserve existing runtime-compatible preview markup coverage and add a focused regression that action editor previews continue using runtime motion layers after contract extraction.

## Existing state to preserve

- `src/pet-stage.ts` already exports `renderPetMotionLayerStack()` and renders front/back runtime images through frame sublayers, tilt, scale, and mask.
- `src/pet-console-app.ts` already renders action editor action preview through `renderActionEditorRuntimePreview()` with `data-pet-effect-presets`, `data-pet-playback-mode`, and `renderPetMotionLayerStack()`.
- `src/styles.test.ts` already checks runtime layer selectors, neutral once action editor poses, animation durations, and the unsafe image-layer preset guard.
- This plan should not reintroduce direct `.pet-image` runtime selectors for frame/tilt/scale/mask presets.

## Task 1: Extract shared motion contract

**Files:**
- Create: `src/pet-motion-contract.ts`
- Create: `src/pet-motion-contract.test.ts`
- Modify: `src/pet-playground-action-review-model.ts`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Write failing shared-contract tests**

Create `src/pet-motion-contract.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_LAYERS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS,
	getPetActionEffectPresetLabel,
	getPetMotionPresetLayer,
	isRuntimeOnceSafeEffectPreset,
	type PetActionEffectPreset,
} from './pet-motion-contract';

const allPresets = Object.keys(PET_ACTION_EFFECT_PRESET_SEMANTICS) as PetActionEffectPreset[];

describe('pet motion contract', () => {
	it('declares a canonical layer for every effect preset', () => {
		expect(allPresets).toEqual([
			'translate-y-bob',
			'scale-pulse',
			'micro-tilt',
			'overshoot-bounce',
			'freeze-then-release',
			'peek-hide-reveal',
			'soft-opacity-breath',
			'alert-pop',
		]);

		for (const preset of allPresets) {
			expect(PET_MOTION_PRESET_LAYERS[preset], `Expected ${preset} to declare a layer`).toBeDefined();
			expect(getPetMotionPresetLayer(preset)).toBe(PET_MOTION_PRESET_LAYERS[preset]);
		}
	});

	it('keeps image-layer opacity out of runtime once actions', () => {
		expect(UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS).toEqual(['soft-opacity-breath']);
		expect(isRuntimeOnceSafeEffectPreset('soft-opacity-breath')).toBe(false);
		expect(isRuntimeOnceSafeEffectPreset('overshoot-bounce')).toBe(true);
	});

	it('declares once animation durations for every runtime-once-safe preset', () => {
		for (const preset of allPresets) {
			if (!isRuntimeOnceSafeEffectPreset(preset)) {
				continue;
			}

			expect(PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset], `Expected ${preset} once duration`).toBeGreaterThan(0);
		}
	});

	it('keeps labels available outside the review model', () => {
		expect(getPetActionEffectPresetLabel('scale-pulse')).toBe('轻微缩放');
	});
});
```

- [ ] **Step 2: Run the focused failing test**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts
```

Expected: FAIL with an import error because `src/pet-motion-contract.ts` does not exist yet.

- [ ] **Step 3: Create `src/pet-motion-contract.ts`**

Create the file with this content:

```ts
export type PetActionEffectPreset =
	| 'translate-y-bob'
	| 'scale-pulse'
	| 'micro-tilt'
	| 'overshoot-bounce'
	| 'freeze-then-release'
	| 'peek-hide-reveal'
	| 'soft-opacity-breath'
	| 'alert-pop';

export type PetMotionLayer = 'frame' | 'tilt' | 'scale' | 'mask' | 'image';

export type PetMotionHandoffPoseId = 'neutral';

export type PetMotionHandoffTarget = 'base-continuous-motion';

export type PetMotionHandoffProperty =
	| 'transform'
	| 'rotate'
	| 'clip-path'
	| 'filter'
	| 'opacity';

export interface PetMotionHandoffContract {
	readonly endPose: PetMotionHandoffPoseId;
	readonly handoffTarget: PetMotionHandoffTarget;
	readonly ownsProperties: readonly PetMotionHandoffProperty[];
}

export interface PetActionEffectPresetSemantic {
	readonly id: PetActionEffectPreset;
	readonly label: string;
	readonly englishName: string;
	readonly handoff?: PetMotionHandoffContract;
}

export const PET_ACTION_EFFECT_PRESET_SEMANTICS = {
	'translate-y-bob': {
		id: 'translate-y-bob',
		label: '上下轻晃',
		englishName: 'Gentle vertical bob',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'scale-pulse': {
		id: 'scale-pulse',
		label: '轻微缩放',
		englishName: 'Subtle scale pulse',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'micro-tilt': {
		id: 'micro-tilt',
		label: '细小歪头',
		englishName: 'Micro tilt',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'overshoot-bounce': {
		id: 'overshoot-bounce',
		label: '回弹过冲',
		englishName: 'Overshoot bounce',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'rotate'],
		},
	},
	'freeze-then-release': {
		id: 'freeze-then-release',
		label: '停顿后释放',
		englishName: 'Freeze then release',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'filter'],
		},
	},
	'peek-hide-reveal': {
		id: 'peek-hide-reveal',
		label: '探头显隐',
		englishName: 'Peek-hide reveal',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['clip-path', 'transform'],
		},
	},
	'soft-opacity-breath': {
		id: 'soft-opacity-breath',
		label: '呼吸明暗',
		englishName: 'Soft opacity breath',
		handoff: undefined,
	},
	'alert-pop': {
		id: 'alert-pop',
		label: '警觉弹起',
		englishName: 'Alert pop',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'rotate'],
		},
	},
} as const satisfies Record<PetActionEffectPreset, PetActionEffectPresetSemantic>;

export const PET_MOTION_PRESET_LAYERS = {
	'translate-y-bob': 'frame',
	'scale-pulse': 'scale',
	'micro-tilt': 'tilt',
	'overshoot-bounce': 'frame',
	'freeze-then-release': 'frame',
	'peek-hide-reveal': 'mask',
	'soft-opacity-breath': 'image',
	'alert-pop': 'frame',
} as const satisfies Record<PetActionEffectPreset, PetMotionLayer>;

export const PET_MOTION_PRESET_ONCE_DURATIONS_MS = {
	'translate-y-bob': 780,
	'scale-pulse': 900,
	'micro-tilt': 900,
	'overshoot-bounce': 980,
	'freeze-then-release': 1200,
	'peek-hide-reveal': 1100,
	'soft-opacity-breath': 1000,
	'alert-pop': 780,
} as const satisfies Record<PetActionEffectPreset, number>;

export const UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS = ['soft-opacity-breath'] as const satisfies readonly PetActionEffectPreset[];

export function getPetActionEffectPresetLabel(preset: PetActionEffectPreset): string {
	return PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].label;
}

export function getPetMotionPresetLayer(preset: PetActionEffectPreset): PetMotionLayer {
	return PET_MOTION_PRESET_LAYERS[preset];
}

export function isRuntimeOnceSafeEffectPreset(preset: PetActionEffectPreset): boolean {
	return !UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS.includes(preset);
}

export function getRequiredMotionDurationMsForPresets(presets: readonly PetActionEffectPreset[]): number {
	return presets.reduce((durationMs, preset) => {
		return Math.max(durationMs, PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset]);
	}, 0);
}
```

- [ ] **Step 4: Update review model imports and remove duplicated motion declarations**

In `src/pet-playground-action-review-model.ts`, replace the top import block with:

```ts
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from './pet-bundled-assets';
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	getPetActionEffectPresetLabel,
	type PetActionEffectPreset,
} from './pet-motion-contract';
export {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	getPetActionEffectPresetLabel,
	type PetActionEffectPreset,
	type PetActionEffectPresetSemantic,
	type PetMotionHandoffContract,
	type PetMotionHandoffPoseId,
	type PetMotionHandoffProperty,
	type PetMotionHandoffTarget,
} from './pet-motion-contract';
```

Then delete these local declarations from `src/pet-playground-action-review-model.ts`:

- `PetActionEffectPreset`
- `PetMotionHandoffPoseId`
- `PetMotionHandoffTarget`
- `PetMotionHandoffProperty`
- `PetMotionHandoffContract`
- `PetActionEffectPresetSemantic`
- `PET_ACTION_EFFECT_PRESET_SEMANTICS`
- local `getPetActionEffectPresetLabel`

- [ ] **Step 5: Move style-test motion imports to the shared module**

In `src/styles.test.ts`, replace the import block with:

```ts
import {
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
} from './pet-playground-action-review-model';
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS,
	type PetActionEffectPreset,
} from './pet-motion-contract';
```

Then replace the unsafe preset test body with:

```ts
	it('keeps runtime once actions off image-layer base animation presets', () => {
		for (const preset of UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS) {
			expect(runtimeOnceActionPresets).not.toContain(preset);
		}
	});
```

In `getAnimationDurationMs`-driven assertions, keep the CSS regex adapters, but add this assertion inside the duration loop after `const durationMs = getAnimationDurationMs(cssContract.onceAnimation);`:

```ts
				expect(durationMs).toBe(PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset]);
```

- [ ] **Step 6: Run focused tests**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts src/pet-playground-action-review-model.test.ts src/styles.test.ts
```

Expected: PASS.

- [ ] **Step 7: Checkpoint**

Run:

```bash
git diff -- src/pet-motion-contract.ts src/pet-motion-contract.test.ts src/pet-playground-action-review-model.ts src/styles.test.ts
```

Expected: diff only contains the shared contract extraction and import rewiring. Do not commit unless the user explicitly requests commits.

## Task 2: Add runtime action motion validation

**Files:**
- Modify: `src/pet-motion-contract.ts`
- Modify: `src/pet-motion-contract.test.ts`
- Modify: `src/pet-applied-actions.ts`
- Test: `src/pet-applied-actions.test.ts`

- [ ] **Step 1: Add validation tests to `src/pet-motion-contract.test.ts`**

Append these tests inside the existing `describe('pet motion contract', ...)` block:

```ts
	it('accepts safe runtime once action definitions', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'stretch-pop',
			effectPresets: ['overshoot-bounce', 'scale-pulse'],
			playbackType: 'once',
			durationMs: 1600,
		})).not.toThrow();
	});

	it('rejects runtime once actions that use unsafe image-layer presets', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'unsafe-blink',
			effectPresets: ['soft-opacity-breath'],
			playbackType: 'once',
			durationMs: 1200,
		})).toThrow('unsafe-blink uses runtime-once-unsafe motion preset soft-opacity-breath.');
	});

	it('rejects runtime once actions shorter than their required motion duration', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'too-short-peek',
			effectPresets: ['peek-hide-reveal'],
			playbackType: 'once',
			durationMs: 900,
		})).toThrow('too-short-peek duration 900ms is shorter than required motion duration 1100ms.');
	});
```

Update the test import to include `validateRuntimeActionMotionContract`.

- [ ] **Step 2: Run the focused failing test**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts -t "runtime once"
```

Expected: FAIL because `validateRuntimeActionMotionContract` is not exported yet.

- [ ] **Step 3: Add validation helper to `src/pet-motion-contract.ts`**

Append this interface and function:

```ts
export interface RuntimeActionMotionContractInput {
	readonly actionId: string;
	readonly effectPresets: readonly PetActionEffectPreset[];
	readonly playbackType: 'once' | 'loop';
	readonly durationMs: number;
}

export function validateRuntimeActionMotionContract(action: RuntimeActionMotionContractInput): void {
	if (action.playbackType !== 'once') {
		return;
	}

	for (const preset of action.effectPresets) {
		const semantic = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset];

		if (!semantic.handoff) {
			throw new Error(`${action.actionId} uses runtime once preset ${preset} without handoff metadata.`);
		}

		if (!isRuntimeOnceSafeEffectPreset(preset)) {
			throw new Error(`${action.actionId} uses runtime-once-unsafe motion preset ${preset}.`);
		}
	}

	const requiredDurationMs = getRequiredMotionDurationMsForPresets(action.effectPresets);

	if (action.durationMs < requiredDurationMs) {
		throw new Error(`${action.actionId} duration ${action.durationMs}ms is shorter than required motion duration ${requiredDurationMs}ms.`);
	}
}
```

- [ ] **Step 4: Consume validation in `src/pet-applied-actions.ts`**

Add this import:

```ts
import { validateRuntimeActionMotionContract } from './pet-motion-contract';
```

Inside `createAppliedPetAction()`, after the `definition.baseSlot !== action.mode` check and before the `return`, add:

```ts
	validateRuntimeActionMotionContract({
		actionId: definition.id,
		effectPresets: definition.effectPresets,
		playbackType: definition.playbackType,
		durationMs: definition.durationMs,
	});
```

- [ ] **Step 5: Run focused tests**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts src/pet-applied-actions.test.ts
```

Expected: PASS.

- [ ] **Step 6: Checkpoint**

Run:

```bash
git diff -- src/pet-motion-contract.ts src/pet-motion-contract.test.ts src/pet-applied-actions.ts
```

Expected: diff shows runtime action validation and no scheduler/orchestrator changes.

## Task 3: Move once-action lifecycle out of renderer

**Files:**
- Create: `src/pet-motion-lifecycle.ts`
- Create: `src/pet-motion-lifecycle.test.ts`
- Modify: `src/pet-runtime-renderer.ts`
- Modify: `src/pet-runtime.ts`
- Modify: `src/pet-runtime-renderer.test.ts`
- Test: `src/pet-runtime.test.ts`

- [ ] **Step 1: Write lifecycle tests**

Create `src/pet-motion-lifecycle.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import type { PetAppliedPetAction } from './pet-applied-actions';
import { createPetMotionLifecycle } from './pet-motion-lifecycle';

function createAction(overrides: Partial<PetAppliedPetAction> = {}): PetAppliedPetAction {
	return {
		reviewActionId: 'stretch-pop',
		mode: 'rest-tiptoe',
		triggerType: 'automatic',
		label: '跳一跳',
		effectPresets: ['overshoot-bounce', 'scale-pulse'],
		playbackMode: 'once',
		definition: {
			id: 'stretch-pop',
			group: 'healing',
			label: '跳一跳',
			englishName: 'stretch pop',
			description: 'test action',
			baseSlot: 'rest-tiptoe',
			baseAssetSrc: '/rest-tiptoe.webp',
			effectPresets: ['overshoot-bounce', 'scale-pulse'],
			durationMs: 1600,
			playbackType: 'once',
			requiresNewArt: true,
			notes: 'test notes',
		},
		...overrides,
	};
}

describe('pet motion lifecycle', () => {
	it('completes once actions after their definition duration', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction());
		vi.advanceTimersByTime(1599);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(completed).toEqual(['stretch-pop']);
		vi.useRealTimers();
	});

	it('does not restart the timer when the same once action is synced twice', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});
		const action = createAction();

		lifecycle.syncAppliedAction(action);
		vi.advanceTimersByTime(800);
		lifecycle.syncAppliedAction(action);
		vi.advanceTimersByTime(800);

		expect(completed).toEqual(['stretch-pop']);
		vi.useRealTimers();
	});

	it('ignores stale completion after a newer action replaces the old one', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'stretch-pop' }));
		vi.advanceTimersByTime(800);
		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'paw-tap' }));
		vi.advanceTimersByTime(800);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(800);
		expect(completed).toEqual(['paw-tap']);
		vi.useRealTimers();
	});

	it('treats manual head-pat once actions as live loop playback', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({
			reviewActionId: 'peek-out',
			mode: 'feedback-head-pat',
			triggerType: 'manual',
			playbackMode: 'once',
		}));
		vi.advanceTimersByTime(5000);
		expect(completed).toEqual([]);
		expect(lifecycle.resolveLivePlaybackMode()).toBe('loop');
		vi.useRealTimers();
	});
});
```

- [ ] **Step 2: Run the focused failing test**

Run:

```bash
npx vitest run src/pet-motion-lifecycle.test.ts
```

Expected: FAIL with an import error because `src/pet-motion-lifecycle.ts` does not exist.

- [ ] **Step 3: Create `src/pet-motion-lifecycle.ts`**

Create the file:

```ts
import type { PetAppliedPetAction } from './pet-applied-actions';

interface CreatePetMotionLifecycleOptions {
	readonly onAppliedActionComplete: (appliedAction: PetAppliedPetAction) => void;
}

export function resolveAppliedActionLivePlaybackMode(
	appliedAction: PetAppliedPetAction | null,
): 'once' | 'loop' | null {
	if (!appliedAction) {
		return null;
	}

	if (
		appliedAction.triggerType === 'manual'
		&& appliedAction.mode === 'feedback-head-pat'
		&& appliedAction.playbackMode === 'once'
	) {
		return 'loop';
	}

	return appliedAction.playbackMode;
}

function getAppliedActionCompletionKey(appliedAction: PetAppliedPetAction): string {
	return [
		appliedAction.reviewActionId,
		appliedAction.mode,
		appliedAction.triggerType,
		appliedAction.playbackMode,
		appliedAction.definition.durationMs.toString(),
		appliedAction.effectPresets.join(' '),
	].join('|');
}

export function createPetMotionLifecycle({ onAppliedActionComplete }: CreatePetMotionLifecycleOptions) {
	let completionTimeoutId: number | null = null;
	let completionToken = 0;
	let armedCompletionKey: string | null = null;
	let currentAppliedAction: PetAppliedPetAction | null = null;

	function clearCompletionTimeout(): void {
		if (completionTimeoutId !== null) {
			window.clearTimeout(completionTimeoutId);
			completionTimeoutId = null;
		}

		completionToken += 1;
	}

	function syncAppliedAction(appliedAction: PetAppliedPetAction | null): void {
		currentAppliedAction = appliedAction;

		if (!appliedAction || resolveAppliedActionLivePlaybackMode(appliedAction) !== 'once') {
			armedCompletionKey = null;
			clearCompletionTimeout();
			return;
		}

		const completionKey = getAppliedActionCompletionKey(appliedAction);

		if (completionKey === armedCompletionKey) {
			return;
		}

		clearCompletionTimeout();
		armedCompletionKey = completionKey;

		const token = completionToken;
		completionTimeoutId = window.setTimeout(() => {
			completionTimeoutId = null;

			if (token !== completionToken) {
				return;
			}

			onAppliedActionComplete(appliedAction);
		}, appliedAction.definition.durationMs);
	}

	function resolveLivePlaybackMode(): 'once' | 'loop' | null {
		return resolveAppliedActionLivePlaybackMode(currentAppliedAction);
	}

	return {
		syncAppliedAction,
		resolveLivePlaybackMode,
		clear: clearCompletionTimeout,
	};
}
```

- [ ] **Step 4: Update renderer to receive live playback mode instead of owning lifecycle**

In `src/pet-runtime-renderer.ts`:

1. Remove `onAppliedActionComplete` from `CreatePetRuntimeRendererOptions`.
2. Add `resolveLivePlaybackMode: (appliedAction: PetAppliedPetAction | null) => 'once' | 'loop' | null;` to options.
3. Delete these renderer-local lifecycle fields and functions:
   - `appliedActionCompletionTimeoutId`
   - `appliedActionCompletionToken`
   - `armedAppliedActionCompletionKey`
   - `clearAppliedActionCompletionTimeout()`
   - `getAppliedActionCompletionKey()`
   - renderer-local `resolveLivePlaybackMode()`
   - `armAppliedActionCompletion()`
4. In `syncAppliedActionDataset()`, keep using `resolveLivePlaybackMode(appliedAction)` from options.
5. In `render()`, remove `armAppliedActionCompletion(appliedAction);`.

- [ ] **Step 5: Update runtime to own lifecycle**

In `src/pet-runtime.ts`, add:

```ts
import { createPetMotionLifecycle } from './pet-motion-lifecycle';
```

Before creating the lifecycle and renderer, add this renderer variable declaration:

```ts
	let renderer: ReturnType<typeof createPetRuntimeRenderer>;
```

Then add the lifecycle before the renderer assignment:

```ts
	const motionLifecycle = createPetMotionLifecycle({
		onAppliedActionComplete(appliedAction) {
			if (!isTemporaryMode(state.mode) || appliedAction.mode !== state.mode) {
				return;
			}

			if (
				appliedAction.mode === 'feedback-phone-call'
				&& controlSurface.isContextMenuOpen()
			) {
				renderedAppliedAction = null;
				motionLifecycle.syncAppliedAction(renderedAppliedAction);
				renderer.render({
					mode: state.mode,
					visualSlot: state.mode,
					animateFlip: false,
					from: state.mode,
					appliedAction: renderedAppliedAction,
				});
				return;
			}

			const currentAppliedAction = renderedAppliedAction;

			if (currentAppliedAction?.reviewActionId !== appliedAction.reviewActionId) {
				return;
			}

			renderedAppliedAction = null;
			motionLifecycle.syncAppliedAction(renderedAppliedAction);
			renderer.render({
				mode: state.mode,
				visualSlot: state.mode,
				animateFlip: false,
				from: state.mode,
				appliedAction: renderedAppliedAction,
			});
		},
	});
```

Change the existing renderer creation from `const renderer = createPetRuntimeRenderer({ ... })` to `renderer = createPetRuntimeRenderer({ ... })`. When calling `createPetRuntimeRenderer`, remove `onAppliedActionComplete` and add:

```ts
		resolveLivePlaybackMode: motionLifecycle.resolveLivePlaybackMode,
```

After every `renderer.render({ ... appliedAction: renderedAppliedAction })` call that represents current runtime visual state, add immediately before the render:

```ts
		motionLifecycle.syncAppliedAction(renderedAppliedAction);
```

The required call sites are:

- initial render before `onModeChanged?.(state.mode)`;
- inside `applyTransitionPlan()` after `renderedAppliedAction = plan.appliedAction;`;
- inside the completion callback branches after setting `renderedAppliedAction = null` and before re-rendering, as shown in the lifecycle callback above;
- inside `update-appearance` before re-rendering current state.

- [ ] **Step 6: Update renderer tests**

In `src/pet-runtime-renderer.test.ts`, update every `createPetRuntimeRenderer({ ... })` call to pass:

```ts
resolveLivePlaybackMode: (appliedAction) => appliedAction?.playbackMode ?? null,
```

Delete or move renderer tests whose only assertion is timer completion ownership. Keep tests that assert:

- `data-pet-effect-presets` updates;
- `data-pet-playback-mode` reflects the injected resolver;
- stale image/face/class writes are idempotent;
- flip handoff synchronizes images at the start of idle flip.

Add this renderer-focused test near the existing dataset test:

```ts
it('uses the injected live playback mode when writing applied-action dataset', () => {
	const harness = createRendererHarness();
	const renderer = createPetRuntimeRenderer({
		stage: harness.stage,
		card: harness.card,
		frontFace: harness.frontFace,
		backFace: harness.backFace,
		getModeClass: (mode) => `pet--${mode}`,
		resolveSnapshot: (slot) => ({
			slot,
			assetKey: slot,
			src: `/${slot}.png`,
			hitTestSrc: `/${slot}.png`,
		}),
		getCurrentMode: () => 'feedback-head-pat',
		resolveLivePlaybackMode: () => 'loop',
	});

	renderer.render({
		mode: 'feedback-head-pat',
		visualSlot: 'feedback-head-pat',
		animateFlip: false,
		from: 'feedback-head-pat',
		appliedAction: {
			reviewActionId: 'peek-out',
			mode: 'feedback-head-pat',
			triggerType: 'manual',
			label: '快乐摇摆',
			effectPresets: ['peek-hide-reveal', 'micro-tilt'],
			playbackMode: 'once',
			definition: {
				id: 'peek-out',
				group: 'mischievous',
				label: '快乐摇摆',
				englishName: 'peek out',
				description: '测试用动作。',
				baseSlot: 'feedback-head-pat',
				baseAssetSrc: '/feedback-head-pat.png',
				effectPresets: ['peek-hide-reveal', 'micro-tilt'],
				durationMs: 1500,
				playbackType: 'once',
				requiresNewArt: true,
				notes: '测试用动作。',
			},
		},
	});

	expect(harness.stage.getAttribute('data-pet-playback-mode')).toBe('loop');
});
```

- [ ] **Step 7: Run lifecycle and runtime tests**

Run:

```bash
npx vitest run src/pet-motion-lifecycle.test.ts src/pet-runtime-renderer.test.ts src/pet-runtime.test.ts src/pet-runtime.boundary.test.ts
```

Expected: PASS.

- [ ] **Step 8: Checkpoint**

Run:

```bash
git diff -- src/pet-motion-lifecycle.ts src/pet-motion-lifecycle.test.ts src/pet-runtime-renderer.ts src/pet-runtime.ts src/pet-runtime-renderer.test.ts
```

Expected: renderer no longer owns completion timers; runtime owns lifecycle cleanup; no scheduler/orchestrator behavior is rewritten.

## Task 4: Connect action editor save-time validation

**Files:**
- Modify: `src/pet-motion-contract.ts`
- Modify: `src/pet-action-editor-model.ts`
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-preferences.test.ts`

- [ ] **Step 1: Add action editor validation helper tests**

In `src/pet-motion-contract.test.ts`, append:

```ts
	it('returns required duration for selected action presets', () => {
		expect(getRequiredMotionDurationMsForPresets(['overshoot-bounce', 'scale-pulse'])).toBe(980);
		expect(getRequiredMotionDurationMsForPresets(['peek-hide-reveal', 'alert-pop'])).toBe(1100);
	});
```

Ensure `getRequiredMotionDurationMsForPresets` is imported.

- [ ] **Step 2: Add action editor model summary field**

In `src/pet-action-editor-model.ts`, import:

```ts
import { getRequiredMotionDurationMsForPresets } from './pet-motion-contract';
```

Add this property to `PetActionEditorActionGroupSummary`:

```ts
	requiredMotionDurationMs: number | null;
```

Inside `createActionGroupSummary()`, after `const previewAppliedAction = selectedAppliedAction ?? defaultAppliedAction;`, add:

```ts
	const requiredMotionDurationMs = previewAppliedAction
		? getRequiredMotionDurationMsForPresets(previewAppliedAction.effectPresets)
		: null;
```

Then include `requiredMotionDurationMs` in the returned summary object.

- [ ] **Step 3: Add action editor model test**

In `src/pet-action-editor-model.test.ts`, add:

```ts
it('exposes the required motion duration for the preview action', () => {
	const model = createDesktopPetActionEditorModel({
		appearanceSources: {},
		actionGroupSettings: {
			'rest-tiptoe': {
				durationMs: 5000,
				selectedAppliedActionId: 'stretch-pop',
			},
		},
	});
	const tiptoeGroup = model.actionGroups.find((group) => group.id === 'rest-tiptoe');

	expect(tiptoeGroup?.summary.previewAppliedActionId).toBe('stretch-pop');
	expect(tiptoeGroup?.summary.requiredMotionDurationMs).toBe(980);
});
```

- [ ] **Step 4: Add preferences sanitization tests**

In `src/pet-preferences.test.ts`, add:

```ts
it('clamps action editor action duration to the selected action required motion duration', () => {
	const preferences = sanitizePetPreferences({
		petScale: 1,
		restConfig: undefined,
		appearanceSources: {},
		actionEditorActionGroupSettings: {
			'rest-tiptoe': {
				durationMs: 500,
				selectedAppliedActionId: 'stretch-pop',
			},
		},
		createdActionGroups: [],
		galleryItems: [],
		gallerySystemItemNames: {},
		dividerPercent: 50,
	});

	expect(preferences.actionEditorActionGroupSettings['rest-tiptoe']).toEqual({
		durationMs: 980,
		selectedAppliedActionId: 'stretch-pop',
	});
});

it('clamps created action group duration to the selected action required motion duration', () => {
	const preferences = sanitizePetPreferences({
		petScale: 1,
		restConfig: undefined,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		createdActionGroups: [
			{
				id: 'custom-tiptoe',
				stateGroupId: 'free-activity',
				visualSlot: 'rest-tiptoe',
				durationMs: 500,
				selectedAppliedActionId: 'stretch-pop',
			},
		],
		galleryItems: [],
		gallerySystemItemNames: {},
		dividerPercent: 50,
	});

	expect(preferences.createdActionGroups).toEqual([
		{
			id: 'custom-tiptoe',
			stateGroupId: 'free-activity',
			visualSlot: 'rest-tiptoe',
			durationMs: 980,
			selectedAppliedActionId: 'stretch-pop',
		},
	]);
});
```

- [ ] **Step 5: Implement preference duration validation**

In `src/pet-preferences.ts`, add:

```ts
import { getRequiredMotionDurationMsForPresets } from './pet-motion-contract';
```

Add helper near `sanitizeActionEditorActionGroupSetting()`:

```ts
function resolveRequiredMotionDurationMs(slot: PetVisualSlot, selectedAppliedActionId: string | null): number {
	if (selectedAppliedActionId === null) {
		return 0;
	}

	const action = getAppliedPetActionsForMode(slot).find(
		(candidate) => candidate.reviewActionId === selectedAppliedActionId,
	);

	return action ? getRequiredMotionDurationMsForPresets(action.effectPresets) : 0;
}
```

In `sanitizeActionEditorActionGroupSetting()`, after `resolvedSelectedAppliedActionId` is computed, replace the return with:

```ts
	return {
		durationMs: Math.max(durationMs, resolveRequiredMotionDurationMs(slot, resolvedSelectedAppliedActionId)),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
```

In `sanitizeCreatedActionGroup()`, after validating `candidate.selectedAppliedActionId`, add:

```ts
	const visualSlot = candidate.visualSlot as PetVisualSlot;
	const selectedAppliedActionId = candidate.selectedAppliedActionId;
	const resolvedSelectedAppliedActionId = typeof selectedAppliedActionId === 'string'
		&& getAppliedPetActionsForMode(visualSlot).some((action) => action.reviewActionId === selectedAppliedActionId)
		? selectedAppliedActionId
		: null;
	const requiredMotionDurationMs = resolveRequiredMotionDurationMs(visualSlot, resolvedSelectedAppliedActionId);
```

Then return:

```ts
	return {
		id: candidate.id,
		stateGroupId: candidate.stateGroupId,
		visualSlot,
		durationMs: Math.max(Math.round(candidate.durationMs), requiredMotionDurationMs),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
```

- [ ] **Step 6: Run action editor and preference tests**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-app.test.ts
```

Expected: PASS.

- [ ] **Step 7: Checkpoint**

Run:

```bash
git diff -- src/pet-motion-contract.ts src/pet-action-editor-model.ts src/pet-preferences.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts
```

Expected: diff shows action editor duration validation and summary projection only; no UI copy or product scope changes.

## Task 5: Preserve action editor/runtime preview alignment

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/styles.test.ts` only if imports changed in Task 1 require cleanup

- [ ] **Step 1: Add focused action editor preview regression**

In `src/pet-console-app.test.ts`, add this test inside `describe("pet-console-app", ...)`:

```ts
it('renders action editor action previews through runtime motion layers and runtime data attributes', () => {
	const root = document.createElement('div');
	mountPetConsoleApp(root, {
		appearance: createTestAppearance(),
		storage: createStorageStub(),
	});
	openActionEditorAssetsPanel(root);
	const card = getActionEditorActionCard(root, 'rest-tiptoe');
	const runtimePreview = card.querySelector('[data-action-editor-runtime-preview="action"]');

	expect(runtimePreview).not.toBeNull();
	expect(runtimePreview?.getAttribute('data-pet-effect-presets')).toMatch(/\S/u);
	expect(runtimePreview?.getAttribute('data-pet-playback-mode')).toMatch(/^(once|loop)$/u);
	expect(runtimePreview?.querySelector('[data-pet-motion-layer="frame"]')).not.toBeNull();
	expect(runtimePreview?.querySelector('[data-pet-motion-layer="tilt"]')).not.toBeNull();
	expect(runtimePreview?.querySelector('[data-pet-motion-layer="scale"]')).not.toBeNull();
	expect(runtimePreview?.querySelector('[data-pet-motion-layer="mask"]')).not.toBeNull();
	expect(runtimePreview?.querySelector('[data-action-review-preview-stage]')).toBeNull();
});
```

- [ ] **Step 2: Run preview tests**

Run:

```bash
npx vitest run src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts src/styles.test.ts
```

Expected: PASS. Playground action review should still use `[data-action-review-preview-stage]`; action editor action preview should not.

- [ ] **Step 3: Checkpoint**

Run:

```bash
git diff -- src/pet-console-app.test.ts src/styles.test.ts
```

Expected: diff is test-only unless Task 1 import rewiring touched `styles.test.ts`.

## Task 6: Full verification and documentation trace

**Files:**
- Modify: `docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md` only if the implementation changes the issue status or adds a final “contract-first refactor landed” note.

- [ ] **Step 1: Run focused test cluster**

Run:

```bash
npx vitest run src/pet-motion-contract.test.ts src/pet-motion-lifecycle.test.ts src/pet-applied-actions.test.ts src/pet-runtime-renderer.test.ts src/pet-runtime.test.ts src/pet-runtime.boundary.test.ts src/styles.test.ts src/pet-action-editor-model.test.ts src/pet-preferences.test.ts src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts src/pet-app.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run full tests**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```bash
npm run build
```

Expected: PASS (`tsc && vite build`).

- [ ] **Step 4: Inspect final diff**

Run:

```bash
git diff --stat
```

Expected: diff includes the shared motion contract, lifecycle extraction, action editor validation, and tests. It should not include generated output under `dist/`, `src-tauri/target`, or `src-tauri/gen/schemas`.

- [ ] **Step 5: Final implementation checklist**

Verify these facts manually from the diff:

- `src/pet-motion-contract.ts` owns preset semantics, layer mapping, handoff metadata, unsafe runtime-once presets, and once durations.
- `src/pet-playground-action-review-model.ts` no longer defines motion contract types locally.
- `src/pet-runtime-renderer.ts` no longer owns once completion timers.
- `src/pet-runtime.ts` owns applied-action lifecycle completion cleanup through `src/pet-motion-lifecycle.ts`.
- `src/pet-preferences.ts` clamps saved action editor durations to required motion duration for selected actions.
- action editor preview continues to use runtime layer markup.
- `npm test` and `npm run build` have both passed in the current working tree.

Do not commit unless the user explicitly requests commits.
