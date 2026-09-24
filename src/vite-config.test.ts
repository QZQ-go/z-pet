import { describe, expect, it } from 'vitest';
import { resolveTauriViteServerConfig } from '../vite.config';

describe('vite tauri dev server config', () => {
  it('keeps 0.0.0.0 as the listen host but uses 127.0.0.1 for HMR client connections', () => {
    const serverConfig = resolveTauriViteServerConfig('0.0.0.0');

    expect(serverConfig.host).toBe('0.0.0.0');
    expect(serverConfig.hmr).toEqual({
      protocol: 'ws',
      host: '127.0.0.1',
      port: 1421,
    });
  });

  it('uses the provided host directly when it is client-connectable', () => {
    const serverConfig = resolveTauriViteServerConfig('192.168.1.8');

    expect(serverConfig.host).toBe('192.168.1.8');
    expect(serverConfig.hmr).toEqual({
      protocol: 'ws',
      host: '192.168.1.8',
      port: 1421,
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
      expect.arrayContaining(['**/src-tauri/**', '**/.worktrees/**', '**/dist/**']),
    );
  });

	it('rebuilds optimized dependencies when the dev server starts', () => {
		const serverConfig = resolveTauriViteServerConfig(undefined);

		expect(serverConfig.optimizeDeps).toEqual({ force: true });
	});
});
