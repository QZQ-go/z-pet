# z-pet Architecture Overview

## Purpose

`z-pet` is a Tauri desktop pet project built around a specific product idea: the pet is not a traditional frame-by-frame animated mascot, but a 2D character system that uses single-image pseudo-animation and controlled state transitions to feel alive.

This matters because the project is trying to preserve three advantages at the same time:

- low runtime cost compared with 3D or frame-heavy animation
- flexible user customization through static transparent image assets
- future AI-driven behavior without binding the entire app to one backend or one interface style

The architecture should therefore treat the desktop pet as a long-lived runtime that reacts to explicit messages, rather than as a bundle of ad hoc UI interactions.

## Current State

At the moment, most runtime and UI orchestration is still concentrated in `src/pet-app.ts`.

Observed supporting modules already hint at future boundaries:

- `src/pet-stage.ts` renders the pet stage and related UI
- `src/pet-state.ts` holds the current pet mode model
- `src/pet-window.ts` wraps window-level behavior
- `src/pet-preferences.ts` handles persisted pet preferences
- `src/pet-hit-test.ts` handles alpha-based interaction rules

This means the codebase already contains the raw pieces of the architecture, but not yet the final separation of responsibilities.

## Target Architecture

The project should grow around three primary modules:

1. **Pet Runtime**
2. **Control Surface**
3. **AI Gateway**

These modules should communicate through explicit commands, events, or message objects instead of direct cross-module mutation.

### Dependency Rules

- The **Control Surface** may request behavior changes from the **Pet Runtime**, but should not directly manipulate render internals or asset switching logic.
- The **AI Gateway** may emit intents or behavior hints into the app, but should not directly own DOM updates, stage rendering, or window operations.
- The **Pet Runtime** should be the single module that decides what the pet is currently expressing, showing, or transitioning into.

In short: **inputs come from outside, behavior is decided in the runtime, and rendering/control layers stay replaceable.**

## Module Summaries

### Pet Runtime

Owns the pet's internal behavior model:

- pet mode and action state
- pseudo-animation selection
- image-set switching
- timed idle behavior
- reaction to explicit external messages

See `docs/architecture/pet-runtime.md`.

### Control Surface

Owns the ways users or the host environment control the pet:

- right-click menu
- future menu bar integration
- future management panel
- preferences entry points
- command dispatch into the runtime

See `docs/architecture/control-surface.md`.

### AI Gateway

Owns future AI-facing integration boundaries:

- provider connection and backend abstraction
- normalization of AI responses into app-level intents
- mapping AI state into pet-facing signals

See `docs/architecture/ai-gateway.md`.

## Design Principles

### 1. 2D First

The project is intentionally optimized for 2D character assets, not 3D simulation. The architecture should make single-image character packs a first-class concept.

### 2. Pseudo-Animation Over Frame Animation

The pet should feel expressive through lightweight transforms, small motions, and controlled transitions, rather than requiring large frame sequences.

### 3. Message-Driven Behavior

Behavior changes should be driven by explicit requests such as "enter working", "return idle", or "play transition", not by scattered UI code directly swapping assets.

### 4. Replaceable Integrations

Future AI, control surfaces, and host integrations should be swappable without forcing a rewrite of the pet behavior core.

## Documentation Map

- `docs/architecture/overview.md`
- `docs/architecture/pet-runtime.md`
- `docs/architecture/control-surface.md`
- `docs/architecture/ai-gateway.md`
- `docs/architecture/roadmap.md`

## Near-Term Goal

The immediate goal is not to build every subsystem at once. It is to use these boundaries to guide the next refactors so that current logic in `src/pet-app.ts` can be extracted into clearer runtime, control, and integration seams over time.
