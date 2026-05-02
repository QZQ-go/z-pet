# OpenAI-Compatible Pet Action Tool Calling Design

## Goal

Add the first provider-native function/tool calling slice for AI-driven pet actions by supporting OpenAI-compatible Responses API tool calls and normalizing them into `PetActionIntent`.

## Scope

This slice only targets the current default `openai-compatible` Tauri-native chat path. It does not add Anthropic, Gemini, OpenRouter, MCP, OpenClaw, tool result loops, permission UI, or arbitrary runtime control.

## Architecture

The existing boundary stays intact:

```text
OpenAI-compatible Responses API
  -> src-tauri/src/lib.rs
  -> src/ai/ai-tauri-text-chat-runner.ts
  -> src/ai/ai-gateway.ts
  -> AiChatEvent / PetActionIntent
  -> Pet Action Dispatcher
  -> Runtime bridge
```

Rust remains the native credential and OpenAI Responses execution boundary. It may parse provider-specific Responses payloads, but it must only return application-level text and sanitized pet action suggestions to TypeScript. TypeScript remains the gateway boundary that adds conversation and suite context, emits `pet-action-suggested`, and keeps the current classifier as fallback.

## Tool Contract

The first tool is `suggest_pet_action`. Its arguments are limited to semantic fields that already exist in `PetActionIntent`:

- `actionToken`
- `emotion`
- `intensity`
- `fallbackEmotion`
- `durationHintMs`
- `interruptPolicy`
- `confidence`

The tool must not expose DOM selectors, CSS names, local paths, Tauri commands, provider raw JSON, credentials, or action-group mutation payloads.

## Runtime Behavior

When the provider returns text and a valid tool call, the chat stream should emit text events and a `pet-action-suggested` event with `source: "llm-tool-call"`. If the provider returns no valid tool call, existing assistant-reply classifier behavior remains the fallback. If tool arguments are malformed, the invalid tool call is ignored and chat text still completes normally.

## Files

- `src/ai/ai-gateway.ts`: widen runner output from string-only deltas to text chunks plus normalized action suggestions.
- `src/ai/ai-tauri-text-chat-runner.ts`: parse native structured response and yield text/action chunks.
- `src/ai/ai-tauri-text-chat-runner.test.ts`: verify native result parsing and key redaction.
- `src/ai/ai-gateway.test.ts`: verify tool-call action events and classifier fallback order.
- `src-tauri/src/lib.rs`: add Responses `tools`, parse function calls from non-stream and SSE response bodies, and return structured chat output.

## Testing

Use TDD. Add failing tests before production changes:

1. Gateway emits `source: "llm-tool-call"` from runner action chunks.
2. Tauri runner accepts structured native output and does not leak API keys or raw tool payloads.
3. Rust Responses request contains `suggest_pet_action` tool schema.
4. Rust extracts valid `suggest_pet_action` arguments from Responses output or stream events.
5. Existing classifier tests still pass when no tool action exists.

## Non-goals

- No multi-provider tool calling abstraction beyond what the TypeScript chunk type needs.
- No MCP server or adapter.
- No direct runtime execution from provider output.
- No new user-facing tool permission UI.
- No mutation of pet suite, action group settings, assets, or local files.

## Approval Notes

The implementation proceeds with the OpenAI-compatible-first approach selected in chat. No git commit is created unless explicitly requested.
