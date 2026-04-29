# Action Editor Runtime-Faithful Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make desktop pet action editor action-card previews render through runtime-compatible motion layers instead of playground action-review preview markup.

**Architecture:** Extract the existing runtime motion layer stack from `src/pet-stage.ts` as a shared renderer, then use it from `src/pet-console-app.ts` for action editor previews. Action Editor action previews will emit `pet-stage`/`pet-card`/`pet-motion-*` structure and `data-pet-*` attributes so existing runtime CSS selectors drive the preview; playground action review remains unchanged and keeps `[data-action-review-preview-stage]`.

**Tech Stack:** Vanilla TypeScript, Vite, Vitest/jsdom, CSS selectors in `src/styles.css`.

---

## File Structure

- Modify `src/pet-stage.ts`
  - Export `renderPetMotionLayerStack(imageMarkup: string)` so action editor preview can reuse the same motion layer DOM as live runtime.
- Modify `src/pet-console-app.ts`
  - Import `renderPetMotionLayerStack`.
  - Replace ordinary action editor action preview markup from playground preview structure to runtime-compatible structure.
  - Keep idle preview special-casing but make it use the same runtime-compatible helper.
- Modify `src/pet-console-app.test.ts`
  - Update preview assertions from `[data-action-review-preview-stage]` to runtime preview hooks and `data-pet-*` attributes.
  - Assert ordinary action editor previews no longer include playground action-review preview stage.
- Modify `src/styles.css`
  - Add small-card runtime preview layout overrides so `pet-stage` / `pet-card` can sit inside action editor action cards without inheriting full desktop-window sizing assumptions.
  - Do not change runtime motion keyframes or playground action-review rules.
- Modify `src/styles.test.ts`
  - Assert action editor preview uses runtime-style selectors and does not introduce playground-specific selectors into action editor styling.

No production data model files should change: `src/pet-playground-action-review-model.ts`, `src/pet-applied-actions.ts`, and `src/pet-action-editor-model.ts` remain the source of action semantics and projections.

---

### Task 1: Export the Shared Runtime Motion Layer Stack

**Files:**
- Modify: `src/pet-stage.ts:49`
- Test: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing test**

Add this test to `src/pet-stage.test.ts` or update the existing motion-layer test to import the renderer directly:

```ts
import { renderPetMotionLayerStack } from './pet-stage';

it('exports the runtime motion layer stack for non-runtime previews', () => {
  const host = document.createElement('div');

  host.innerHTML = renderPetMotionLayerStack('<img class="pet-image" src="/pet.webp" alt="Pet" />');

  expect(host.querySelector('[data-pet-motion-layer="frame"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-sublayer="translate-y-bob"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-sublayer="overshoot-bounce"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-sublayer="freeze-then-release"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-sublayer="alert-pop"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-layer="tilt"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-layer="scale"]')).not.toBeNull();
  expect(host.querySelector('[data-pet-motion-layer="mask"]')).not.toBeNull();
  expect(host.querySelector('.pet-image')?.getAttribute('src')).toBe('/pet.webp');
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run:

```bash
npx vitest run src/pet-stage.test.ts
```

Expected result: FAIL because `renderPetMotionLayerStack` is not exported from `src/pet-stage.ts`.

- [ ] **Step 3: Export the renderer**

Change `src/pet-stage.ts`:

```ts
export function renderPetMotionLayerStack(imageMarkup: string): string {
  return `
    <div class="pet-motion-frame" data-pet-motion-layer="frame">
      <div class="pet-motion-frame-bob" data-pet-motion-sublayer="translate-y-bob">
        <div class="pet-motion-frame-overshoot" data-pet-motion-sublayer="overshoot-bounce">
          <div class="pet-motion-frame-freeze" data-pet-motion-sublayer="freeze-then-release">
            <div class="pet-motion-frame-alert" data-pet-motion-sublayer="alert-pop">
              <div class="pet-motion-tilt" data-pet-motion-layer="tilt">
                <div class="pet-motion-scale" data-pet-motion-layer="scale">
                  <div class="pet-motion-mask" data-pet-motion-layer="mask">
                    ${imageMarkup}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `.trim();
}
```

Do not change the function body other than adding `export`.

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
npx vitest run src/pet-stage.test.ts
```

Expected result: PASS.

- [ ] **Step 5: Checkpoint**

Do not create a git commit unless the user explicitly asks for commits. If commits are requested, use:

```bash
git add src/pet-stage.ts src/pet-stage.test.ts
git commit -m "test: expose runtime motion layer renderer"
```

---

### Task 2: Move Action Editor Action Preview Markup to Runtime-Compatible DOM

**Files:**
- Modify: `src/pet-console-app.ts:1-31`
- Modify: `src/pet-console-app.ts:282-391`
- Test: `src/pet-console-app.test.ts:2532-2827`

- [ ] **Step 1: Write failing action editor preview assertions**

Update the test `renders a button-like action editor preview trigger with visual-only overlay copy` in `src/pet-console-app.test.ts` so it checks runtime-compatible markup:

```ts
const actionReviewPreviewStage = actionCard.querySelector<HTMLElement>(
  '[data-action-review-preview-stage]',
);
const runtimePreview = actionCard.querySelector<HTMLElement>(
  '[data-action-editor-runtime-preview="action"]',
);
const previewStage = actionCard.querySelector<HTMLElement>(
  '[data-action-editor-preview-stage]',
);

expect(actionReviewPreviewStage).toBeNull();
expect(previewStage?.dataset.actionEditorPreviewStage).toBe('runtime-action');
expect(runtimePreview?.classList.contains('pet-stage')).toBe(true);
expect(runtimePreview?.dataset.petAppliedActionId).toBe('paw-tap');
expect(runtimePreview?.dataset.petPlaybackMode).toBe('once');
expect(runtimePreview?.dataset.petEffectPresets).toBe('overshoot-bounce micro-tilt');
expect(runtimePreview?.querySelector('[data-pet-motion-sublayer="overshoot-bounce"]')).not.toBeNull();
expect(runtimePreview?.querySelector('[data-pet-motion-layer="tilt"]')).not.toBeNull();
expect(runtimePreview?.querySelector('[data-pet-motion-layer="scale"]')).not.toBeNull();
expect(previewImage.getAttribute('src')).toBe('/rest-phone.webp');
```

Update the test `renders a looping preview stage for action editor action groups with a loopable applied action`:

```ts
const actionReviewPreviewStage = shyCard.querySelector<HTMLElement>(
  '[data-action-review-preview-stage]',
);
const runtimePreview = shyCard.querySelector<HTMLElement>(
  '[data-action-editor-runtime-preview="action"]',
);

expect(actionReviewPreviewStage).toBeNull();
expect(runtimePreview?.dataset.petAppliedActionId).toBe('smug-tilt');
expect(runtimePreview?.dataset.petPlaybackMode).toBe('loop');
expect(runtimePreview?.dataset.petEffectPresets).toBe('micro-tilt scale-pulse');
expect(previewImage?.getAttribute('src')).toBe('/feedback-shy.webp');
expect(previewImage?.getAttribute('alt')).toBe('害羞反馈组');
```

Update the test `renders an once preview stage for free-activity groups that only have once-actions`:

```ts
const actionReviewPreviewStage = tiptoeCard.querySelector<HTMLElement>(
  '[data-action-review-preview-stage]',
);
const runtimePreview = tiptoeCard.querySelector<HTMLElement>(
  '[data-action-editor-runtime-preview="action"]',
);

expect(actionReviewPreviewStage).toBeNull();
expect(runtimePreview?.dataset.petAppliedActionId).toBe('stretch-pop');
expect(runtimePreview?.dataset.petPlaybackMode).toBe('once');
expect(runtimePreview?.dataset.petEffectPresets).toBe('overshoot-bounce scale-pulse');
expect(previewImage?.getAttribute('src')).toBe('/rest-tiptoe.webp');
```

Update the test `renders an once preview stage for user-feedback groups that only have once-actions`:

```ts
const actionReviewPreviewStage = headPatCard.querySelector<HTMLElement>(
  '[data-action-review-preview-stage]',
);
const runtimePreview = headPatCard.querySelector<HTMLElement>(
  '[data-action-editor-runtime-preview="action"]',
);

expect(actionReviewPreviewStage).toBeNull();
expect(runtimePreview?.dataset.petAppliedActionId).toBe('peek-out');
expect(runtimePreview?.dataset.petPlaybackMode).toBe('once');
expect(runtimePreview?.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
expect(previewImage?.getAttribute('src')).toBe('/feedback-head-pat.webp');
```

Update `updates action editor preview playback mode when the selected template changes`:

```ts
expect(
  shyCard.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
    ?.dataset.petPlaybackMode,
).toBe('loop');

actionTemplateSelect.value = 'panic-shake';
actionTemplateSelect.dispatchEvent(new Event('change', { bubbles: true }));

expect(
  shyCard.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
    ?.dataset.petAppliedActionId,
).toBe('panic-shake');
expect(
  shyCard.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
    ?.dataset.petPlaybackMode,
).toBe('once');
expect(
  shyCard.querySelector('[data-action-review-preview-stage]'),
).toBeNull();
```

- [ ] **Step 2: Run action editor tests to verify they fail**

Run:

```bash
npx vitest run src/pet-console-app.test.ts
```

Expected result: FAIL because action editor ordinary action previews still render `[data-action-review-preview-stage]` and do not emit `data-action-editor-runtime-preview="action"`.

- [ ] **Step 3: Import the shared renderer**

Add this import near the other imports in `src/pet-console-app.ts`:

```ts
import { renderPetMotionLayerStack } from './pet-stage';
```

Keep quote style consistent with the file if an existing formatter changes it.

- [ ] **Step 4: Extend action editor preview stage type**

Change `renderActionEditorPreviewStage()` in `src/pet-console-app.ts`:

```ts
function renderActionEditorPreviewStage(
	previewStageType: "runtime-action" | "runtime-idle",
	previewContent: string,
): string {
	return `
		<span
			class="pet-action-editor-action-card__preview-stage"
			data-action-editor-preview-stage="${previewStageType}"
		>
			${previewContent}
		</span>
	`.trim();
}
```

- [ ] **Step 5: Add runtime preview helper**

Replace `renderActionEditorRuntimeIdlePreview()` with a generalized helper in `src/pet-console-app.ts`:

```ts
function renderActionEditorRuntimePreview({
	slot,
	name,
	previewSrc,
	appliedActionId,
	playbackMode,
	effectPresets,
}: {
	slot: string;
	name: string;
	previewSrc: string;
	appliedActionId: string | null;
	playbackMode: "once" | "loop" | null;
	effectPresets: string;
}): string {
	const appliedActionAttributes = appliedActionId === null
		? ""
		: ` data-pet-applied-action-id="${appliedActionId}"`;
	const playbackModeAttributes = playbackMode === null
		? ""
		: ` data-pet-playback-mode="${playbackMode}"`;
	const effectPresetAttributes = effectPresets.length === 0
		? ""
		: ` data-pet-effect-presets="${effectPresets}"`;
	const previewKind = appliedActionId === null ? "idle" : "action";

	return `
		<span
			class="pet-stage pet-action-editor-action-card__runtime-preview-stage"
			data-action-editor-runtime-preview="${previewKind}"
			${appliedActionAttributes}${playbackModeAttributes}${effectPresetAttributes}
		>
			<span class="pet-card pet-card--idle pet-card--front-visible">
				<span class="pet-card__face pet-card__face--front pet-card__face--idle" data-pet-face-visibility="visible">
					${renderPetMotionLayerStack(`
						<img
							class="pet-image pet-console-asset-card__preview pet-action-editor-action-card__preview pet-card__image pet-card__image--front"
							data-settings-preview="${slot}"
							src="${previewSrc}"
							alt="${name}"
							draggable="false"
						/>
					`.trim())}
				</span>
			</span>
		</span>
	`.trim();
}
```

This helper expects already escaped strings because `renderActionEditorActionGroupPreviewMedia()` currently escapes `slot`, `name`, and `previewSrc` before rendering.

- [ ] **Step 6: Use runtime preview for ordinary action editor actions**

Change `renderActionEditorActionGroupPreviewMedia()` in `src/pet-console-app.ts` so the idle branch and ordinary action branch both call the helper:

```ts
if (slot === "idle" && (usesSystemDefault || previewAppliedActionId === "soft-breath")) {
	return renderActionEditorPreviewStage(
		"runtime-idle",
		renderActionEditorRuntimePreview({
			slot: escapedSlot,
			name: escapedName,
			previewSrc: escapedPreviewSrc,
			appliedActionId: null,
			playbackMode: null,
			effectPresets: "",
		}),
	);
}

if (previewAppliedActionId === null || previewTemplatePlaybackType === null) {
	return `<img class="pet-console-asset-card__preview pet-action-editor-action-card__preview" data-settings-preview="${escapedSlot}" src="${escapedPreviewSrc}" alt="${escapedName}" />`;
}

return renderActionEditorPreviewStage(
	"runtime-action",
	renderActionEditorRuntimePreview({
		slot: escapedSlot,
		name: escapedName,
		previewSrc: escapedPreviewSrc,
		appliedActionId: escapeHtml(previewAppliedActionId),
		playbackMode: previewTemplatePlaybackType,
		effectPresets: escapeHtml(previewAppliedActionEffectPresets),
	}),
);
```

Remove the old ordinary action branch that emitted `[data-action-review-preview-stage]` and `.pet-playground-action-review__preview-*` wrappers.

- [ ] **Step 7: Run action editor tests to verify they pass**

Run:

```bash
npx vitest run src/pet-console-app.test.ts
```

Expected result: PASS.

- [ ] **Step 8: Checkpoint**

Do not create a git commit unless the user explicitly asks for commits. If commits are requested, use:

```bash
git add src/pet-stage.ts src/pet-stage.test.ts src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "refactor: render action editor previews through runtime motion layers"
```

---

### Task 3: Add Action Editor Runtime Preview CSS Constraints

**Files:**
- Modify: `src/styles.css:1721-1773`
- Modify: `src/styles.test.ts:1010-1094`

- [ ] **Step 1: Write failing style assertions**

Update the action editor preview style test in `src/styles.test.ts` to assert runtime preview layout:

```ts
expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage.pet-stage', [
  /width:\s*100%;/,
  /min-height:\s*180px;/,
  /display:\s*grid;/,
  /place-items:\s*center;/,
  /overflow:\s*hidden;/,
]);
expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card', [
  /width:\s*100%;/,
  /height:\s*100%;/,
  /border:\s*0;/,
  /background:\s*transparent;/,
  /cursor:\s*default;/,
]);
expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card__face', [
  /width:\s*100%;/,
  /height:\s*100%;/,
]);
expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame', [
  /width:\s*100%;/,
  /height:\s*100%;/,
]);
expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-action-editor-action-card__preview', [
  /width:\s*100%;/,
  /height:\s*100%;/,
  /object-position:\s*center\s+bottom;/,
]);
```

Keep the existing assertion for `.pet-action-editor-action-card__preview-stage` itself.

- [ ] **Step 2: Run style tests to verify they fail**

Run:

```bash
npx vitest run src/styles.test.ts
```

Expected result: FAIL because the new `.pet-action-editor-action-card__runtime-preview-stage.pet-stage` rules do not exist yet.

- [ ] **Step 3: Add CSS constraints**

In `src/styles.css`, near the existing `.pet-action-editor-action-card__preview-stage` rules, add:

```css
.pet-action-editor-action-card__runtime-preview-stage.pet-stage {
  width: 100%;
  min-height: 180px;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: transparent;
}

.pet-action-editor-action-card__runtime-preview-stage .pet-card {
  width: 100%;
  height: 100%;
  min-height: 180px;
  border: 0;
  background: transparent;
  box-shadow: none;
  cursor: default;
}

.pet-action-editor-action-card__runtime-preview-stage .pet-card__face {
  width: 100%;
  height: 100%;
}

.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame-bob,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame-overshoot,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame-freeze,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame-alert,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-tilt,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-scale,
.pet-action-editor-action-card__runtime-preview-stage .pet-motion-mask {
  width: 100%;
  height: 100%;
}

.pet-action-editor-action-card__runtime-preview-stage .pet-action-editor-action-card__preview {
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
  object-position: center bottom;
}
```

Do not remove the runtime motion selector block around `.pet-stage[data-pet-effect-presets...]`; those are now intentionally used by action editor preview too.

- [ ] **Step 4: Remove obsolete action editor dependency on playground preview frame styles**

Inspect `src/styles.css` around `.pet-action-editor-action-card__preview-stage .pet-playground-action-review__preview-frame`.

After Task 2, action editor preview markup must no longer emit `.pet-playground-action-review__preview-frame`. Delete this rule:

```css
.pet-action-editor-action-card__preview-stage .pet-playground-action-review__preview-frame {
  width: 100%;
  min-height: 180px;
  max-width: none;
  filter: drop-shadow(0 16px 22px rgba(15, 23, 42, 0.1));
}
```

If deleting it breaks idle preview, Task 2 is incomplete: return to Task 2 and make idle use `renderActionEditorRuntimePreview()` fully before continuing.

- [ ] **Step 5: Run style tests to verify they pass**

Run:

```bash
npx vitest run src/styles.test.ts
```

Expected result: PASS.

- [ ] **Step 6: Checkpoint**

Do not create a git commit unless the user explicitly asks for commits. If commits are requested, use:

```bash
git add src/styles.css src/styles.test.ts
git commit -m "style: constrain action editor runtime previews"
```

---

### Task 4: Verify Playground Remains an Isolated Review Surface

**Files:**
- Test: `src/pet-playground-action-review-demo.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Add or preserve playground DOM test**

Ensure `src/pet-playground-action-review-demo.test.ts` still asserts playground preview uses `[data-action-review-preview-stage]`:

```ts
const previewStage = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]');

expect(previewStage.getAttribute('data-action-id')).toBe('soft-breath');
expect(previewStage.getAttribute('data-effect-presets')).toBe('translate-y-bob micro-tilt');
expect(previewStage.getAttribute('data-playback-mode')).toBe('loop');
expect(root.querySelector('[data-action-editor-runtime-preview="action"]')).toBeNull();
```

If an equivalent assertion already exists, only add the final `data-action-editor-runtime-preview` null assertion.

- [ ] **Step 2: Add style isolation assertion**

In `src/styles.test.ts`, keep the existing playground isolation assertions and add:

```ts
expect(styles).not.toMatch(/\.pet-playground-action-review[^\n]*data-action-editor-runtime-preview/);
expect(styles).not.toMatch(/\[data-action-review-preview-stage\][^\n]*pet-action-editor-action-card__/);
```

- [ ] **Step 3: Run playground and style tests**

Run:

```bash
npx vitest run src/pet-playground-action-review-demo.test.ts src/styles.test.ts
```

Expected result: PASS.

- [ ] **Step 4: Checkpoint**

Do not create a git commit unless the user explicitly asks for commits. If commits are requested, use:

```bash
git add src/pet-playground-action-review-demo.test.ts src/styles.test.ts
git commit -m "test: keep playground review preview isolated"
```

---

### Task 5: Full Verification

**Files:**
- Verify all modified files and related suites.

- [ ] **Step 1: Run targeted tests**

Run:

```bash
npx vitest run src/pet-stage.test.ts src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts src/styles.test.ts
```

Expected result: all listed test files PASS.

- [ ] **Step 2: Run build**

Run:

```bash
npm run build
```

Expected result: `tsc && vite build` exits 0.

- [ ] **Step 3: Manual DOM sanity check in browser when dev server is available**

Open the action editor assets panel in the desktop console UI and inspect two cards:

- `rest-phone` card:
  - No `[data-action-review-preview-stage]` inside the card.
  - Has `[data-action-editor-runtime-preview="action"]`.
  - `data-pet-applied-action-id="paw-tap"`.
  - `data-pet-effect-presets="overshoot-bounce micro-tilt"`.
- `rest-tiptoe` card:
  - No `[data-action-review-preview-stage]` inside the card.
  - Has `[data-action-editor-runtime-preview="action"]`.
  - `data-pet-applied-action-id="stretch-pop"`.
  - `data-pet-effect-presets="overshoot-bounce scale-pulse"`.

If browser verification is not available in the implementation environment, record that automated DOM tests covered the same selectors.

- [ ] **Step 4: Final checkpoint**

Do not create a git commit unless the user explicitly asks for commits. If commits are requested, use:

```bash
git add src/pet-stage.ts src/pet-stage.test.ts src/pet-console-app.ts src/pet-console-app.test.ts src/styles.css src/styles.test.ts src/pet-playground-action-review-demo.test.ts docs/superpowers/specs/2026-04-24-action-editor-runtime-faithful-preview-design.md docs/superpowers/plans/2026-04-24-action-editor-runtime-faithful-preview-implementation.md
git commit -m "refactor: align action editor previews with runtime motion layers"
```

---

## Self-Review Notes

- Spec coverage: The plan implements runtime-consumable action editor preview facts, runtime motion layer DOM, action editor/playground boundary preservation, and tests for `rest-phone` / `rest-tiptoe` action differences.
- Data model safety: No task changes canonical action definitions, applied action mappings, or action editor model selection logic.
- User workflow safety: Commit steps are checkpoint references only; do not run them unless the user explicitly asks for commits.
