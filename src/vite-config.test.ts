import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createServer, resolveConfig } from 'vite';
import { viteModuleDiagnostics } from '../ops/vite-module-diagnostics';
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
    const serverConfig = resolveTauriViteServerConfig('192.0.2.10');

    expect(serverConfig.host).toBe('192.0.2.10');
    expect(serverConfig.hmr).toEqual({
      protocol: 'ws',
      host: '192.0.2.10',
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
      expect.arrayContaining([
        '**/src-tauri/**', '**/.worktrees/**', '**/dist/**', '**/local/reference/**',
        '**/logs/vite-module-errors-*.jsonl*',
      ]),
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

	it('keeps a Vite optimized dependency failure on disk across server restarts', async () => {
		const root = await mkdtemp(join(tmpdir(), 'zpet-vite-diagnostics-'));
		try {
			const dependency = join(root, 'node_modules', 'fixture-dep');
			await mkdir(dependency, { recursive: true });
			await writeFile(join(dependency, 'package.json'), JSON.stringify({
				name: 'fixture-dep', type: 'module', main: 'index.js',
			}));
			await writeFile(join(dependency, 'index.js'), 'export default 1;');

			const server = await createServer({
				root,
				configFile: false,
				logLevel: 'silent',
				cacheDir: 'node_modules/.vite',
				optimizeDeps: { noDiscovery: true, include: ['fixture-dep'], force: true },
				plugins: [viteModuleDiagnostics()],
				server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
			});
			try {
				await server.listen();
				const address = server.httpServer?.address();
				if (!address || typeof address === 'string') throw new Error('Vite is not listening on TCP');
				const { port } = address;
				const baseUrl = 'http://127.0.0.1:' + port;
				const log = join(root, 'logs', 'vite-module-errors-' + port + '.jsonl');

				const client = await fetch(baseUrl + '/@vite/client');
				expect(client.status).toBe(200);
				await client.text();
				await expect(readFile(log, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

				const cache = join(root, 'node_modules', '.vite', 'deps');
				const metadata = await vi.waitFor(() => readFile(join(cache, '_metadata.json'), 'utf8'), { timeout: 3000 });
				const { browserHash } = JSON.parse(metadata);
				// Force Vite's outdated optimization response while keeping its dependency metadata in memory.
				await rm(join(cache, 'fixture-dep.js'));
				const moduleUrl = '/node_modules/.vite/deps/fixture-dep.js?v=' + browserHash;
				const failure = await fetch(baseUrl + moduleUrl + '&token=fixture-marker');
				expect(failure.status).toBe(504);
				expect(failure.statusText).toBe('Outdated Optimize Dep');
				await failure.text();

				const entry = await readFile(log, 'utf8');
				expect(JSON.parse(entry)).toEqual({
					createdAt: expect.any(String), pid: process.pid, port, moduleUrl,
					status: 504, statusMessage: 'Outdated Optimize Dep',
				});
				await server.restart();
				expect(await readFile(log, 'utf8')).toBe(entry);
			} finally {
				await server.close();
			}
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it('registers the module diagnostics plugin only for development', async () => {
		const [dev, build] = await Promise.all([resolveConfig({}, 'serve'), resolveConfig({}, 'build')]);
		const pluginName = 'z-pet-vite-module-diagnostics';
		expect(dev.plugins.map(({ name }) => name)).toContain(pluginName);
		expect(build.plugins.map(({ name }) => name)).not.toContain(pluginName);
	});
});
