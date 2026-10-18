import { describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from './ai-settings-store';
import { resolveAiChatReadiness, readAiCredentialStatus } from './ai-chat-readiness';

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

  // ZP-2026-0088：readiness 区分“结构已配置”与“已验证模型可用”——note 是非阻断提示。
  it('keeps unverified models ready with an explicit unverified note', () => {
    const readiness = resolveAiChatReadiness(connection(), 'available');
    expect(readiness.status).toBe('ready');
    expect(readiness.note).toContain('尚未验证');
  });

  it('reports the last failed connection test as a note without blocking chat', () => {
    const settings = connection({
      connectionTest: { modelId: 'saved-model', testedAt: '2026-09-27T00:00:00.000Z', ok: false, errorKind: 'model-unavailable' },
    });
    const readiness = resolveAiChatReadiness(settings, 'available');
    expect(readiness.status).toBe('ready');
    expect(readiness.note).toContain('model-unavailable');
  });

  it('treats a successful matching connection test as verified without a note', () => {
    const settings = connection({
      connectionTest: { modelId: 'saved-model', testedAt: '2026-09-27T00:00:00.000Z', ok: true },
    });
    const readiness = resolveAiChatReadiness(settings, 'available');
    expect(readiness.status).toBe('ready');
    expect(readiness.note).toBeUndefined();
  });

  it('ignores connection tests recorded for a different model', () => {
    const settings = connection({
      connectionTest: { modelId: 'other-model', testedAt: '2026-09-27T00:00:00.000Z', ok: true },
    });
    const readiness = resolveAiChatReadiness(settings, 'available');
    expect(readiness.status).toBe('ready');
    expect(readiness.note).toContain('尚未验证');
  });

  it('uses the selected model result after another model was tested more recently', () => {
    const settings = connection({ models: [
      { id: 'saved-model', added: true, enabled: true, source: 'manual' },
      { id: 'other-model', added: true, enabled: true, source: 'manual' },
    ], modelTests: [{ modelId: 'saved-model', testedAt: '2026-10-18T01:00:00Z', ok: false, errorKind: 'model-unavailable' }],
    connectionTest: { modelId: 'other-model', testedAt: '2026-10-18T02:00:00Z', ok: true } });
    const readiness = resolveAiChatReadiness(settings, 'available');
    expect(readiness.status).toBe('ready');
    expect(readiness.note).toContain('model-unavailable');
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
