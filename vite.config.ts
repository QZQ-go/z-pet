import { defineConfig } from "vite";

const HMR_PORT = 1421;
const HMR_LOCALHOST = "127.0.0.1";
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
		host: host || false,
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
