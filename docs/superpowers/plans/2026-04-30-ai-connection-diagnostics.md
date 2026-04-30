# AI Connection Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a z-pet-owned AI provider connection test that returns redacted diagnostics and is surfaced in the console AI settings page.

**Architecture:** Keep provider settings, credentials, and provider catalog separated. TypeScript owns the normalized `AiConnectionDiagnostic` contract and service orchestration; the Tauri command owns OpenAI-compatible keychain access and minimal native HTTP probing.

**Tech Stack:** Vanilla TypeScript, Vitest/jsdom, Tauri Rust, reqwest, existing AI Gateway/provider/credential modules.

---

### Task 1: Diagnostic contract and Tauri test runner

**Files:**
- Create: `src/ai/ai-connection-diagnostic.ts`
- Create: `src/ai/ai-tauri-connection-test-runner.ts`
- Test: `src/ai/ai-tauri-connection-test-runner.test.ts`

- [ ] **Step 1: Write failing tests**

Test that the runner invokes `ai_test_connection` with provider/model/baseURL only, returns normalized diagnostics, and never passes API keys in command args.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/ai/ai-tauri-connection-test-runner.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement minimal TypeScript contract and runner**

Add a redacted diagnostic type with `ok`, `providerId`, `modelId`, `endpointKind`, `credentialSource`, optional `baseURL`, optional `statusCode`, and optional `errorKind`.

- [ ] **Step 4: Re-run test**

Run: `npx vitest run src/ai/ai-tauri-connection-test-runner.test.ts`
Expected: PASS.

### Task 2: Gateway service orchestration

**Files:**
- Modify: `src/ai/ai-gateway-service.ts`
- Test: `src/ai/ai-gateway-service.test.ts`

- [ ] **Step 1: Write failing tests**

Test that missing credentials return a diagnostic without calling the runner, and available credentials call the runner while preserving credential source only.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/ai/ai-gateway-service.test.ts`
Expected: FAIL because `testConnection` does not exist.

- [ ] **Step 3: Implement minimal service API**

Add `testConnection(input)` to `AiGatewayService`, using existing `resolveAiCredential()` and a new injectable diagnostic runner.

- [ ] **Step 4: Re-run test**

Run: `npx vitest run src/ai/ai-gateway-service.test.ts`
Expected: PASS.

### Task 3: Native OpenAI-compatible diagnostic command

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Test: `src/ai/ai-provider-runtime-boundary.test.ts`

- [ ] **Step 1: Write failing boundary test**

Assert `ai_test_connection` is registered, uses keychain-boundary naming, and no TypeScript native runner passes key material in args.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/ai/ai-provider-runtime-boundary.test.ts`
Expected: FAIL because command is not registered.

- [ ] **Step 3: Implement Rust diagnostic**

Add `AiConnectionDiagnostic`, `ai_test_connection`, and a minimal `/responses` probe that returns only redacted fields and mapped error categories.

- [ ] **Step 4: Re-run test**

Run: `npx vitest run src/ai/ai-provider-runtime-boundary.test.ts`
Expected: PASS.

### Task 4: Console UI integration

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing jsdom test**

Test that the AI settings page renders a test button, calls the injected diagnostic service, and displays redacted success/failure fields without key material.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/pet-console-app.test.ts`
Expected: FAIL because the button and injected callback do not exist.

- [ ] **Step 3: Implement minimal UI**

Add a quiet Apple-inspired diagnostic summary card and a `test connection` button wired to an optional injected callback.

- [ ] **Step 4: Re-run test**

Run: `npx vitest run src/pet-console-app.test.ts`
Expected: PASS.

### Task 5: Verification

**Files:**
- All modified files

- [ ] **Step 1: Run LSP diagnostics**

Run diagnostics on modified TypeScript files.

- [ ] **Step 2: Run targeted tests**

Run all touched Vitest files.

- [ ] **Step 3: Run full test and build**

Run: `npm test` and `npm run build`.

- [ ] **Step 4: Report evidence**

Summarize exact commands and outcomes.
