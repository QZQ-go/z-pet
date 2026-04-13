# Pet Runtime Boundary

## Responsibility

The Pet Runtime is the module that decides what the pet is doing, how it should look, and when it should transition between visible behaviors.

It should become the single source of truth for:

- pet mode, such as `idle` and `working`
- action-level behavior, such as breathing, swaying, flipping, or other lightweight pseudo-animations
- which asset set is active for the current mode
- timing rules for random idle behavior and automatic return behavior
- translation of external messages into internal runtime state changes

If another part of the system wants the pet to behave differently, it should ask the runtime through an explicit command or message.

## Why This Module Exists

Today, the project already has the beginnings of a runtime model, but the logic is still distributed through UI orchestration code.

Current relevant files:

- `src/pet-app.ts`
- `src/pet-stage.ts`
- `src/pet-state.ts`
- `src/pet-hit-test.ts`

The architecture direction is to make the runtime a real domain module instead of leaving behavior decisions embedded in app wiring.

## What the Runtime Owns

### Behavior State

The runtime owns the pet's current behavior-facing state, including:

- current mode
- current visible action
- current transition in progress
- current active asset pack or image pair
- runtime timers for delayed or random behavior

This should evolve beyond the current simple `idle` / `working` model when the product needs it, but the ownership boundary should remain here.

### Pseudo-Animation Model

The project vision depends on making static images feel alive without heavy frame animation. The runtime should therefore own the semantic animation layer, such as:

- idle breathing
- subtle sway or bounce
- card-flip style transitions between forms
- one-shot reaction actions triggered by app events

The runtime decides **which behavior is active**. Rendering details can still be implemented elsewhere, but runtime decides intent and timing.

### Message-Driven State Changes

The runtime should accept explicit external requests, for example:

- `SetMode(idle)`
- `SetMode(working)`
- `PlayAction(flip-to-working)`
- `ResumeIdle(randomized)`
- `ApplyBehaviorHint(chatting)`

The exact type system can evolve later. What matters is the rule: external systems ask for behavior through a stable runtime-facing contract.

## What the Runtime Does Not Own

The runtime should not own:

- right-click menu presentation
- future menu bar UI
- management panel UI
- direct window API control
- backend/provider logic for AI services
- persistence UX decisions

It may expose state that those systems consume, but it should not become a host UI dumping ground.

## Current Code Mapping

### `src/pet-state.ts`

This is the clearest seed of the runtime model today. It currently represents a small pet mode model and should remain part of runtime concerns.

### `src/pet-stage.ts`

This file currently renders the stage. It should remain a rendering-oriented layer, but the data it renders should increasingly come from runtime-controlled state.

### `src/pet-hit-test.ts`

Hit testing is tied to visible pet shape and interaction behavior. It is closely related to runtime representation, though not necessarily to high-level mode logic.

### `src/pet-app.ts`

This file currently mixes runtime decisions with UI and host orchestration. Over time, runtime-specific behavior decisions should be extracted out of it.

## Inbound and Outbound Contract

### Inbound

The runtime should accept commands or messages from:

- control UI
- future AI systems
- host integrations
- scheduled timers

### Outbound

The runtime should expose state or events such as:

- current mode changed
- action started
- action finished
- return-to-idle scheduled
- current visual state snapshot

That outbound interface is what lets control and AI layers remain loosely coupled.

## Future Direction

This module is the architectural center of the product. If the project succeeds at making the pet a reusable runtime that responds to messages, then menu systems, management panels, and AI backends can all evolve independently around it.
