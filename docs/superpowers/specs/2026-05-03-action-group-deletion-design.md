# Action Group Deletion Design

> Status: ready for implementation planning
> Date: 2026-05-03

## Goal

Make user-created action groups deletable while keeping system action groups protected and ensuring deletion immediately removes the group from future desktop pet behavior.

## Context

The action editor already supports controlled user-created action groups in the `free-activity` context. These records are persisted as `PetSuite.createdActionGroups`, merged into the action editor model after built-in free-activity groups, and projected to runtime as free-activity scheduler candidates.

The current console has a basic delete button for user-created cards, but the handler directly filters `preferences.createdActionGroups` in `src/pet-console-app.ts`. That bypasses the same service-level guard pattern used by the image library and leaves runtime active-group consistency implicit.

## Current Facts

- Built-in action groups come from `ACTION_EDITOR_ACTION_GROUP_DEFINITIONS` in `src/pet-action-editor-model.ts`.
- User-created action groups come from `PetSuite.createdActionGroups` and are marked as `source: "user"` only after the model projection is built.
- Only approved created groups in `stateGroupId: "free-activity"` are projected into the editor and runtime candidate list.
- `src/pet-console-app.ts` already hides delete from system cards by rendering the delete button only inside the `actionGroup.source === "user"` branch.
- `src/pet-preferences-service.ts` already centralizes other destructive operations such as `deleteGalleryItem(itemId)` with missing/locked no-op guards.
- `src/pet-runtime.ts` updates future free-activity candidates via `update-free-activity-action-groups`, but it currently does not clear `activeFreeActivityActionGroup` if the active group was removed from the new candidate list.

## Recommended Approach

Use the image library deletion pattern, but adapt the lock rule to action groups:

1. **Explicit ownership boundary**: only persisted `createdActionGroups` are deletable. Built-in definitions are system-owned and cannot be deleted.
2. **UI gating**: keep rendering delete only for `source: "user"` cards. System cards should not expose a delete affordance.
3. **Service guard**: add `deleteCreatedActionGroup(actionGroupId)` to `PetPreferencesService`. Missing ids are no-op. The method only removes matching entries from the active suite's `createdActionGroups` and preserves all unrelated suite data.
4. **Runtime consistency**: when `update-free-activity-action-groups` receives a candidate list that no longer contains the current `activeFreeActivityActionGroup`, clear the active reference. Future scheduler choices must only use the new candidate list.
5. **No new capability matrix yet**: do not introduce a new `canDelete` field for action groups in this slice. The current model has a single deletable class: user-created groups in `createdActionGroups`.

## Why Not Other Approaches

### Direct UI Filtering Only

Keeping deletion as `preferences.createdActionGroups.filter(...)` inside `pet-console-app.ts` is small but fragile. It duplicates persistence policy in the UI and makes future entry points easy to implement incorrectly.

### Full Capability Policy

A full action-group policy object would be useful if future action groups can be locked, shared, imported, disabled, duplicated, or partially editable. That is not needed now and would overfit the current single rule.

### `systemRole` as Delete Policy

`systemRole` describes system semantic roles such as fallback anchors. It does not describe ownership or deletion capability. Non-baseline built-in groups are still system-owned and must remain protected.

## Data Flow

```text
User clicks delete on custom card
  -> pet-console-app.ts calls preferencesService.deleteCreatedActionGroup(id)
  -> pet-preferences-service.ts commits active-suite createdActionGroups without the id
  -> savePetPreferences/loadPetPreferences sanitize the new suite-scoped data
  -> console rerenders action editor model without the group
  -> pet-app.ts creates runtime projection without the group
  -> runtime update-free-activity-action-groups replaces scheduler candidates
  -> activeFreeActivityActionGroup is cleared if its id no longer exists
```

## User Experience

- System action group cards keep their existing controls, including restore-default behavior for slot-backed customization.
- User-created action group cards show a delete action.
- Deleting a user-created group removes the card from the list and removes it from future free-activity random selection.
- If the deleted group was currently active in the desktop pet, the runtime should stop treating that deleted group as the active free-activity override after the candidate update. The current visible mode may still return through existing scheduler/orchestrator rules, but deleted group data must not remain a future candidate or source of custom image/duration.

## Files to Change

- `src/pet-preferences-service.ts`: add `deleteCreatedActionGroup(actionGroupId)` to the service interface and implementation.
- `src/pet-console-app.ts`: replace direct `persistCreatedActionGroups(filter(...))` deletion with the new service method.
- `src/pet-runtime.ts`: clear stale `activeFreeActivityActionGroup` when candidate updates remove it.
- `src/pet-preferences-service.test.ts`: add service-level deletion and no-op coverage.
- `src/pet-console-app.test.ts`: add UI coverage for user/system delete affordances and deletion persistence.
- `src/pet-runtime.test.ts`: add runtime coverage for active custom group removal.

## Testing Strategy

1. Preferences service tests pin the persistence boundary.
2. Console tests pin the user-facing delete affordance.
3. Runtime tests pin behavior impact.
4. Existing model tests continue to pin `source: "user"` and free-activity-only projection.

## Acceptance Criteria

- System action groups do not render delete controls.
- User-created action groups render delete controls.
- Deleting a user-created group removes it from `createdActionGroups` in the active suite and active preferences projection.
- Deleting a missing id is safe and preserves the snapshot.
- Runtime free-activity candidates no longer include the deleted id after preferences propagation.
- If the deleted id was the active free-activity group, runtime clears that active group reference on candidate update.
- `npm test` passes.
- `npm run build` passes.

## Open Follow-ups

- A future capability policy can be introduced if action groups gain imported provenance, locked states, duplication, or enable/disable controls.
- A future confirmation dialog may be useful for destructive UX, but this design follows the current gallery/action-editor lightweight pattern and does not require a modal.
