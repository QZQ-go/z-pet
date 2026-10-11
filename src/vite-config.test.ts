import { describe, expect, it } from 'vitest';
import { resolveConfig } from 'vite';
import { resolveTauriViteServerConfig } from '../vite.config';

describe('vite tauri dev server config', () => {
  it('keeps 0.0.0.0 as the listen host but uses 127.0.0.1 for HMR client connections', () => {
    const serverConfig = resolveTauriViteServerConfig('0.0.0.0');

    expect(serverConfig.host).toBe('0.0.0.0');
    expect(serverConfig.hmr).toEqual({
      protocol: 'ws',
      host: '127.0.0.1',
    });
  });

  it('uses the provided host directly when it is client-connectable', () => {
    const serverConfig = resolveTauriViteServerConfig('192.168.1.8');

    expect(serverConfig.host).toBe('192.168.1.8');
    expect(serverConfig.hmr).toEqual({
      protocol: 'ws',
      host: '192.168.1.8',
    });
  });

  it('defaults to IPv4 loopback so tauri CLI and repo tooling can always reach the dev server', () => {
    const serverConfig = resolveTauriViteServerConfig(undefined);

    expect(serverConfig.host).toBe('127.0.0.1');
    expect(serverConfig.hmr).toBeUndefined();
  });

  it('ignores generated output and local worktrees during development', () => {
    const serverConfig = resolveTauriViteServerConfig(undefined);

    expect(serverConfig.watch.ignored).toEqual(
      expect.arrayContaining(['**/src-tauri/**', '**/.worktrees/**', '**/dist/**', '**/local/reference/**']),
    );
  });

	it('applies pre-bundling to the resolved Vite config and scans only the app entry', async () => {
		const config = await resolveConfig({}, 'serve');

		expect(config.optimizeDeps.force).toBe(true);
		expect(config.optimizeDeps.entries).toEqual(['index.html']);
		expect(config.server).not.toHaveProperty('optimizeDeps');
		// 12 个在 2026-09-25 白屏排查中确认的动态裸导入依赖必须预打包，
		// 防止后开子窗口触发运行中 re-optimize。
		expect(config.optimizeDeps.include).toEqual(
			expect.arrayContaining([
				'markdown-it',
				'ai',
				'fflate',
				'@ai-sdk/anthropic',
				'@ai-sdk/google',
				'@ai-sdk/openai',
				'@ai-sdk/openai-compatible',
				'@openrouter/ai-sdk-provider',
				'@tauri-apps/api/path',
				'@tauri-apps/plugin-store',
				'@tauri-apps/plugin-dialog',
				'@tauri-apps/plugin-opener',
			]),
		);
	});
});
