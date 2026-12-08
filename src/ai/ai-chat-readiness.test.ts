import { describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from './ai-settings-store';
import { inspectAiModelPoolReadiness, resolveAiChatReadiness, resolveAiModelPoolReadiness, readAiCredentialStatus } from './ai-chat-readiness';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

function connection(overrides: Record<string, unknown> = {}) {
  return createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'saved-model', ...overrides }).getConfigurations()[0];
}

describe('chat readiness', () => {
  it('distinguishes absent configuration, disabled models and incomplete endpoints', () => {
    expect(resolveAiChatReadiness(undefined, 'available').status).toBe('blocked');
    expect(resolveAiChatReadiness(connection({ models: [{ id: 'saved-model', enabled: false }] }), 'available').message).toContain('启用模型');
    expect(resolveAiChatReadiness(connection({ providerId: 'openai-compatible' }), 'available').message).toContain('API 地址');
    expect(resolveAiChatReadiness(connection({ providerId: 'openai-compatible', baseURL: 'file:///tmp/model' }), 'available').status).toBe('blocked');
  });

  it('allows complete untested configurations and blocks missing credentials', () => {
    expect(resolveAiChatReadiness(connection(), 'checking').status).toBe('checking');
    expect(resolveAiChatReadiness(connection(), 'missing').message).toContain('API Key');
    expect(resolveAiChatReadiness(connection(), 'available').status).toBe('ready');
    expect(resolveAiChatReadiness(connection(), 'unavailable').message).toContain('重试');
  });

  // ZP-2026-0088：readiness 只管结构是否配齐；是否测通既不阻断发送，也不再产出提示文案。
  it('keeps untested and recently failed connections ready', () => {
    expect(resolveAiChatReadiness(connection(), 'available').status).toBe('ready');
    const failed = connection({
      connectionTest: { modelId: 'saved-model', testedAt: '2026-09-27T00:00:00.000Z', ok: false, errorKind: 'model-unavailable' },
    });
    expect(resolveAiChatReadiness(failed, 'available').status).toBe('ready');
  });

  it.each(['ollama', 'lm-studio'])('does not require a key for %s', async (servicePresetId) => {
    const settings = connection({ providerId: 'openai-compatible', servicePresetId, baseURL: 'http://localhost:11434/v1' });
    invoke.mockClear();
    expect(resolveAiChatReadiness(settings, 'missing').status).toBe('ready');
    expect(await readAiCredentialStatus(settings)).toBe('available');
    expect(invoke).not.toHaveBeenCalled();
  });

  // ZP-2026-0087：自定义无鉴权 OpenAI 兼容服务不需要 Key 即可聊天。
  it('does not require a key for a custom no-auth OpenAI-compatible service', async () => {
    const settings = connection({
      providerId: 'openai-compatible',
      servicePresetId: 'custom-openai-compatible',
      baseURL: 'http://gateway.internal/v1',
      authPolicy: 'none',
    });
    invoke.mockClear();
    expect(resolveAiChatReadiness(settings, 'missing').status).toBe('ready');
    expect(await readAiCredentialStatus(settings)).toBe('available');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('uses only the native presence result and fails closed on read errors', async () => {
    const settings = connection();
    invoke.mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('private diagnostic'));
    expect(await readAiCredentialStatus(settings)).toBe('missing');
    expect(await readAiCredentialStatus(settings)).toBe('available');
    expect(await readAiCredentialStatus(settings)).toBe('unavailable');
    expect(invoke).toHaveBeenLastCalledWith('ai_has_chat_credential', { providerId: settings.providerId, credentialRef: settings.credentialRef });
  });
});

describe('ordered model pool readiness', () => {
  function modelPool() {
    return createMemoryAiSettingsStore({ configurations: [
      { id: 'invalid', credentialRef: 'ai-connection:invalid', providerId: 'openai-compatible', modelId: 'invalid-address' },
      { id: 'primary', credentialRef: 'ai-connection:primary', providerId: 'openai', modelId: 'same-model' },
      { id: 'secondary', credentialRef: 'ai-connection:secondary', providerId: 'openai', modelId: 'same-model' },
      { id: 'local', credentialRef: 'ai-connection:local', providerId: 'openai-compatible',
        baseURL: 'http://localhost:11434/v1', authPolicy: 'optional', modelId: 'local-model' },
    ] });
  }

  it('waits for earlier credentials and selects by connection identity after a confirmed missing Key', async () => {
    const store = modelPool();
    const readCredential = vi.fn(async (settings) => settings.credentialRef === 'ai-connection:primary'
      ? 'missing' as const
      : 'available' as const);
    expect(inspectAiModelPoolReadiness(store)).toMatchObject({
      configuration: { id: 'primary' }, readiness: { status: 'checking' },
    });
    expect(await resolveAiModelPoolReadiness(store, readCredential)).toMatchObject({
      configuration: { id: 'secondary', modelId: 'same-model' }, readiness: { status: 'ready' },
    });
    expect(readCredential.mock.calls.map(([settings]) => settings.credentialRef))
      .toEqual(['ai-connection:primary', 'ai-connection:secondary']);
    expect(inspectAiModelPoolReadiness(store, () => 'missing')).toMatchObject({
      configuration: { id: 'local' }, readiness: { status: 'ready' },
    });
  });

  it('stops on unreadable credentials and discards stale asynchronous results', async () => {
    const store = modelPool();
    const readCredential = vi.fn(async () => { throw new Error('read error'); });
    const result = await resolveAiModelPoolReadiness(store, readCredential);
    expect(result).toEqual({ readiness: {
      status: 'blocked', reason: 'credential-read-error', configurationId: 'primary',
      message: '暂时无法读取 AI 凭据，请重试', retryable: true,
    } });
    expect(readCredential).toHaveBeenCalledTimes(1);

    let current = true;
    const staleCredential = vi.fn(async () => {
      current = false;
      return 'available' as const;
    });
    expect(await resolveAiModelPoolReadiness(store, staleCredential, () => current)).toBeUndefined();
    expect(staleCredential).toHaveBeenCalledTimes(1);
  });

  it('distinguishes no members, a disabled pool and incomplete connection details', async () => {
    const store = createMemoryAiSettingsStore();
    expect(inspectAiModelPoolReadiness(store).readiness.reason).toBe('empty-pool');
    const disabled = store.saveConfiguration({ providerId: 'openai', modelId: 'disabled',
      models: [{ id: 'disabled', added: true, enabled: false, source: 'manual' }] });
    expect(inspectAiModelPoolReadiness(store).readiness.reason).toBe('disabled');
    const missing = store.saveConfiguration({ providerId: 'openai-compatible', modelId: 'missing-url' });
    expect((await resolveAiModelPoolReadiness(store))?.readiness).toMatchObject({
      reason: 'missing-address', configurationId: missing.id,
    });
    store.deleteConfiguration(missing.id);
    store.saveConfiguration({ ...disabled, models: disabled.models.map((model) => ({ ...model, enabled: true })) });
    expect((await resolveAiModelPoolReadiness(store, async () => 'missing'))?.readiness).toMatchObject({
      reason: 'missing-key', configurationId: disabled.id,
    });
  });
});
