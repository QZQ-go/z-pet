#!/usr/bin/env node
// ZP-2026-0069：Preferences 隔离 E2E。
//
// 用临时 identifier（com.qzq.zpet.e2e）构建 debug 包并交替以 packaged origin
// 与 dev origin 启动，验证两者读写同一 AppLocalData canonical：
//   1. packaged 读（bootstrap ready，记录 revision R0，默认 theme=light）
//   2. packaged 写（set-divider=62，CAS 提交）
//   3. packaged 再读（revision 增长、divider 保持 62）
//   4. packaged 写主题（set-theme=dark，ZP-2026-0097 最小主题偏好覆盖）
//   5. packaged 再读（revision 再增长一次、theme=dark、divider 不回退）
//   6. packaged cross-window（ZP-2026-0097）：主窗口打开 pet-chat 标签的第二
//      真实窗口，二级窗口用生产 mountPetTheme 应用 data-pet-theme；主窗口提交
//      主题翻转后，二级窗口必须经原生 revision 广播追平 DOM 主题
//   7. dev origin 读（http://127.0.0.1:1420 origin）读到 cross-window 之后的
//      同一 revision、divider 与最终主题
// 全程使用隔离 AppLocalData（e2e identifier），结束清理；不触碰真实
// com.qzq.zpet 用户数据。结果以 ZPET_E2E_RESULT: JSON 行输出。

import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import net from "node:net";

// cargo 不在默认 PATH 时（常见安装位置）补上，避免 tauri CLI 找不到工具链。
const cargoBin = join(homedir(), ".cargo", "bin");
if (cargoBin && !process.env.PATH?.includes(cargoBin)) {
	process.env.PATH = `${cargoBin}:${process.env.PATH ?? ""}`;
}

const REPO_ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
const TAURI_CONF = join(REPO_ROOT, "src-tauri", "tauri.conf.json");
const E2E_IDENTIFIER = "com.qzq.zpet.e2e";
const E2E_APP_DATA = join(
	homedir(),
	"Library",
	"Application Support",
	E2E_IDENTIFIER,
);
const DEBUG_BINARY = join(REPO_ROOT, "src-tauri", "target", "debug", "z-pet");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const BUILD_TIMEOUT_MS = 15 * 60 * 1000;
const RUN_TIMEOUT_MS = 240_000;

function log(message) {
	console.log(`[preferences-e2e] ${message}`);
}

function isPortOpen(port) {
	return new Promise((resolvePort) => {
		const socket = net.connect({ host: "127.0.0.1", port });
		socket.once("connect", () => {
			socket.destroy();
			resolvePort(true);
		});
		socket.once("error", () => {
			socket.destroy();
			resolvePort(false);
		});
	});
}

function run(command, args, options = {}) {
	return new Promise((resolveRun, rejectRun) => {
		const child = spawn(command, args, {
			cwd: REPO_ROOT,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, ...options.env },
			detached: options.detached === true,
		});
		let stdout = "";
		let stderr = "";
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			rejectRun(new Error(`command timed out: ${command} ${args.join(" ")}`));
		}, options.timeoutMs ?? RUN_TIMEOUT_MS);

		child.stdout.on("data", (chunk) => {
			stdout += chunk;
			if (options.onStdoutLine) {
				for (const line of String(chunk).split("\n")) {
					options.onStdoutLine(line);
				}
			}
		});
		child.stderr.on("data", (chunk) => {
			stderr += chunk;
		});
		child.on("error", (error) => {
			clearTimeout(timer);
			rejectRun(error);
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			if (code === 0 || options.acceptAnyExit) {
				resolveRun({ stdout, stderr });
			} else {
				rejectRun(new Error(`command failed (${code}): ${command} ${args.join(" ")}\n${stderr.slice(-2000)}`));
			}
		});
	});
}

function killProcessGroup(child) {
	try {
		process.kill(-child.pid, "SIGTERM");
	} catch {
		child.kill("SIGTERM");
	}
}

function runE2eBinary(action, value) {
	const env = {
		ZPET_PREFERENCES_E2E: "1",
		ZPET_PREFERENCES_E2E_ACTION: action,
		ZPET_E2E_EXIT: "1",
	};
	if (value !== undefined) {
		env.ZPET_PREFERENCES_E2E_VALUE = value;
	}

	return new Promise((resolveRun, rejectRun) => {
		let result = null;
		let pendingStdout = "";
		const child = spawn(DEBUG_BINARY, [], {
			cwd: REPO_ROOT,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, ...env },
		});
		const timer = setTimeout(() => {
			killProcessGroup(child);
			rejectRun(new Error(`e2e run timed out: action=${action}`));
		}, RUN_TIMEOUT_MS);

		child.stdout.on("data", (chunk) => {
			pendingStdout += String(chunk);
			const lines = pendingStdout.split("\n");
			pendingStdout = lines.pop() ?? "";
			for (const line of lines) {
				const marker = line.indexOf(RESULT_PREFIX);
				if (marker >= 0) {
					try {
						result = JSON.parse(line.slice(marker + RESULT_PREFIX.length).trim());
					} catch {
						// 结果行解析失败时保持 null，最终按缺失处理。
					}
				}
			}
		});
		child.on("error", (error) => {
			clearTimeout(timer);
			rejectRun(error);
		});
		child.on("close", () => {
			clearTimeout(timer);
			if (result) {
				resolveRun(result);
			} else {
				rejectRun(new Error(`no ${RESULT_PREFIX} line captured for action=${action}`));
			}
		});
	});
}

async function runE2eDevOrigin() {
	const reuseExistingDevServer = await isPortOpen(1420);
	const tauriArgs = ["tauri", "dev", "--no-watch"];
	if (reuseExistingDevServer) {
		// The user's dev server already owns Vite's fixed port. Override only the
		// Tauri hook so this isolated E2E can reuse that origin without starting
		// a second Vite process.
		tauriArgs.push("--config", JSON.stringify({
			identifier: E2E_IDENTIFIER,
			build: { beforeDevCommand: "" },
		}));
		log("reusing existing dev server at http://127.0.0.1:1420");
	}
	return new Promise((resolveRun, rejectRun) => {
		let result = null;
		let settled = false;
		const child = spawn("npx", tauriArgs, {
			cwd: REPO_ROOT,
			stdio: ["ignore", "pipe", "pipe"],
			env: {
				...process.env,
				ZPET_PREFERENCES_E2E: "1",
				ZPET_PREFERENCES_E2E_ACTION: "read",
				ZPET_E2E_EXIT: "1",
			},
			detached: true,
		});
		const finish = (error, value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			// Only descendants of this detached Tauri invocation belong to this
			// group. An existing Vite server is outside it.
			killProcessGroup(child);
			if (error) rejectRun(error);
			else resolveRun(value);
		};
		const timer = setTimeout(() => {
			finish(new Error("dev-origin e2e run timed out"));
		}, BUILD_TIMEOUT_MS);

		let pendingStdout = "";
		const handleStdoutLine = (line) => {
			const marker = line.indexOf(RESULT_PREFIX);
			if (marker >= 0 && !result) {
				try {
					result = JSON.parse(line.slice(marker + RESULT_PREFIX.length).trim());
				} catch {
					// 等待下一条可解析结果行。
				}
			}
		};
		child.stdout.on("data", (chunk) => {
			pendingStdout += String(chunk);
			const lines = pendingStdout.split("\n");
			pendingStdout = lines.pop() ?? "";
			for (const line of lines) handleStdoutLine(line);
		});
		child.stderr.on("data", () => {
			// tauri dev 的构建进度走 stderr，忽略。
		});
		child.on("close", (code, signal) => {
			if (pendingStdout) handleStdoutLine(pendingStdout);
			if (result) {
				finish(null, result);
			} else if (!settled) {
				finish(new Error(`dev-origin process exited before result (code=${code}, signal=${signal ?? "none"})`));
			}
		});
		child.on("error", (error) => finish(error));
	});
}

function assert(condition, message) {
	if (!condition) {
		throw new Error(`assertion failed: ${message}`);
	}
	log(`ok: ${message}`);
}

async function main() {
	if (process.platform !== "darwin") {
		throw new Error("preferences e2e currently targets macOS (AppLocalData layout)");
	}

	const originalConf = readFileSync(TAURI_CONF, "utf8");
	let restored = false;
	const restoreConf = () => {
		if (!restored) {
			restored = true;
			writeFileSync(TAURI_CONF, originalConf);
			log("tauri.conf.json restored");
		}
	};
	process.on("exit", restoreConf);
	process.on("SIGINT", () => {
		restoreConf();
		process.exit(130);
	});
	process.on("SIGTERM", () => {
		restoreConf();
		process.exit(143);
	});

	// 1. 临时 identifier + 清理隔离 AppLocalData。
	const conf = JSON.parse(originalConf);
	assert(conf.identifier === "com.qzq.zpet", "production identifier snapshot");
	writeFileSync(TAURI_CONF, JSON.stringify({ ...conf, identifier: E2E_IDENTIFIER }, null, 2));
	log(`identifier switched to ${E2E_IDENTIFIER}`);

	if (existsSync(E2E_APP_DATA)) {
		rmSync(E2E_APP_DATA, { recursive: true, force: true });
		log("isolated AppLocalData cleaned");
	}

	try {
		// 2. debug 构建（no-bundle；产物即 dev profile 二进制）。
		if (!existsSync(DEBUG_BINARY)) {
			log("building debug binary (first run may take a while)...");
		}
		await run("npx", [
			"tauri", "build", "--debug", "--no-bundle",
			"--config", JSON.stringify({ identifier: E2E_IDENTIFIER }),
		], { timeoutMs: BUILD_TIMEOUT_MS });
		assert(existsSync(DEBUG_BINARY), "debug binary exists");

		// 3. packaged origin：读 → 写 → 再读。
		const firstRead = await runE2eBinary("read");
		assert(firstRead.status === "ready", `packaged first read ready (got ${firstRead.status})`);
		assert(firstRead.suiteCount === 1 && firstRead.activeSuiteId === "default-suite", "first boot selects the only built-in pet");
		const revision0 = firstRead.revision;
		assert(typeof revision0 === "number", `initial revision is numeric (${revision0})`);
		assert(firstRead.themePreference === "light", `default theme preference is light (got ${firstRead.themePreference})`);

		const write = await runE2eBinary("set-divider", "62");
		assert(write.status === "write-committed", `divider write committed (got ${write.status})`);
		assert(write.dividerPercent === 62, "divider persisted as 62");

		const secondRead = await runE2eBinary("read");
		assert(secondRead.status === "ready", "packaged second read ready");
		assert(secondRead.revision === revision0 + 1, `revision advanced exactly once (${revision0} -> ${secondRead.revision})`);
		assert(secondRead.dividerPercent === 62, "packaged reload keeps divider 62");

		// 4. 主题偏好（ZP-2026-0097）：light → dark 的单次 CAS 写与冷启动读回。
		const themeWrite = await runE2eBinary("set-theme", "dark");
		assert(themeWrite.status === "write-committed", `theme write committed (got ${themeWrite.status})`);
		assert(themeWrite.themePreference === "dark", `theme persisted as dark (got ${themeWrite.themePreference})`);

		const thirdRead = await runE2eBinary("read");
		assert(thirdRead.status === "ready", "packaged third read ready");
		assert(thirdRead.revision === revision0 + 2, `revision advanced exactly once more (${secondRead.revision} -> ${thirdRead.revision})`);
		assert(thirdRead.themePreference === "dark", "packaged reload keeps theme dark");
		assert(thirdRead.dividerPercent === 62, "theme write does not regress divider 62");

		// 5. 原生多窗口主题同步（ZP-2026-0097）：二级真实窗口 observe / propagation。
		const crossWindow = await runE2eBinary("cross-window");
		assert(crossWindow.status === "cross-window-ok", `cross-window theme propagation ok (got ${crossWindow.status})`);
		assert(
			Array.isArray(crossWindow.checks) &&
				crossWindow.checks.length >= 9 &&
				crossWindow.checks.every((check) => check.ok === true),
			"cross-window observe / propagation checks all pass",
		);
		assert(crossWindow.revision === revision0 + 3, `cross-window commit advanced revision once (${thirdRead.revision} -> ${crossWindow.revision})`);
		assert(crossWindow.facts?.initialTheme === "dark", "cross-window starts from the persisted dark theme");
		assert(crossWindow.facts?.targetTheme === "light", "cross-window flips the theme to light");
		assert(crossWindow.themePreference === "light", "main window confirms the flipped theme");
		assert(crossWindow.dividerPercent === 62, "theme flip does not regress divider 62");

		// 6. 在隔离实例退出后放入过期官方内容，验证冷启动原位更新和重复启动幂等。
		const canonical = join(E2E_APP_DATA, "profile", "data", "suite-library", "preferences.json");
		const envelope = JSON.parse(readFileSync(canonical, "utf8"));
		const [builtin] = envelope.preferences.suiteLibrary.suites;
		assert(builtin.id === "default-suite" && builtin.provenance.type === "builtin", "canonical has the stable built-in identity");
		const official = structuredClone(builtin);
		builtin.name = "旧版小 Z";
		builtin.aiPersona.identity.name = "旧版人格";
		builtin.clips = {};
		writeFileSync(canonical, JSON.stringify(envelope));
		const refreshed = await runE2eBinary("read");
		assert(refreshed.status === "ready" && refreshed.revision === crossWindow.revision + 1, "refresh commits exactly once");
		assert(refreshed.suiteCount === 1 && refreshed.activeSuiteId === official.id, "refresh preserves the selected identity");
		const updated = JSON.parse(readFileSync(canonical, "utf8"));
		assert(JSON.stringify(updated.preferences.suiteLibrary.suites[0]) === JSON.stringify(official), "native cache has the current name, persona, actions and clips");

		// 7. dev origin（http://127.0.0.1:1420）读同一 canonical（含 cross-window 提交）。
		const devRead = await runE2eDevOrigin();
		assert(devRead.status === "ready", `dev-origin read ready (got ${devRead.status})`);
		assert(devRead.revision === refreshed.revision, `dev origin reads same revision (${devRead.revision} === ${refreshed.revision})`);
		assert(devRead.dividerPercent === 62, "dev origin reads divider 62");
		assert(devRead.themePreference === crossWindow.facts.targetTheme, `dev origin reads the cross-window theme (${devRead.themePreference})`);
		assert(devRead.activeSuiteId === thirdRead.activeSuiteId, "dev origin reads same active suite");

		log("ALL CHECKS PASSED");
	} finally {
		if (existsSync(E2E_APP_DATA)) {
			rmSync(E2E_APP_DATA, { recursive: true, force: true });
			log("isolated AppLocalData removed");
		}
		restoreConf();
	}
}

main().catch((error) => {
	console.error(`[preferences-e2e] FAILED: ${error.message}`);
	process.exit(1);
});
