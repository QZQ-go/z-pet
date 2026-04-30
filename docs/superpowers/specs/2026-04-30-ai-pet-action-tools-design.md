# AI Pet Action Tools Design

## Goal

Add the first internal AI action tool slice now that AI chat is connected: model output can become a provider-neutral `PetActionIntent`, then a local dispatcher decides whether it may become a controlled pet expression request.

## Scope

This slice implements the application contract and dispatch decision layer only. It does not add MCP, OpenClaw, system tools, file access, native window commands, or provider-specific tool payloads outside AI Gateway.

## Architecture

- `src/ai/ai-chat-events.ts` owns the public app-level event shape: `PetActionIntent` and `pet-action-suggested`.
- `src/ai/ai-gateway.ts` may emit `pet-action-suggested` from safe structured/classifier-style text cues, while preserving existing text and emotion events.
- `src/pet-action-dispatcher.ts` owns allowlist, validation, cooldown-friendly structured results, and fallback-to-emotion decisions.
- `src/pet-chat-app.ts` and `src/pet-chat-bootstrap.ts` forward action suggestions through host callbacks instead of turning them into chat messages.

## Initial Action Tokens

The first allowlist is deliberately small and maps onto existing runtime-safe expressions:

- `feedback-head-pat`
- `feedback-shy`
- `rest-phone`
- `rest-tiptoe`
- `rest-popsicle`

Unknown or malformed actions must be rejected or degraded to `fallbackEmotion`; no path may pass provider raw JSON, tool call ids, API keys, DOM selectors, Tauri command names, file paths, or asset paths downstream.

## Data Flow

```text
AI Gateway
  -> AiChatEvent("pet-action-suggested", intent)
  -> Chat app callback / host bridge
  -> Pet Action Dispatcher
  -> accepted action token OR fallback emotion OR rejected result
  -> later runtime host integration
```

## Tests

- Event factory creates provider-neutral `pet-action-suggested` without provider raw fields.
- Gateway emits an action suggestion for assistant replies with existing low-risk cues.
- Chat app and bootstrap forward action suggestions without adding visible chat messages.
- Dispatcher accepts allowlisted action tokens, falls back when unavailable, and rejects malformed/unknown input.
