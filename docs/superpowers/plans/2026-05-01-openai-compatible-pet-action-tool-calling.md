# OpenAI-Compatible Pet Action Tool Calling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add OpenAI-compatible Responses API `suggest_pet_action` tool calling and normalize it into `PetActionIntent` events.

**Architecture:** Rust owns OpenAI Responses request/response parsing and returns sanitized text plus action suggestions. TypeScript runner yields text/action chunks, and `AI Gateway` emits `pet-action-suggested` with `source: "llm-tool-call"` while retaining classifier fallback.

**Tech Stack:** TypeScript, Vitest, Rust, Tauri command, OpenAI Responses API-compatible JSON/SSE parsing.

---

### Task 1: Gateway action chunks

**Files:**
- Modify: `src/ai/ai-gateway.test.ts`
- Modify: `src/ai/ai-gateway.ts`

- [ ] **Step 1: Write failing gateway test**

Add a test where `AiTextStreamRunner` yields a text chunk and a pet action chunk. Expect `pet-action-suggested` with `source: "llm-tool-call"`, current `conversationId`, and current `suiteId`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/ai/ai-gateway.test.ts`

Expected: TypeScript compile/test failure because the runner only supports string chunks.

- [ ] **Step 3: Implement minimal gateway chunk support**

Add `AiTextStreamChunk` as `string | { type: "pet-action-suggestion"; intent: AiTextStreamPetActionSuggestion }`. Convert action chunks into `PetActionIntent` with `source: "llm-tool-call"`, `reason: "assistant-reply"`, and the current conversation/suite ids.

- [ ] **Step 4: Run gateway test**

Run: `npx vitest run src/ai/ai-gateway.test.ts`

Expected: PASS.

### Task 2: Tauri runner structured native output

**Files:**
- Modify: `src/ai/ai-tauri-text-chat-runner.test.ts`
- Modify: `src/ai/ai-tauri-text-chat-runner.ts`

- [ ] **Step 1: Write failing runner test**

Add a test where native invoke returns `{ text: "可以呀", petActionSuggestions: [{ actionToken: "expression", emotion: "happy", intensity: "medium", fallbackEmotion: "happy", confidence: 0.9 }] }`. Expect the runner to yield text then action chunk, and not include `apiKey` in command args.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts`

Expected: FAIL because the runner currently ignores non-string responses.

- [ ] **Step 3: Implement native response parser**

Accept either legacy string responses or structured native responses with `text` and `petActionSuggestions`. Validate semantic fields before yielding action chunks.

- [ ] **Step 4: Run runner test**

Run: `npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts`

Expected: PASS.

### Task 3: Rust Responses tool request and extraction

**Files:**
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Write failing Rust tests**

Add tests proving chat requests include a `suggest_pet_action` tool and that both JSON response bodies and SSE bodies can extract valid function call arguments into sanitized pet action suggestions.

- [ ] **Step 2: Run Rust tests to verify failure**

Run: `cd src-tauri && cargo test`

Expected: FAIL because no tool schema or extraction exists.

- [ ] **Step 3: Implement minimal Rust support**

Add serializable tool schema, structured command result, function-call extraction, argument validation, and text preservation.

- [ ] **Step 4: Run Rust tests**

Run: `cd src-tauri && cargo test`

Expected: PASS.

### Task 4: Integrated verification

**Files:**
- Verify: all modified files

- [ ] **Step 1: Run focused Vitest files**

Run: `npx vitest run src/ai/ai-gateway.test.ts src/ai/ai-tauri-text-chat-runner.test.ts`

Expected: PASS.

- [ ] **Step 2: Run full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 3: Run build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 4: Run LSP diagnostics on modified TS files**

Expected: zero TypeScript errors.

### Self-review

- Spec coverage: OpenAI-compatible request, native response parsing, gateway event output, classifier fallback, and verification are covered.
- Placeholder scan: no placeholder tasks remain.
- Type consistency: `petActionSuggestions` maps to runner `pet-action-suggestion` chunks and then to `PetActionIntent`.
