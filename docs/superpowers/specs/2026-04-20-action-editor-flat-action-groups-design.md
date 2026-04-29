# Action Editor Flat Action Groups Design

## Background

The current desktop pet action editor in `src/pet-console-app.ts` is organized around a **state-group-first** browsing flow backed by `src/pet-action-editor-model.ts`. The user first sees state-group summaries, then drills into a chosen state group, and only then edits the action groups nested inside that state group.

That structure matched the earlier product direction recorded in `docs/superpowers/specs/2026-04-15-desktop-pet-action-editor-design.md`, but it is now too hierarchical for the current control-surface goal. The new requirement is to **flatten the action editor** so the editing surface feels like a direct list of action-group cards. In this new direction, state groups still matter semantically, but they should no longer dominate the navigation model or page structure.

The approved direction is **Approach B**: flatten both the read model and the UI. That means the action editor should no longer treat `stateGroups` as the primary view model. Instead, it should produce and render a first-class list of action groups, where each action group carries lightweight state-group metadata such as a tag, label, and rule context.

## Goal

- Make the action editor entry page a direct **action-group list**.
- Demote state groups from primary containers to **semantic tags and metadata** attached to action groups.
- Remove the need to navigate through a state-group overview before editing an action group.
- Keep the action editor aligned with the project’s **summary-first, low-noise** control-panel direction.
- Reshape the read model so the code mirrors the new product structure instead of preserving a hidden two-level model underneath.

## Non-Goals

- Building a full orchestration-rule editor for state groups.
- Introducing reusable global action templates or cross-state action composition.
- Adding new persistence primitives for state groups.
- Redesigning unrelated control-panel areas such as gallery, rhythm, or divider settings.
- Expanding scope into runtime scheduling behavior or pet state-machine execution.

## Approved Product Direction

The approved direction is:

- treat **action groups** as the primary objects in the action editor
- treat **state groups** as lightweight labels, context, and explanatory metadata
- make action-group cards **expanded by default** and rendered as a flat list
- keep the picker/detail flow as a secondary editing surface reached from each card
- update the read model so this product structure is explicit in code rather than being reconstructed only in rendering

The desired user experience is:

1. Open `动作编辑`.
2. Immediately see all action groups as a scan-friendly list of cards.
3. Use the state-group tag on each card to understand the action’s orchestration context.
4. Edit or replace assets directly from the card-level controls.
5. Enter a picker or focused edit subflow only when necessary.

It should no longer feel like:

- first choose a state group
- then enter a nested detail screen
- then reveal an action group inside that nested structure

## Information Architecture

The action editor should move from a **two-level group hierarchy** to a **one-level action-group list with contextual metadata**.

### Primary Level: Action Group List

This becomes the default action editor page.

The page should present every editable action group as a first-class card in one continuous list. The user should be able to understand and compare the whole editable surface without entering a second grouping page.

Each list item should answer:

- what action group this is
- which state-group context it belongs to
- what the action does
- whether its asset is customized
- what its duration and action type are
- how to replace or inspect its current asset

### Secondary Level: Focused Picker / Edit Subflow

The existing picker/detail behavior remains valid, but it should now be entered from a card in the flat list instead of being framed as a state-group detail page.

This subflow is still scoped to a specific action group. It remains a local editing surface, not a return to state-group-driven navigation.

## Read Model Direction

This redesign must change the action editor read model, not just the rendering.

### Current Model

`src/pet-action-editor-model.ts` currently exposes:

- `PetActionEditorModel`
- `stateGroups: PetActionEditorStateGroup[]`
- `PetActionEditorStateGroup.actionGroups: PetActionEditorActionGroup[]`

That shape makes state groups the primary product object even when the UI tries to de-emphasize them.

### New Model

The action editor model should instead expose a flat collection of action groups as the primary output.

At minimum, each action-group item should include:

- the slot identifier
- action-group name
- action-group description
- duration
- action type
- customization status
- state-group id
- state-group name
- state-group tag label
- state-group rule summary or concise contextual copy used for secondary explanation

The exact type names may vary, but the shape should clearly express that:

- the top-level action editor collection is **action-group-first**
- state-group information is attached metadata, not the root container

### Why the Model Must Change

If the code keeps `stateGroups` as the root model while the UI merely flattens it during rendering, the product and code will drift apart again. The action editor will still conceptually be written as a group browser with a flattened visual veneer.

Approach B intentionally avoids that mismatch. The user approved this direction because the flattening should be real, not cosmetic.

## Card Design

Each action group should render as a **default-open list card**.

The card should no longer be a `<details>` disclosure whose main job is hiding content. Instead, it should act like a stable, readable configuration card that always exposes the important information.

### Card Header

Each card header should include:

- action-group name as the main title
- a lightweight state-group tag
- concise description or role summary
- a lightweight status cue such as default / customized

The state-group tag should be visually quiet. It is there to explain origin and orchestration context, not to reintroduce a second hierarchy visually.

### Card Body

The always-visible body should include:

- current preview or preview trigger
- duration summary
- action type summary
- asset replacement entry point
- any lightweight helper text needed to explain the action

The body should support scanning without becoming form-heavy. The card should read as a list item first and an editor second.

### Optional Secondary Explanation

Because state groups are being weakened rather than deleted, the card may include a small rule or context row such as:

- `空闲后随机触发`
- `用户交互后打断触发`
- `其他状态结束后默认回到这里`

This keeps orchestration meaning visible without rebuilding the page around state-group containers.

## State Group Treatment

State groups remain part of the product vocabulary, but they now serve three narrower purposes only:

1. **Tagging** — tell the user what context the action belongs to.
2. **Context** — explain why the action exists and when it is used.
3. **Future filtering hooks** — preserve enough metadata for later filter chips or grouped views if the product needs them.

State groups should no longer serve as:

- the default landing page structure
- the main navigation path
- the primary card container model

No state-group overview page is required in this design.

## Data Mapping

The current slot inventory still maps cleanly into flat action-group cards.

The action-group list should initially correspond to the current slot set:

- `idle`
- `rest-phone`
- `rest-tiptoe`
- `rest-popsicle`
- `rest-looking`
- `feedback-head-pat`
- `feedback-shy`
- `feedback-phone-call`
- `working`

Each of these items should carry attached state-group metadata derived from the existing grouping rules:

- `idle` → `静息状态组`
- `rest-*` → `自由活动状态组`
- `feedback-*` → `用户反馈状态组`
- `working` → `工作状态组`

This keeps the current persistence model viable while making the action editor’s product model action-group-first.

## Interaction Changes

### 1. Action Editor Landing Behavior

Clicking into the action editor should open the flat action-group list immediately.

There should be no intermediate state-group overview.

### 2. Default Expansion Behavior

Action-group cards should be expanded by default because the new list is meant to be the primary working surface.

This means the current `expandedActionEditorActionGroups` pattern should no longer define the main information architecture. If per-card collapsing is retained at all, it should be an optional convenience behavior, not a structural dependency.

### 3. Picker / Asset Replacement Entry

Replacing or previewing an asset should still launch the focused picker/detail flow from the card.

The important change is that the user enters that flow from a flat list card rather than from a state-group detail page.

### 4. URL / Local UI State

Any local routing or state currently encoded around overview/detail/picker should be simplified so the primary assets panel is the list page.

The page-level action editor state should distinguish between:

- the flat list as the default mode
- picker mode when editing a specific action group

The intermediate state-group detail mode is no longer required.

## Architectural Boundaries

- `src/pet-action-editor-model.ts` should become the primary source of the flat action-group view model.
- `src/pet-console-app.ts` should render the new flat list and own the list-to-picker interaction state.
- `src/pet-preferences.ts` remains the persistence boundary.
- `src/pet-preferences-service.ts` remains the update and synchronization path.
- `src/pet-appearance.ts` remains the asset/slot boundary.
- Runtime scheduling and orchestration execution remain outside the control surface.

This work changes how the action editor is modeled and presented in the control surface. It does not move orchestration logic into the UI.

## Required Scope

### 1. Replace the State-Group-First Read Model

- stop exposing `stateGroups` as the primary action editor model output
- expose flat action-group entries with attached state-group metadata

### 2. Replace the State-Group Overview / Detail Navigation

- remove the requirement to enter a state-group page before editing
- make the assets panel default to the action-group list

### 3. Replace Collapsible Group Cards With Default-Open List Cards

- redesign the action-group surface as stable list cards
- make the card content visible by default
- avoid using collapse state as the main structural mechanism

### 4. Preserve Current Editing Capabilities

Each action-group card must still support the current v1 editing actions:

- image replacement
- duration editing
- action type selection
- current preview access

### 5. Preserve State-Group Meaning As Metadata

- attach state-group label/tag/context to each action group
- keep concise orchestration explanation visible in the card or supporting copy

### 6. Preserve Persistence and Live Update Behavior

- edits must still write through the existing preferences path
- live previews and downstream asset updates must still work through the current app flow

## Visual Design Rules

The card list should stay within the current control-panel design language described in `docs/design/DESIGN.md` and `docs/design/control-console-ui-design.md`.

That means:

- quiet surfaces over loud framed widgets
- clear information order over heavy chrome
- restrained tag styling for state-group metadata
- cards that feel like list rows with depth, not accordion sections
- emphasis on readability, spacing, and summary clarity rather than nested framing

The list should feel flatter both structurally and visually.

## Test Expectations

The redesign should be considered complete only if tests cover the new product contract.

At minimum, coverage should verify:

1. The action editor model returns a flat action-group-oriented output.
2. State-group metadata is attached to each action-group item.
3. The assets panel opens directly into the flat action-group list.
4. The old state-group overview/detail flow is no longer required for editing.
5. Action-group cards render their primary content without relying on collapsed-by-default disclosure.
6. Existing edit actions still target the correct slot and persist correctly.
7. Picker/detail entry from a flat card still works.
8. CSS contracts reflect the new list-card structure rather than the older nested group structure.

## Minimal Change Surface

The expected implementation should stay concentrated in:

- `src/pet-action-editor-model.ts`
- `src/pet-action-editor-model.test.ts`
- `src/pet-console-app.ts`
- `src/pet-console-app.test.ts`
- `src/styles.css`
- `src/styles.test.ts`

Additional files should change only if required by the existing action editor picker flow or shared copy/constants.

## Risks and Tradeoffs

This approach is broader than a render-only flattening because it changes both the model contract and the console flow. That is intentional.

The upside is that the code and product become aligned: the action editor genuinely becomes action-group-first.

The main tradeoff is test churn and a wider surface area in the console module. However, this is still the right tradeoff because the user explicitly chose the stronger flattening option and because preserving the old model would leave the new behavior conceptually half-finished.

## Summary

This design turns the desktop pet action editor into a true flat action-group editor. Action groups become the first-class objects in both the UI and the read model, while state groups are reduced to lightweight tags and context. The user lands directly in a list of expanded action-group cards, edits from there, and only enters focused picker/detail flows when needed. The result is a lower-noise, more direct, and more internally consistent action editor surface.
