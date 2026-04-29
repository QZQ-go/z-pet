# Desktop Pet Action Editor Design

## Background

The current standalone control panel is implemented primarily in `src/pet-console-app.ts`. Inside that surface, the existing `图片管理` section is still organized around flat `PetVisualSlot` entries such as `idle`, `rest-phone`, and `feedback-shy`. That structure matches the current runtime representation in `src/pet-appearance.ts` and `src/pet-preferences.ts`, but it no longer matches the mental model described in the external orchestrator note or the intended product direction.

In the orchestrator model, the pet is not managed as a bag of unrelated image slots. It is organized as **状态组** containing one or more **动作组**, where each action group carries resource content and timing, and where different state groups follow different trigger and return rules. The control panel therefore needs to stop presenting this area as a flat image override shelf and start presenting it as an orchestration-oriented editor.

This redesign renames `图片管理` to **`动作编辑`** and reshapes the experience around a **state-group-first** information architecture. The goal is not to build a fully general orchestration system in v1. The goal is to make the current feature set legible in the right structure, while leaving a clean path for future expansion.

## Goals

- Rename the current image-management area to `动作编辑`.
- Make the UI align with the approved product model: **状态组 as the primary object, 动作组 as subordinate editable units**.
- Replace flat slot-first editing with a clearer hierarchy that can absorb future multi-action state groups.
- Preserve the control-surface boundary: this UI edits configuration and orchestration-facing data, but does not own runtime scheduling logic.
- Keep v1 intentionally narrow so the design can be implemented and shipped without speculative feature creep.

## Non-Goals

- Building a complete future-proof orchestration system with every possible rule or editor.
- Promoting 动作组 to top-level global reusable entities in v1.
- Introducing a mandatory third navigation level for action-group editing.
- Designing advanced scheduling systems such as weights, time windows, or complex trigger graphs.
- Expanding scope to include unrelated control-panel modules.

## Approved Product Direction

The approved direction is:

- manage by **状态组**, not by globally reusable 动作组
- keep the product externally **two-level**
- treat 动作组 as real editable entities inside the state-group page
- keep v1 focused on the minimum structure needed to land this redesign cleanly

This means the product should feel like:

- first choose a state group
- then inspect and edit the action groups belonging to that state group
- only reveal deeper detail when the user expands a specific action group

It should not feel like:

- a flat gallery of image slots
- a tool for building reusable action templates first and assigning them later
- a three-step drill-down where every action edit requires its own page

## Information Architecture

The `动作编辑` should use **two navigation levels with a 2.5-level editing model**.

### Level 1: State Group Overview

This is the entry page for the module.

It should present the full set of state groups as summary cards and help the user answer:

- what state groups currently exist
- what each state group is responsible for
- how many action groups live under each one
- whether the group appears fully configured or still incomplete

This page is for orientation and selection, not deep editing.

### Level 2: State Group Detail

Clicking a state group enters its detail page.

This page is the main editing surface. It should be divided into:

1. **State-group information and rules**
2. **Action-group management**

The state-group page should make it clear that the user is still editing one coherent state-group context, not navigating into a separate subsystem.

### 2.5-Level: Inline Action Group Editing

Action groups should appear inside the state-group page as **collapsible cards or rows**.

This is the key extensibility decision.

- 动作组 are important enough to have names, summaries, and structured editing.
- 动作组 are not yet important enough to justify a required third navigation level.

Collapsed state shows summary information. Expanded state reveals edit controls.

If action groups become much more complex in the future, the design may later add an optional dedicated detail page. That is a future escape hatch, not a v1 requirement.

## State Group Overview Page

The overview page should remain summary-first and low-noise, consistent with the current control-panel design direction.

Each state-group card should include:

- state-group name
- one-line description
- action-group count
- resource summary
- rule summary
- configuration health indicator
- primary entry action such as `进入动作编辑` or equivalent

### Suggested Initial State Groups

Based on the current slot set and orchestrator model, v1 should treat these as the visible state groups:

- `静息状态组`
- `自由活动状态组`
- `用户反馈状态组`
- `工作状态组`

This is a product-facing grouping. It does not require the runtime to immediately adopt a fully new internal state-machine architecture.

### Overview Card Intent

Each card should summarize, not expose a full editor.

For example:

- `静息状态组`: default return state, currently one default action group
- `自由活动状态组`: idle-triggered, randomly selects among several action groups, then returns to idle
- `用户反馈状态组`: interrupt-driven, can preempt other states, then returns to prior state
- `工作状态组`: reserved for externally triggered working behavior

The overview page succeeds if a user can understand the high-level orchestration structure before editing any detail.

## State Group Detail Page

Each state-group detail page should have two primary sections.

### A. State Group Information

This section should contain:

- state-group name
- description
- state-group type
- concise rule summary

V1 should keep this section mostly descriptive and configuration-light. The goal is to frame the action groups correctly, not to build a full rules engine.

### B. Action Group Management

This section is the working heart of the page.

It should show the list of action groups belonging to the current state group. Each action group should be a distinct card or row with a collapsed summary and an expanded edit view.

The list should make multiplicity obvious. That matters because the core reason for this redesign is that some state groups already contain multiple actions, and more state groups are expected to do so later.

## Action Group Card Design

### Collapsed State

The collapsed action-group card should expose only the information needed for scanning:

- action-group name
- thumbnail or recognizable resource preview
- duration
- action type
- status tag such as default / customized / incomplete

The collapsed state should help the user compare sibling action groups quickly without turning the page into a long form.

### Expanded State

The expanded card should reveal the v1 editing controls:

- action-group name
- image replacement
- duration setting
- action type selection
- preview area

This is enough to establish the product model while keeping v1 manageable.

## Data Mapping Direction

The current codebase stores this area as flat slots, but the new UI should project those slots into a state-group-first view model.

### Initial Mapping

V1 should map the existing slots approximately as follows:

- `idle` → `静息状态组 / 默认动作组`
- `rest-phone` → `自由活动状态组 / 动作组 1`
- `rest-tiptoe` → `自由活动状态组 / 动作组 2`
- `rest-popsicle` → `自由活动状态组 / 动作组 3`
- `feedback-head-pat` → `用户反馈状态组 / 动作组 1`
- `feedback-shy` → `用户反馈状态组 / 动作组 2`
- `working` → `工作状态组 / 默认动作组`

This mapping is sufficient for v1 because it lets the new UI reflect the intended orchestration model without requiring a full rewrite of the underlying runtime representation at the same time.

### Architectural Boundary

The control panel may create or consume a richer UI-facing grouping structure, but it must continue to respect existing boundaries:

- runtime scheduling still belongs outside the control surface
- preferences remain the persistence boundary
- appearance resolution remains the downstream image/asset boundary

The redesign is about presenting and editing the structure correctly, not moving orchestration logic into the UI.

## Required V1 Scope

The following items are **required** to make this redesign real.

### 1. Rename and Reframe the Module

- replace the `图片管理` naming in the standalone control panel with `动作编辑`
- update visible copy so the module is framed as orchestration-oriented rather than slot-oriented

### 2. Introduce a State-Group-First View Model

- derive a state-group overview from the current slot-based configuration
- represent action groups as explicit child items under each state group in the UI

### 3. Build the State Group Overview Page

- show all visible state groups
- show summary information for each group
- allow entry into a state-group detail view

### 4. Build the State Group Detail Page

- show state-group framing information
- show the list of action groups belonging to the state group

### 5. Support Basic Action Group Editing

V1 action-group editing must include:

- image replacement
- duration editing
- action-type selection

Even if only one action type exists today, the UI should still expose a structured field for it so the model does not collapse back into image-only thinking.

### 6. Preserve Persistence and Live Sync

- edits must still persist through the preferences layer
- edits must still propagate to the current pet behavior in the existing live-update path

## Optional UX Optimizations

The following items are valuable, but they are **not required** for the design to land successfully in v1:

- action-group sorting
- action-group duplication
- action-group enable/disable toggles
- richer completeness validation
- richer previews or interaction simulation
- more expressive rule editors
- a dedicated third-level action-group detail page

These should be kept visibly outside the required implementation scope unless they become necessary for feasibility.

## Progressive Disclosure Rules

This design depends on restraint.

- The overview page should summarize, not expose everything.
- The state-group detail page should frame the state first and edit the actions second.
- The action-group list should default to collapsed summaries.
- Advanced or future-facing capabilities should not be surfaced as if they were mandatory for v1.

This is how the design stays extensible without becoming heavy.

## UX Principles

- Prefer structure over density.
- Prefer summary before form fields.
- Prefer visible hierarchy over one long editor.
- Prefer a narrow first version over speculative flexibility.
- Make multiplicity visible where it already exists, especially for state groups with several action groups.

## Implementation Constraints

When translated into code, the design should respect the current repository shape:

- `src/pet-console-app.ts` remains the primary standalone control-panel entry surface.
- `src/pet-appearance.ts` remains the appearance-resolution layer rather than turning into orchestration UI code.
- `src/pet-preferences.ts` remains the persistence boundary.
- `src/pet-stage.ts` should only be updated if the duplicated embedded settings flow must stay in sync with the new naming or data representation.

If the implementation needs intermediate adapter types or a view-model layer, that is acceptable. The goal is to keep the product model clean without forcing an all-at-once rewrite of lower layers.

## Success Criteria

The redesign is successful if:

- the user no longer experiences this area as a flat image-slot manager
- the primary mental model is clearly `状态组 -> 动作组`
- the free-activity case with multiple action groups feels first-class rather than awkwardly flattened
- future multi-action state groups can be added without redesigning the page hierarchy again
- the first implementation remains intentionally small and does not absorb optional optimization work

## Summary

`动作编辑` v1 should be a **state-group-first orchestration editor inside the control panel**.

Externally it should remain a simple two-level experience. Internally it should represent action groups as structured sub-entities inside each state-group page. The design should deliberately stop at the point where the new product model becomes real: state-group overview, state-group detail, and basic action-group editing. Everything beyond that belongs to later optimization passes, not to the definition of success for this redesign.
