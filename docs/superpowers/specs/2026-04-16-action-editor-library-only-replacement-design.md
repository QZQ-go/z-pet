# Action Editor Library-Only Replacement Design

## Background

The current desktop pet action editor experience in `src/pet-console-app.ts` still treats asset replacement as a direct file-upload flow. In the action-group detail area, users can currently pick a local file and write it into `appearanceSources[slot]`. That behavior no longer matches the intended product direction.

The approved direction is to narrow the entry point: users should replace action editor assets by choosing from the existing image library, not by importing a new local file from the action editor detail view. At the same time, the current `导入图片` button styling reads more like a file-input affordance than a control-panel action, so it drifts away from the project’s Apple-leaning, low-noise button language.

This design updates the action editor detail flow so replacement remains slot-aware, but the only replacement source is the image library. It also restyles the primary action so it matches the existing console button system instead of looking like a standalone upload control.

## Goals

- Remove the direct local-upload entry from the desktop pet action editor detail view.
- Make image-library selection the only replacement source available from the action editor flow.
- Preserve the editing context so users always know which action-group slot they are replacing.
- Keep persistence and live refresh flowing through the existing `appearanceSources[slot]` path.
- Restyle the main replacement button so it matches the current control-panel button language.

## Non-Goals

- Redesigning the full gallery information architecture.
- Introducing a new persistence model outside `appearanceSources`.
- Reworking runtime asset resolution or scheduler behavior.
- Expanding the scope to embedded stage settings unless requested separately.
- Adding a separate confirmation dialog after library selection.

## Approved Product Direction

The approved direction is:

- remove action-editor-local file upload from the action-group detail flow
- keep replacement anchored to the currently edited slot
- enter the existing image-library surface from that slot context
- apply the selected library item directly to the current slot
- preserve the current persistence and live-update boundaries

The intended experience is:

1. The user opens a action editor action-group detail.
2. The detail area shows which slot is being edited.
3. The primary action reads `从图片库选择` instead of `导入图片`.
4. Clicking that action takes the user into the existing library flow while retaining the current target slot.
5. Selecting a library item immediately applies it to that slot and refreshes the current preview.

## Interaction Design

### 1. Slot Context Must Stay Visible

The action editor detail panel must continue to own the replacement context. The user should never need to remember which slot they were editing after entering the library.

The UI therefore needs a lightweight piece of state representing the current replacement target, scoped to the action editor editor. That context should survive the transition from action-group detail into the library selection surface and back again.

### 2. Replace Upload With Library Selection

The current direct-upload control in the action-group detail should be removed.

In its place, the detail area should expose a single primary action:

- `从图片库选择`

This action does not open a native file picker. It routes the user into the existing gallery/library surface in selection mode for the current slot.

### 3. Library Selection Is Immediate Apply

Once the action editor enters library-selection mode, each selectable library item should be able to apply itself back to the current slot.

This flow should be **select-and-apply**, not select-then-confirm, because:

- the replacement context is already explicit
- the current design target is a narrow, efficient editor flow
- adding a second confirmation step would make the interaction feel heavier without adding meaningful safety

After apply:

- the current slot preview should refresh immediately
- the user should receive a short success cue or obvious visual update
- the system should either return to the slot detail state or keep the user in a clearly updated detail context

The exact return animation can follow existing navigation behavior, but the resulting state must be unambiguous.

## Library Surface Behavior

The existing gallery/library area currently behaves primarily as browse/preview UI. For this redesign, it must gain a action-editor-aware selection mode.

In that mode:

- the current target slot should remain visible in the page framing, header, breadcrumb, or back-row copy
- gallery items should expose a clear “apply to current slot” interaction
- browse and preview capabilities should remain available, but replacement must now be a first-class action rather than an implied side effect

The key design principle is that the library is not becoming a separate editor with its own persistence model. It is acting as the source chooser for the current action editor slot.

## Visual Design

### Button Semantics

The current `导入图片` button styling should be retired from the action editor detail flow because it visually suggests a file-upload control. The replacement action should instead use the project’s existing control-panel button language.

### Button Style Direction

The new `从图片库选择` action should align with the shared console button system already represented by classes such as:

- `.pet-console-button`
- `.pet-console-button--primary`
- `.pet-console-button--ghost`

The intended characteristics are:

- compact control-panel scale rather than form-upload scale
- 8px radius
- 13px/500 typography
- restrained hover treatment
- blue emphasis only for the primary action
- low-noise presentation consistent with the Apple-inspired control panel

This button should read as a deliberate control-panel action, not as a wrapped native file input.

### Secondary Actions

If the detail panel still includes actions such as reset, those should remain visually secondary through the existing ghost/quiet button language. The design should keep a clear emphasis hierarchy:

- primary: choose from library
- secondary: reset or auxiliary actions

### Supporting Copy

If the flow needs a short explanatory line, it should use concise, quiet copy such as:

- `当前仅支持从图片库替换素材`

This text should remain secondary and should not add form-like clutter.

## Architectural Boundaries

This redesign must preserve the current control-surface boundary.

- `src/pet-console-app.ts` owns the UI state for “which slot is being edited” and “which library item was chosen”
- persistence still writes through `appearanceSources[slot]`
- `src/pet-preferences.ts` remains the persistence boundary
- `src/pet-appearance-preferences.ts` and `src/pet-appearance.ts` remain responsible for turning saved appearance sources into resolved appearance output
- existing live update wiring continues to propagate the updated slot into the running pet presentation

The UI is changing how the replacement source is chosen. It is not taking over runtime asset resolution.

## Required Scope

### 1. Remove Action Editor Direct Upload Entry

- remove the file-input based replacement entry from action editor action-group detail
- remove upload-specific copy from that surface

### 2. Add Slot-Aware Library Selection Entry

- add `从图片库选择` as the primary replacement action
- preserve the current editing slot context when entering library mode

### 3. Upgrade Library Flow to Apply Back to Slot

- make library items selectable as replacement sources for the current slot
- write the chosen library asset back into `appearanceSources[slot]`

### 4. Preserve Existing Preview and Sync Behavior

- refresh the visible preview after apply
- keep persistence and live sync behavior intact

### 5. Restyle the Primary Action

- align the replacement CTA with the current console button design language
- avoid native-upload affordance styling in the action editor detail view

## Error Handling

The flow should not fail silently.

- If a library item cannot be applied, the current slot should remain unchanged.
- The user should receive a lightweight error message or failure state.
- The UI should not clear the current slot preview on failed apply.

The goal is to keep the interaction quiet but trustworthy.

## Test Expectations

The implementation should be considered correct only if the following behavior is covered:

1. The action editor detail view no longer renders the local file-upload replacement entry.
2. The primary replacement action renders with the updated copy and expected console-button styling hooks.
3. Entering library selection preserves the current slot context.
4. Selecting a library item writes the result into the correct `appearanceSources[slot]` entry.
5. Existing reset, preview, and gallery browsing behavior continues to work.
6. Failed apply attempts do not corrupt the current slot state.

## Minimal Change Surface

This design is intentionally narrow. The minimal expected implementation surface is:

- `src/pet-console-app.ts`
- `src/pet-console-app.test.ts`

Additional files may need minor touch-ups if they currently assume browse-only gallery behavior, but this redesign should stay concentrated in the standalone action editor console unless a broader scope is explicitly requested.

## Summary

This redesign narrows action editor asset replacement to a single approved source: the image library. It keeps the user oriented around the current slot, upgrades the library from browse-only to slot-apply behavior, and brings the primary action back into the project’s established control-panel button language. The result should feel more intentional, more consistent, and more aligned with the action editor’s actual product direction.
