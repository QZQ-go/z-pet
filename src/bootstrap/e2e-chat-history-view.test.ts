// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runChatHistoryE2eAction } from './e2e-chat-history-view';
import type { AiSettingsStore } from '../ai/ai-settings-store';

const native = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  appLocalDataDir: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/path', () => ({ appLocalDataDir: native.appLocalDataDir }));

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/');
});

describe('isolated live history acceptance guard', () => {
  it.each([
    '/Users/test/Library/Application Support/com.qzq.zpet/',
    'C:\\Users\\test\\AppData\\Local\\com.qzq.zpet\\',
    '/Users/test/Library/Application Support/com.qzq.zpet.agent.hash/',
  ])('rejects profile %s before settings or history access', async (profile) => {
    native.appLocalDataDir.mockResolvedValue(profile);
    const saveConfiguration = vi.fn();
    const root = document.createElement('main');
    await runChatHistoryE2eAction(root, { saveConfiguration } as unknown as AiSettingsStore);
    expect(saveConfiguration).not.toHaveBeenCalled();
    expect(native.invoke.mock.calls.map(([command]) => command)).toEqual(['e2e_report_result']);
    const report = JSON.parse(native.invoke.mock.calls[0][1].payload);
    expect(report.status).toBe('chat-history-error');
    expect(report.error).toContain('unique history-* isolated identifier');
  });

  it('rejects secret fields in connection metadata before normal credential resolution', async () => {
    native.appLocalDataDir.mockResolvedValue('/Users/test/Library/Application Support/com.qzq.zpet.history-e2e.hash/');
    const connection = {
      id: 'saved-connection', providerId: 'openai-compatible', apiFormat: 'openai-chat-completions',
      modelId: 'model', credentialRef: 'ai-connection:saved-connection', apiKey: 'synthetic-secret',
    };
    window.history.replaceState({}, '', `/?historyConnection=${encodeURIComponent(JSON.stringify(connection))}`);
    const saveConfiguration = vi.fn();
    await runChatHistoryE2eAction(document.createElement('main'), { saveConfiguration } as unknown as AiSettingsStore);
    expect(saveConfiguration).not.toHaveBeenCalled();
    expect(native.invoke.mock.calls.map(([command]) => command)).toEqual(['e2e_report_result']);
    const report = JSON.parse(native.invoke.mock.calls[0][1].payload);
    expect(report.error).toBe('connection-metadata: unsupported connection metadata');
    expect(JSON.stringify(report)).not.toContain('synthetic-secret');
  });
});
