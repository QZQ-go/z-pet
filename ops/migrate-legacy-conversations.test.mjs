import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, mkdir, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionManager } from "./pi/pi-session-surface.mjs";
import { migrateLegacyConversations } from "./migrate-legacy-conversations.mjs";
import { PROTOCOL_VERSION } from "./pi/agent.mjs";

const roots = [];
const children = new Set();

// A process that kills itself with SIGKILL reports the POSIX signal on Unix.
// Windows reports the forced termination as exit code 1 instead.
function expectSelfKilled(result) {
	if (process.platform === "win32") {
		expect(result).toEqual({ code: 1, signal: null });
		return;
	}
	expect(result).toEqual({ code: null, signal: "SIGKILL" });
}

async function killMigrationAt(paths, stage) {
	const migrationModule = new URL("./migrate-legacy-conversations.mjs", import.meta.url).href;
	const options = JSON.stringify({ sourceDirectory: paths.source, targetDirectory: paths.target });
	const script = `
		import { migrateLegacyConversations } from ${JSON.stringify(migrationModule)};
		const options = ${options};
	options[${JSON.stringify(stage)}] = (conversationId) => {
		if (${JSON.stringify(stage.startsWith("afterLock"))} || conversationId === "00-good") process.kill(process.pid, "SIGKILL");
		};
		await migrateLegacyConversations(options);
	`;
	const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
		cwd: process.cwd(),
		stdio: ["ignore", "pipe", "pipe"],
	});
	const [code, signal] = await once(child, "close");
	return { code, signal };
}

async function continueInSessionWorker({ directory, file, id, branchFrom }) {
	const providerBodies = [];
	const providerErrors = [];
	const server = createServer(async (request, response) => {
		try {
			expect(request.url).toBe("/v1/chat/completions");
			let raw = "";
			for await (const fragment of request) raw += fragment;
			providerBodies.push(JSON.parse(raw));
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(
				'data: {"choices":[{"index":0,"delta":{"content":"Continued from the imported history."},"finish_reason":null}]}\n\n'
				+ 'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n'
				+ "data: [DONE]\n\n",
			);
		} catch (error) {
			providerErrors.push(error);
			response.writeHead(500, { "content-type": "application/json" });
			response.end(JSON.stringify({ error: { message: "Synthetic migration fixture failed" } }));
		}
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
	const child = spawn(process.execPath, [fileURLToPath(new URL("./pi/session-worker.mjs", import.meta.url))], {
		stdio: ["pipe", "pipe", "pipe"],
		env: { ...process.env, ZPET_CHAT_DIAGNOSTICS: "off" },
	});
	children.add(child);
	const exited = once(child, "close");
	const frames = [];
	let stderr = "";
	child.stderr.on("data", (fragment) => { stderr += fragment; });
	const lines = createInterface({ input: child.stdout });
	lines.on("line", (line) => frames.push(JSON.parse(line).event));
	try {
		await vi.waitFor(() => expect(frames[0]?.type).toBe("ready"), { timeout: 10_000 });
		child.stdin.write(`${JSON.stringify({
			version: PROTOCOL_VERSION,
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			apiFormat: "openai-chat-completions",
			credentialPolicy: "required",
			assistantContext: "Synthetic pet context",
			fileTools: false,
			webSearch: false,
			petFeedback: false,
			appTools: false,
			model: "migration-loopback",
			apiKey: "synthetic-key",
			baseUrl,
			piSessionId: id,
			messages: [{ role: "user", content: "Continue the migrated conversation" }],
			session: {
				dir: directory,
				file,
				id,
				cwd: process.cwd(),
				branchFrom,
				attempt: { attemptId: "next-attempt", submissionId: "next-submission", messageId: "next-message", retryOf: null },
			},
		})}\n`);
		await vi.waitFor(() => expect(frames.at(-1)?.type).toBe("completed"), { timeout: 15_000 });
		const [code, signal] = await exited;
		return { providerBodies, providerErrors, frames, stderr, code, signal };
	} finally {
		lines.close();
		children.delete(child);
		if (child.exitCode === null) {
			child.kill("SIGKILL");
			await exited;
		}
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	}
}

async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "zpet-conversation-migration-"));
	roots.push(root);
	const exportRoot = join(root, "profile-export");
	const source = join(exportRoot, "data", "data", "conversations");
	await mkdir(source, { recursive: true });
	await mkdir(join(exportRoot, "data", "workspace", "projects"), { recursive: true });
	await writeFile(join(exportRoot, "data", "workspace", "projects", "README.md"), "Synthetic workspace file");
	await writeFile(join(exportRoot, "data", "credentials.json"), JSON.stringify({ synthetic: "fixture-only" }));
	const database = new DatabaseSync(join(source, "chat.sqlite"));
	database.exec(`
		CREATE TABLE chat_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
		INSERT INTO chat_meta VALUES ('schema_version', '10', 'now');
		CREATE TABLE chat_sessions (
			id TEXT PRIMARY KEY, title TEXT NOT NULL, suite_id TEXT, created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL, current_message_id TEXT, archived_at TEXT,
			title_source TEXT NOT NULL DEFAULT 'default', linear_history INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE chat_messages (
			id TEXT PRIMARY KEY, session_id TEXT NOT NULL, parent_id TEXT, role TEXT NOT NULL,
			content TEXT NOT NULL, include_in_ai_history INTEGER NOT NULL, created_at TEXT NOT NULL,
			status TEXT, sequence INTEGER
		);
		CREATE TABLE chat_attachments (
			id TEXT PRIMARY KEY, session_id TEXT NOT NULL, message_id TEXT NOT NULL,
			kind TEXT NOT NULL, media_type TEXT NOT NULL, display_name TEXT NOT NULL,
			size_bytes INTEGER NOT NULL, storage_ref TEXT NOT NULL, created_at TEXT NOT NULL
		);
		CREATE TABLE chat_action_events (
			id TEXT PRIMARY KEY, session_id TEXT NOT NULL, message_id TEXT,
			event_kind TEXT NOT NULL, created_at TEXT NOT NULL
		);
	`);
	const insertSession = database.prepare(`
		INSERT INTO chat_sessions (id, title, suite_id, created_at, updated_at, current_message_id, linear_history)
		VALUES (?, ?, ?, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, ?)
	`);
	const insertMessage = database.prepare(`
		INSERT INTO chat_messages (id, session_id, parent_id, role, content, include_in_ai_history, created_at, status, sequence)
		VALUES (?, ?, ?, ?, ?, 1, ?, 'completed', ?)
	`);
	const addSession = (id, { suiteId = "suite-a", linear = true } = {}) => {
		insertSession.run(id, `Title ${id}`, suiteId, null, linear ? 1 : 0);
	};
	const addMessage = (id, sessionId, parentId, role, content, sequence) => {
		insertMessage.run(id, sessionId, parentId, role, content, `2026-12-01T00:00:${String(sequence).padStart(2, "0")}Z`, sequence);
	};
	const addPair = (sessionId, prefix, parentId, sequence) => {
		const userId = `${prefix}-user`;
		const assistantId = `${prefix}-assistant`;
		addMessage(userId, sessionId, parentId, "user", `Question ${prefix}`, sequence);
		addMessage(assistantId, sessionId, userId, "assistant", `Answer ${prefix}`, sequence + 1);
		return { userId, assistantId };
	};

	addSession("00-good");
	const first = addPair("00-good", "first", null, 1);
	const second = addPair("00-good", "second", first.assistantId, 3);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '00-good'").run(second.assistantId);

	addSession("10-attachment");
	const attachmentPair = addPair("10-attachment", "attachment", null, 1);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '10-attachment'").run(attachmentPair.assistantId);
	database.prepare(`INSERT INTO chat_attachments VALUES ('image-1', '10-attachment', ?, 'image', 'image/png', 'pixel.png', 1, 'chat/attachments/10-attachment/image-1.png', 'now')`).run(attachmentPair.userId);
	await mkdir(join(source, "chat", "attachments", "10-attachment"), { recursive: true });
	await writeFile(join(source, "chat", "attachments", "10-attachment", "image-1.png"), Buffer.from([1]));

	addSession("20-audit");
	const auditPair = addPair("20-audit", "audit", null, 1);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '20-audit'").run(auditPair.assistantId);
	database.prepare("INSERT INTO chat_action_events VALUES ('action-1', '20-audit', ?, 'pet-action', 'now')").run(auditPair.assistantId);

	addSession("30-branch");
	const branch = addPair("30-branch", "branch", null, 1);
	addMessage("branch-extra", "30-branch", branch.userId, "assistant", "Other branch", 3);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '30-branch'").run(branch.assistantId);

	addSession("40-half");
	const half = "half-user";
	addMessage(half, "40-half", null, "user", "Unanswered", 1);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '40-half'").run(half);

	addSession("50-no-suite", { suiteId: null });
	const noSuite = addPair("50-no-suite", "no-suite", null, 1);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '50-no-suite'").run(noSuite.assistantId);

	addSession("60-nonlinear", { linear: false });
	const nonLinear = addPair("60-nonlinear", "nonlinear", null, 1);
	database.prepare("UPDATE chat_sessions SET current_message_id = ? WHERE id = '60-nonlinear'").run(nonLinear.assistantId);
	database.close();
	await writeProfileExportManifest(exportRoot);
	return { root, exportRoot, source, target: join(root, "staging", "conversations"), first, second };
}

async function writeProfileExportManifest(exportRoot) {
	const dataRoot = join(exportRoot, "data");
	const files = [];
	const visit = async (directory, relative = "") => {
		for (const entry of await (await import("node:fs/promises")).readdir(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			const pathFromRoot = relative ? `${relative}/${entry.name}` : entry.name;
			if (entry.isDirectory()) await visit(path, pathFromRoot);
			else if (entry.isFile()) {
				const bytes = await readFile(path);
				files.push({
					path: pathFromRoot,
					part: pathFromRoot === "credentials.json" ? "credentials"
						: pathFromRoot.startsWith("workspace/") ? "workspace" : "conversations",
					bytes: bytes.length,
					sha256: createHash("sha256").update(bytes).digest("hex"),
					sqlite: pathFromRoot === "data/conversations/chat.sqlite",
				});
			}
		}
	};
	await visit(dataRoot);
	files.sort((left, right) => left.path.localeCompare(right.path));
	const manifest = {
		format: "z-pet-profile-export",
		version: 1,
		created_at: "2026-12-05T00:00:00Z",
		app_version: "test",
		parts: ["conversations", "workspace", "credentials"],
		includes_credentials: true,
		files,
		total_bytes: files.reduce((sum, file) => sum + file.bytes, 0),
		skipped: [],
	};
	const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
	await writeFile(join(exportRoot, "manifest.json"), manifestBytes);
	await writeFile(join(exportRoot, "receipt.json"), JSON.stringify({
		format: "z-pet-profile-export-receipt",
		version: 1,
		exported_at: manifest.created_at,
		directory: "fixture",
		parts: manifest.parts,
		file_count: files.length,
		total_bytes: manifest.total_bytes,
		manifest_sha256: createHash("sha256").update(manifestBytes).digest("hex"),
		skipped: [],
	}));
}

afterEach(async () => {
	await Promise.all([...children].map(async (child) => {
		const exited = once(child, "close");
		child.kill("SIGKILL");
		await exited;
	}));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("legacy conversation migration", () => {
	it("imports only complete linear text histories and resumes after a committed session", async () => {
		const paths = await fixture();
		let sourceHashBefore;
		const sourceDb = new DatabaseSync(join(paths.source, "chat.sqlite"), { readOnly: true });
		sourceHashBefore = sourceDb.prepare("SELECT count(*) AS count FROM chat_messages").get().count;
		sourceDb.close();

		expectSelfKilled(await killMigrationAt(paths, "afterLockStageWrite"));
		expectSelfKilled(await killMigrationAt(paths, "afterLockAcquired"));
		expectSelfKilled(await killMigrationAt(paths, "afterPiFile"));
		const unboundTurns = new DatabaseSync(join(paths.target, "hosted-turns.sqlite"), { readOnly: true });
		expect(unboundTurns.prepare("SELECT count(*) AS count FROM turn_sessions").get().count).toBe(0);
		unboundTurns.close();

		expectSelfKilled(await killMigrationAt(paths, "afterTurnRecords"));
		const boundTurns = new DatabaseSync(join(paths.target, "hosted-turns.sqlite"), { readOnly: true });
		expect(boundTurns.prepare("SELECT count(*) AS count FROM turn_sessions").get().count).toBe(1);
		boundTurns.close();
		const progress = JSON.parse(await readFile(join(paths.target, "conversation-migration-state.json"), "utf8"));
		expect(progress.completed["00-good"]).toBeUndefined();

		expectSelfKilled(await killMigrationAt(paths, "afterConversation"));

		const receipt = await migrateLegacyConversations({ sourceDirectory: paths.source, targetDirectory: paths.target });
		expect(receipt.sourceSessionCount).toBe(7);
		expect(receipt.migratedSessionCount).toBe(1);
		expect(receipt.migratedMessageCount).toBe(4);
		expect(receipt.migratedAttemptCount).toBe(2);
		expect(await readdir(paths.target)).not.toContain("credentials.json");
		expect(receipt.mappings["00-good"].piSessionId).toMatch(/^legacy-[0-9a-f]{32}$/);
		expect(receipt.skipped.map(({ conversationId, reason }) => [conversationId, reason])).toEqual([
			["10-attachment", "attachments-require-payload-migration"],
			["20-audit", "tool-audit-has-no-replayable-result"],
			["30-branch", "branched-history"],
			["40-half", "history-is-not-complete-user-assistant-pairs"],
			["50-no-suite", "missing-suite-binding"],
			["60-nonlinear", "non-linear-history"],
		]);

		const targetTurns = new DatabaseSync(join(paths.target, "hosted-turns.sqlite"), { readOnly: true });
		expect(targetTurns.prepare("SELECT count(*) AS count FROM turn_sessions").get().count).toBe(1);
		expect(targetTurns.prepare("SELECT count(*) AS count FROM turn_user_messages").get().count).toBe(2);
		expect(targetTurns.prepare("SELECT count(*) AS count FROM turn_attempts WHERE state = 'succeeded' AND active = 0").get().count).toBe(2);
		const attempts = targetTurns.prepare("SELECT attempt_id, message_id, pi_branch_from, pi_marker, pi_leaf FROM turn_attempts ORDER BY sequence").all();
		expect(attempts.map(({ message_id }) => message_id)).toEqual([paths.first.userId, paths.second.userId]);
		expect(attempts[0].pi_branch_from).toBeNull();
		expect(attempts[1].pi_branch_from).toBe(attempts[0].pi_leaf);
		expect(attempts.every(({ pi_marker, pi_leaf }) => pi_marker && pi_leaf)).toBe(true);
		const binding = targetTurns.prepare("SELECT pi_session_id, pi_session_file FROM turn_sessions WHERE conversation_id = '00-good'").get();
		targetTurns.close();

		const sessionPath = join(paths.target, "pi-sessions", binding.pi_session_file);
		const manager = SessionManager.open(sessionPath, join(paths.target, "pi-sessions"), process.cwd());
		expect(manager.getSessionId()).toBe(binding.pi_session_id);
		expect(manager.buildSessionContext().messages.map(({ role, content }) => ({
			role,
			content: Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text).join("") : content,
		}))).toEqual([
			{ role: "user", content: "Question first" },
			{ role: "assistant", content: "Answer first" },
			{ role: "user", content: "Question second" },
			{ role: "assistant", content: "Answer second" },
		]);
		const continuation = await continueInSessionWorker({
			directory: join(paths.target, "pi-sessions"),
			file: binding.pi_session_file,
			id: binding.pi_session_id,
			branchFrom: attempts.at(-1).pi_leaf,
		});
		expect(continuation.code).toBe(0);
		expect(continuation.signal).toBeNull();
		expect(continuation.providerErrors).toEqual([]);
		expect(continuation.stderr).toBe("");
		expect(continuation.providerBodies).toHaveLength(1);
		const submittedHistory = continuation.providerBodies[0].messages
			.filter(({ role }) => role !== "system")
			.map(({ role, content }) => ({
				role,
				content: typeof content === "string" ? content : content.filter((part) => part.type === "text").map((part) => part.text).join(""),
			}));
		expect(submittedHistory).toEqual([
			{ role: "user", content: "Question first" },
			{ role: "assistant", content: "Answer first" },
			{ role: "user", content: "Question second" },
			{ role: "assistant", content: "Answer second" },
			{ role: "user", content: "Continue the migrated conversation" },
		]);
		expect(continuation.frames.some((event) => event.type === "session-commit" && event.entry.role === "assistant")).toBe(true);

		const targetChat = new DatabaseSync(join(paths.target, "chat.sqlite"), { readOnly: true });
		expect(targetChat.prepare("SELECT count(*) AS count FROM chat_messages").get().count).toBe(sourceHashBefore);
		expect(targetChat.prepare("SELECT count(*) AS count FROM chat_action_events WHERE session_id = '20-audit'").get().count).toBe(1);
		expect(targetChat.prepare("SELECT count(*) AS count FROM chat_attachments WHERE session_id = '10-attachment'").get().count).toBe(1);
		targetChat.close();

		const sourceDbAfter = new DatabaseSync(join(paths.source, "chat.sqlite"), { readOnly: true });
		expect(sourceDbAfter.prepare("SELECT count(*) AS count FROM chat_messages").get().count).toBe(sourceHashBefore);
		sourceDbAfter.close();
		expect(await readFile(join(paths.target, "conversation-migration-receipt.json"), "utf8")).toContain('"migratedSessionCount": 1');
	});

	it("refuses to resume into a target associated with a different source snapshot", async () => {
		const paths = await fixture();
		expectSelfKilled(await killMigrationAt(paths, "afterPiFile"));
		const interruptedTurns = new DatabaseSync(join(paths.target, "hosted-turns.sqlite"), { readOnly: true });
		expect(interruptedTurns.prepare("SELECT count(*) AS count FROM turn_sessions").get().count).toBe(0);
		interruptedTurns.close();
		await writeFile(join(paths.source, "changed-after-checkpoint.txt"), "changed");
		await writeProfileExportManifest(paths.exportRoot);
		await expect(migrateLegacyConversations({ sourceDirectory: paths.source, targetDirectory: paths.target }))
			.rejects.toThrow("different source snapshot");
	});

	it("rejects a damaged exported profile before creating a migration target", async () => {
		const paths = await fixture();
		await writeFile(join(paths.source, "chat", "attachments", "10-attachment", "image-1.png"), Buffer.from([9]));
		await expect(migrateLegacyConversations({ sourceDirectory: paths.source, targetDirectory: paths.target }))
			.rejects.toThrow("Profile export hash mismatch");
	});

	it("refuses to overwrite a completed migration after the staged Pi history changes", async () => {
		const paths = await fixture();
		await migrateLegacyConversations({ sourceDirectory: paths.source, targetDirectory: paths.target });
		const turns = new DatabaseSync(join(paths.target, "hosted-turns.sqlite"), { readOnly: true });
		const binding = turns.prepare("SELECT pi_session_file FROM turn_sessions WHERE conversation_id = '00-good'").get();
		turns.close();
		const sessionFile = join(paths.target, "pi-sessions", binding.pi_session_file);
		await writeFile(sessionFile, `${await readFile(sessionFile, "utf8")}\n`);
		await expect(migrateLegacyConversations({ sourceDirectory: paths.source, targetDirectory: paths.target }))
			.rejects.toThrow("Checkpointed Pi session changed after migration");
	});
});
