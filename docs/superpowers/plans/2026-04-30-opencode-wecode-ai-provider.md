# OpenCode / WeCode AI Provider Default Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make z-pet default to the validated OpenCode / WeCode OpenAI-compatible AI configuration without storing real API keys in source, settings, docs, logs, or pet suites.

**Architecture:** Keep the existing AI Gateway boundary. Provider defaults live in the provider registry, settings sanitization consumes those defaults, the credential boundary still resolves stored keys before env vars, and the console only renders non-sensitive settings plus credential-store actions.

**Tech Stack:** Vite, TypeScript, Vitest, Tauri keychain bridge, AI SDK provider factories.

---

## File Structure

- Modify `src/ai/ai-provider-registry.ts`: extend provider descriptors with `defaultModelId` and optional `defaultBaseURL`; configure `openai-compatible` as the WeCode/OpenCode default endpoint and env fallback.
- Modify `src/ai/ai-settings-store.ts`: derive default settings from the provider registry and export `createDefaultAiSettingsSnapshot()` for non-browser consumers.
- Modify `src/pet-chat-ai-responder.ts`: remove local OpenAI fallback constants and use `createDefaultAiSettingsSnapshot()` when no browser storage exists.
- Modify `src/pet-console-app.ts`: update AI settings copy/placeholders so the default is clearly WeCode/OpenCode compatible and key storage remains local-only.
- Modify tests beside each source file: `src/ai/*.test.ts`, `src/pet-chat-ai-responder.test.ts`, `src/pet-console-app.test.ts`.
- Modify docs: `docs/architecture/ai/ai-provider-integration.md`, `docs/architecture/ai/ai-gateway.md`, `docs/architecture/ai/ai-credential-boundary.md`, `docs/product/AI桌宠聊天产品说明.md`.

## Task 1: Provider registry exposes WeCode-compatible defaults

**Files:**
- Modify: `src/ai/ai-provider-registry.ts`
- Test: `src/ai/ai-provider-registry.test.ts`

- [ ] **Step 1: Write the failing registry test**

Replace the second test in `src/ai/ai-provider-registry.test.ts` with this version:

```ts
  test("describes provider packages, defaults, and env fallbacks without embedding credentials", () => {
    expect(getAiProvider("openai")).toMatchObject({
      id: "openai",
      displayName: "OpenAI",
      adapterPackage: "@ai-sdk/openai",
      credentialEnvVars: ["OPENAI_API_KEY"],
      defaultModelId: "gpt-4o-mini",
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(getAiProvider("openai-compatible")).toMatchObject({
      id: "openai-compatible",
      displayName: "WeCode / OpenAI-compatible endpoint",
      adapterPackage: "@ai-sdk/openai-compatible",
      requiresBaseUrl: true,
      credentialEnvVars: ["WECODE_API_KEY"],
      defaultModelId: "openai/gpt-5.5",
      defaultBaseURL: "https://api.wecodemaster.com/v1",
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
    expect(JSON.stringify(listAiProviders())).not.toContain("secret")
  })
```

- [ ] **Step 2: Run the failing registry test**

Run:

```bash
npx vitest run src/ai/ai-provider-registry.test.ts
```

Expected: FAIL because `defaultModelId`, `defaultBaseURL`, and `WECODE_API_KEY` are not yet in the descriptor.

- [ ] **Step 3: Implement provider defaults**

Update `AiProviderDescriptor` in `src/ai/ai-provider-registry.ts`:

```ts
export type AiProviderDescriptor = {
  id: AiTextStreamProviderId
  displayName: string
  adapterPackage: string
  credentialEnvVars: readonly string[]
  requiresBaseUrl: boolean
  defaultModelId: string
  defaultBaseURL?: string
  phaseOne: AiProviderPhaseOneCapabilities
}
```

Update the provider records:

```ts
  openai: {
    id: "openai",
    displayName: "OpenAI",
    adapterPackage: "@ai-sdk/openai",
    credentialEnvVars: ["OPENAI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gpt-4o-mini",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    adapterPackage: "@ai-sdk/anthropic",
    credentialEnvVars: ["ANTHROPIC_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "claude-sonnet-4-5",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    adapterPackage: "@ai-sdk/google",
    credentialEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gemini-2.5-flash",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    adapterPackage: "@openrouter/ai-sdk-provider",
    credentialEnvVars: ["OPENROUTER_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "openai/gpt-4o-mini",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  "openai-compatible": {
    id: "openai-compatible",
    displayName: "WeCode / OpenAI-compatible endpoint",
    adapterPackage: "@ai-sdk/openai-compatible",
    credentialEnvVars: ["WECODE_API_KEY"],
    requiresBaseUrl: true,
    defaultModelId: "openai/gpt-5.5",
    defaultBaseURL: "https://api.wecodemaster.com/v1",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
```

- [ ] **Step 4: Verify registry test passes**

Run:

```bash
npx vitest run src/ai/ai-provider-registry.test.ts
```

Expected: PASS.

## Task 2: Settings store defaults to WeCode/OpenCode compatible config

**Files:**
- Modify: `src/ai/ai-settings-store.ts`
- Test: `src/ai/ai-settings-store.test.ts`

- [ ] **Step 1: Write failing settings tests**

Update the import in `src/ai/ai-settings-store.test.ts`:

```ts
import {
  AI_SETTINGS_KEY,
  createDefaultAiSettingsSnapshot,
  createStorageAiSettingsStore,
  sanitizeAiSettingsSnapshot,
} from "./ai-settings-store"
```

Add this test before the existing sanitization test:

```ts
  test("defaults to the validated WeCode OpenAI-compatible endpoint", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)

    expect(createDefaultAiSettingsSnapshot()).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
    expect(store.getSnapshot()).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
  })
```

Update the invalid-provider assertion in the sanitization test:

```ts
    expect(sanitizeAiSettingsSnapshot({ providerId: "unknown", modelId: "" })).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
```

Add this assertion to the same sanitization test:

```ts
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: "",
      baseURL: "",
    })).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
```

- [ ] **Step 2: Run the failing settings test**

Run:

```bash
npx vitest run src/ai/ai-settings-store.test.ts
```

Expected: FAIL because the default snapshot is still OpenAI `gpt-4o-mini` and `createDefaultAiSettingsSnapshot` does not exist.

- [ ] **Step 3: Implement default snapshot derivation**

Replace the import in `src/ai/ai-settings-store.ts`:

```ts
import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  getAiProvider,
  type AiTextStreamProviderId,
} from "./ai-provider-registry"
```

Replace `DEFAULT_AI_SETTINGS` and `DEFAULT_MODEL_BY_PROVIDER` with:

```ts
const DEFAULT_AI_PROVIDER_ID: AiTextStreamProviderId = "openai-compatible"

function createDefaultSnapshotForProvider(providerId: AiTextStreamProviderId): AiSettingsSnapshot {
  const provider = getAiProvider(providerId)
  const snapshot: AiSettingsSnapshot = {
    providerId,
    modelId: provider.defaultModelId,
  }

  if (provider.requiresBaseUrl && provider.defaultBaseURL) {
    snapshot.baseURL = provider.defaultBaseURL
  }

  return snapshot
}

export function createDefaultAiSettingsSnapshot(): AiSettingsSnapshot {
  return createDefaultSnapshotForProvider(DEFAULT_AI_PROVIDER_ID)
}
```

Update `sanitizeAiSettingsSnapshot`:

```ts
export function sanitizeAiSettingsSnapshot(value: unknown): AiSettingsSnapshot {
  const candidate = readRecord(value)
  const providerId = isAiProviderId(candidate.providerId) ? candidate.providerId : DEFAULT_AI_PROVIDER_ID
  const providerDefaults = createDefaultSnapshotForProvider(providerId)
  const rawModelId = typeof candidate.modelId === "string" ? candidate.modelId.trim() : ""
  const modelId = rawModelId || providerDefaults.modelId
  const rawBaseURL = typeof candidate.baseURL === "string" ? candidate.baseURL.trim() : ""
  const snapshot: AiSettingsSnapshot = {
    providerId,
    modelId,
  }

  if (providerId === "openai-compatible") {
    snapshot.baseURL = rawBaseURL || providerDefaults.baseURL
  }

  return snapshot
}
```

Update store defaults:

```ts
export function createMemoryAiSettingsStore(seed: unknown = createDefaultAiSettingsSnapshot()): AiSettingsStore {
```

```ts
      if (!stored) {
        return createDefaultAiSettingsSnapshot()
      }
```

```ts
      } catch {
        return createDefaultAiSettingsSnapshot()
      }
```

- [ ] **Step 4: Verify settings test passes**

Run:

```bash
npx vitest run src/ai/ai-settings-store.test.ts
```

Expected: PASS.

## Task 3: Gateway and responder consume the new defaults and env fallback

**Files:**
- Modify: `src/pet-chat-ai-responder.ts`
- Test: `src/ai/ai-credential-boundary.test.ts`
- Test: `src/ai/ai-gateway-service.test.ts`
- Test: `src/pet-chat-ai-responder.test.ts`

- [ ] **Step 1: Write failing credential and gateway tests**

Add this test to `src/ai/ai-credential-boundary.test.ts`:

```ts
  test("uses WECODE_API_KEY as the OpenAI-compatible environment fallback", () => {
    expect(
      resolveAiCredential({
        providerId: "openai-compatible",
        env: { WECODE_API_KEY: "env-wecode-key" },
        envVarNames: ["WECODE_API_KEY"],
      }),
    ).toEqual({
      status: "available",
      source: "env",
      envVarName: "WECODE_API_KEY",
      key: "env-wecode-key",
    })
  })
```

Add this test to `src/ai/ai-gateway-service.test.ts` before the missing credential test:

```ts
  test("uses WECODE_API_KEY for the default OpenAI-compatible endpoint", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: { WECODE_API_KEY: "env-wecode-key" },
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("wecode")
      },
    })

    await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        apiKey: "env-wecode-key",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })
```

- [ ] **Step 2: Update responder fallback test**

In `src/pet-chat-ai-responder.test.ts`, locate the test that covers `createDefaultPetChatAiResponder` defaults. Update its expected request to use:

```ts
expect(calls[0]).toMatchObject({
  providerId: "openai-compatible",
  modelId: "openai/gpt-5.5",
  baseURL: "https://api.wecodemaster.com/v1",
})
```

If there is no existing fallback test, add this test:

```ts
  test("default AI responder uses the WeCode-compatible default settings outside the browser", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const responder = await createDefaultPetChatAiResponder({
      env: { WECODE_API_KEY: "env-wecode-key" },
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("hello")
      },
      createId: createStableIdFactory(),
    })

    await collectEvents(responder({ messages: [{ role: "user", content: "hello" }] }))

    expect(calls[0]).toMatchObject({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
      apiKey: "env-wecode-key",
    })
  })
```

Use existing helper names in that test file for `collectEvents`, `textStream`, and stable id creation if they already exist; otherwise define small local helpers matching the patterns in `src/ai/ai-gateway-service.test.ts`.

- [ ] **Step 3: Run the failing gateway/responder tests**

Run:

```bash
npx vitest run src/ai/ai-credential-boundary.test.ts src/ai/ai-gateway-service.test.ts src/pet-chat-ai-responder.test.ts
```

Expected: credential/gateway may pass after Task 1; responder fails until fallback constants are removed.

- [ ] **Step 4: Update responder fallback implementation**

Update the settings import in `src/pet-chat-ai-responder.ts`:

```ts
import {
  createDefaultAiSettingsSnapshot,
  createStorageAiSettingsStore,
  type AiSettingsStore,
} from './ai/ai-settings-store';
```

Delete these constants:

```ts
const DEFAULT_PROVIDER_ID: AiTextStreamProviderId = 'openai';
const DEFAULT_MODEL_ID = 'gpt-4o-mini';
```

Update the no-window fallback:

```ts
  const aiSettings = input.aiSettingsStore?.getSnapshot()
    ?? (typeof window === 'undefined'
      ? createDefaultAiSettingsSnapshot()
      : createStorageAiSettingsStore(window.localStorage).getSnapshot());
```

- [ ] **Step 5: Verify gateway/responder tests pass**

Run:

```bash
npx vitest run src/ai/ai-credential-boundary.test.ts src/ai/ai-gateway-service.test.ts src/pet-chat-ai-responder.test.ts
```

Expected: PASS.

## Task 4: Console AI settings copy reflects WeCode/OpenCode defaults

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing console test assertions**

In `src/pet-console-app.test.ts`, update `renders AI settings as an OpenCode-inspired provider auth form` to expect the WeCode default copy:

```ts
    expect(root.textContent).toContain("WeCode / OpenAI-compatible endpoint")
    expect(root.textContent).toContain("https://api.wecodemaster.com/v1")
    expect(root.textContent).toContain("WECODE_API_KEY")
    expect(root.textContent).toContain("API key 不会写入套组、preferences、导出包或源码")
```

Add a separate default-render test:

```ts
  it("renders WeCode/OpenCode defaults when AI settings have not been saved", () => {
    const root = document.createElement("div")

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
    })

    root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click()

    expect(root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]')?.value).toBe("openai-compatible")
    expect(root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]')?.value).toBe("openai/gpt-5.5")
    expect(root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')?.value).toBe("https://api.wecodemaster.com/v1")
    expect(root.textContent).toContain("WeCode/OpenCode 默认兼容配置")
  })
```

- [ ] **Step 2: Run the failing console test**

Run:

```bash
npx vitest run src/pet-console-app.test.ts --testNamePattern="AI settings|WeCode"
```

Expected: FAIL until UI copy and defaults are updated.

- [ ] **Step 3: Update AI settings panel copy**

In `src/pet-console-app.ts`, update the `envVarCopy` fallback:

```ts
  const envVarCopy = provider?.credentialEnvVars.length
    ? provider.credentialEnvVars.join(" / ")
    : "未声明环境变量；请保存本机 key。";
```

Update the AI settings panel copy:

```ts
          <p class="pet-console-section__caption">WeCode/OpenCode 默认兼容配置：使用 OpenAI-compatible endpoint、WeCode base URL 和本机 credential store。</p>
```

```ts
          <span class="pet-console-field__hint">默认使用 WeCode / OpenAI-compatible endpoint；如需其他 provider，可在这里覆盖保存。</span>
```

```ts
          <span class="pet-console-field__hint">默认模型为 openai/gpt-5.5；模型名保持 OpenCode 已验证的 openai/* 形式。</span>
```

```ts
          <input id="console-ai-base-url" class="pet-console-text-input" data-ai-setting="baseURL" type="url" value="${escapedBaseURL}" placeholder="https://api.wecodemaster.com/v1" />
          <span class="pet-console-field__hint">默认 WeCode endpoint：https://api.wecodemaster.com/v1；仅 OpenAI-compatible endpoint 会使用。</span>
```

```ts
          <span class="pet-console-field__hint">Env fallback: ${escapeHtml(envVarCopy)}。真实 key 只保存在本机 credential store。</span>
```

```ts
        <p>API key 不会写入套组、preferences、导出包或源码；保存和删除只调用 credential store。</p>
```

- [ ] **Step 4: Verify console test passes**

Run:

```bash
npx vitest run src/pet-console-app.test.ts --testNamePattern="AI settings|WeCode"
```

Expected: PASS.

## Task 5: Documentation reflects the default provider behavior

**Files:**
- Modify: `docs/architecture/ai/ai-provider-integration.md`
- Modify: `docs/architecture/ai/ai-gateway.md`
- Modify: `docs/architecture/ai/ai-credential-boundary.md`
- Modify: `docs/product/AI桌宠聊天产品说明.md`

- [ ] **Step 1: Add provider integration note**

In `docs/architecture/ai/ai-provider-integration.md`, add a short subsection near the provider registry section:

```md
### 默认 OpenCode / WeCode 兼容配置

当前 z-pet 的默认 provider 配置复用 `openai-compatible`，而不是新增 `wecode` provider id。默认 endpoint 为 `https://api.wecodemaster.com/v1`，默认模型为 `openai/gpt-5.5`。该选择来自本机 OpenCode 复现验证：WeCode 最稳定的接法是沿用 OpenAI 兼容链路和 `openai/*` 模型名。
```

- [ ] **Step 2: Add gateway note**

In `docs/architecture/ai/ai-gateway.md`, add this sentence to the settings/provider flow section:

```md
无已保存设置时，AI settings store 会提供 WeCode/OpenCode 默认兼容配置：`openai-compatible`、`https://api.wecodemaster.com/v1`、`openai/gpt-5.5`；Gateway 仍只消费规范化 provider/settings/credential 输入，不读取本机 OpenCode 配置文件。
```

- [ ] **Step 3: Add credential boundary note**

In `docs/architecture/ai/ai-credential-boundary.md`, add this credential fallback note:

```md
默认 WeCode/OpenCode 兼容配置允许 `WECODE_API_KEY` 作为环境变量兜底；如果本机 credential store 已保存同一 provider 的 key，仍以本机保存值优先。真实 key 不应出现在源码、测试 fixture、套组、导出包、日志或文档示例中。
```

- [ ] **Step 4: Add product wording**

In `docs/product/AI桌宠聊天产品说明.md`, add this product-facing note in the AI settings section:

```md
默认连接方式采用 WeCode/OpenCode 已验证的 OpenAI 兼容配置：默认 endpoint 为 `https://api.wecodemaster.com/v1`，默认模型为 `openai/gpt-5.5`。用户仍可在 AI 设置中覆盖 provider、model 和 base URL；API key 只作为本机凭据保存，不进入可分享套组。
```

- [ ] **Step 5: Search docs for forbidden key examples**

Run:

```bash
grep -R "sk-\|真实key\|真实 key\|YOUR_API_KEY" docs/architecture docs/product docs/superpowers/specs/2026-04-30-opencode-wecode-ai-provider-design.md
```

Expected: no real key-like examples. If matches are instructional warnings, keep them only when they do not include a concrete secret.

## Task 6: Full verification

**Files:**
- Verify all modified source, tests, and docs.

- [ ] **Step 1: Run targeted AI tests**

Run:

```bash
npx vitest run src/ai/ai-provider-registry.test.ts src/ai/ai-settings-store.test.ts src/ai/ai-credential-boundary.test.ts src/ai/ai-gateway-service.test.ts src/ai/ai-sdk-text-stream-runner.test.ts src/pet-chat-ai-responder.test.ts src/pet-console-app.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```bash
npm run build
```

Expected: PASS; this also runs `tsc` before Vite build.

- [ ] **Step 4: Inspect git diff for secrets and scope**

Run:

```bash
git diff -- src/ai src/pet-chat-ai-responder.ts src/pet-console-app.ts docs/architecture docs/product docs/superpowers
```

Expected: diff contains `WECODE_API_KEY` only as an env variable name, contains `https://api.wecodemaster.com/v1` as the endpoint, contains no literal API key values, and does not add a `wecode` provider id.

## Self-Review

- Spec coverage: Tasks 1-4 implement default provider/model/baseURL, env fallback, UI copy, and responder fallback. Task 5 updates the documented architecture/product boundary. Task 6 verifies tests/build and secret hygiene.
- Placeholder scan: No TBD/TODO/fill-in placeholders remain; all code steps include concrete snippets and commands.
- Type consistency: `AiProviderDescriptor.defaultModelId` and `defaultBaseURL` are introduced in Task 1, consumed by `createDefaultAiSettingsSnapshot()` in Task 2, and surfaced through existing `AiSettingsSnapshot` fields in Tasks 3-4.
