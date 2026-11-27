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
		// 2026-09-25 白屏排查确认的动态裸导入依赖必须预打包，
		// 防止后开子窗口触发运行中 re-optimize。
		// WebView AI SDK 执行器已随 ZP-2026-0129 退役并从依赖中移除，
		// ai / @ai-sdk/* / @openrouter/ai-sdk-provider 不再属于该清单。
		expect(config.optimizeDeps.include).toEqual(
			expect.arrayContaining([
				'markdown-it',
				'fflate',
				'@tauri-apps/api/path',
				'@tauri-apps/plugin-store',
				'@tauri-apps/plugin-dialog',
				'@tauri-apps/plugin-opener',
			]),
		);
	});

	it('keeps the 500 kB chunk warning silent above the audited app chunk size', async () => {
		const config = await resolveConfig({}, 'build');

		// app chunk ~565 kB 不是性能故障（架构健康审计 2026-10-24 / 2026-11-02）；
		// chunkSizeWarningLimit 提到 1 MiB 屏蔽日常噪音，翻倍级回归仍会报警。
		expect(config.build.chunkSizeWarningLimit).toBe(1024);
	});
});
