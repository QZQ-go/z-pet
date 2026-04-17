# Gallery Image Detail Window Demo Design

## Goal

Create a playground demo for a merged gallery image detail window that combines the current standalone preview behavior with a quiet image inspector panel.

## Why This Demo Exists

The current gallery flow in `src/pet-console-app.ts` opens a separate preview window through `openPetGalleryPreviewWindow(...)`, while the existing `查看详情` action is not implemented yet. Before replacing that flow in production code, we want a playground demo that lets us validate the merged window shape, information hierarchy, and edit-mode behavior in isolation.

## Scope

This step is a demo-only UI exercise.

- Add a new playground demo for the merged detail window.
- Reuse the current preview interaction model conceptually: image-first canvas, drag-to-pan, zoom, and reset-friendly viewing.
- Show a right-side detail inspector with read mode and edit mode.
- In edit mode, only `name` is editable.
- Show representative metadata such as original name, resolution, file type, and file size.

This step does not:

- Replace the production gallery preview window yet.
- Wire the console `查看详情` action to a real detail flow yet.
- Add persistence for edited values.
- Add multi-image navigation, selection history, or batch actions.
- Add more editable fields beyond `name`.

## Approved Interaction Model

### Window Model

- The merged surface remains a dedicated image detail window rather than an inline panel inside the gallery grid.
- Its purpose is to replace the mental role of the current preview window, not to become a full asset-management workspace.
- The playground demo should therefore read like a focused, inspectable media detail surface.

### Main Layout

- Use a two-pane layout.
- The left pane is the primary visual area and should take most of the width.
- The right pane is a narrower inspector column.
- The layout should feel calm and product-like, matching the repo’s Apple-leaning, low-noise control-panel direction.

### Left Pane: Preview-First Surface

- The left pane keeps the spirit of the current `src/pet-gallery-preview-app.ts` behavior.
- The image is the hero element.
- Users should be able to:
  - view the image at large size,
  - drag to pan when zoomed,
  - zoom smoothly,
  - understand the image as the main object of the page.
- For the demo, it is acceptable to use mocked local state and sample image payloads.
- A tiny secondary thumbnail treatment may exist if it helps orientation, but it must not compete with the main image canvas.

### Right Pane: Quiet Inspector

- The right pane uses the approved “简洁型” inspector direction.
- It should feel more like a Mac-style details inspector than a settings form.
- It should not be visually segmented into heavy cards unless a section boundary is necessary for readability.

The pane structure is:

1. **Header**
   - Current image name
   - Light status/context text if needed
   - `Edit` action in read mode

2. **Basic Info**
   - `Name`

3. **Metadata**
   - `Original Name`
   - `Resolution`
   - `File Type`
   - `File Size`

### Edit Mode

- Edit mode is local to the right pane.
- Entering edit mode should not transform the whole window into a form-heavy settings page.
- Only the `Name` row changes into an editable control.
- Metadata remains read-only while editing.
- The edit controls should be simple and explicit:
  - `Save`
  - `Cancel`
- Save behavior in the demo may be local-state only.

## Information Hierarchy

The page should read in this order:

1. The image itself
2. The image identity (`name`)
3. Editable user-facing information
4. Stable technical metadata

The right pane should support quick scanning. Metadata is important, but it should not visually overpower the image or the editable name field.

## Visual Direction

- Follow `docs/design/DESIGN.md` and the control-surface guidance in `docs/design/control-console-ui-design.md`.
- Prefer restrained borders, soft section separation, and generous whitespace over nested cards.
- Keep accent color usage sparse and reserve stronger blue emphasis for clearly interactive controls.
- The overall surface should feel quieter than a dashboard and more intentional than a utility dialog.

## Playground Placement

- Implement this as a new demo in the existing playground registry.
- It should sit alongside the current starter demo rather than replacing the playground shell.
- The demo should use bundled sample image assets already present in the repo when possible.

## Testing Expectations

- Playground registry tests should cover the new demo registration.
- Demo-level tests should verify the main layout structure:
  - left preview region,
  - right inspector region,
  - default read mode,
  - edit toggle,
  - name field editing state.
- If preview interactions are implemented in the demo, tests should focus on observable state changes rather than pixel-perfect movement.

## Success Criteria

This design is successful if the playground demo makes these decisions feel settled:

- the preview window and detail window should be merged into one surface,
- the image remains the main object of attention,
- the right side reads as a calm inspector rather than a settings panel,
- edit mode feels lightweight,
- and the production implementation path becomes obvious after demo review.
