# Expression Action Group Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a basic LLM-controlled「表情」action editor column backed by five gallery expression action groups, asset, appearance, applied-action, dispatcher, runtime-command, and preference boundaries.

**Architecture:** Treat `expression`, `expression-singing`, `expression-crying`, `expression-angry`, and `expression-angry-2` as first-class low-risk `PetMode` / `PetVisualSlot` values projected under one「表情」state group. LLM output enters through `PetActionIntent`, dispatcher allowlist and emotion fallback; accepted chat action suggestions are adapted to `play-action-group` runtime commands so runtime consumes visual slots and applied actions rather than provider payloads or file paths.

**Tech Stack:** Vanilla TypeScript, Vitest, Vite build, existing asset registry and action editor model.

---

## File Structure

- **Modify:** `src/pet-state.ts`
  - Add the five expression slots to `PetMode` and mark them as temporary so they return to the mainline after a short expression.
- **Modify:** `src/pet-bundled-assets.ts`
  - Bind `DEFAULT_BUNDLED_PET_ASSET_SOURCES` expression slots to the existing gallery expression assets.
- **Modify:** `src/pet-asset-registry.ts`
  - Add expression slot asset ids so installed/default asset lookup can resolve each expression slot.
- **Modify:** `src/pet-appearance.ts`
  - Include expression asset entries and slot bindings in `createDefaultPetAppearanceConfig`.
- **Modify:** `src/pet-appearance-preferences.ts`
  - Include `expression` in visual slot lists and preview source defaults.
- **Modify:** `src/pet-action-editor-model.ts`
  - Add the `expression` state group and five built-in action group definitions.
- **Modify:** `src/pet-playground-action-review-model.ts`
  - Add expression base slots and their `*-pop` action templates.
- **Modify:** `src/pet-applied-actions.ts`
  - Set the matching `*-pop` applied action as the default for each expression mode.
- **Modify:** `src/pet-action-dispatcher.ts`
  - Add all expression slots to the low-risk action token allowlist.
- **Create:** `src/pet-chat-action-runtime-adapter.ts`
  - Convert accepted `pet-action-suggested` events to `play-action-group` runtime commands without exposing provider payloads.
- **Modify:** `src/pet-runtime-contract.ts`, `src/pet-orchestrator.ts`, and `src/pet-runtime.ts`
  - Add the `play-action-group` runtime command and temporary return-to-idle behavior for expression action groups.
- **Modify:** `src/pet-preferences.ts`
  - Preserve `expression` appearance and action editor settings during load/sanitize.
- **Modify:** `src/pet-console-app.ts` and `src/pet-control-surface.ts`
  - Add expression gallery copy and include the slot in the supported visual-slot surface.
- **Modify tests:** `src/pet-action-editor-model.test.ts`, `src/pet-action-dispatcher.test.ts`, `src/pet-appearance.test.ts`, `src/pet-preferences.test.ts`, and any existing applied-action tests.
- **Do not modify:** provider SDK adapters or scheduler internals for this basic version.
- **Do not commit:** this plan does not authorize git commits; create commits only after an explicit user request.

## Task 1: Audit existing worktree changes before editing

**Files:**
- Inspect only: current worktree diff

- [ ] **Step 1: Capture the current status**

Run:

```bash
GIT_MASTER=1 git status --short
```

Expected: output may include existing modified files for the expression feature. Treat them as user/workflow work and avoid overwriting unrelated edits.

- [ ] **Step 2: Capture the current expression diff**

Run:

```bash
GIT_MASTER=1 git diff -- src/pet-state.ts src/pet-bundled-assets.ts src/pet-asset-registry.ts src/pet-appearance.ts src/pet-appearance-preferences.ts src/pet-action-editor-model.ts src/pet-playground-action-review-model.ts src/pet-applied-actions.ts src/pet-action-dispatcher.ts src/pet-preferences.ts src/pet-console-app.ts src/pet-control-surface.ts
```

Expected: if the diff already contains the code shown in later tasks, keep it and continue with tests/verification rather than rewriting.

## Task 2: Pin the action editor expression contract

**Files:**
- Modify: `src/pet-action-editor-model.test.ts`
- Modify: `src/pet-action-editor-model.ts`

- [ ] **Step 1: Add or verify the action group id resolver test**

Ensure `src/pet-action-editor-model.test.ts` contains this assertion in `resolves actionEditor action group ids to visual slots`:

```ts
expect(resolvePetActionEditorActionGroupSlot("expression")).toBe(
	"expression",
);
```

- [ ] **Step 2: Add or verify the flat ordering and metadata test**

Ensure the default `model.actionGroups.map((group) => group.slot)` expectation includes `"expression"` after `"feedback-phone-call"` and before `"working"`:

```ts
expect(model.actionGroups.map((group) => group.slot)).toEqual([
	"idle",
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
	"feedback-head-pat",
	"feedback-shy",
	"feedback-phone-call",
	"expression",
	"working",
]);
```

Add this metadata assertion:

```ts
expect(getActionGroup("expression")).toMatchObject({
	definition: {
		id: "expression",
		name: "表情动作组",
		visualSlot: "expression",
		behaviorState: "expression",
	},
	summary: {
		stateGroupId: "expression",
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
});
```

- [ ] **Step 3: Run the focused model test**

Run:

```bash
npm test -- src/pet-action-editor-model.test.ts
```

Expected before implementation: failures mention missing `expression` slot or missing metadata. Expected after implementation: the file passes.

- [ ] **Step 4: Add or verify the model definition**

Ensure `ACTION_EDITOR_STATE_GROUP_IDS` in `src/pet-action-editor-model.ts` includes `"expression"`:

```ts
const ACTION_EDITOR_STATE_GROUP_IDS = [
	"idle",
	"free-activity",
	"user-feedback",
	"expression",
	"working",
] as const;
```

Ensure `ACTION_EDITOR_ACTION_GROUP_DEFINITIONS` includes:

```ts
{
	id: "expression",
	behaviorState: "expression",
	visualSlot: "expression",
	name: "表情动作组",
	description: "由 LLM 受控触发的基础表情表现。",
	systemRole: null,
	isFallbackAnchor: false,
	stateGroupName: "表情状态组",
	stateGroupTag: "表情",
	stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
},
```

- [ ] **Step 5: Re-run the focused model test**

Run:

```bash
npm test -- src/pet-action-editor-model.test.ts
```

Expected: PASS for action editor model tests.

## Task 3: Add the expression visual slot and default asset plumbing

**Files:**
- Modify: `src/pet-state.ts`
- Modify: `src/pet-bundled-assets.ts`
- Modify: `src/pet-asset-registry.ts`
- Modify: `src/pet-appearance.ts`
- Modify: `src/pet-appearance-preferences.ts`
- Modify: `src/pet-appearance.test.ts`

- [ ] **Step 1: Add or verify the appearance test input**

In `src/pet-appearance.test.ts`, ensure the test appearance source map contains:

```ts
expression: "/expression.webp",
```

Ensure the asset key list includes `"expression"` and the slot resolution test asserts:

```ts
expect(resolveAssetForSlot(appearance, "expression").src).toBe(
	"/expression.webp",
);
```

- [ ] **Step 2: Run the focused appearance test**

Run:

```bash
npm test -- src/pet-appearance.test.ts
```

Expected before implementation: failure for missing `expression` asset or slot binding. Expected after implementation: PASS.

- [ ] **Step 3: Add or verify `expression` in `PetMode`**

In `src/pet-state.ts`, ensure the union includes `expression`:

```ts
export type PetMode =
  | 'idle'
  | 'working'
  | 'rest-phone'
  | 'rest-tiptoe'
  | 'rest-popsicle'
  | 'rest-looking'
  | 'feedback-head-pat'
  | 'feedback-shy'
  | 'feedback-phone-call'
  | 'expression';
```

Ensure `isTemporaryMode` treats expression as temporary:

```ts
return isRestMode(mode) || mode === 'feedback-head-pat' || mode === 'feedback-shy' || mode === 'feedback-phone-call' || mode === 'expression';
```

- [ ] **Step 4: Add or verify default asset sources**

In `src/pet-bundled-assets.ts`, ensure the expression slot maps to the existing gallery starry-eyes asset:

```ts
expression: petGalleryQxiaowuExpressionStarryEyesUrl,
```

In `src/pet-asset-registry.ts`, ensure the default system asset id includes:

```ts
expression: 'default-pet/expression',
```

- [ ] **Step 5: Add or verify appearance defaults**

In `src/pet-appearance.ts`, ensure `createDefaultPetAppearanceConfig` creates both the asset and slot binding:

```ts
expression: {
  key: 'expression',
  src: assetSources.expression,
},
```

```ts
expression: 'expression',
```

In `src/pet-appearance-preferences.ts`, ensure `PET_VISUAL_SLOTS` and `createAppearancePreviewSources` include `expression`.

- [ ] **Step 6: Re-run the focused appearance test**

Run:

```bash
npm test -- src/pet-appearance.test.ts
```

Expected: PASS.

## Task 4: Register the expression applied action template

**Files:**
- Modify: `src/pet-playground-action-review-model.ts`
- Modify: `src/pet-applied-actions.ts`
- Modify: `src/pet-action-editor-model.test.ts`
- Test: existing applied/action editor tests

- [ ] **Step 1: Add or verify the action editor template assertion**

In `src/pet-action-editor-model.test.ts`, ensure there is a test with this expectation:

```ts
expect(expressionGroup).toMatchObject({
	editable: {
		selectedAppliedActionId: "expression-pop",
	},
	summary: {
		availableAppliedActions: [
			{ id: "expression-pop", label: "表情弹出" },
			{ id: "soft-breath", label: "静息" },
		],
		selectedAppliedActionLabel: "表情弹出",
		canSwitchAction: true,
		hasRuntimeAction: true,
		previewRuntimePlaybackType: "once",
	},
});
expect(expressionGroup.summary.selectedAppliedActionEffectPresets).toContain(
	"alert-pop",
);
```

- [ ] **Step 2: Run the focused model test**

Run:

```bash
npm test -- src/pet-action-editor-model.test.ts
```

Expected before applied-action registration: failure for missing `expression-pop` or fallback-only actions. Expected after implementation: PASS.

- [ ] **Step 3: Add or verify expression base slot**

In `src/pet-playground-action-review-model.ts`, ensure `PetActionReviewBaseSlotId` includes `expression`, and `PET_ACTION_REVIEW_BASE_SLOTS` includes:

```ts
expression: {
	id: 'expression',
	label: '表情',
	englishName: 'Expression',
	assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.expression,
},
```

- [ ] **Step 4: Add or verify `expression-pop`**

Ensure `PET_ACTION_REVIEW_DEFINITION_INPUTS` contains:

```ts
{
	id: 'expression-pop',
	group: 'interaction',
	label: '表情弹出',
	englishName: 'expression pop',
	description: '由 LLM 建议触发的短促表情反馈，用轻微弹出强调情绪变化。',
	baseSlot: 'expression',
	baseAssetSrc: expression,
	effectPresets: ['alert-pop', 'scale-pulse'],
	durationMs: 1200,
	playbackType: 'once',
	requiresNewArt: false,
	notes: '基础版先绑定图库里的星星眼表情素材，后续可继续细分 happy/sad/shy 等表达。',
},
```

Ensure `RUNTIME_REGISTERED_ACTION_IDS` includes `'expression-pop'`.

- [ ] **Step 5: Add or verify default applied action**

In `src/pet-applied-actions.ts`, ensure `DEFAULT_APPLIED_ACTION_ID_BY_MODE` contains:

```ts
expression: 'expression-pop',
```

- [ ] **Step 6: Re-run the focused model test**

Run:

```bash
npm test -- src/pet-action-editor-model.test.ts
```

Expected: PASS.

## Task 5: Add dispatcher allowlist and fallback coverage

**Files:**
- Modify: `src/pet-action-dispatcher.ts`
- Modify: `src/pet-action-dispatcher.test.ts`

- [ ] **Step 1: Add or verify the dispatcher expression acceptance test**

In `src/pet-action-dispatcher.test.ts`, ensure this test exists:

```ts
it('accepts the basic expression action token for LLM-controlled expressions', () => {
	const onActionAccepted = vi.fn();
	const intent: PetActionIntent = {
		...baseIntent,
		actionToken: 'expression',
		emotion: 'happy',
		fallbackEmotion: 'happy',
	};

	const result = dispatchPetActionIntent(intent, {
		availableActionTokens: ['expression'],
		onActionAccepted,
	});

	expect(result).toEqual({
		status: 'accepted',
		actionToken: 'expression',
		reason: 'allowlisted-action',
	});
	expect(onActionAccepted).toHaveBeenCalledWith('expression', intent);
});
```

- [ ] **Step 2: Run the focused dispatcher test**

Run:

```bash
npm test -- src/pet-action-dispatcher.test.ts
```

Expected before allowlist implementation: failure for unknown action token. Expected after implementation: PASS.

- [ ] **Step 3: Add or verify the allowlist entry**

In `src/pet-action-dispatcher.ts`, ensure `PET_ACTION_DISPATCHER_ACTION_TOKENS` includes:

```ts
'expression',
```

- [ ] **Step 4: Re-run dispatcher tests**

Run:

```bash
npm test -- src/pet-action-dispatcher.test.ts
```

Expected: PASS.

## Task 6: Preserve expression preferences and UI copy

**Files:**
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences.test.ts`
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-control-surface.ts`

- [ ] **Step 1: Add or verify the preferences regression test**

In `src/pet-preferences.test.ts`, ensure this test exists:

```ts
it("loads expression action editor settings and appearance overrides", () => {
	const storage = createStorageStub();

	storage.setItem(
		PREFERENCES_KEY,
		JSON.stringify({
			appearanceSources: {
				expression: "data:image/webp;base64,expression",
			},
			actionEditorActionGroupSettings: {
				expression: {
					durationMs: 500,
					selectedAppliedActionId: "expression-pop",
				},
			},
		}),
	);

	expect(loadPetPreferences(storage)).toMatchObject({
		appearanceSources: {
			expression: "data:image/webp;base64,expression",
		},
		actionEditorActionGroupSettings: {
			expression: {
				durationMs: 900,
				selectedAppliedActionId: "expression-pop",
			},
		},
	});
});
```

- [ ] **Step 2: Run the focused preferences test**

Run:

```bash
npm test -- src/pet-preferences.test.ts
```

Expected before preference support: expression data is dropped. Expected after implementation: PASS.

- [ ] **Step 3: Add or verify supported preference slots**

In `src/pet-preferences.ts`, ensure `SUPPORTED_PET_VISUAL_SLOTS` contains `'expression'` and `SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS` contains `'expression'` for sanitizing existing state-group values. Keep user-created action group approval limited by `src/pet-action-editor-model.ts` unless product scope changes.

- [ ] **Step 4: Add or verify UI copy and supported surface slot**

In `src/pet-console-app.ts`, ensure `PET_GALLERY_SYSTEM_COPY` contains:

```ts
expression: {
	title: "表情 · 星星眼",
	description: "LLM 受控触发的基础表情素材。",
},
```

In `src/pet-control-surface.ts`, ensure `supportedVisualSlots` includes `'expression'`.

- [ ] **Step 5: Re-run focused preferences test**

Run:

```bash
npm test -- src/pet-preferences.test.ts
```

Expected: PASS.

## Task 7: Verify the whole feature and guard against unrelated changes

**Files:**
- Inspect: all modified files
- Test: full test/build commands

- [ ] **Step 1: Run TypeScript diagnostics on modified source files**

Run language-server diagnostics for the modified TypeScript files:

```text
src/pet-state.ts
src/pet-bundled-assets.ts
src/pet-asset-registry.ts
src/pet-appearance.ts
src/pet-appearance-preferences.ts
src/pet-action-editor-model.ts
src/pet-playground-action-review-model.ts
src/pet-applied-actions.ts
src/pet-action-dispatcher.ts
src/pet-preferences.ts
src/pet-console-app.ts
src/pet-control-surface.ts
```

Expected: zero TypeScript errors.

- [ ] **Step 2: Run focused tests**

Run:

```bash
npm test -- src/pet-action-editor-model.test.ts src/pet-action-dispatcher.test.ts src/pet-appearance.test.ts src/pet-preferences.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run the full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 4: Run the production build**

Run:

```bash
npm run build
```

Expected: PASS with exit code 0.

- [ ] **Step 5: Review final diff for scope control**

Run:

```bash
GIT_MASTER=1 git diff --stat
GIT_MASTER=1 git diff -- docs/superpowers/specs/2026-05-01-expression-action-group-design.md docs/superpowers/plans/2026-05-01-expression-action-group.md src/pet-state.ts src/pet-bundled-assets.ts src/pet-asset-registry.ts src/pet-appearance.ts src/pet-appearance-preferences.ts src/pet-action-editor-model.ts src/pet-playground-action-review-model.ts src/pet-applied-actions.ts src/pet-action-dispatcher.ts src/pet-preferences.ts src/pet-console-app.ts src/pet-control-surface.ts src/pet-action-editor-model.test.ts src/pet-action-dispatcher.test.ts src/pet-appearance.test.ts src/pet-preferences.test.ts
```

Expected: diff only covers the expression action group design, implementation, and tests. No provider credentials, local paths, or unrelated refactors are present.

## Self-Review

- Spec coverage: the plan covers action editor column, expression slot, default asset, applied action, dispatcher allowlist/fallback, preferences, UI copy, tests, and verification.
- Placeholder scan: no unresolved markers or deferred implementation language is used.
- Type consistency: `expression` is consistently used as `PetMode`, `PetVisualSlot`, action group id, dispatcher action token, and default applied-action mode; `expression-pop` is consistently used as the action template id.
- Commit policy: no commit step is included because no explicit commit request was made.
