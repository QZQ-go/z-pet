#!/usr/bin/env node
// ZP-2026-0084：AI 配置持久化桌面重启 E2E。
//
// 用临时 identifier（com.qzq.zpet.e2e，与 preferences e2e 共用隔离 AppLocalData
// 但各自清理）+ 隔离 HOME 构建并两次启动 debug 二进制：
//   1. save 启动：bootstrap → saveConfiguration → setCredential → flush 落盘
//      （与控制台保存流程同序），随后进程退出（内存清空 = 重启前半段）。
//   2. read 启动：冷启动 bootstrap → 读回同一连接、同一 credentialRef、
//      同一模型，且本机凭据文件中连接级 key 可用（ai_has_chat_credential）。
// 全程凭据只写入 e2e 隔离 HOME 下的 ~/.zpet/credentials.json，不触碰真实
// 用户数据；结果以 ZPET_E2E_RESULT: JSON 行输出。

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import { resolveInstanceProfileHome } from "./profile-paths.mjs";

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
const RUN_TIMEOUT_MS = 120_000;

function log(message) {
	console.log(`[ai-persistence-e2e] ${message}`);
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

function runE2eBinary(action, e2eHome) {
	const env = {
		ZPET_AI_PERSISTENCE_E2E: "1",
		ZPET_AI_PERSISTENCE_E2E_ACTION: action,
		ZPET_E2E_EXIT: "1",
		// 隔离凭据根：`~/.zpet/credentials.json` 只落在 e2e 专用 HOME。
		HOME: e2eHome,
	};

	return new Promise((resolveRun, rejectRun) => {
		let result = null;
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
			for (const line of String(chunk).split("\n")) {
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

function assert(condition, message) {
	if (!condition) {
		throw new Error(`assertion failed: ${message}`);
	}
	log(`ok: ${message}`);
}

async function main() {
	if (process.platform !== "darwin") {
		throw new Error("ai persistence e2e currently targets macOS (AppLocalData layout)");
	}

	const originalConf = readFileSync(TAURI_CONF, "utf8");
	const configRoot = mkdtempSync(join(tmpdir(), "zpet-ai-e2e-config-"));
	const configOverlay = join(configRoot, "tauri.e2e.json");
	let restored = false;
	const restoreConf = () => {
		if (!restored) {
			restored = true;
			rmSync(configRoot, { recursive: true, force: true });
			log("temporary capability config removed");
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

	// 1. 临时 identifier + 隔离 AppLocalData + 隔离 HOME（凭据根）。
	const conf = JSON.parse(originalConf);
	assert(conf.identifier === "com.qzq.zpet", "production identifier snapshot");
	writeFileSync(configOverlay, JSON.stringify(createE2eCapabilityOverlay({
		capabilitiesDirectory: join(REPO_ROOT, "src-tauri", "capabilities"),
		identifier: E2E_IDENTIFIER,
		aiStoreMain: true,
	}), null, 2));
	log(`identifier switched to ${E2E_IDENTIFIER}`);

	if (existsSync(E2E_APP_DATA)) {
		rmSync(E2E_APP_DATA, { recursive: true, force: true });
		log("isolated AppLocalData cleaned");
	}
	const e2eHome = mkdtempSync(join(tmpdir(), "zpet-ai-e2e-home-"));
	log(`isolated credentials HOME: ${e2eHome}`);

	try {
		// 2. debug 构建（no-bundle；与 preferences e2e 共用产物缓存）。
		if (!existsSync(DEBUG_BINARY)) {
			log("building debug binary (first run may take a while)...");
		}
		await run("npx", ["tauri", "build", "--debug", "--no-bundle", "--config", configOverlay], { timeoutMs: BUILD_TIMEOUT_MS });
		assert(existsSync(DEBUG_BINARY), "debug binary exists");

		// 3. save 启动：与控制台保存同序（配置 → 凭据 → flush）后退出。
		const save = await runE2eBinary("save", e2eHome);
		assert(save.status === "saved", `save reported saved (got ${save.status})`);
		assert(typeof save.credentialRef === "string" && save.credentialRef.startsWith("ai-connection:"), `save produced connection credentialRef (${save.credentialRef})`);
		assert(save.modelId === "e2e-model", "save recorded e2e model");
		assert(existsSync(join(e2eHome, ".zpet", "credentials.json")), "credentials file exists in isolated HOME");

		// 4. read 启动：全新进程冷启动（重启语义），读回同一持久化事实。
		const read = await runE2eBinary("read", e2eHome);
		assert(read.status === "read-ready", `cold-start read ready (got ${read.status})`);
		assert(read.credentialRef === save.credentialRef, `same credentialRef after restart (${read.credentialRef} === ${save.credentialRef})`);
		assert(read.modelId === save.modelId, "same model after restart");
		assert(read.configurationId === save.configurationId, "same configuration id after restart");
		assert(read.credentialStatus === "configured", `frontend credential status configured (got ${read.credentialStatus})`);
		assert(read.nativeCredentialPresent === true, "native credential lookup present after restart");
		// 用户数据位于 profile 的 settings 分区；非默认 identifier 的实例由壳层
		// 隔离到自己 application support 下的 profile（ZP-2026-0181），该目录跟随
		// 隔离 HOME，真实用户目录不受影响。
		assert(
			existsSync(join(
				resolveInstanceProfileHome({ identifier: E2E_IDENTIFIER, env: { HOME: e2eHome } }),
				"data", "settings", "ai-settings.json",
			)),
			"ai-settings.json exists in the isolated profile settings directory",
		);

		log("ALL CHECKS PASSED");
	} finally {
		rmSync(e2eHome, { recursive: true, force: true });
		log("isolated credentials HOME removed");
		if (existsSync(E2E_APP_DATA)) {
			rmSync(E2E_APP_DATA, { recursive: true, force: true });
			log("isolated AppLocalData removed");
		}
		restoreConf();
	}
}

main().catch((error) => {
	console.error(`[ai-persistence-e2e] FAILED: ${error.message}`);
	process.exit(1);
});
