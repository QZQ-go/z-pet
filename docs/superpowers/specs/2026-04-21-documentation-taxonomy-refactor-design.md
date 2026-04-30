# Documentation Taxonomy Refactor Design

## Background

The current `docs/` tree already contains useful long-lived material, but the taxonomy has drifted. `docs/architecture/` is fairly disciplined and clearly scoped to system boundaries. `docs/design/` is more overloaded: it contains genuine UI / interaction references such as `control-console-ui-design.md` and `context-menu-ui-design.md`, but it also contains long-lived behavioral boundary documents such as `pet-scheduler-design.md`, `pet-orchestrator-design.md`, and `pet-image-manager-design.md`.

At the same time, the product direction for the desktop pet action editor has become real through a chain of agent-authored specs in `docs/superpowers/specs/`, especially:

- `2026-04-15-desktop-pet-action-editor-design.md`
- `2026-04-16-action-editor-library-only-replacement-design.md`
- `2026-04-17-action-editor-picker-production-design.md`
- `2026-04-20-action-editor-flat-action-groups-design.md`
- `2026-04-21-action-editor-applied-action-refactor-design.md`

Those documents collectively describe a real product thread: the desktop pet action editor as the user’s long-lived authoring surface for customizing and orchestrating the pet. However, that thread does not yet have a stable canonical home in the long-term docs tree. It currently lives as a historical spec stream rather than as a maintained product source of truth.

The result is a mixed documentation model:

- some architecture docs are clearly architecture docs
- some “design” docs are actually runtime / domain architecture docs
- some product requirements live only in `docs/superpowers/specs/`
- the mainline product story of “freely editing and orchestrating the desktop pet” is visible only if the reader manually reconstructs it from multiple files

This refactor is therefore about **taxonomy and source-of-truth discipline**, not about rewriting every document at once.

## Goals

- Separate long-lived docs into clearer lanes: product, architecture, and design.
- Make `design` mean visual / interaction design rather than a catch-all for every kind of “planned structure”.
- Give the desktop pet action editor / free-authoring direction a canonical long-lived product home.
- Preserve historical value from `docs/superpowers/specs/` without forcing that directory to carry long-term source-of-truth responsibility.
- Reduce future ambiguity about where new docs should be written.

## Non-Goals

- Rewriting all existing documents in one pass.
- Deleting historical `docs/superpowers/specs/` files.
- Changing runtime, persistence, or console implementation in this step.
- Turning the docs tree into a rigid framework before the core taxonomy is stable.

## Current-State Diagnosis

### 1. `docs/architecture/` is already a stable lane

`docs/architecture/INDEX.md` clearly defines this directory as the home for core architecture ideas and their code locations. The files under it already match that purpose well:

- `overview.md`
- `pet-runtime.md`
- `preferences-state.md`
- `control-surface.md`
- `ai-gateway.md`

This directory does not need a conceptual reset. It needs to remain the stable home for system boundaries and code-map style architecture docs.

### 2. `docs/design/` currently mixes visual design with domain architecture

`docs/design/INDEX.md` explicitly tries to describe the directory as “组件级设计规范”, but the contents split into two different classes:

**True visual / interaction design docs**

- `DESIGN.md`
- `desktop-pet-ui-design.md`
- `control-console-ui-design.md`
- `context-menu-ui-design.md`
- `resize-bottom-toolbar-design.md`

**Behavioral / domain-boundary docs that are closer to architecture**

- `pet-scheduler-design.md`
- `pet-orchestrator-design.md`
- `pet-image-manager-design.md`

Those latter three do not primarily define visuals or interaction patterns. They define responsibilities, timing boundaries, semantic outputs, and layer contracts. That makes them better fits for the architecture lane.

### 3. `docs/superpowers/specs/` currently carries a real product stream

The action editor specs are no longer just disposable implementation prompts. They define:

- the action editor’s information architecture
- action-group editing structure
- asset replacement flow
- applied-action editing model
- the control-surface role of the action editor as the heavy authoring surface

That means the repo already has a product thread for desktop pet authoring, but it lacks a stable promoted destination in the long-term docs tree.

## Target Taxonomy

The long-term docs tree should be organized into four clearly different roles.

### 1. `docs/product/`

This becomes the canonical home for **user-facing product behavior, information architecture, authoring workflows, and scope decisions**.

This lane answers questions like:

- What is the desktop pet action editor for?
- What can the user customize today?
- How are state groups, action groups, and applied actions exposed in product language?
- Which flows belong in v1 versus later phases?
- Which surface is the default long-lived authoring entry?

This directory should hold the durable version of product decisions that are currently scattered across action editor specs.

### 2. `docs/architecture/`

This remains the canonical home for **stable technical boundaries, responsibilities, data flow, storage boundaries, and code locations**.

This lane answers questions like:

- Which layer owns trigger timing?
- Which layer owns action orchestration?
- Which layer persists action editor settings?
- Which files implement the current boundary?

This directory should absorb any current “design” docs whose real job is to describe runtime / domain architecture.

### 3. `docs/design/`

This becomes the canonical home for **visual language, UI behavior, layout direction, and interaction design references**.

This lane answers questions like:

- What visual language does the control console follow?
- How should the context menu behave and feel?
- What UI rules define the pet card or toolbar?

The key rule is simple: if a document is not primarily about visuals or interaction, it should not live here.

### 4. `docs/superpowers/`

This directory remains the home for **historical working specs, plans, and generated design traces**.

It should keep its current role:

- useful for history and traceability
- useful for implementation archaeology
- not the default long-term source of truth unless a doc is explicitly promoted elsewhere

## Migration Rules

The refactor should follow these stable rules.

### Rule A: promote, do not erase

When a `docs/superpowers/specs/` doc becomes durable product knowledge, promote its lasting conclusions into `docs/product/` rather than deleting the original spec.

### Rule B: classify by primary job, not filename habit

Documents should be placed based on what they primarily explain:

- user-facing capability and workflow -> `product`
- technical ownership and layer boundaries -> `architecture`
- visual and interaction behavior -> `design`

### Rule C: keep indexes strict

Each long-lived directory should have an index that states:

- what belongs here
- what does not belong here
- suggested reading order
- promotion rules if content often starts elsewhere

## Proposed Migration Map

The following map is the recommended first-pass reclassification.

| Current file | Current role | Target bucket | Action | Rationale |
| --- | --- | --- | --- | --- |
| `docs/architecture/overview.md` | architecture | `architecture` | keep | already matches system-overview role |
| `docs/architecture/runtime/pet-runtime.md` | architecture | `architecture` | keep | already describes runtime boundary |
| `docs/architecture/state/preferences-state.md` | architecture | `architecture` | keep | already defines persistence/shared-state boundary |
| `docs/architecture/state/control-surface.md` | architecture | `architecture` | keep | already defines entry-surface boundary |
| `docs/architecture/ai/ai-gateway.md` | architecture | `architecture` | keep | already defines future extension boundary |
| `docs/design/DESIGN.md` | visual language | `design` | keep | canonical visual reference |
| `docs/design/desktop-pet-ui-design.md` | visual / interaction design | `design` | keep | UI-facing card behavior and presentation |
| `docs/design/control-console-ui-design.md` | visual / interaction design | `design` | keep | console visual language reference |
| `docs/design/context-menu-ui-design.md` | visual / interaction design | `design` | keep | menu UI behavior and presentation |
| `docs/design/resize-bottom-toolbar-design.md` | visual / interaction design | `design` | keep | UI-level surface guidance |
| `docs/design/pet-scheduler-design.md` | runtime timing / eligibility boundary | `architecture` | migrate | defines scheduling responsibilities, not visual design |
| `docs/design/pet-orchestrator-design.md` | runtime behavior semantics | `architecture` | migrate | defines orchestration contracts and transitions |
| `docs/design/pet-image-manager-design.md` | resource / appearance boundary | `architecture` | migrate | defines semantic-slot and asset-resolution architecture |
| `docs/superpowers/specs/2026-04-15-desktop-pet-action-editor-design.md` | product spec precursor | `product` | promote summary | durable source for action editor purpose and action-group editing direction |
| `docs/superpowers/specs/2026-04-16-action-editor-library-only-replacement-design.md` | product flow precursor | `product` | promote summary | durable source for asset replacement constraints |
| `docs/superpowers/specs/2026-04-17-action-editor-picker-production-design.md` | product flow precursor | `product` | promote summary | durable source for picker flow details |
| `docs/superpowers/specs/2026-04-20-action-editor-flat-action-groups-design.md` | current action editor product direction | `product` | promote summary | latest product IA for action-group-first action editor |
| `docs/superpowers/specs/2026-04-21-action-editor-applied-action-refactor-design.md` | current action editor editing model | `product` + `architecture` | split and promote | product meaning belongs in product docs, persistence/runtime alignment belongs in architecture docs |

## Recommended Canonical Product Docs

To make the “desktop pet action editor as free authoring entry” thread explicit, the repo should create a small set of canonical product docs under `docs/product/`.

### 1. `docs/product/desktop-pet-action-editor-overview.md`

This should become the main answer to:

- why the action editor exists
- why it is the default heavy authoring surface
- what role it plays relative to the main pet window and right-click menu
- what the current action editor module includes

It should absorb the durable product framing currently spread across `control-surface.md` and the action editor spec chain.

### 2. `docs/product/桌宠编辑模型.md`

This should become the canonical product-language explanation of:

- state groups
- action groups
- applied actions
- customized versus default assets
- what the user is actually editing when they use the action editor

This is the missing bridge between the action editor UI specs and the runtime architecture docs.

### 3. `docs/product/桌宠素材编辑流程.md`

This should define the stable user-facing asset-editing flow:

- direct entry from action editor action cards
- library-first replacement
- picker behavior
- live preview / immediate apply expectations
- restore-default expectations

This doc should absorb the durable conclusions from the library-only replacement and picker specs.

### 4. `docs/product/desktop-pet-authoring-roadmap.md` *(optional but recommended)*

If the product thread continues expanding, this doc should separate:

- current required scope
- deferred scope
- future advanced authoring ideas such as richer action authoring, deeper animation editing, or more expressive trigger controls

This prevents future specs from mixing near-term product truth with speculative long-range ideas.

## Why This Must Become a Mainline Product Thread

The repository has already crossed the threshold where this is no longer a side-module cleanup.

The action editor now carries the project’s most important user-authoring responsibilities:

- editing action-group assets
- editing applied action selection
- exposing long-lived customization state
- acting as the heavy settings / authoring surface behind `Settings`

That means “freely editing and orchestrating the desktop pet” is not merely an implementation detail inside the console. It is a product mainline. If it is left only inside historical specs and implementation files, future work will keep rediscovering the same intent indirectly.

The stable documentation model should therefore treat desktop pet authoring as a first-class product thread, not as a pile of adjacent specs.

## Phased Rollout

The refactor should be executed in three small phases.

### Phase 1: taxonomy stabilization

- add `docs/product/`
- add a `docs/product/INDEX.md`
- update `docs/README.md` to explain the new lane
- tighten `docs/design/INDEX.md` so it clearly means visual / interaction design only

### Phase 2: architecture cleanup

- migrate `pet-scheduler-design.md`, `pet-orchestrator-design.md`, and `pet-image-manager-design.md` into `docs/architecture/`
- update both indexes so readers do not keep learning the wrong taxonomy
- keep redirects or note prior paths if needed during transition

### Phase 3: product promotion

- create the canonical `docs/product/` docs for action editor / authoring
- promote durable decisions from the action editor spec chain into those docs
- keep the original `docs/superpowers/specs/` files as historical references

## Maintenance Rules After Refactor

After the taxonomy is in place, future docs should follow these rules:

1. **Product decisions** go to `docs/product/`.
2. **Technical boundaries** go to `docs/architecture/`.
3. **Visual and interaction rules** go to `docs/design/`.
4. **Generated specs and implementation plans** stay in `docs/superpowers/` unless explicitly promoted.
5. Any new long-lived module should decide its source-of-truth lane before more than one spec is written about it.

## Success Criteria

This refactor is successful when:

- a new contributor can tell where product truth, architecture truth, and visual truth live without reading multiple indexes first
- `docs/design/` no longer carries docs whose primary content is runtime or domain architecture
- the action editor / free-authoring direction has a canonical long-lived product home
- `docs/superpowers/specs/` remains valuable as history without being mistaken for the only source of truth

## Summary

The right long-term shape for this repository is:

- `docs/product/` for product behavior and authoring workflows
- `docs/architecture/` for technical boundaries and code-map truth
- `docs/design/` for visual and interaction guidance
- `docs/superpowers/` for historical generated specs and plans

The most important promotion in that refactor is the desktop pet action editor / free-authoring thread. That work has already become central enough that it needs a maintained product home, not just a chain of implementation-era design specs.
