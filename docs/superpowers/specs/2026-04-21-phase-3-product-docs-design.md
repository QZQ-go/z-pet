# Phase 3 Product Docs Design

## Background

The repository has already completed the first two documentation-taxonomy steps:

- phase 1 established `docs/product/`, `docs/architecture/`, `docs/design/`, and `docs/superpowers/` as distinct lanes
- phase 2 moved `pet-scheduler-design.md`, `pet-orchestrator-design.md`, and `pet-image-manager-design.md` into `docs/architecture/`

That means the taxonomy now has the right long-term shape, but the new `docs/product/` lane is still mostly an empty shell with an index and a list of planned canonical docs. The durable product thread for the desktop pet terminal still primarily lives in historical specs under `docs/superpowers/specs/`, especially:

- `2026-04-15-desktop-pet-terminal-design.md`
- `2026-04-16-terminal-library-only-replacement-design.md`
- `2026-04-17-terminal-picker-production-design.md`
- `2026-04-20-terminal-flat-action-groups-design.md`
- `2026-04-21-terminal-applied-action-refactor-design.md`

Those specs collectively define a stable product direction:

- the terminal is the default heavy authoring surface
- action groups are the primary editable objects
- state groups remain important, but mostly as context and explanation
- image replacement should happen through a lightweight picker flow
- applied actions should be presented as real user-facing selections rather than compatibility placeholders

The next step is therefore not more taxonomy work. The next step is to **promote the durable product conclusions** from that spec chain into a small set of canonical `docs/product/` documents.

## Goal

Create the first real canonical product-doc set under `docs/product/` for the desktop pet terminal / free-authoring thread.

This phase should land a **minimal closed set of three product docs**:

1. `desktop-pet-terminal-overview.md`
2. `desktop-pet-authoring-model.md`
3. `desktop-pet-asset-authoring-flow.md`

Together, these docs should give a future reader one stable place to understand:

- why the terminal exists
- what object model the user edits there
- how the core asset-editing flow works

## Why a Three-Doc Set Is the Right Scope

The current product thread naturally breaks into three different kinds of user-facing truth.

### 1. Surface positioning

The reader needs a document that explains why the terminal exists and why it is the default long-lived editing surface.

### 2. Editing model

The reader needs a document that explains what the user is editing: action groups, state-group context, selected applied actions, and default versus customized state.

### 3. Core editing flow

The reader needs a document that explains the most important product interaction path: replacing assets from action-group cards through the lightweight picker flow.

Trying to compress all three into one doc would recreate the current problem: product positioning, object model, and detailed flow rules would blur together. Splitting them into these three docs keeps each one understandable and durable.

## Non-Goals

- Writing a future roadmap doc in this phase
- Rewriting the historical `docs/superpowers/specs/` files
- Moving runtime or persistence details from `docs/architecture/` into product docs
- Capturing every future animation / trigger editor idea in canonical product language yet
- Renaming files or restructuring the docs tree again

## Proposed Canonical Product Docs

### 1. `docs/product/desktop-pet-terminal-overview.md`

This document should answer the top-level product questions:

- what `桌宠终端` is
- why it exists
- why it is the default heavy authoring / settings surface
- how it relates to the main pet window, right-click menu, and temporary edit states
- what the terminal currently includes at a high level

#### Required content

- product purpose of the terminal
- terminal as the stable long-stay editing surface
- relationship to `Settings` and control-surface entry points
- current major terminal sections or responsibilities, described at a product level
- clear current scope versus non-scope language

#### Must not include

- runtime ownership details better explained in `docs/architecture/control-surface.md` or `preferences-state.md`
- low-level UI layout rules that belong in `docs/design/control-console-ui-design.md`
- implementation-file references except where a boundary relationship needs naming

### 2. `docs/product/desktop-pet-authoring-model.md`

This document should answer the product-model questions:

- what object the user thinks they are editing
- how action groups, state-group context, and applied actions relate
- why the terminal is action-group-first rather than state-group-first
- what “default”, “customized”, and “selected action” mean in user-facing terms

#### Required content

- action groups as the primary editable units
- state groups as contextual labels / explanations rather than primary containers
- applied actions as real user-facing behavior selections
- distinction between default configuration and customized overrides
- explicit clarification that product language is intentionally simpler than runtime internals

#### Must not include

- persistence-field details such as exact JSON keys, migration mechanics, or sanitize logic
- runtime orchestration contracts that belong in `docs/architecture/pet-orchestrator-design.md`

### 3. `docs/product/desktop-pet-asset-authoring-flow.md`

This document should answer the core user-flow questions:

- how the user replaces an action-group asset
- how the lightweight picker behaves
- what immediate apply means
- how preview / restore-default / failure behavior should feel from the user’s perspective

#### Required content

- entry from the flat action-group card
- picker as a focused local flow, not a full gallery transition
- hover-preview and immediate-apply behavior
- post-apply return to the updated card context
- restore-default expectations
- lightweight failure handling expectations in user terms

#### Must not include

- CSS treatment, visual token language, or floating-glass styling specifics that belong in design docs
- low-level ownership rules such as which source file holds picker state

## Information Boundaries Between the Three Docs

The docs should be related, but not redundant.

### `desktop-pet-terminal-overview.md`

Answers: **Why this surface exists and where it sits in the product.**

### `desktop-pet-authoring-model.md`

Answers: **What the user is editing once they are inside the terminal.**

### `desktop-pet-asset-authoring-flow.md`

Answers: **How the most important asset-editing task works end to end.**

Each doc should link to the other two, but each must remain understandable on its own.

## Source Material Mapping

The canonical docs should promote durable conclusions from the historical spec chain as follows.

### For `desktop-pet-terminal-overview.md`

Primary sources:

- `docs/architecture/control-surface.md`
- `docs/superpowers/specs/2026-04-15-desktop-pet-terminal-design.md`
- `docs/superpowers/specs/2026-04-20-terminal-flat-action-groups-design.md`

Durable conclusions to promote:

- terminal is the primary heavy editing surface
- terminal should be summary-first and low-noise
- terminal should land directly in the actionable editing view, not a nested hierarchy

### For `desktop-pet-authoring-model.md`

Primary sources:

- `docs/superpowers/specs/2026-04-20-terminal-flat-action-groups-design.md`
- `docs/superpowers/specs/2026-04-21-terminal-applied-action-refactor-design.md`

Durable conclusions to promote:

- action groups are the primary product objects
- state groups remain contextual metadata
- selected applied action is real user-facing truth, not compatibility wording

### For `desktop-pet-asset-authoring-flow.md`

Primary sources:

- `docs/superpowers/specs/2026-04-16-terminal-library-only-replacement-design.md`
- `docs/superpowers/specs/2026-04-17-terminal-picker-production-design.md`
- `docs/superpowers/specs/2026-04-20-terminal-flat-action-groups-design.md`

Durable conclusions to promote:

- entry begins from flat action-group cards
- picker is lightweight and local to the current task
- hover-preview and immediate apply are core behavior
- the flow should return to the updated action-card context after apply

## Writing Style Requirements

All three docs should follow the product-lane standard already defined in `docs/product/INDEX.md`:

- user-facing language first
- stable product meaning before implementation detail
- current scope and non-scope stated explicitly
- no leaking of runtime internals unless required for user understanding

The documents should read as durable product references, not as implementation proposals.

## Cross-Linking Requirements

When these three docs are added, the following updates should happen in the same change:

- update `docs/product/INDEX.md` so the “planned canonical docs” become real index entries
- ensure each new product doc links to the other two where relevant
- keep the historical `docs/superpowers/specs/` files as reference sources, not as the top-level reading order

## Success Criteria

Phase 3 is successful when:

- a new reader can understand the terminal’s product purpose without reading historical specs first
- a reader can understand the terminal’s object model without going through runtime-architecture docs first
- a reader can understand the asset replacement flow without reading implementation files or picker design specs first
- `docs/product/INDEX.md` stops reading like a promise and starts reading like a real product entry point

## Summary

Phase 3 should not try to write every possible future product doc. It should land the smallest durable set that makes the desktop pet terminal / free-authoring thread real inside `docs/product/`.

That smallest durable set is:

- `desktop-pet-terminal-overview.md`
- `desktop-pet-authoring-model.md`
- `desktop-pet-asset-authoring-flow.md`

These three docs cover surface positioning, editing model, and core asset-editing flow. Together they convert the current terminal product story from a historical spec chain into a canonical product lane.
