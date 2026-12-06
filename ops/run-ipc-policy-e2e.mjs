#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";

const REPO_ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const LABELS = ["pet-console", "pet-quick-input", "pet-story", "pet-gallery-preview", "pet-lab", "pet-resize-editor", "pet-assistant-space", "pet-chat", "ipc-e2e-untrusted"];
const activeChildren = new Set();

function stopChild(child) {
	try { process.kill(-child.pid, "SIGKILL"); }
	catch { child.kill("SIGKILL"); }
}

export function assertIpcPolicyResult(result) {
	if (result?.status !== "ipc-policy-passed" || result.error) throw new Error(`Native fixture failed: ${JSON.stringify(result)}`);
	if (!Array.isArray(result.labels) || LABELS.some((label) => !result.labels.includes(label))) throw new Error("Native fixture did not probe every formal and untrusted window");
	if (!Array.isArray(result.checks) || result.checks.length === 0 || result.checks.some((check) => check.ok !== true)) throw new Error("Native fixture reported missing or failed checks");
	const ids = new Set(result.checks.map((check) => check.id));
	for (const id of [
		"main:window-show", "main:refresh_system_presence_menu", "main:store-denied", "main:suite-read-denied", "main:handoff-authenticated",
		"main:handoff-signature-verified", "main:handoff-forged-denied", "main:handoff-verification-replay-denied",
		"main:quick-input-presence", "pet-quick-input:thinking-ack", "pet-quick-input:working-ack",
		"pet-chat:handoff-authenticated", "pet-chat:handoff-signature-verified", "pet-chat:handoff-forged-denied", "pet-chat:handoff-verification-replay-denied", "pet-chat:handoff-replay-denied", "pet-console:show_main_pet_from_presence", "pet-quick-input:asset-index-read",
		"pet-chat:assistant_set_permission-retired", "pet-chat:assistant_resolve_approval-retired", "pet-chat:chat_turn_resolve_approval-retired",
		"main:resize-apply-source-denied", "main:resize-ready-signature-verified", "main:resize-apply-signature-verified", "main:resize-apply-forged-denied", "main:resize-apply-verification-replay-denied",
		"pet-resize-editor:init-signature-verified", "pet-resize-editor:init-forged-denied", "pet-resize-editor:init-verification-replay-denied", "pet-resize-editor:apply-source-mismatch-denied", "pet-resize-editor:init-source-denied", "pet-resize-editor:ready-replay-denied", "pet-resize-editor:apply-replay-denied",
		"ipc-e2e-untrusted:exit-denied", "ipc-e2e-untrusted:window-write-denied", "ipc-e2e-untrusted:window-sync-denied", "ipc-e2e-untrusted:suite-read-denied", "ipc-e2e-untrusted:suite-write-denied", "ipc-e2e-untrusted:window-hide-denied", "ipc-e2e-untrusted:store-denied",
	]) if (!ids.has(id)) throw new Error(`Required native check missing: ${id}`);
	return result.checks.length;
}

function run(command, args, { env = {}, timeoutMs = 240_000 } = {}) {
	return new Promise((resolveRun, rejectRun) => {
		const child = spawn(command, args, { cwd: REPO_ROOT, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
		activeChildren.add(child);
		let stdout = "";
		let stderr = "";
		const timer = setTimeout(() => { stopChild(child); rejectRun(new Error(`Timed out: ${command} ${args.join(" ")}`)); }, timeoutMs);
		child.stdout.on("data", (chunk) => { stdout += chunk; });
		child.stderr.on("data", (chunk) => { stderr += chunk; });
		child.on("error", (error) => { clearTimeout(timer); activeChildren.delete(child); rejectRun(error); });
		child.on("close", (code) => {
			clearTimeout(timer);
			activeChildren.delete(child);
			if (code === 0) resolveRun({ stdout, stderr });
			else rejectRun(new Error(`Process exited ${code}: ${stderr.slice(-5000)}\n${stdout.slice(-5000)}`));
		});
	});
}

async function main() {
	if (process.platform !== "darwin") throw new Error("Native IPC E2E currently targets macOS WebView");
	const cargoBin = join(homedir(), ".cargo", "bin");
	process.env.PATH = `${cargoBin}:${process.env.PATH ?? ""}`;
	const fixtureRoot = mkdtempSync(join(tmpdir(), "zpet-ipc-e2e-"));
	const identifier = `com.qzq.zpet.ipc-e2e-${process.pid}`;
	const configOverlay = join(fixtureRoot, "tauri.ipc-e2e.json");
	const fixtureHome = join(fixtureRoot, "home");
	const forbiddenPath = join(fixtureRoot, "unselected.zpet");
	const sentinel = "unselected-native-ipc-fixture";
	const productionConfig = join(REPO_ROOT, "src-tauri", "tauri.conf.json");
	const originalConfig = readFileSync(productionConfig, "utf8");
	mkdirSync(fixtureHome);
	writeFileSync(forbiddenPath, sentinel);
	writeFileSync(configOverlay, JSON.stringify(createE2eCapabilityOverlay({
		capabilitiesDirectory: join(REPO_ROOT, "src-tauri", "capabilities"), identifier,
		reportingWindows: LABELS,
	}), null, 2));
	const cleanup = () => {
		for (const child of activeChildren) stopChild(child);
		rmSync(fixtureRoot, { recursive: true, force: true });
	};
	process.on("exit", cleanup);
	process.on("SIGINT", () => { cleanup(); process.exit(130); });
	process.on("SIGTERM", () => { cleanup(); process.exit(143); });
	try {
		console.log(`[ipc-policy-e2e] building isolated ${identifier} (production config unchanged)`);
		await run("npx", ["tauri", "build", "--debug", "--no-bundle", "--config", configOverlay], { timeoutMs: 15 * 60_000 });
		const binary = join(REPO_ROOT, "src-tauri", "target", "debug", "z-pet");
		if (!existsSync(binary)) throw new Error("Native debug binary missing");
		console.log("[ipc-policy-e2e] running native formal/unknown window probes and chat handoff");
		const output = await run(binary, [], { env: {
			HOME: fixtureHome, ZPET_IPC_POLICY_E2E: "1", ZPET_E2E_EXIT: "1",
			ZPET_IPC_POLICY_E2E_PATH: forbiddenPath,
			ZPET_PREFERENCES_E2E: "0", ZPET_AI_PERSISTENCE_E2E: "0", Z_PET_CHAT_TRANSPORT_SMOKE: "0",
		} });
		const line = output.stdout.split("\n").find((value) => value.includes(RESULT_PREFIX));
		if (!line) throw new Error(`Missing native result: ${output.stderr.slice(-3000)}\n${output.stdout.slice(-3000)}`);
		const result = JSON.parse(line.slice(line.indexOf(RESULT_PREFIX) + RESULT_PREFIX.length).trim());
		const checkCount = assertIpcPolicyResult(result);
		if (readFileSync(forbiddenPath, "utf8") !== sentinel) throw new Error("Unselected suite file was modified");
		if (existsSync(join(fixtureHome, "Library", "Application Support", identifier, "pet-window-state.json"))) throw new Error("Denied caller wrote host window state");
		if (readFileSync(productionConfig, "utf8") !== originalConfig) throw new Error("Production configuration changed during E2E");
		const reportPath = join(REPO_ROOT, "local", "ipc-policy-e2e", "latest.json");
		mkdirSync(dirname(reportPath), { recursive: true });
		writeFileSync(reportPath, `${JSON.stringify({ identifier, checkCount, ...result }, null, 2)}\n`);
		console.log(`[ipc-policy-e2e] ALL CHECKS PASSED (${checkCount} checks, ${result.labels.length} probe windows)`);
		console.log(`[ipc-policy-e2e] report: ${reportPath}`);
	} finally { cleanup(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error) => { console.error(`[ipc-policy-e2e] FAILED: ${error.message}`); process.exitCode = 1; });
}
