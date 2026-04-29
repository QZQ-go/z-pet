# Pet Motion Handoff Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lightweight preset-level handoff contract so runtime `once` pet actions cannot reintroduce motion-layer cleanup snaps.

**Architecture:** The canonical action review model becomes the semantic source for preset handoff ownership. CSS remains the execution layer; `styles.test.ts` adapts semantic handoff metadata into CSS keyframe and duration checks. The runtime, scheduler, and orchestrator state machines remain unchanged.

**Tech Stack:** Vanilla TypeScript, Vitest, CSS text contract tests, Vite build.

---

## File structure

- Modify `src/pet-playground-action-review-model.ts`
  - Add handoff metadata types.
  - Add optional `handoff` to `PetActionEffectPresetSemantic`.
  - Declare handoff metadata for presets currently used by runtime `once` actions.
- Modify `src/styles.test.ts`
  - Import `PET_ACTION_EFFECT_PRESET_SEMANTICS`.
  - Replace the hand-written source of required end-pose ownership with metadata-driven checks.
  - Keep a small CSS adapter map for keyframe names, next-keyframe sentinels, animation selectors, and neutral regex fragments.
  - Add duration checks comparing CSS once animation duration against each runtime action `durationMs`.
  - Add a guard rejecting unsafe image-layer presets in runtime `once` actions.
- Modify `docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md`
  - Change status from `open` to systematized/guarded.
  - Record the new metadata + automatic CSS contract tests as the systemic fix.

## Task 1: Add preset handoff metadata

**Files:**
- Modify: `src/pet-playground-action-review-model.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Write the failing metadata coverage test**

In `src/styles.test.ts`, update the import at the top:

```ts
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
	type PetActionEffectPreset,
} from './pet-playground-action-review-model';
```

Then replace the body of `covers every runtime once-action preset with an explicit end-pose handoff contract` with this metadata-first assertion:

```ts
	it('covers every runtime once-action preset with semantic handoff metadata', () => {
		expect(runtimeOnceActionPresets.length).toBeGreaterThan(0);

		for (const preset of runtimeOnceActionPresets) {
			const semantic = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset];

			expect(semantic.handoff, `Expected ${preset} to declare semantic handoff metadata`).toBeDefined();
			expect(semantic.handoff?.endPose).toBe('neutral');
			expect(semantic.handoff?.handoffTarget).toBe('base-continuous-motion');
			expect(semantic.handoff?.ownsProperties.length ?? 0).toBeGreaterThan(0);
		}
	});
```

- [ ] **Step 2: Run the targeted failing test**

Run:

```bash
npx vitest run src/styles.test.ts -t "semantic handoff metadata"
```

Expected: FAIL because `PetActionEffectPresetSemantic` does not yet expose `handoff` and preset semantics do not declare metadata.

- [ ] **Step 3: Add the handoff types and metadata**

In `src/pet-playground-action-review-model.ts`, insert these types after `PetActionEffectPreset`:

```ts
export type PetMotionHandoffPoseId = 'neutral';

export type PetMotionHandoffTarget = 'base-continuous-motion';

export type PetMotionHandoffProperty =
	| 'transform'
	| 'rotate'
	| 'clip-path'
	| 'filter'
	| 'opacity';

export interface PetMotionHandoffContract {
	endPose: PetMotionHandoffPoseId;
	handoffTarget: PetMotionHandoffTarget;
	ownsProperties: PetMotionHandoffProperty[];
}
```

Extend `PetActionEffectPresetSemantic`:

```ts
export interface PetActionEffectPresetSemantic {
	id: PetActionEffectPreset;
	label: string;
	englishName: string;
	handoff?: PetMotionHandoffContract;
}
```

Add metadata to these preset semantic entries:

```ts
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
```

Leave `soft-opacity-breath` without handoff metadata in this task because runtime `once` actions must not use the image-layer preset.

- [ ] **Step 4: Run the metadata test**

Run:

```bash
npx vitest run src/styles.test.ts -t "semantic handoff metadata"
```

Expected: PASS.

- [ ] **Step 5: Commit Task 1**

```bash
GIT_MASTER=1 git add src/pet-playground-action-review-model.ts src/styles.test.ts
GIT_MASTER=1 git commit -m "feat: add pet motion handoff metadata" -m "Ultraworked with [Sisyphus](https://github.com/code-yeongyu/oh-my-openagent)" -m "Co-authored-by: Sisyphus <clio-agent@sisyphuslabs.ai>"
```

## Task 2: Enforce metadata against CSS action editor pose and durations

**Files:**
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Add the CSS adapter map**

Replace `oncePresetEndPoseContracts` with this adapter map near the top of `src/styles.test.ts`:

```ts
const oncePresetCssContracts: Partial<Record<PetActionEffectPreset, {
	keyframesName: string;
	keyframesUntil: string;
	onceAnimation: RegExp;
	neutralProperties: Partial<Record<'transform' | 'rotate' | 'clip-path' | 'filter' | 'opacity', RegExp>>;
}>> = {
	'translate-y-bob': {
		keyframesName: 'pet-action-review-bob-once',
		keyframesUntil: '@keyframes pet-action-review-scale-loop',
		onceAnimation: /animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*}/ },
	},
	'scale-pulse': {
		keyframesName: 'pet-action-review-scale-once',
		keyframesUntil: '@keyframes pet-action-review-tilt-loop',
		onceAnimation: /animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*scale\(1\);[\s\S]*}/ },
	},
	'micro-tilt': {
		keyframesName: 'pet-action-review-tilt-once',
		keyframesUntil: '@keyframes pet-action-review-overshoot-loop',
		onceAnimation: /animation:\s*pet-action-review-tilt-once\s+980ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*rotate\(0deg\);[\s\S]*}/ },
	},
	'overshoot-bounce': {
		keyframesName: 'pet-action-review-overshoot-once',
		keyframesUntil: '@keyframes pet-action-review-freeze-loop',
		onceAnimation: /animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*}/,
			rotate: /100%\s*{[\s\S]*rotate:\s*0deg;[\s\S]*}/,
		},
	},
	'freeze-then-release': {
		keyframesName: 'pet-action-review-freeze-once',
		keyframesUntil: '@keyframes pet-action-review-peek-loop',
		onceAnimation: /animation:\s*pet-action-review-freeze-once\s+1\.2s\s+steps\(1,\s*end\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*}/,
			filter: /100%\s*{[\s\S]*filter:\s*saturate\(1\);[\s\S]*}/,
		},
	},
	'peek-hide-reveal': {
		keyframesName: 'pet-action-review-peek-once',
		keyframesUntil: '@keyframes pet-action-review-opacity-loop',
		onceAnimation: /animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			'clip-path': /100%\s*{[\s\S]*clip-path:\s*inset\(0\s+0\s+0\s+0\s+round\s+18px\);[\s\S]*}/,
			transform: /100%\s*{[\s\S]*transform:\s*translateX\(0\);[\s\S]*}/,
		},
	},
	'alert-pop': {
		keyframesName: 'pet-action-review-alert-once',
		keyframesUntil: '@keyframes pet-action-review-alert-halo',
		onceAnimation: /animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*}/,
			rotate: /100%\s*{[\s\S]*rotate:\s*0deg;[\s\S]*}/,
		},
	},
};
```

- [ ] **Step 2: Add CSS duration parsing helpers**

Add these helpers below `getKeyframesThroughNextBlock`:

```ts
function parseCssDurationMs(value: string): number {
	const trimmed = value.trim();

	if (trimmed.endsWith('ms')) {
		return Number(trimmed.slice(0, -2));
	}

	if (trimmed.endsWith('s')) {
		return Number(trimmed.slice(0, -1)) * 1000;
	}

	throw new Error(`Unsupported CSS duration token: ${value}`);
}

function getAnimationDurationMs(animationPattern: RegExp): number {
	const match = styles.match(animationPattern);

	expect(match, `Expected CSS animation matching ${animationPattern}`).not.toBeNull();

	const durationMatch = match?.[0].match(/animation:\s*\S+\s+(\d+(?:\.\d+)?m?s)\s+/);

	expect(durationMatch, `Expected CSS animation duration in ${match?.[0] ?? ''}`).not.toBeNull();

	return parseCssDurationMs(durationMatch?.[1] ?? '0ms');
}
```

- [ ] **Step 3: Replace the old end-pose test with metadata-driven CSS checks**

Replace the existing `covers every runtime once-action preset with an explicit end-pose handoff contract` test with:

```ts
	it('verifies runtime once-action handoff metadata against CSS action editor poses', () => {
		expect(runtimeOnceActionPresets.length).toBeGreaterThan(0);

		for (const preset of runtimeOnceActionPresets) {
			const handoff = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].handoff;
			const cssContract = oncePresetCssContracts[preset];

			expect(handoff, `Expected ${preset} to declare semantic handoff metadata`).toBeDefined();
			expect(cssContract, `Expected ${preset} to declare CSS handoff adapter`).toBeDefined();

			if (!handoff || !cssContract) {
				continue;
			}

			const keyframes = getKeyframesThroughNextBlock(cssContract.keyframesName, cssContract.keyframesUntil);

			for (const property of handoff.ownsProperties) {
				const neutralExpectation = cssContract.neutralProperties[property];

				expect(neutralExpectation, `Expected ${preset} CSS adapter to declare neutral ${property}`).toBeDefined();

				if (!neutralExpectation) {
					continue;
				}

				expect(keyframes, `Expected ${preset} to neutralize ${property} at 100%`).toMatch(neutralExpectation);
			}
		}
	});
```

- [ ] **Step 4: Add CSS duration contract test**

Add this test after the action editor pose contract:

```ts
	it('keeps runtime once-action CSS animation durations within action durations', () => {
		const runtimeOnceActions = PET_ACTION_REVIEW_CANONICAL_ITEMS.filter(
			(item) => item.runtimeRegistered && item.role === 'action-template' && item.playbackType === 'once',
		);

		expect(runtimeOnceActions.length).toBeGreaterThan(0);

		for (const action of runtimeOnceActions) {
			for (const preset of action.effectPresets) {
				const cssContract = oncePresetCssContracts[preset];

				expect(cssContract, `Expected ${action.id}/${preset} to have a CSS duration contract`).toBeDefined();

				if (!cssContract) {
					continue;
				}

				const durationMs = getAnimationDurationMs(cssContract.onceAnimation);

				expect(durationMs, `Expected ${preset} CSS once animation to fit inside ${action.id} duration`).toBeLessThanOrEqual(action.durationMs);
			}
		}
	});
```

- [ ] **Step 5: Add unsafe image-layer preset guard**

Add this test after the duration test:

```ts
	it('keeps runtime once actions off image-layer base animation presets', () => {
		const unsafeRuntimeOncePresets: PetActionEffectPreset[] = ['soft-opacity-breath'];

		for (const preset of unsafeRuntimeOncePresets) {
			expect(runtimeOnceActionPresets).not.toContain(preset);
		}
	});
```

- [ ] **Step 6: Run targeted style tests**

Run:

```bash
npx vitest run src/styles.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit Task 2**

```bash
GIT_MASTER=1 git add src/styles.test.ts
GIT_MASTER=1 git commit -m "test: enforce pet motion handoff contract" -m "Ultraworked with [Sisyphus](https://github.com/code-yeongyu/oh-my-openagent)" -m "Co-authored-by: Sisyphus <clio-agent@sisyphuslabs.ai>"
```

## Task 3: Update issue documentation and verify

**Files:**
- Modify: `docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md`

- [ ] **Step 1: Update issue status**

Change line 3 from:

```md
> 状态：open
```

to:

```md
> 状态：guarded
```

- [ ] **Step 2: Add systemic guard section**

After the current local fix list, add:

```md
## 已系统化的防护

本轮后续修复把 motion handoff 从“人工维护 CSS 正则”提升为轻量 preset contract：

1. runtime `once` action 使用到的 preset 必须在 `PET_ACTION_EFFECT_PRESET_SEMANTICS` 中声明 handoff metadata。
2. metadata 明确 `endPose`、`handoffTarget` 与该 preset 临时拥有的 `ownsProperties`。
3. `styles.test.ts` 会从 runtime 注册的 `once` action 自动枚举 preset，并校验：
   - CSS once keyframe 存在；
   - CSS once 动画时长不超过 action `durationMs`；
   - `100%` 终帧把声明拥有的属性收回 neutral；
   - runtime `once` action 不使用会覆盖 `.pet-image` base animation ownership 的 image-layer preset。

这意味着未来新增 runtime `once` action 时，如果忘记声明 handoff metadata，或终帧再次持有会与基础层竞争的属性，测试会直接失败。
```

- [ ] **Step 3: Update current conclusion**

Replace the final paragraph with:

```md
本次问题不应继续通过延迟清理、强制 reflow 或改 scheduler/orchestrator 来遮盖。当前长期方向已经落成第一层系统化防护：motion layer ownership 和 end-pose handoff contract 被显式写入 preset metadata，并由 runtime once action 自动测试守住。后续若 action editor authoring 允许用户新增动作模板，再把同一合同接入保存前校验。
```

- [ ] **Step 4: Run verification**

Run:

```bash
npx vitest run src/styles.test.ts src/pet-playground-action-review-model.test.ts src/pet-applied-actions.test.ts
npm test
npm run build
```

Expected: all commands exit 0.

- [ ] **Step 5: Commit Task 3**

```bash
GIT_MASTER=1 git add docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md
GIT_MASTER=1 git commit -m "docs: mark pet motion handoff issue guarded" -m "Ultraworked with [Sisyphus](https://github.com/code-yeongyu/oh-my-openagent)" -m "Co-authored-by: Sisyphus <clio-agent@sisyphuslabs.ai>"
```

## Final verification

- [ ] Run `GIT_MASTER=1 git status` and confirm the branch is clean.
- [ ] Run `GIT_MASTER=1 git log --oneline main..HEAD` and confirm the branch includes:
  - `docs: design pet motion handoff contract`
  - `feat: add pet motion handoff metadata`
  - `test: enforce pet motion handoff contract`
  - `docs: mark pet motion handoff issue guarded`
- [ ] Run `npm test` and confirm all tests pass.
- [ ] Run `npm run build` and confirm `tsc && vite build` exits 0.
