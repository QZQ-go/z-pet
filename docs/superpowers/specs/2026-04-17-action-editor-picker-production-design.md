# Action Editor Picker Production Design

## Background

The current action editor action-group flow in `src/pet-console-app.ts` still routes `从图片库选择` into the existing gallery selection mode. That flow is functionally correct, but it is too heavy for the narrow replacement task because it moves the user into a broader gallery surface instead of keeping them in a lightweight, slot-aware picker context.

The design review phase produced three candidate visual directions, and the chosen direction is the hybrid variant: **Floating Glass · Quiet Search**. The user approved carrying that direction into the real action editor picker flow, with one additional production interaction rule: keep the interaction simple, show a larger preview on hover, and apply immediately on click.

## Goal

- Replace the current action editor gallery jump with a lightweight picker panel inside the real action editor action-group flow.
- Use the approved **Floating Glass · Quiet Search** visual language in production.
- Show a larger image preview inside the picker when hovering a thumbnail.
- Apply the hovered item’s source immediately when the user clicks a thumbnail.
- Keep the interaction minimal, slot-aware, and visually lighter than the full gallery.

## Non-Goals

- Redesigning the full gallery information architecture.
- Creating a separate confirmation step after choosing an image.
- Adding image import/upload back into the action editor detail flow.
- Introducing a permanent side-by-side gallery browser inside the action editor editor.
- Adding a real name-search data model in this change if the underlying name field still does not exist.

## Approved Product Direction

The approved production direction is:

- use the **Floating Glass · Quiet Search** draft as the production picker basis
- keep the search row visually quiet and Apple-leaning
- keep the panel itself glassy, floating, and lightweight
- do not add a fixed preview pane or a second window
- show a larger preview inside the panel on thumbnail hover
- click a thumbnail to apply it immediately to the current slot

The intended user experience is:

1. The user opens a action editor action-group detail.
2. They click `从图片库选择`.
3. A lightweight picker panel opens in the current console context instead of switching into the full gallery section.
4. Hovering a thumbnail shows a larger in-panel preview.
5. Clicking a thumbnail immediately writes that asset into the current action editor slot.
6. The current slot preview updates without additional confirmation.

## Interaction Design

### 1. Picker Entry Replaces the Gallery Jump

The action editor detail entry should no longer switch `activeSection` into the gallery for this replacement flow.

Instead, clicking `从图片库选择` should open a lightweight panel owned by the action editor detail UI. The picker is a focused chooser, not a full page transition.

The current slot context must remain explicit while the picker is open.

### 2. Hover Preview Is In-Panel, Not Separate

Hovering a thumbnail should update a larger preview region that lives inside the picker panel itself.

This preview region should:

- visually belong to the same floating panel
- stay lightweight and quiet
- show the currently hovered image at a meaningfully larger size than the grid thumbnails
- fall back to the currently selected or default highlighted item when nothing is hovered

The preview is informative only. It should not add extra controls or create a second step.

### 3. Click To Apply Immediately

Clicking a thumbnail should directly apply the chosen library source to the current slot.

This flow is intentionally single-step because:

- the replacement context is already explicit
- the picker is only being used for a narrow swap action
- the preview already provides enough visual reassurance before clicking

After apply:

- the chosen `appearanceSources[slot]` entry updates immediately
- the action editor action-group preview refreshes immediately
- the picker should close and return the user to the updated slot detail context

### 4. Search Remains Lightweight

The search row should use the quieter Apple-style treatment from the selected hybrid draft.

This search surface should feel like a low-noise narrowing control rather than a heavy form field. If real searchable name metadata is not available yet, the implementation may keep the search interaction scoped to whatever lightweight labels exist in the current library dataset, or keep the narrowing behavior intentionally limited to what is already representable.

The important part of this change is the quiet visual treatment and compact interaction footprint.

## Visual Design

### 1. Panel Treatment

The picker panel should inherit the approved **Floating Glass** characteristics:

- translucent floating surface
- soft border treatment
- elevated but restrained shadow
- compact overall footprint
- visually distinct from the heavy full-gallery page framing

The panel should feel like a focused utility surface, not a modal dialog.

### 2. Search Row Treatment

The search row should inherit the approved **Quiet Search** characteristics:

- quieter fill
- softer border contrast
- more refined radius
- Apple-leaning control feel
- less visual noise than the glassier search variant

This search row is part of the chosen production direction and should not revert to the louder Floating Glass search styling.

### 3. Thumbnail Grid

The grid should remain compact and scan-friendly.

Each card should:

- prioritize the image preview over labels
- keep text secondary
- expose hover and selected states clearly but quietly
- support immediate click-to-apply without extra card chrome

### 4. Larger Hover Preview

The larger preview should be visually integrated into the same panel, not treated like a separate inspector.

It should:

- be larger than the grid thumbnails
- follow the currently hovered item
- otherwise show the current highlighted/selected item
- stay simple, with no extra toolbars or action buttons

## State Model

The action editor picker needs lightweight local UI state owned by `src/pet-console-app.ts`.

At minimum, the UI needs to track:

- whether the picker is open
- which action editor slot is currently being replaced
- which item is currently hovered for preview
- any local search query used by the picker

This state is UI-only and should stay inside the console flow. Persistence still belongs to the existing preferences boundary.

## Architectural Boundaries

- `src/pet-console-app.ts` owns picker visibility, slot targeting, hover-preview state, and apply interaction
- persistence still writes through `appearanceSources[slot]`
- `src/pet-preferences.ts` remains the persistence boundary
- runtime appearance resolution remains in the existing appearance pipeline
- the demo draft page remains a design artifact and should not become part of the production route

This work changes the chooser UI, not the persistence model.

## Required Scope

### 1. Replace Gallery Transition With Lightweight Picker

- stop using the heavy gallery transition for the action editor replacement entry
- open an inline or floating picker panel instead

### 2. Apply Chosen Visual Direction

- implement the **Floating Glass · Quiet Search** styling in the production picker

### 3. Add Hover Preview

- show a larger in-panel preview on thumbnail hover
- keep the preview lightweight and integrated into the panel

### 4. Keep Immediate Apply

- clicking a picker thumbnail writes directly into the current slot
- close the picker after apply and leave the user in the updated action editor detail context

### 5. Preserve Existing Sync Behavior

- action editor preview updates immediately
- saved preference state continues to propagate through the existing system

## Error Handling

The picker should fail quietly but not invisibly.

- If a chosen library item cannot be resolved, the current slot must remain unchanged.
- The picker should not close on a failed apply if the write did not succeed.
- The UI should provide a lightweight failure cue rather than silently swallowing the error.

## Test Expectations

The implementation should be considered correct only if the following behavior is covered:

1. Clicking `从图片库选择` opens the lightweight picker instead of switching into the full gallery section.
2. The picker renders the chosen Floating Glass · Quiet Search visual hooks.
3. Hovering a thumbnail updates the larger in-panel preview.
4. Clicking a thumbnail writes the selected source into the correct `appearanceSources[slot]` entry.
5. Successful apply closes the picker and returns focus to the updated action editor detail context.
6. Failed apply attempts do not corrupt the current slot state.
7. Existing action editor action-group preview and persistence behavior continue to work.

## Minimal Change Surface

The expected implementation should stay concentrated in:

- `src/pet-console-app.ts`
- `src/pet-console-app.test.ts`
- `src/styles.css`
- `src/styles.test.ts` if the repo’s style contract coverage needs the new production picker hooks

Additional files should only change if the existing console rendering or style contracts require it.

## Summary

This design replaces the action editor’s heavy gallery jump with a lightweight production picker built from the approved **Floating Glass · Quiet Search** draft. It keeps the interaction simple: hover to inspect a larger preview, click to apply immediately, and remain anchored to the current slot without introducing extra confirmation or page-level navigation.
