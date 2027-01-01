import { defineConfig, type Plugin, type ServerOptions } from "vite";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildJsNotices, JS_NOTICE_NAME } from "./ops/build-js-notices.mjs";
import { viteModuleDiagnostics } from "./ops/vite-module-diagnostics";

const HMR_LOCALHOST = "127.0.0.1";
// Node v17+ 在 Windows 上把 localhost 解析为 ::1，Vite 默认只监听 IPv6 回环；
// Tauri CLI 的 devUrl 探测与本仓库脚本（launch-dev-pet 等）都连 127.0.0.1，
// 因此默认显式绑定 IPv4 回环，避免双栈解析差异导致 dev 启动挂起。
const DEFAULT_DEV_LISTEN_HOST = "127.0.0.1";
const WATCH_IGNORED_PATHS = [
	"**/src-tauri/**",
	"**/.worktrees/**",
	"**/dist/**",
	"**/local/reference/**",
	"**/logs/vite-module-errors-*.jsonl*",
];
// 子窗口（console/chat）与 QA 入口的视图代码会经动态 import 拉起这些裸依赖。
// 在 dev server 启动时一次性预打包，避免运行中 re-optimize（见 optimizeDeps 注释）。
const PREBUNDLED_RUNTIME_DEPS = [
	"@tauri-apps/api/core",
	"@tauri-apps/api/dpi",
	"@tauri-apps/api/event",
	"@tauri-apps/api/path",
	"@tauri-apps/api/webviewWindow",
	"@tauri-apps/api/window",
	"@tauri-apps/plugin-dialog",
	"@tauri-apps/plugin-opener",
	"@tauri-apps/plugin-store",
	"fflate",
	"markdown-it",
	"markdown-it/lib/token.mjs",
	"lucide",
];

export function resolveTauriViteServerConfig(host: string | undefined) {
	const hmrHost = host === "0.0.0.0" ? HMR_LOCALHOST : host;

	return {
		port: 1420,
		strictPort: true,
		host: host || DEFAULT_DEV_LISTEN_HOST,
		// 不单独配置 hmr 端口：HMR WebSocket 必须挂在 dev server 自身端口
		// (1420) 上。指向一个没有监听者的独立端口会让所有 WebView 的 HMR
		// 客户端永远连不上，vite 也就无法送达修复过期优化依赖所需的
		// full-reload（2026-09-25 白屏排查确认为复发根因之一）。
		hmr: hmrHost
			? {
				protocol: "ws" as const,
				host: hmrHost,
			}
			: undefined,
		watch: {
			// Ignore generated output and local worktrees so parallel builds do not reload this app.
			ignored: WATCH_IGNORED_PATHS,
		},
	} satisfies ServerOptions;
}

// https://vite.dev/config/
export default defineConfig(async () => ({
	clearScreen: false,
	plugins: [viteModuleDiagnostics(), {
		name: "z-pet-js-license-notices",
		apply: "build",
		async generateBundle(_options, bundle) {
			const renderedModules = Object.values(bundle).flatMap((entry) => entry.type === "chunk"
				? Object.entries(entry.modules).filter(([, module]) => module.renderedLength > 0).map(([id]) => id)
				: []);
			const source = await buildJsNotices(fileURLToPath(new URL(".", import.meta.url)), renderedModules);
			this.emitFile({
				type: "asset",
				fileName: JS_NOTICE_NAME,
				source,
			});
		},
		async writeBundle(_options, bundle) {
			const notice = bundle[JS_NOTICE_NAME];
			if (notice?.type !== "asset") throw new Error(`Missing generated ${JS_NOTICE_NAME}`);
			await writeFile(new URL(`./src-tauri/resources/dependency-notices/${JS_NOTICE_NAME}`, import.meta.url), notice.source);
		},
	} satisfies Plugin],
	server: resolveTauriViteServerConfig(process.env.TAURI_DEV_HOST),
	// 单入口 app chunk 稳定在 ~565 kB（gzip ~154 kB），Vite 默认 500 kB 阈值
	// 会让每次 `npm run build` 都输出一条大 chunk 提示。架构健康审计
	// （2026-10-24 与 2026-11-02）已确认它不是性能故障，只是单入口应用的
	// 自然结果；阈值提到 1 MiB，屏蔽日常噪音，仍对翻倍级回归保留报警。
	build: {
		chunkSizeWarningLimit: 1024,
	},
	// Tauri's long-lived secondary windows can request optimized dependencies
	// after source changes. Rebuild the cache on each dev-server start so an
	// outdated dep cannot leave chat or console with an empty WebView.
	//
	// `include` 是另一半关键：动态 `import("markdown-it")` 形式的裸依赖
	// 不会进入初始扫描，缺了这个清单时每个后开的视图都会在运行中触发
	// re-optimize，滚动相关依赖的 `?v=` hash；仍持有旧 URL 的窗口与
	// transform 缓存会收到 504 outdated-dep，动态 import 失败，WebView
	// 停在空白页（2026-09-18 与 2026-09-25 两次确认）。
	optimizeDeps: {
		// 单入口应用；不要扫描 local/reference 或临时 QA HTML 中的外部依赖。
		entries: ["index.html"],
		force: true,
		include: PREBUNDLED_RUNTIME_DEPS,
	},
}));
