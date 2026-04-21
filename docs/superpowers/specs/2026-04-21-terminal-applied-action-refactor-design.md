# Terminal Applied Action Refactor Design

## Goal

Replace the terminal's legacy `actionType='sway'` compatibility model with a runtime-aligned action selection model so the dropdown under the terminal action editor represents real applied actions instead of an abstract placeholder.

## Problem

The current terminal architecture still carries a legacy split:

- runtime behavior truth lives in `src/pet-applied-actions.ts`
- terminal editing persists `terminalActionGroupSettings.actionType`
- the only supported stored action type is `sway`

This means the terminal can display runtime-applied action facts, but its action dropdown still edits a legacy placeholder field rather than the actual action selection.

That violates the intended architecture boundary:

- runtime remains the behavior fact source
- preferences should only persist user selections
- terminal should project and edit that persisted selection without inventing a second behavior model

## Design Summary

The terminal will stop editing `actionType` and start editing a selected applied action id.

The new model is:

- runtime declares which applied actions exist for each slot
- preferences persist which applied action is selected for each slot
- terminal view models expose available actions, selected action, and derived runtime summaries
- console UI renders a dropdown of real applied action labels and saves the selected applied action id

## Data Model

### Current

`terminalActionGroupSettings[slot]` contains:

- `durationMs`
- `actionType: 'sway'`

### New

`terminalActionGroupSettings[slot]` should contain:

- `durationMs`
- `selectedAppliedActionId: string`

The old `actionType` field is removed from the long-term editable model.

## Runtime Source of Truth

`src/pet-applied-actions.ts` remains the source of action facts.

It should continue to define:

- the available applied actions per slot / mode
- the canonical action ids
- the canonical labels used by the terminal dropdown

The terminal must not create its own action vocabulary.

## Preferences and Migration

`src/pet-preferences.ts` remains the persistence boundary.

When loading old stored preferences:

- if a slot still has only `actionType='sway'`
- and that slot has at least one available applied action
- migrate to that slot's default applied action id

Migration behavior:

- old field is accepted on load
- new in-memory model becomes `selectedAppliedActionId`
- saving writes only the new structure
- the old `actionType` field is not written back

If a stored applied action id is invalid or no longer exists:

- fall back to the slot default applied action id when available
- otherwise treat the slot as having no selectable action

## Terminal View Model

`src/pet-terminal-model.ts` should expose terminal-facing action selection data.

Each action group should provide:

- `availableAppliedActions: { id, label }[]`
- `selectedAppliedActionId: string | null`
- `selectedAppliedActionLabel: string | null`
- `runtimeActionSummary`
- `durationMs`
- `isCustomized`

The summary used across overview/detail/picker should be derived from the selected applied action when one exists.

## UI Behavior

### Detail Page

The current field labeled `动作类型（兼容字段）` is replaced.

New behavior:

- field label becomes `当前动作` or `动作类型`
- options show real applied action labels
- current selection matches `selectedAppliedActionId`
- changing the dropdown saves `selectedAppliedActionId`

The old wording about compatibility is removed.

### Overview / Detail / Picker

All user-visible action summaries should come from the selected applied action.

This includes:

- state-group overview rows
- action-group summary lines
- detail hints
- picker page header or contextual copy where action context is shown

## Edge Cases

If a slot has no applied actions:

- do not render a selection dropdown
- show copy such as `当前没有可选动作`
- keep duration and image replacement available if still valid for that slot

If a slot has exactly one applied action:

- either render a disabled single-option select or render a readonly value using the same visual slot as the dropdown area
- the selected action must still be represented consistently in the view model

## Non-Goals

This refactor does not:

- move orchestration logic into the terminal
- make the terminal define new runtime actions
- redesign how runtime consumes applied actions internally beyond selection wiring
- change gallery or image replacement architecture

## Testing Requirements

At minimum, implementation must cover:

1. old `actionType='sway'` preferences migrate to `selectedAppliedActionId`
2. invalid stored action ids sanitize back to a safe default
3. terminal dropdown renders real applied action labels
4. changing dropdown selection persists `selectedAppliedActionId`
5. overview/detail/picker display the selected applied action consistently
6. no UI path still presents `sway` / `静息` as the current action truth

## Success Criteria

This refactor is successful when:

- the terminal dropdown edits real actions, not a legacy placeholder
- persisted terminal action state is aligned with runtime-applied action ids
- old stored data upgrades automatically without user intervention
- terminal overview/detail/picker all show the correct selected action information
- the legacy compatibility field is fully removed from user-facing terminal editing
