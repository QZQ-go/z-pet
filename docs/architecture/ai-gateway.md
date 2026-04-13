# AI Gateway Boundary

## Responsibility

The AI Gateway is the future integration layer between external AI systems and the desktop pet application.

Its purpose is to let the project adopt different AI backends without coupling the rest of the app to one provider, one protocol, or one deployment model.

This layer may eventually talk to:

- OpenClaw or a similar external agent runtime
- a self-hosted backend
- a local model orchestration layer
- future provider adapters

## Why This Module Exists

The project direction is not just “show a pet on screen.” It is to build a desktop pet that can eventually behave like an AI agent interface with personality and reactive state.

That means the architecture needs a boundary where AI-specific concerns can live without leaking into stage rendering or window control.

There is no dedicated AI module in the codebase yet. This document exists to reserve and define that future seam before implementation starts.

## What the AI Gateway Owns

### Provider Abstraction

The gateway owns how the app communicates with a backend or agent system, including:

- provider connection details
- request and response normalization
- adapter-specific quirks
- retry and transport-level failure handling

### Intent Normalization

The gateway should translate AI outputs into app-level signals that the rest of the application can understand.

Examples:

- `busy`
- `responding`
- `response-finished`
- `mood-changed`
- `action-hint`
- `switch-to-working`

This keeps the rest of the app from depending on raw backend payloads.

### Integration Contract With the Pet System

The gateway should not be responsible for deciding visual implementation details. Instead, it should emit high-level intents or messages that other modules consume.

For example:

- AI starts a task → emit a working-state intent
- AI finishes a task → emit a return-to-idle intent
- AI detects a conversational tone → emit a mood or action hint

## What the AI Gateway Does Not Own

The AI Gateway should not directly own:

- DOM mutation
- stage rendering
- menu presentation
- window movement or interactivity
- direct pet asset swapping in UI code

In other words, AI should influence the pet through runtime-facing messages, not by reaching into frontend internals.

## Relationship to Product Direction

Your original product direction strongly implies that AI state should feel embodied through the pet, but not fused to the rendering layer.

That means the gateway should produce behavior-facing signals such as:

- work has started
- chat is active
- the pet should look attentive
- the pet should return to a calm idle loop

The Pet Runtime then decides how those signals appear in motion, transition, and assets.

## Future Direction

This module should make it possible to support different backends over time:

- begin with one adapter
- replace or add adapters later
- keep the pet behavior contract stable

If this boundary is held cleanly, the project can evolve its AI stack without rewriting control surface or runtime code.
