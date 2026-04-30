# Action Editor Preview Perceptible Once Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make desktop pet action editor action previews keep `once` templates visibly looping while preserving canonical card/model/runtime `once` semantics.

**Architecture:** Keep `pet-action-editor-model` as the canonical projection layer and apply the semantic exception only at the action editor preview render boundary in `pet-console-app`. Record the exception in long-term architecture docs so future runtime-faithful preview cleanup does not remove it as drift.

**Tech Stack:** Vanilla TypeScript, Vitest, jsdom tests, Markdown architecture docs.

---

## File Structure

- Modify `src/pet-console-app.ts`: add a named preview-only playback resolver and use it only when rendering action editor runtime action previews.
- Modify `src/pet-console-app.test.ts`: assert the action editor preview emits `data-pet-playback-mode="loop"` for a canonical `once` action while the visible card playback label stays `单次播放`.
- Modify `docs/architecture/runtime/pet-runtime.md`: list this as an approved UX exception under `Runtime-Aligned Preview Invariant`.
- Modify `docs/architecture/runtime/pet-action-group-contract.md`: clarify that preview execution can diverge for perceptibility without changing contract/projection facts.
- Modify `docs/architecture/state/control-surface.md`: describe the control-surface authoring exception.

### Task 1: Action Editor preview regression test

**Files:**
- Modify: `src/pet-console-app.test.ts`

- [ ] **Step 1: Find the existing action editor preview test block**

Open `src/pet-console-app.test.ts` and locate the tests that query `data-action-editor-action-card`, `data-action-editor-template-playback`, `data-action-editor-runtime-preview`, or `data-pet-playback-mode`. Add the new assertion beside the existing action editor action-card preview assertions so it verifies the rendered DOM, not an isolated helper.

- [ ] **Step 2: Add the failing test assertion**

Use an existing mounted console app test that renders the action editor action list. For a card whose selected/default applied action is canonical `once`, assert both facts:

```ts
const restPhoneCard = document.querySelector(
	'[data-action-editor-action-card="rest-phone"]',
);

expect(restPhoneCard).not.toBeNull();
expect(
	restPhoneCard?.querySelector('[data-action-editor-template-playback="rest-phone"]')
		?.textContent,
).toBe("单次播放");
expect(
	restPhoneCard
		?.querySelector('[data-action-editor-runtime-preview="action"]')
		?.getAttribute("data-pet-playback-mode"),
).toBe("loop");
```

If the existing fixture does not make `rest-phone` a `once` action, use the existing action-card whose template label is already `单次播放`. Do not change model fixtures to force the result.

- [ ] **Step 3: Run the focused test to verify failure**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected before implementation: FAIL because the runtime preview currently emits `data-pet-playback-mode="once"` for canonical once templates.

### Task 2: Preview-only playback resolver

**Files:**
- Modify: `src/pet-console-app.ts`

- [ ] **Step 1: Add a named helper near preview render helpers**

Add this helper before `renderActionEditorActionGroupPreviewMedia()`:

```ts
function resolveActionEditorPreviewPlaybackModeForPerceptibility(
	playbackMode: "once" | "loop",
): "loop" {
	return playbackMode === "once" ? "loop" : playbackMode;
}
```

This intentionally returns only `"loop"`: action editor preview action playback should stay visibly animated for both canonical once and loop templates.

- [ ] **Step 2: Use the helper only for action preview DOM output**

In `renderActionEditorActionGroupPreviewMedia()`, keep all input fields unchanged, then change the `playbackMode` passed to `renderActionEditorRuntimePreview()` in the non-idle action branch:

```ts
playbackMode: resolveActionEditorPreviewPlaybackModeForPerceptibility(
	previewTemplatePlaybackType,
),
```

Do not modify the idle branch where `playbackMode` is `null`. Do not modify `selectedTemplatePlaybackLabel`, `previewTemplatePlaybackType`, or `pet-action-editor-model.ts`.

- [ ] **Step 3: Run the focused test**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected after implementation: PASS.

### Task 3: Long-term architecture documentation

**Files:**
- Modify: `docs/architecture/runtime/pet-runtime.md`
- Modify: `docs/architecture/runtime/pet-action-group-contract.md`
- Modify: `docs/architecture/state/control-surface.md`

- [ ] **Step 1: Update runtime preview invariant**

In `docs/architecture/runtime/pet-runtime.md`, add a bullet under the allowed exception boundary that says:

```md
- `action editor action-card perceptibility preview` 是已批准的受控 UX 例外：动作编辑动作组 preview 可以把 canonical `once` 模板按 `loop` 执行，以便用户滚动到卡片时仍能感知动作效果；这不改变动作卡片标签、动作组 contract、runtime applied action 或 once completion / handoff 语义。
```

- [ ] **Step 2: Update action group contract preview section**

In `docs/architecture/runtime/pet-action-group-contract.md`, extend `动作编辑 preview 的事实来源约束` after the existing controlled UX exception bullets with:

```md
当前已批准的例外是 `action editor action-card perceptibility preview`：当动作模板的 canonical 播放类型是 `once` 时，动作编辑动作组 preview 的执行层可以输出 `loop`，让用户在滚动浏览时持续看到模板效果。动作卡片的播放类型字段、editable projection、持久化选择与 runtime-consumable fact 仍必须保留 `once`。
```

- [ ] **Step 3: Update control surface action editor preview principle**

In `docs/architecture/state/control-surface.md`, add a bullet to the action editor preview exception list:

```md
- 对动作组卡片 preview，canonical `once` 模板可以在 preview 执行层按 `loop` 播放，以服务用户可感知性；动作卡片属性和真实 runtime 仍保持 `once`。
```

### Task 4: Verification

**Files:**
- Verify: `src/pet-console-app.ts`
- Verify: `src/pet-console-app.test.ts`
- Verify: `docs/architecture/runtime/pet-runtime.md`
- Verify: `docs/architecture/runtime/pet-action-group-contract.md`
- Verify: `docs/architecture/state/control-surface.md`

- [ ] **Step 1: Run LSP diagnostics on modified TypeScript files**

Run diagnostics for `src/pet-console-app.ts` and `src/pet-console-app.test.ts`.

Expected: zero TypeScript errors introduced by this change.

- [ ] **Step 2: Run focused tests**

Run: `npx vitest run src/pet-console-app.test.ts src/pet-action-editor-model.test.ts src/pet-runtime-renderer.test.ts src/pet-runtime.test.ts src/styles.test.ts`

Expected: PASS. This verifies action editor preview behavior while checking model/runtime/css `once` semantics remain intact.

- [ ] **Step 3: Run full build**

Run: `npm run build`

Expected: PASS, because this repository treats `tsc && vite build` as the required typecheck/build gate.

---

## Self-Review

- Spec coverage: Task 1 covers card fact vs preview execution; Task 2 implements preview-only override; Task 3 documents the long-term exception; Task 4 verifies model/runtime/style boundaries are not broken.
- Placeholder scan: No placeholders, TBDs, or vague “add tests” steps remain.
- Type consistency: The plan uses existing union type `"once" | "loop" | null` at the caller and introduces a helper accepting non-null `"once" | "loop"`, matching the branch where null has already been excluded.
