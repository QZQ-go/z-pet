# Architecture Roadmap

## Goal

This roadmap describes how `z-pet` should move from its current centralized orchestration model toward the documented architecture boundaries:

- Pet Runtime
- Control Surface
- AI Gateway

The main constraint is that current logic is still concentrated in `src/pet-app.ts`, so the roadmap should favor low-risk seam extraction over large rewrites.

## Phase 1: Stabilize the Current Boundary Language

Before major refactors, the project should align on the architectural vocabulary introduced in this folder.

Immediate outcome:

- the team shares one definition of runtime, control surface, and AI gateway
- future feature work can be discussed in terms of module ownership
- new code can stop deepening the current monolithic app wiring by accident

## Phase 2: Extract the Pet Runtime First

The first meaningful extraction should focus on behavior ownership, because this is the center of the product.

Priority work:

- move behavior decisions out of raw UI orchestration
- define a runtime-facing command/event contract
- expand beyond a hardcoded `idle` / `working` toggle toward a more expressive state model
- prepare for timed idle behavior and controlled action transitions

Why first:

- it establishes the stable core that all future shells and integrations will target
- it prevents menu and AI code from inventing their own pet-state shortcuts

## Phase 3: Cleanly Separate the Control Surface

Once runtime boundaries exist, control flows should stop reaching directly into behavior internals.

Priority work:

- isolate context menu and host interaction logic
- route user actions through explicit runtime commands
- separate preference workflows from behavior logic
- prepare for future menu bar and management panel additions

Why second:

- it reduces the pressure on `src/pet-app.ts`
- it gives the project room to add new UI surfaces without reworking the runtime every time

## Phase 4: Introduce the AI Gateway as a Dedicated Seam

AI integration should come after runtime and control boundaries are clear enough to receive it.

Priority work:

- define backend/provider abstraction
- normalize provider output into app-level intents
- connect AI state to the runtime through the same command or message contract used by other systems

Why third:

- it keeps provider complexity from leaking into early refactors
- it avoids coupling AI implementation details to a still-moving app core

## Suggested Extraction Order From `src/pet-app.ts`

1. Clarify and extract runtime-facing state and behavior rules
2. Reduce `src/pet-app.ts` to orchestration and control wiring
3. Separate control-entry concerns from runtime decisions
4. Introduce a formal command/message seam between modules
5. Add AI integration only through that seam

## Near-Term Non-Goals

To keep the roadmap focused, the following should remain out of scope for the first architecture pass:

- fully generalized animation editors
- large plugin ecosystems
- backend-specific AI coupling in UI code
- premature native shell proliferation before the runtime contract is stable

## Success Condition

This roadmap is succeeding when new features can answer three questions clearly:

1. Is this runtime behavior, control surface behavior, or AI gateway behavior?
2. What command or message crosses the boundary?
3. Does the change strengthen the architecture, or push more logic back into `src/pet-app.ts`?

If the team keeps using those questions, the current prototype can evolve into a cleaner long-lived architecture without a disruptive rewrite.
