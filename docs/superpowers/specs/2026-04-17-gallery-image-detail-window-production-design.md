# Gallery Image Detail Window Production Design

## Goal

Replace the current gallery preview-only window flow with a real gallery image detail window that keeps preview interactions on the left and adds a production inspector/editor on the right.

## Why This Production Step Exists

The current gallery flow in `src/pet-console-app.ts` still splits the experience into two separate concepts:

- image preview buttons open the standalone `pet-gallery-preview` window
- the menu action `查看详情` exists but is not implemented yet

We already validated the merged detail-window shape in playground. This production step promotes that direction into the real gallery flow so the app has one coherent image detail surface instead of a preview window plus a future details concept.

## Scope

This step wires the merged detail window into the real gallery flow.

- Replace the preview-only mental model with a real image detail window.
- Route both the gallery preview trigger and the `查看详情` menu action into the same detail window.
- Keep the window as a dedicated surface rather than an inline panel.
- Keep the left-side preview-first interaction model.
- Add a right-side inspector with read mode and edit mode.
- In edit mode, only the user-facing image name is editable.
- Use Chinese button labels in the production window.
- Persist saved names into `preferences.galleryItems[].userImageName`.

This step does not:

- Add multi-image navigation.
- Add batch actions.
- Add metadata editing beyond the name field.
- Turn the gallery grid itself into an inline editor.
- Change the semantics of `originalImageName`.

## Approved Interaction Model

### Entry Model

- The gallery preview button on a card should open the real image detail window.
- The `查看详情` menu action should open that same image detail window.
- The app should no longer present preview-only and detail-only windows as separate concepts.
- The clean result is one dedicated detail surface with two entrypoints.

### Window Model

- The image detail surface remains a dedicated window.
- It replaces the current mental role of `pet-gallery-preview` rather than coexisting with it as a second gallery-inspection surface.
- The window should still feel focused and calm, not like a general-purpose asset manager.

### Main Layout

- Use a two-pane layout.
- The left pane remains the dominant visual area.
- The right pane remains a narrower quiet inspector.
- The overall tone should follow the existing Apple-leaning, low-noise control-surface language already used in the repo.

### Left Pane: Real Preview Surface

- The left side keeps the current preview interaction spirit:
  - large image canvas
  - wheel zoom
  - drag-to-pan when zoomed
  - image remains the primary object of attention
- This pane should replace the current standalone preview role instead of inventing a separate image treatment.

### Right Pane: Real Inspector

- The right side stays in the approved quiet inspector direction rather than becoming a heavy settings form.
- The pane structure is:

1. **Header**
   - current display name
   - lightweight status/context copy if needed
   - `编辑` action in read mode

2. **Basic Info**
   - editable display name row

3. **Metadata**
   - `原始名称`
   - `分辨率`
   - `文件类型`
   - `文件大小`

### Edit Mode

- Edit mode is local to the inspector pane.
- Only the name row becomes editable.
- Metadata stays read-only while editing.
- Edit mode must expose explicit Chinese actions:
  - `保存`
  - `取消`
- The previous demo limitation where cancel was the only visible exit is not acceptable in production.

## Persistence Model

### Saved Field

- The edited user-facing name must be saved into `preferences.galleryItems[].userImageName`.
- This matches the current console display priority and avoids overloading the imported fallback `name` field.

### Field Semantics

- `userImageName`: the current user-edited display name
- `name`: the imported or fallback base name already present in the model
- `originalImageName`: the source filename; this must remain stable and must not be overwritten by editing

### Save Behavior

- Clicking `保存` writes the edited name into the matching gallery item’s `userImageName`.
- Persistence should flow through the existing preferences service and gallery items array write path.
- After saving, the window returns to read mode and the new display name becomes visible immediately.
- If the detail window is reopened in a subsequent interaction, it should show the persisted user name.

## Chinese Copy Rules

- Use Chinese button labels in the production detail window:
  - `编辑`
  - `保存`
  - `取消`
  - `查看详情`
- Related helper or status copy in the window should also align to Chinese where it is user-visible.

## Integration Boundaries

- The production seam is the gallery flow inside `src/pet-console-app.ts`.
- The current preview opener and the `查看详情` action should converge on one new detail-window opener.
- The current preview route/window helper may be replaced or repurposed as part of that convergence, but the production outcome should remain one coherent detail surface rather than two competing windows.

## Visual Direction

- Follow `docs/design/DESIGN.md` and `docs/design/control-console-ui-design.md`.
- Preserve the image-first emphasis established in the preview demo.
- Keep the inspector quiet, summary-first, and low-noise.
- Do not turn the right side into a heavy card stack or a dense enterprise form.

## Testing Expectations

- Add or update tests that prove both real gallery entrypoints open the same detail window flow:
  - preview button
  - `查看详情` action
- Add or update tests that prove name persistence writes to `userImageName`.
- Add or update tests that prove saved names are shown after reload/reopen through the existing preferences path.
- Keep preview interaction tests focused on observable zoom/pan behavior rather than pixel-perfect rendering.

## Success Criteria

This production step is successful if:

- the real gallery no longer has a split preview-vs-details mental model,
- both entrypoints open the same detail window,
- the left pane preserves the useful preview behavior,
- the right pane supports lightweight editing with `编辑 / 保存 / 取消`,
- saved names persist via `userImageName`,
- and the resulting surface feels like a natural promotion of the approved playground demo rather than a second unrelated gallery window.
