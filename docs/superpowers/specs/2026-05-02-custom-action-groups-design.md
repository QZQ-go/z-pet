# Custom Action Groups Design

> Status: approved for first implementation
> Date: 2026-05-02

## Goal

Add a controlled “自定义动作组” flow to the existing action editor. Users can open a form from the top of the 动作编辑 page, configure a free-activity action group, submit it, and see the new user-created action group appear in the editor.

## Scope

The first version is intentionally controlled:

- Only `stateGroupId = "free-activity"` is supported.
- The form only uses existing `PetVisualSlot` / `PetMode` values that already belong to free activity.
- The editable fields are the current action-editor projection plus user-owned authoring metadata: custom name, visual slot, image material, action template, and duration.
- Submitted groups are saved as `PetActionEditorCreatedActionGroupInput` entries in the active suite’s `createdActionGroups`.
- Runtime truth must stay aligned with existing `PetMode`-keyed projection. This version does not create arbitrary new runtime modes or independent visual slots.

Out of scope for this version:

- Arbitrary state groups.
- Uploading or generating new image files from the form.
- Fully independent per-action-group runtime visual slots.
- Rewriting scheduler, orchestrator, or runtime behavior graphs.

## User Experience

On the `动作编辑` page, a primary “自定义动作组” button appears near the top of the assets section. Clicking it opens a dedicated form subpage inside the action editor, following the existing `list` / `picker` page pattern.

The form includes:

1. A free-activity visual slot selector, limited to supported rest/free-activity slots.
2. A custom action group name input.
3. An image preview using the same lightweight secondary picker pattern as built-in action groups: the form shows a default preview first, clicking the preview opens the picker subpage, and clicking an image material immediately selects it and returns to the form.
4. An action template selector populated from the chosen slot’s available applied actions.
5. A duration range control using the same duration bounds as existing action cards.
6. A submit button that creates the group and returns to the list.
7. A back/cancel button that returns to the list without saving.

After submission, the new action group appears as a user-created card in the action editor list, inserted after the built-in free-activity groups by the existing model logic.

## Architecture

### UI

`src/pet-console-app.ts` remains the action editor UI owner. The new page should extend the current assets page state rather than adding a separate top-level route.

Expected UI changes:

- Extend the assets page state with a `create-group` subpage.
- Extend the assets page state with a `create-group-picker` subpage that reuses the existing action-editor picker item grid for choosing the draft image.
- Render a top action button in the assets section header.
- Add a form renderer for the create-group subpage.
- Bind form controls after render using the existing `querySelector` / `data-action-editor-*` pattern.

### Data Model

The persisted record is the existing shape:

```ts
interface PetActionEditorCreatedActionGroupInput {
  id: string;
  name: string;
  stateGroupId: PetActionEditorStateGroupId;
  visualSlot: PetVisualSlot;
  imageSrc: string;
  durationMs: number;
  selectedAppliedActionId: string | null;
}
```

The form must produce `stateGroupId: "free-activity"`. IDs should be deterministic enough for tests and unique within the current `createdActionGroups` list. `name` and `imageSrc` belong to the created action group itself; selecting an image for a custom group must not write to slot-level `appearanceSources`, because that would also affect built-in groups sharing the same `PetVisualSlot`.

### Persistence

The submit handler writes the new group to preferences through the existing preference flow. It must update the active suite-backed `createdActionGroups` path, then re-render the action editor list.

### Runtime Projection

This version does not introduce new runtime modes. Runtime-facing assertions should verify that submitted `selectedAppliedActionId` and `durationMs` survive through `createDesktopPetActionEditorModel()` and `createPetRuntimeProjection()` for the chosen slot.

## Error Handling and Validation

- Unsupported state groups are not exposed in the UI.
- Unsupported visual slots are not exposed in the UI.
- Invalid duration input is clamped or normalized using existing action editor duration rules.
- Missing template selection is represented as `selectedAppliedActionId: null` only when the selected slot has no available template.
- Empty custom names are normalized to a safe default derived from the selected slot.
- Image material choices must come from the current suite gallery/system picker catalog and must resolve to a safe image source. The form must not use a separate dropdown for image selection; it should use preview-click navigation into the shared picker experience.
- Mount failures should follow the existing console pattern and throw clear errors when expected controls are missing.

## Testing

Follow TDD. Add failing tests before production changes.

Required coverage:

- The action editor top button opens the custom action group form.
- The form only exposes free-activity slots.
- Submitting a valid form appends a `createdActionGroups` entry with `id`, `name`, `stateGroupId`, `visualSlot`, `imageSrc`, `durationMs`, and `selectedAppliedActionId`.
- The created group appears in `createDesktopPetActionEditorModel()` as `source: "user"`.
- The created group card displays the custom name and custom image preview.
- Choosing an image material for a custom group does not change built-in slot-level appearance overrides.
- The custom action group form preserves draft name/slot/template/duration while the user opens the image picker and returns after choosing an image.
- The runtime projection remains consistent with the submitted slot/template/duration.
- Cancel/back returns to the list without saving.

## Acceptance Criteria

- `npm test` passes.
- `npm run build` passes.
- Modified TypeScript files have no LSP diagnostics.
- The feature stays within the controlled free-activity scope and does not add arbitrary runtime modes.
