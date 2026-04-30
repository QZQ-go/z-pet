# Runtime Motion Layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate runtime applied-action rendering from single `.pet-image` animation selectors to stable motion layers that share the same preset-to-layer semantics as action editor and playground preview.

**Architecture:** Keep action item and applied-action payloads stable: `effectPresets` and `playbackMode` continue to flow through `data-pet-effect-presets` and `data-pet-playback-mode`. Add a runtime motion layer DOM contract under each visible face, then move each preset selector to its canonical layer (`frame`, `tilt`, `scale`, `mask`, `image`) so multiple presets compose without hand-written combination selectors.

**Tech Stack:** Vanilla TypeScript, DOM rendering, CSS animations, Vitest, Vite build

---

## File Structure

- Modify `src/pet-stage.ts`: wrap each runtime face image in motion layers while preserving existing image classes, alt text, `src`, and drag behavior.
- Modify `src/pet-runtime-renderer.ts`: keep image lookup compatible with the new layer DOM and avoid broad selectors that accidentally target preview-only images.
- Modify `src/styles.css`: move runtime preset selectors from `.pet-image` to the canonical runtime motion layer classes.
- Modify `src/styles.test.ts`: assert each preset targets the correct runtime layer and does not rely on permanent combination selectors.
- Modify `src/pet-runtime-renderer.test.ts` or `src/pet-stage.test.ts`: assert runtime DOM contains the layer stack for both front and back faces.
- Optional follow-up only if selectors require it: `src/pet-console-app.ts` and related tests should stay unchanged in this migration because action editor preview already has wrapper layers.

## Canonical Runtime Layer Contract

Each runtime face should render the image through this semantic stack:

```html
<div class="pet-motion-frame" data-pet-motion-layer="frame">
  <div class="pet-motion-tilt" data-pet-motion-layer="tilt">
    <div class="pet-motion-scale" data-pet-motion-layer="scale">
      <div class="pet-motion-mask" data-pet-motion-layer="mask">
        <img class="pet-image pet-card__image ..." />
      </div>
    </div>
  </div>
</div>
```

The image itself is the `image` layer. Do not add a separate image wrapper unless a later visual requirement needs it.

## Preset-to-Layer Mapping

| Preset | Runtime selector target |
| --- | --- |
| `translate-y-bob` | `.pet-motion-frame` |
| `overshoot-bounce` | `.pet-motion-frame` |
| `freeze-then-release` | `.pet-motion-frame` |
| `alert-pop` | `.pet-motion-frame` |
| `micro-tilt` | `.pet-motion-tilt` |
| `scale-pulse` | `.pet-motion-scale` |
| `peek-hide-reveal` | `.pet-motion-mask` |
| `soft-opacity-breath` | `.pet-image` |

---

### Task 1: Lock the runtime DOM layer contract with tests

**Files:**
- Modify: `src/pet-stage.test.ts` or create focused assertions in the existing runtime/stage test file that already inspects `renderPetStage()` output.
- Modify: `src/pet-stage.ts`
- Test: `npx vitest run src/pet-stage.test.ts`

- [ ] **Step 1: Add failing DOM assertions**

Add assertions that the front and back faces each contain this nesting order:

```ts
const frontFace = root.querySelector('.pet-card__face--front');
const frontFrame = frontFace?.querySelector('[data-pet-motion-layer="frame"]');
const frontImage = frontFace?.querySelector('.pet-image');

expect(frontFrame).not.toBeNull();
expect(
  frontFrame?.querySelector('[data-pet-motion-layer="tilt"] [data-pet-motion-layer="scale"] [data-pet-motion-layer="mask"] .pet-image'),
).toBe(frontImage);
```

Repeat the same check for `.pet-card__face--back`.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `npx vitest run src/pet-stage.test.ts`

Expected: FAIL because runtime face images are still direct children of `.pet-card__face`.

- [ ] **Step 3: Wrap runtime images in `src/pet-stage.ts`**

Replace each face image block with the layer stack shown in the Canonical Runtime Layer Contract. Preserve:

- `class="pet-image pet-card__image pet-card__image--front"`
- `class="pet-image pet-card__image pet-card__image--back"`
- existing `src`, `alt`, and `draggable="false"`

- [ ] **Step 4: Re-run the focused stage test**

Run: `npx vitest run src/pet-stage.test.ts`

Expected: PASS.

### Task 2: Keep runtime renderer image resolution stable

**Files:**
- Modify: `src/pet-runtime-renderer.test.ts`
- Modify: `src/pet-runtime-renderer.ts` only if the new DOM reveals selector ambiguity.
- Test: `npx vitest run src/pet-runtime-renderer.test.ts`

- [ ] **Step 1: Add renderer regression for layered faces**

Build a test fixture where each face contains the full motion layer stack and assert that rendering a mode update still changes only the visible and hidden face images expected by existing tests.

Use markup shaped like:

```html
<div class="pet-card__face pet-card__face--front">
  <div data-pet-motion-layer="frame"><div data-pet-motion-layer="tilt"><div data-pet-motion-layer="scale"><div data-pet-motion-layer="mask">
    <img class="pet-image" src="/idle.webp" />
  </div></div></div></div>
</div>
```

- [ ] **Step 2: Run the focused renderer test**

Run: `npx vitest run src/pet-runtime-renderer.test.ts`

Expected: PASS if `.pet-image` lookup remains valid; FAIL only if existing tests used a direct-child assumption.

- [ ] **Step 3: Make the minimal renderer fix if needed**

If the test fails because of selector ambiguity, keep the renderer scoped to `frontFace?.querySelector<HTMLImageElement>('.pet-image')` and `backFace?.querySelector<HTMLImageElement>('.pet-image')`. Do not add preview-specific selectors or data attributes to the renderer.

- [ ] **Step 4: Re-run renderer tests**

Run: `npx vitest run src/pet-runtime-renderer.test.ts`

Expected: PASS.

### Task 3: Move runtime preset CSS to canonical layers

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `npx vitest run src/styles.test.ts`

- [ ] **Step 1: Add failing selector tests for layer ownership**

In `src/styles.test.ts`, assert these selectors exist and contain `animation:`:

```ts
expectRuleContains('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame', [/animation:/]);
expectRuleContains('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-tilt', [/animation:/]);
expectRuleContains('.pet-stage[data-pet-effect-presets~="scale-pulse"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-scale', [/animation:/]);
expectRuleContains('.pet-stage[data-pet-effect-presets~="peek-hide-reveal"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-mask', [/animation:/]);
expectRuleContains('.pet-stage[data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image', [/animation:/]);
```

Also assert the old bob selector against `.pet-image` no longer exists after migration.

- [ ] **Step 2: Run CSS tests and confirm failure**

Run: `npx vitest run src/styles.test.ts`

Expected: FAIL because most runtime selectors still target `.pet-image`.

- [ ] **Step 3: Update `src/styles.css` runtime selectors**

Move selectors according to the Preset-to-Layer Mapping. Keep `soft-opacity-breath` on `.pet-image`. Keep playback timing and keyframe names unchanged in this task.

- [ ] **Step 4: Remove permanent sleepy-float combination dependence**

Remove or weaken the permanent runtime selector that specifically combines `translate-y-bob` and `soft-opacity-breath` once bob targets `.pet-motion-frame` and opacity targets `.pet-image`. Preserve a regression test that proves the two independent selectors can coexist for the same stage dataset.

- [ ] **Step 5: Re-run CSS tests**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS.

### Task 4: Verify action editor/playground preview remains aligned by semantics

**Files:**
- Modify: `src/pet-console-app.test.ts` only if existing assertions need updated wording.
- Modify: `src/pet-playground-action-review-demo.test.ts` only if existing assertions need updated wording.
- Test: `npx vitest run src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts`

- [ ] **Step 1: Run existing preview tests**

Run: `npx vitest run src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts`

Expected: PASS. The migration should not require action editor or playground markup changes.

- [ ] **Step 2: If tests fail, update only assumptions made invalid by runtime layering**

Allowed updates:

- selectors that assumed runtime images were direct face children;
- copy that described preview/runtime drift already closed by this migration.

Forbidden updates:

- changing action editor preview to invent a new preset mapping;
- making preview consume a separate motion semantics table;
- weakening assertions that protect `data-action-review-preview-stage` wrapper order.

### Task 5: Full verification

**Files:**
- All files touched above.

- [ ] **Step 1: Run focused test cluster**

Run: `npx vitest run src/pet-stage.test.ts src/pet-runtime-renderer.test.ts src/styles.test.ts src/pet-console-app.test.ts src/pet-playground-action-review-demo.test.ts`

Expected: PASS.

- [ ] **Step 2: Run build**

Run: `npm run build`

Expected: PASS (`tsc && vite build`).

- [ ] **Step 3: Manual smoke check**

Run: `npm run dev`

Open:

- `http://localhost:1420/?view=console&section=assets`
- `http://localhost:1420/?view=playground&demo=pet-action-review`

Verify:

- `sleepy-float` / 昏昏漂浮 shows vertical bob and opacity breathing together;
- `soft-breath` still shows bob + micro tilt;
- `stretch-pop` still shows bounce + scale;
- action editor preview and runtime no longer need a special hand-written selector for the sleepy-float combination.

## Commit Strategy

1. `docs: define runtime motion layer invariant`
2. `test: lock runtime motion layer contract`
3. `refactor: add runtime motion layers`
4. `refactor: target action presets to motion layers`
5. `test: verify runtime preview motion alignment`

## Migration Risks

- Existing geometry or hit-test code may assume `.pet-image` dimensions directly under `.pet-card__face`; verify visual-frame and hit-test tests if failures appear.
- `pet-breathe` / `pet-sway` baseline animation currently lives on `.pet-image`; decide during implementation whether it remains image-level baseline or moves to `frame` as part of a separate follow-up. Do not mix that decision into the first migration unless required by tests.
- CSS selectors must stay scoped to `.pet-stage[data-pet-effect-presets]` and visible face, or hidden flip faces may animate unexpectedly.
- Do not use `as any`, `@ts-ignore`, or test deletion to force the migration through.

## Self-Review

- Spec coverage: the plan covers docs-defined layer mapping, runtime DOM, renderer safety, CSS migration, preview regression, and build verification.
- Placeholder scan: no deferred placeholder remains; optional changes are explicitly bounded.
- Type consistency: layer names match `docs/architecture/runtime/pet-action-motion-semantics.md` and `docs/architecture/runtime/pet-runtime.md`.
