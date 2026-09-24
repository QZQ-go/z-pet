import { defineConfig } from "vite";

const HMR_PORT = 1421;
const HMR_LOCALHOST = "127.0.0.1";
// Node v17+ 在 Windows 上把 localhost 解析为 ::1，Vite 默认只监听 IPv6 回环；
// Tauri CLI 的 devUrl 探测与本仓库脚本（launch-dev-pet 等）都连 127.0.0.1，
// 因此默认显式绑定 IPv4 回环，避免双栈解析差异导致 dev 启动挂起。
const DEFAULT_DEV_LISTEN_HOST = "127.0.0.1";
const WATCH_IGNORED_PATHS = [
	"**/src-tauri/**",
	"**/.worktrees/**",
	"**/dist/**",
];

export function resolveTauriViteServerConfig(host: string | undefined) {
	const hmrHost = host === "0.0.0.0" ? HMR_LOCALHOST : host;

	return {
		port: 1420,
		strictPort: true,
		host: host || DEFAULT_DEV_LISTEN_HOST,
		hmr: hmrHost
			? {
				protocol: "ws" as const,
				host: hmrHost,
				port: HMR_PORT,
			}
			: undefined,
		watch: {
			// Ignore generated output and local worktrees so parallel builds do not reload this app.
			ignored: WATCH_IGNORED_PATHS,
		},
		// Tauri's long-lived secondary windows can request optimized dependencies
		// after source changes. Rebuild the cache on each dev-server start so an
		// outdated dep cannot leave chat or console with an empty WebView.
		optimizeDeps: {
			force: true,
		},
	};
}

// https://vite.dev/config/
export default defineConfig(async () => ({

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
	clearScreen: false,
	// 2. tauri expects a fixed port, fail if that port is not available
	server: resolveTauriViteServerConfig(process.env.TAURI_DEV_HOST),
}));
