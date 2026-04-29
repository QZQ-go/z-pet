# Action Editor Controlled Action-Group Creation Design

## Background

The current desktop-pet action editor chain has become coherent for **overriding existing action groups**.

- `docs/product/动作编辑产品说明.md` positions the action editor as the default long-term authoring surface.
- `docs/product/桌宠编辑模型.md` says the current authoring object is the action group.
- `docs/product/桌宠素材编辑流程.md` already defines the in-context replacement flow for one editable field.
- Recent implementation work has aligned action editor cards, preferences persistence, runtime-facing action selection, and layered action editor modeling around fixed slot-backed action groups.

That means the current chain is no longer a loose console prototype. It already supports the main override loop for:

- asset replacement
- duration overrides
- motion template / applied-action selection

However, the product docs also make a stronger promise: **some desktop-pet contexts should allow controlled creation of user action groups**. That part is not real yet.

The current implementation is still fundamentally slot-keyed:

- action editor cards are derived from a fixed definition list
- preferences are keyed by existing visual slots
- runtime-facing projections still assume a known finite action-group set

So the action editor is currently a strong override surface, but not yet a true controlled authoring surface.

## Problem Statement

We need to add the first real **controlled action-group creation** path without breaking the current product boundary.

That means solving a narrow but important problem:

> Allow users to create their own action-group instances in one approved context, while keeping the product's overall behavior line stable and without turning the action editor into a full orchestration editor.

This design must preserve three facts already established in the docs:

1. The action editor edits a **projection** of the action-group contract, not the full runtime system.
2. Preferences remain the persistence boundary.
3. Runtime consumes sanitized, prepared configuration rather than raw action editor UI state.

## Goals

- Make controlled action-group creation real in one approved context.
- Extend the action editor from fixed-slot override to limited instance authoring.
- Keep the user mental model centered on `状态组 -> 动作组`.
- Preserve the product rule that users customize performance units while the product retains the overall behavior line.
- Keep the first version narrow enough to validate the architecture without introducing speculative orchestration systems.

## Non-Goals

- Free-form creation in every behavior context.
- A generic behavior-graph editor.
- User control over scheduler internals, trigger graphs, probabilities, or return chains.
- Cross-context dragging or promoting action groups into globally reusable templates.
- An AI-assisted authoring loop.
- Rewriting the entire runtime around arbitrary user-defined behavior trees.

## Approved First Context

The first controlled-add context should be:

- **`自由活动状态组` / `free-activity`**

This is the correct first landing zone because:

- it already represents multiple sibling action groups
- the existing product copy already frames it as a random pool of light actions
- adding one more sibling action group is conceptually additive, not structurally disruptive
- it lets us validate instance creation without reopening `idle`, `working`, or user-feedback semantics

## User Outcome

After this design lands, a user should be able to:

1. Enter the action editor.
2. Open the `自由活动状态组` detail page.
3. See the existing free-activity action groups plus an explicit add entry.
4. Create a new user action group inside this state-group context.
5. Configure the same stable editable projection already used elsewhere:
   - asset
   - duration
   - motion template
6. Keep editing in the same context and immediately understand that the new item is now part of the free-activity pool.

The user should **not** feel like they are editing runtime internals. They should feel like they added one more expression option to the pet's free-activity behavior.

## Product Rules

### Rule 1: Creation is context-bound

New action groups are not created globally.

They are created **inside one state-group context** and remain owned by that context.

For v1, that context is only `free-activity`.

### Rule 2: Creation is controlled, not blank-canvas

The add flow should not expose an empty system schema.

The created item should start from a product-approved default shape, then allow editing of the currently stable action editor projection only.

That means the first created action group should receive:

- a generated stable id
- parent state-group identity (`free-activity`)
- a default visual slot reference strategy suitable for user-created free-activity items
- default duration
- default motion template
- a default return/behavior shape implied by the parent context rather than user-authored from scratch

### Rule 3: User freedom stays inside the editable projection

Users can edit:

- asset
- duration
- motion template

Users cannot directly edit:

- trigger conditions
- scheduler eligibility rules
- return-chain logic
- runtime command wiring
- cross-context placement

### Rule 4: Existing system action groups remain legible

The action editor should distinguish:

- system-provided action groups
- user-created action groups

But both must still appear as siblings inside the same state-group list so the user understands they belong to the same free-activity pool.

## Information Architecture

The action editor navigation should stay exactly where the current product and architecture docs place it:

- action editor overview
- state-group detail
- inline action-group editing

Controlled creation adds one more action inside the `free-activity` detail page. It does **not** introduce a third navigation level.

### Free-Activity Detail Page Additions

The `自由活动状态组` detail page should now contain:

- the existing state-group framing copy
- the existing list of system action-group cards
- a visible `新增动作组` entry point scoped to this state group
- newly created user action-group cards rendered in the same list

### New Card States

Action-group cards in `free-activity` should now support three identity states:

- `system default`
- `system customized`
- `user created`

This distinction matters because the user needs to understand whether they are editing a built-in branch or a user-authored branch.

## Data Model Direction

The current action editor model is fixed-definition-first. That is no longer enough for the `free-activity` state group.

The model should evolve into two layers:

### 1. System Definitions

Still define the built-in action groups the product ships with.

These remain the source of truth for:

- built-in state groups
- built-in action groups
- built-in summaries and rule framing

### 2. User-Created Instances

Add a new persisted collection for user-created action-group instances in approved contexts.

Each user-created instance needs, at minimum:

- `id`
- `stateGroupId`
- `visualSlot` or equivalent downstream image semantic reference
- `durationMs`
- `selectedAppliedActionId`
- `source` or equivalent ownership marker (`user`)
- display metadata needed for action editor rendering if not derivable elsewhere

The action editor model should merge:

- built-in free-activity action groups
- user-created free-activity action groups

into one ordered list for the `free-activity` state-group detail page.

## Persistence Direction

Preferences remain the only persistence boundary for this feature.

That means the new creation flow should **not** hide state inside `pet-console-app.ts` or invent a second storage path.

The preferences layer must gain a dedicated persisted collection for user-created action-group instances, separate from fixed slot-keyed metadata.

The current slot-keyed settings remain valid for built-in groups. The new collection is specifically for user-created items.

### Persistence Requirements

- loading old preferences must remain safe
- saving unrelated action editor edits must preserve user-created action groups
- deleting one user-created action group must not disturb built-in slot-backed settings
- sanitize/default logic must reject malformed created items rather than passing broken data into runtime

## Runtime Consumption Direction

Runtime should not consume action editor UI concerns.

Instead, the system should introduce a prepared runtime-facing projection for free-activity action-group candidates. That projection should combine:

- built-in free-activity action groups
- user-created free-activity action groups

Runtime still owns:

- eligibility
- scheduling
- selection timing
- fallback / return behavior

The new feature only changes **which free-activity action-group candidates exist**, not who owns scheduling policy.

## Lifecycle Operations

The first version should support these lifecycle operations for user-created free-activity items:

### Create

- available only inside `free-activity`
- produces a valid default action-group instance immediately
- inserts it into the free-activity list in a deterministic position

### Edit

- same editable projection as existing action editor action groups
- asset replacement remains in-context
- duration and motion template remain inline controls

### Delete

- available only for user-created items
- removes the created instance from preferences and downstream projections
- must not affect system groups

### Restore Default

`Restore default` remains meaningful for built-in groups.

For user-created groups, the equivalent destructive action is deletion rather than restore-to-system-default.

## Ordering Rule

For v1, ordering should be deterministic but simple.

Recommended rule:

- system free-activity groups render first in product-defined order
- user-created free-activity groups render after them in creation order

This keeps the model understandable and avoids introducing sorting UI too early.

## Error Handling

If creation fails or persistence fails:

- the current free-activity list must remain unchanged
- the user should receive lightweight but explicit feedback

If one created item becomes malformed in storage:

- sanitize should drop or repair it according to a documented rule
- the rest of the action editor must remain usable

The key requirement is the same one already established for asset replacement: **state reliability is more important than complex messaging**.

## Testing Expectations

The first implementation should be considered successful only if all four layers are pinned:

1. **action editor model tests**
   - merging system and user-created free-activity items
   - stable ordering
   - correct identity/source tagging

2. **preferences tests**
   - save/load/migrate/sanitize behavior for created items
   - preservation of existing slot-keyed settings

3. **console tests**
   - add entry only appears in `free-activity`
   - creating a group inserts a new card
   - editing and deleting target the correct created instance

4. **runtime/app integration tests**
   - prepared free-activity candidates include created items
   - existing runtime behavior remains stable when no user-created items exist

## Scope Summary

### In Scope

- one controlled-add context: `free-activity`
- user-created action-group instances in action editor
- persistence for created instances
- runtime-facing candidate projection for free-activity
- create / edit / delete lifecycle

### Out of Scope

- creation in `idle`, `working`, or `user-feedback`
- drag sorting
- duplication
- enable/disable toggles
- weights, probability, or scheduling rules editing
- AI generation
- multi-context reusable action-group libraries

## Decision

The next step for the desktop-pet action editor chain should be:

> **Turn `free-activity` into the first real controlled-add authoring context by introducing user-created action-group instances that live beside system groups, persist through preferences, and flow into the runtime candidate projection without exposing scheduler internals.**

This is the smallest step that closes the biggest remaining gap between the product docs and the current implementation.
