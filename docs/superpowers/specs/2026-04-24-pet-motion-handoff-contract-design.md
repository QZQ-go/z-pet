# Pet Motion Handoff Contract Design

> Date: 2026-04-24
> Scope: lightweight runtime once-action motion handoff contract
> Related issue: `docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md`

## Goal

Prevent future pet action handoff regressions where a runtime `once` action finishes, the applied action layer is cleaned up, and the pet visibly snaps, resets, or changes rasterization state.

The current code already fixes the observed `rest-tiptoe` / `stretch-pop` and related blur-to-sharp cases. This design turns that local fix into a reusable contract so new runtime actions fail tests before they can reintroduce the same class of bug.

## Non-goals

- Do not introduce a full motion schema.
- Do not change `scheduler`, `orchestrator`, or runtime state-machine timing.
- Do not make CSS keyframes data-driven at runtime.
- Do not add action editor authoring save-time validation in this iteration.
- Do not change user-visible action behavior except by rejecting unsafe future definitions in tests.

## Recommended approach

Use a lightweight preset-level handoff contract in `src/pet-playground-action-review-model.ts`.

The canonical action model already owns `PetActionEffectPreset`, `effectPresets`, `durationMs`, `playbackType`, and `runtimeRegistered`. That is the right place to declare which motion properties a preset temporarily owns and what pose it must return to before the applied action is removed.

The CSS remains the execution layer. Tests bridge the model-level contract to CSS by reading runtime `once` actions, collecting their presets, and validating the matching keyframes.

## Contract shape

Add a small metadata shape next to preset semantics:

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
  readonly endPose: PetMotionHandoffPoseId;
  readonly handoffTarget: PetMotionHandoffTarget;
  readonly ownsProperties: readonly PetMotionHandoffProperty[];
}
```

Then extend `PetActionEffectPresetSemantic` with an optional `handoff` field:

```ts
export interface PetActionEffectPresetSemantic {
  readonly id: PetActionEffectPreset;
  readonly label: string;
  readonly englishName: string;
  readonly handoff?: PetMotionHandoffContract;
}
```

Only presets used by runtime `playbackType: 'once'` actions must have `handoff`. Presets that are loop-only, preview-only, or not runtime-registered can remain without handoff metadata until they enter the runtime once path.

## Ownership rules

The base `.pet-image` layer owns long-running continuous motion such as `pet-breathe` and `pet-sway`.

Applied action sublayers may temporarily own action-specific motion properties, but their `once` action editor frame must return those owned properties to `neutral`. A sublayer must not hold a duplicate base sway rotation, base breathing scale, or image-layer animation at `100%`, because cleanup would remove that duplicate contribution and create a visible snap.

The initial contract is intentionally narrow:

- `rotate`: action editor value must be neutral, such as `rotate: 0deg` or `rotate(0deg)` depending on CSS syntax.
- `transform`: action editor transform must be neutral for the owned component, such as `translateY(0)`, `scale(1)`, or equivalent action-layer neutral values.
- `clip-path`, `filter`, and `opacity`: action editor value must return to the preset's neutral visual state when the preset declares ownership.

This metadata describes the preset's responsibility, not the whole rendered pet pose. The base layer can continue swaying while the action sublayer returns its own contribution to neutral.

## Test contract

`src/styles.test.ts` should become the enforcement point for runtime once actions:

1. Enumerate runtime-registered canonical action items with `playbackType === 'once'`.
2. Collect every `effectPreset` used by those actions.
3. Require each collected preset to have `handoff` metadata.
4. Require a corresponding CSS once animation/keyframe rule for that preset.
5. Require the CSS once animation duration to be less than or equal to the action `durationMs` for every runtime once action using that preset.
6. Require the keyframe `100%` block to contain a neutral action editor value for every declared `ownsProperties` entry.
7. Reject runtime once actions that use known base-image animation presets whose cleanup would reset `.pet-image` animation ownership.

This keeps the strongest existing behavior: tests still automatically enumerate runtime actions, so a new action template cannot silently skip the handoff guard.

## Integration boundaries

### `src/pet-playground-action-review-model.ts`

Add the handoff types and metadata to preset semantics. Keep CSS selector names and raw regex expectations out of the canonical model so the model remains semantic.

### `src/styles.test.ts`

Move hard-coded action-editor-pose expectations toward metadata-driven checks. It can still contain a small CSS adapter map from preset to keyframe name or selector because CSS remains the execution detail.

### `src/styles.css`

No broad rewrite is required. Existing neutralized action editor poses should satisfy the new metadata. Any future preset that cannot satisfy the contract must either stay out of runtime once actions or explicitly get a safe layer/end-pose design.

### `docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md`

After implementation, update this issue from open local mitigation to systematized protection. The issue should explain that future runtime once actions are guarded by preset metadata plus automatic CSS contract tests.

## Risks and mitigations

- **Risk: overfitting CSS regexes.** Keep regexes as a CSS adapter detail, but make the source of required properties model metadata.
- **Risk: confusing action duration with scheduler duration.** Only compare CSS once animation duration with `definition.durationMs`; do not use scheduler rest duration or action editor editable action-group duration.
- **Risk: preview/baseline false positives.** Only enforce runtime-registered `action-template` items with `playbackType === 'once'`; do not include `idle-baseline`.
- **Risk: manual live playback exceptions.** Validate definition-level runtime once actions, not transient live playback overrides used by renderer feedback cases.
- **Risk: unsafe image-layer presets.** Keep `.pet-image` base animation ownership exclusive; runtime once actions should not use image-layer fallback presets that overwrite base animation.

## Acceptance criteria

- Runtime once action presets declare explicit handoff metadata.
- `styles.test.ts` fails if a runtime once preset lacks metadata.
- `styles.test.ts` fails if a runtime once preset's CSS action editor pose does not neutralize its declared owned properties.
- `styles.test.ts` fails if CSS once animation duration exceeds any runtime action duration that uses the preset.
- Existing observed fixes for blur-to-sharp and left-snap remain covered.
- The issue document records the new systemic protection and no longer frames the problem as only locally mitigated.
