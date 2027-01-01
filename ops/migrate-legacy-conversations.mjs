#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SessionManager } from "./pi/pi-session-surface.mjs";

const CHAT_DATABASE = "chat.sqlite";
const TURN_DATABASE = "hosted-turns.sqlite";
const SESSION_DIRECTORY = "pi-sessions";
const STATE_FILE = "conversation-migration-state.json";
const RECEIPT_FILE = "conversation-migration-receipt.json";
const CURRENT_CHAT_SCHEMA = 10;

const TURN_SCHEMA = `
CREATE TABLE IF NOT EXISTS turn_sessions (
  conversation_id TEXT PRIMARY KEY NOT NULL,
  suite_id TEXT NOT NULL,
  pi_session_id TEXT UNIQUE NOT NULL,
  pi_session_file TEXT
);
CREATE TABLE IF NOT EXISTS turn_user_messages (
  conversation_id TEXT NOT NULL REFERENCES turn_sessions(conversation_id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT '',
  attachments_json TEXT,
  PRIMARY KEY (conversation_id, message_id)
);
CREATE TABLE IF NOT EXISTS turn_attempts (
  sequence INTEGER PRIMARY KEY,
  attempt_id TEXT UNIQUE NOT NULL,
  conversation_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  retry_attempt_id TEXT REFERENCES turn_attempts(attempt_id),
  task_id TEXT UNIQUE,
  state TEXT NOT NULL CHECK (state IN (
    'accepted', 'running', 'stopping', 'stop-failed',
    'succeeded', 'cancelled', 'failed', 'interrupted'
  )),
  active INTEGER GENERATED ALWAYS AS (state IN (
    'accepted', 'running', 'stopping', 'stop-failed'
  )) STORED,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT '',
  pi_branch_from TEXT,
  pi_marker TEXT,
  pi_leaf TEXT,
  projection_pending INTEGER NOT NULL DEFAULT 0,
  edits_message_id TEXT,
  UNIQUE (conversation_id, submission_id),
  FOREIGN KEY (conversation_id, message_id)
    REFERENCES turn_user_messages(conversation_id, message_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_attempt_per_conversation
  ON turn_attempts(conversation_id) WHERE active = 1;
PRAGMA user_version = 1;
`;

const TURN_COLUMNS = [
	["turn_sessions", "pi_session_file TEXT"],
	["turn_user_messages", "created_at TEXT NOT NULL DEFAULT ''"],
	["turn_user_messages", "attachments_json TEXT"],
	["turn_attempts", "created_at TEXT NOT NULL DEFAULT ''"],
	["turn_attempts", "pi_branch_from TEXT"],
	["turn_attempts", "pi_marker TEXT"],
	["turn_attempts", "pi_leaf TEXT"],
	["turn_attempts", "projection_pending INTEGER NOT NULL DEFAULT 0"],
	["turn_attempts", "edits_message_id TEXT"],
];

function digest(value) {
	return createHash("sha256").update(value).digest("hex");
}

async function atomicJson(path, value) {
	const temporaryPath = `${path}.${randomUUID()}.tmp`;
	await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`);
	try {
		await rename(temporaryPath, path);
	} catch (error) {
		await rm(temporaryPath, { force: true });
		throw error;
	}
}

function readRows(database, sql, parameters = []) {
	return database.prepare(sql).all(...parameters);
}

async function sourceTreeHash(root) {
	const hash = createHash("sha256");
	const visit = async (directory, relative = "") => {
		const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name));
		for (const entry of entries) {
			const path = join(directory, entry.name);
			const pathFromRoot = relative ? `${relative}/${entry.name}` : entry.name;
			if (entry.isSymbolicLink()) throw new Error(`Source contains a symbolic link: ${pathFromRoot}`);
			if (entry.isDirectory()) {
				await visit(path, pathFromRoot);
				continue;
			}
			if (!entry.isFile()) throw new Error(`Source contains an unsupported file: ${pathFromRoot}`);
			if (entry.name === "chat.sqlite-wal" || entry.name === "chat.sqlite-shm") {
				throw new Error("Source must be a verified profile backup without SQLite sidecars");
			}
			hash.update(pathFromRoot).update("\0").update(await readFile(path));
		}
	};
	await visit(root);
	return hash.digest("hex");
}

async function verifyProfileExport(sourceRoot) {
	const backupRoot = dirname(dirname(dirname(sourceRoot)));
	if (resolve(join(backupRoot, "data", "data", "conversations")) !== sourceRoot) {
		throw new Error("Source must be the conversations directory inside a profile export");
	}
	const manifestBytes = await readFile(join(backupRoot, "manifest.json"));
	const manifest = JSON.parse(manifestBytes.toString("utf8"));
	const receipt = JSON.parse(await readFile(join(backupRoot, "receipt.json"), "utf8"));
	const manifestHash = digest(manifestBytes);
	if (manifest.format !== "z-pet-profile-export" || manifest.version !== 1
		|| !manifest.parts.includes("conversations")
		|| manifest.parts.includes("credentials") !== (manifest.includes_credentials === true)
		|| receipt.format !== "z-pet-profile-export-receipt" || receipt.version !== 1
		|| receipt.manifest_sha256 !== manifestHash
		|| receipt.file_count !== manifest.files.length
		|| receipt.total_bytes !== manifest.total_bytes
		|| JSON.stringify(receipt.parts) !== JSON.stringify(manifest.parts)) {
		throw new Error("Profile export manifest and receipt do not agree");
	}
	const dataRoot = join(backupRoot, "data");
	for (const path of [join(backupRoot, "manifest.json"), join(backupRoot, "receipt.json")]) {
		const metadata = await lstat(path);
		if (metadata.isSymbolicLink() || !metadata.isFile()) throw new Error("Profile export metadata is not a regular file");
	}
	const dataMetadata = await lstat(dataRoot);
	if (dataMetadata.isSymbolicLink() || !dataMetadata.isDirectory()) throw new Error("Profile export data is not a regular directory");
	const actualPaths = [];
	const visit = async (directory, relative = "") => {
		for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name))) {
			const path = join(directory, entry.name);
			const pathFromRoot = relative ? `${relative}/${entry.name}` : entry.name;
			if (entry.isSymbolicLink()) throw new Error("Profile export contains a symbolic link");
			if (entry.isDirectory()) await visit(path, pathFromRoot);
			else if (entry.isFile()) actualPaths.push(pathFromRoot);
			else throw new Error("Profile export contains an unsupported file");
		}
	};
	await visit(dataRoot);
	actualPaths.sort();
	const expectedPaths = manifest.files.map((entry) => entry.path).sort();
	if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) throw new Error("Profile export has files outside or missing from its manifest");
	let totalBytes = 0;
	for (const entry of manifest.files) {
		const segments = entry.path.split("/");
		if (entry.path.includes("\\") || !manifest.parts.includes(entry.part)
			|| entry.path.split("").some((character) => character.charCodeAt(0) < 32)
			|| segments.some((segment) => segment === "" || segment === "." || segment === "..")
			|| !Number.isSafeInteger(entry.bytes) || entry.bytes < 0
			|| !/^[a-f0-9]{64}$/.test(entry.sha256)) {
			throw new Error("Profile export manifest contains an invalid path");
		}
		const bytes = await readFile(join(backupRoot, "data", entry.path));
		if (bytes.byteLength !== entry.bytes || digest(bytes) !== entry.sha256) throw new Error(`Profile export hash mismatch: ${entry.path}`);
		totalBytes += bytes.byteLength;
		if (entry.path === "data/conversations/chat.sqlite" && entry.sqlite !== true) {
			throw new Error("Profile export does not identify chat.sqlite as a SQLite snapshot");
		}
		if (entry.sqlite) {
			const database = new DatabaseSync(join(backupRoot, "data", entry.path), { readOnly: true });
			const integrity = database.prepare("PRAGMA integrity_check").get().integrity_check;
			database.close();
			if (integrity !== "ok") throw new Error(`Profile export SQLite check failed: ${entry.path}`);
		}
	}
	if (totalBytes !== manifest.total_bytes
		|| !manifest.files.some((entry) => entry.path === "data/conversations/chat.sqlite" && entry.part === "conversations")) {
		throw new Error("Profile export conversation snapshot is incomplete");
	}
	return manifestHash;
}

function timestampValue(value) {
	const parsed = Date.parse(value ?? "");
	return Number.isFinite(parsed) ? parsed : 0;
}

function piSessionId(conversationId) {
	return `legacy-${digest(conversationId).slice(0, 32)}`;
}

function submissionId(conversationId, userMessageId) {
	return `legacy-${digest(`${conversationId}\0${userMessageId}`).slice(0, 32)}`;
}

function reject(reason, details = {}) {
	return { status: "skipped", reason, ...details };
}

function classifySession(database, session) {
	const messages = readRows(
		database,
		"SELECT id, session_id, parent_id, role, content, include_in_ai_history, created_at, status FROM chat_messages WHERE session_id = ? ORDER BY sequence, created_at, rowid",
		[session.id],
	);
	if (session.suite_id == null || session.suite_id.trim() === "") return reject("missing-suite-binding", { messageCount: messages.length });
	if (!session.linear_history) return reject("non-linear-history", { messageCount: messages.length });
	if (messages.length === 0 || session.current_message_id == null) return reject("empty-or-unselected-history", { messageCount: messages.length });

	const byId = new Map(messages.map((message) => [message.id, message]));
	const reversePath = [];
	const visited = new Set();
	let currentId = session.current_message_id;
	while (currentId != null) {
		if (visited.has(currentId)) return reject("message-parent-cycle", { messageCount: messages.length });
		visited.add(currentId);
		const message = byId.get(currentId);
		if (!message) return reject("current-path-reference-invalid", { messageCount: messages.length });
		reversePath.push(message);
		currentId = message.parent_id;
	}
	const path = reversePath.reverse();
	if (path.length !== messages.length) return reject("branched-history", { messageCount: messages.length });

	const attachmentCount = database.prepare("SELECT count(*) AS count FROM chat_attachments WHERE session_id = ?").get(session.id).count;
	if (attachmentCount > 0) return reject("attachments-require-payload-migration", { messageCount: messages.length, attachmentCount });
	const actionEventCount = database.prepare("SELECT count(*) AS count FROM chat_action_events WHERE session_id = ?").get(session.id).count;
	if (actionEventCount > 0) return reject("tool-audit-has-no-replayable-result", { messageCount: messages.length, actionEventCount });
	if (path.some((message) => !message.include_in_ai_history || (message.status != null && message.status !== "completed"))) {
		return reject("history-contains-excluded-or-incomplete-message", { messageCount: messages.length });
	}
	if (path.length % 2 !== 0 || path.some((message, index) => message.role !== (index % 2 === 0 ? "user" : "assistant"))) {
		return reject("history-is-not-complete-user-assistant-pairs", { messageCount: messages.length });
	}
	if (path.some((message, index) => index % 2 === 0 && Buffer.byteLength(message.content, "utf8") > 64 * 1024)) {
		return reject("user-message-exceeds-hosted-limit", { messageCount: messages.length });
	}
	if (path.some((message) => !/^[A-Za-z0-9._:-]{1,128}$/.test(message.id))) {
		return reject("legacy-message-id-not-supported", { messageCount: messages.length });
	}
	return { status: "migratable", messageCount: messages.length, path };
}

function buildPiSession({ conversationId, suiteId, path, sessionDirectory, fileName }) {
	const id = piSessionId(conversationId);
	const temporaryDirectory = join(sessionDirectory, `.migration-${randomUUID()}`);
	const manager = SessionManager.create(process.cwd(), temporaryDirectory, { id });
	const attempts = [];
	let branchFrom = null;
	for (let index = 0; index < path.length; index += 2) {
		const user = path[index];
		const assistant = path[index + 1];
		const attemptId = assistant.id;
		const submission = submissionId(conversationId, user.id);
		const marker = manager.appendCustomEntry("zpet-attempt", {
			attemptId,
			submissionId: submission,
			messageId: user.id,
		});
		manager.appendMessage({
			role: "user",
			content: [{ type: "text", text: user.content }],
			timestamp: timestampValue(user.created_at),
		});
		const leaf = manager.appendMessage({
			role: "assistant",
			content: [{ type: "text", text: assistant.content }],
			api: "openai-completions",
			provider: "legacy-import",
			model: "legacy-import",
			stopReason: "stop",
			// Pi's resume loop requires this field group. The legacy store has no
			// usage receipt, so null preserves unknown values instead of inventing zero.
			usage: {
				input: null,
				output: null,
				cacheRead: null,
				cacheWrite: null,
				totalTokens: null,
				cost: { input: null, output: null, cacheRead: null, cacheWrite: null, total: null },
			},
			timestamp: timestampValue(assistant.created_at),
		});
		attempts.push({
			attemptId,
			user,
			assistant,
			submission,
			branchFrom,
			marker,
			leaf,
		});
		branchFrom = leaf;
	}
	const context = manager.buildSessionContext().messages;
	const contextText = (content) => typeof content === "string"
		? content
		: Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text).join("") : "";
	if (context.length !== path.length || context.some((message, index) => message.role !== path[index].role || contextText(message.content) !== path[index].content)) {
		throw new Error(`Pi history readback mismatch for ${conversationId}`);
	}
	return { id, attempts, sourceFile: manager.getSessionFile(), fileName, suiteId };
}

function installTurnRecords(turnDatabase, migration) {
	turnDatabase.exec("BEGIN IMMEDIATE");
	try {
		turnDatabase.prepare("DELETE FROM turn_sessions WHERE conversation_id = ?").run(migration.conversationId);
		turnDatabase.prepare("INSERT INTO turn_sessions (conversation_id, suite_id, pi_session_id, pi_session_file) VALUES (?, ?, ?, ?)")
			.run(migration.conversationId, migration.suiteId, migration.piSessionId, migration.piSessionFile);
		const insertUser = turnDatabase.prepare("INSERT INTO turn_user_messages (conversation_id, message_id, body, created_at, attachments_json) VALUES (?, ?, ?, ?, NULL)");
		const insertAttempt = turnDatabase.prepare(`
			INSERT INTO turn_attempts (
				attempt_id, conversation_id, message_id, submission_id, retry_attempt_id, task_id,
				state, detail, created_at, pi_branch_from, pi_marker, pi_leaf,
				projection_pending, edits_message_id
			) VALUES (?, ?, ?, ?, NULL, NULL, 'succeeded', NULL, ?, ?, ?, ?, 0, NULL)
		`);
		for (const attempt of migration.attempts) {
			insertUser.run(migration.conversationId, attempt.user.id, attempt.user.content, attempt.user.created_at ?? "");
			insertAttempt.run(
				attempt.attemptId,
				migration.conversationId,
				attempt.user.id,
				attempt.submission,
				attempt.assistant.created_at ?? "",
				attempt.branchFrom,
				attempt.marker,
				attempt.leaf,
			);
		}
		turnDatabase.exec("COMMIT");
	} catch (error) {
		turnDatabase.exec("ROLLBACK");
		throw error;
	}
}

function addMissingTurnColumns(database) {
	for (const [table, definition] of TURN_COLUMNS) {
		const column = definition.split(/\s+/, 1)[0];
		const columns = readRows(database, `PRAGMA table_info(${table})`).map((row) => row.name);
		if (!columns.includes(column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
	}
}

async function writeSessionFile(migration, sessionDirectory) {
	const finalPath = join(sessionDirectory, migration.piSessionFile);
	await rm(finalPath, { force: true });
	await rename(migration.sourceFile, finalPath);
	const opened = SessionManager.open(finalPath, sessionDirectory, process.cwd());
	if (opened.getSessionId() !== migration.piSessionId) throw new Error(`Pi session identity mismatch for ${migration.conversationId}`);
	const messages = opened.buildSessionContext().messages;
	const expected = migration.attempts.flatMap(({ user, assistant }) => [user, assistant]);
	const text = (content) => typeof content === "string"
		? content
		: Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text).join("") : "";
	if (messages.length !== expected.length || messages.some((message, index) =>
		message.role !== expected[index].role || text(message.content) !== expected[index].content)) {
		throw new Error(`Pi session durable readback mismatch for ${migration.conversationId}`);
	}
	return finalPath;
}

async function verifyResumeState(targetDirectory, state, sourceHash) {
	if (!await exists(join(targetDirectory, STATE_FILE))) return false;
	const previous = JSON.parse(await readFile(join(targetDirectory, STATE_FILE), "utf8"));
	if (previous.sourceSha256 !== sourceHash) {
		throw new Error("Existing migration target belongs to a different source snapshot");
	}
	state.completed = previous.completed ?? {};
	state.sourceSha256 = sourceHash;
	return true;
}

async function exists(path) {
	try {
		await stat(path);
		return true;
	} catch (error) {
		if (error.code === "ENOENT") return false;
		throw error;
	}
}

function openReadOnly(path) {
	const database = new DatabaseSync(path, { readOnly: true });
	const integrity = database.prepare("PRAGMA integrity_check").get().integrity_check;
	if (integrity !== "ok") {
		database.close();
		throw new Error(`Source chat database failed integrity_check: ${integrity}`);
	}
	const schemaVersion = database.prepare("SELECT value FROM chat_meta WHERE key = 'schema_version'").get()?.value;
	if (Number(schemaVersion) !== CURRENT_CHAT_SCHEMA) {
		database.close();
		throw new Error(`Source chat schema must be ${CURRENT_CHAT_SCHEMA}`);
	}
	return database;
}

async function withMigrationLock(targetRoot, operation, hooks = {}) {
	const lockDirectory = `${targetRoot}.lock`;
	const stagingPrefix = `${basename(lockDirectory)}.stage-`;
	const parentDirectory = dirname(targetRoot);
	const cleanAbandonedStagingLocks = async () => {
		for (const entry of await readdir(parentDirectory, { withFileTypes: true })) {
			if (!entry.isDirectory() || !entry.name.startsWith(stagingPrefix)) continue;
			const processId = Number(entry.name.slice(stagingPrefix.length).split("-", 1)[0]);
			if (!Number.isInteger(processId) || processId < 1) continue;
			try {
				process.kill(processId, 0);
			} catch (error) {
				if (error.code === "ESRCH") await rm(join(parentDirectory, entry.name), { recursive: true, force: true });
			}
		}
	};
	const acquire = async () => {
		while (true) {
			await cleanAbandonedStagingLocks();
			const stagingLock = join(parentDirectory, `${stagingPrefix}${process.pid}-${randomUUID()}`);
			try {
				await mkdir(stagingLock);
				await writeFile(join(stagingLock, "owner.json"), JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
				await hooks.afterLockStageWrite?.();
				await rename(stagingLock, lockDirectory);
				return;
			} catch (error) {
				await rm(stagingLock, { recursive: true, force: true });
				const windowsLockCollision = error.code === "EPERM" && process.platform === "win32" && await exists(lockDirectory);
				if (error.code !== "EEXIST" && error.code !== "ENOTEMPTY" && !windowsLockCollision) throw error;
			}
			let owner;
			try {
				owner = JSON.parse(await readFile(join(lockDirectory, "owner.json"), "utf8"));
			} catch {
				// Published locks always contain their owner because the prepared
				// directory is renamed into place only after owner.json is complete.
				await rm(lockDirectory, { recursive: true, force: true });
				continue;
			}
			if (!Number.isInteger(owner.pid) || owner.pid < 1) {
				await rm(lockDirectory, { recursive: true, force: true });
				continue;
			}
			try {
				process.kill(owner.pid, 0);
				throw new Error("Migration target is already in use");
			} catch (error) {
				if (error.message === "Migration target is already in use" || error.code === "EPERM") throw error;
				if (error.code !== "ESRCH") throw error;
			}
			await rm(lockDirectory, { recursive: true, force: true });
		}
	};
	await acquire();
	try {
		await hooks.afterLockAcquired?.();
		return await operation();
	} finally {
		await rm(lockDirectory, { recursive: true, force: true });
	}
}

export async function migrateLegacyConversations(options) {
	const sourceRoot = resolve(options.sourceDirectory);
	const targetRoot = resolve(options.targetDirectory);
	if (sourceRoot === targetRoot || sourceRoot.startsWith(`${targetRoot}${sep}`) || targetRoot.startsWith(`${sourceRoot}${sep}`)) {
		throw new Error("Source and target must be separate absolute directories");
	}
	await mkdir(dirname(targetRoot), { recursive: true });
	return withMigrationLock(targetRoot, () => migrateLegacyConversationsUnlocked(options), options);
}

async function migrateLegacyConversationsUnlocked({ sourceDirectory, targetDirectory, afterConversation, afterPiFile, afterTurnRecords }) {
	const sourceRoot = resolve(sourceDirectory);
	const targetRoot = resolve(targetDirectory);
	if (!isAbsolute(sourceRoot) || !isAbsolute(targetRoot) || sourceRoot === targetRoot || targetRoot.startsWith(`${sourceRoot}${sep}`)) {
		throw new Error("Source and target must be separate absolute directories");
	}
	const sourceStat = await lstat(sourceRoot);
	if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) throw new Error("Source must be a real conversation directory");
	const exportManifestHash = await verifyProfileExport(sourceRoot);
	const sourceDatabasePath = join(sourceRoot, CHAT_DATABASE);
	const sourceDatabaseHash = digest(`${exportManifestHash}\0${await sourceTreeHash(sourceRoot)}`);
	const sourceDatabase = openReadOnly(sourceDatabasePath);
	let targetChat;
	let turnDatabase;
	let sessionDirectory;
	try {
	const sessionRows = readRows(sourceDatabase, "SELECT id, title, suite_id, current_message_id, linear_history FROM chat_sessions ORDER BY id");
	const initialState = { format: "z-pet-conversation-migration-state", version: 1, sourceSha256: sourceDatabaseHash, completed: {} };

	if (!await exists(targetRoot)) {
		await mkdir(dirname(targetRoot), { recursive: true });
		const targetName = basename(targetRoot);
		for (const entry of await readdir(dirname(targetRoot), { withFileTypes: true })) {
			if (entry.isDirectory() && entry.name.startsWith(`${targetName}.copy-`)) {
				await rm(join(dirname(targetRoot), entry.name), { recursive: true, force: true });
			}
		}
		const temporaryTarget = `${targetRoot}.copy-${randomUUID()}`;
		await cp(sourceRoot, temporaryTarget, { recursive: true, errorOnExist: true, force: false, dereference: false });
		await atomicJson(join(temporaryTarget, STATE_FILE), initialState);
		await rename(temporaryTarget, targetRoot);
	} else if (!await verifyResumeState(targetRoot, initialState, sourceDatabaseHash)) {
		throw new Error("Target already exists and has no matching migration state");
	}
	await verifyResumeState(targetRoot, initialState, sourceDatabaseHash);

	const targetMetadata = await lstat(targetRoot);
	if (targetMetadata.isSymbolicLink() || !targetMetadata.isDirectory()) throw new Error("Target must be a real staging directory");
	targetChat = new DatabaseSync(join(targetRoot, CHAT_DATABASE));
	const targetVersion = targetChat.prepare("SELECT value FROM chat_meta WHERE key = 'schema_version'").get()?.value;
	if (Number(targetVersion) !== CURRENT_CHAT_SCHEMA) throw new Error(`Target chat schema must be ${CURRENT_CHAT_SCHEMA}`);
	turnDatabase = new DatabaseSync(join(targetRoot, TURN_DATABASE));
	turnDatabase.exec("PRAGMA foreign_keys = ON");
	turnDatabase.exec(TURN_SCHEMA);
	addMissingTurnColumns(turnDatabase);
	sessionDirectory = join(targetRoot, SESSION_DIRECTORY);
	await mkdir(sessionDirectory, { recursive: true });
	const completed = { ...initialState.completed };

		for (const session of sessionRows) {
			const prior = completed[session.id];
		const existingBinding = turnDatabase.prepare("SELECT suite_id, pi_session_id, pi_session_file FROM turn_sessions WHERE conversation_id = ?").get(session.id);
			if (prior?.status === "skipped") continue;
			const priorPiPath = prior?.status === "migrated" ? join(sessionDirectory, prior.piSessionFile) : "";
			if (prior?.status === "migrated") {
				const existingAttempts = turnDatabase.prepare("SELECT attempt_id FROM turn_attempts WHERE conversation_id = ? ORDER BY sequence").all(session.id).map((attempt) => attempt.attempt_id);
				if (existingBinding?.suite_id !== prior.suiteId || existingBinding?.pi_session_id !== prior.piSessionId
					|| existingBinding?.pi_session_file !== prior.piSessionFile
					|| JSON.stringify(existingAttempts) !== JSON.stringify(prior.attemptIds)) {
					throw new Error(`Checkpointed conversation binding changed: ${session.id}`);
				}
				if (await exists(priorPiPath) && digest(await readFile(priorPiPath)) !== prior.piSessionSha256) {
					throw new Error(`Checkpointed Pi session changed after migration: ${session.id}`);
				}
			}
			const priorPiHashMatches = prior?.status === "migrated" && await exists(priorPiPath);
			const completedBindingIsIntact = prior?.status === "migrated"
				&& priorPiHashMatches;
			if (completedBindingIsIntact) continue;
		const previousImportBinding = existingBinding?.pi_session_id === piSessionId(session.id)
			&& existingBinding?.pi_session_file === `legacy_${piSessionId(session.id)}.jsonl`;
			const outcome = existingBinding && !previousImportBinding
				? reject("already-hosted", { messageCount: readRows(sourceDatabase, "SELECT id FROM chat_messages WHERE session_id = ?", [session.id]).length })
				: classifySession(sourceDatabase, session);
			if (outcome.status === "skipped") {
				completed[session.id] = outcome;
				initialState.completed = completed;
				await atomicJson(join(targetRoot, STATE_FILE), initialState);
				await afterConversation?.(session.id, outcome);
				continue;
			}

			const built = buildPiSession({
				conversationId: session.id,
				suiteId: session.suite_id,
				path: outcome.path,
				sessionDirectory,
				fileName: `legacy_${piSessionId(session.id)}.jsonl`,
			});
			const migration = {
				conversationId: session.id,
				suiteId: session.suite_id,
				piSessionId: built.id,
				piSessionFile: built.fileName,
				attempts: built.attempts,
				sourceFile: built.sourceFile,
			};
			await writeSessionFile(migration, sessionDirectory);
			await rm(dirname(migration.sourceFile), { recursive: true, force: true });
			await afterPiFile?.(session.id, migration.piSessionFile);
			installTurnRecords(turnDatabase, migration);
			await afterTurnRecords?.(session.id, migration);
			const piSessionSha256 = digest(await readFile(join(sessionDirectory, migration.piSessionFile)));
			completed[session.id] = {
				status: "migrated",
				suiteId: session.suite_id,
				piSessionId: built.id,
				piSessionFile: migration.piSessionFile,
				piSessionSha256,
				messageCount: outcome.messageCount,
				attemptCount: built.attempts.length,
				messageIds: outcome.path.map((message) => message.id),
				attemptIds: built.attempts.map((attempt) => attempt.attemptId),
			};
			initialState.completed = completed;
			await atomicJson(join(targetRoot, STATE_FILE), initialState);
			await afterConversation?.(session.id, completed[session.id]);
		}
	const migrated = Object.entries(completed).filter(([, result]) => result.status === "migrated");
	const skipped = Object.entries(completed)
		.filter(([, result]) => result.status === "skipped")
		.map(([conversationId, result]) => ({ conversationId, reason: result.reason, messageCount: result.messageCount, attachmentCount: result.attachmentCount, actionEventCount: result.actionEventCount }));
	const targetChatIntegrity = targetChat.prepare("PRAGMA integrity_check").get().integrity_check;
	const targetTurnIntegrity = turnDatabase.prepare("PRAGMA integrity_check").get().integrity_check;
	if (targetChatIntegrity !== "ok" || targetTurnIntegrity !== "ok" || turnDatabase.prepare("PRAGMA foreign_key_check").all().length > 0) {
		throw new Error("Staged conversation databases failed integrity verification");
	}
	for (const [conversationId, mapping] of migrated) {
		const binding = turnDatabase.prepare("SELECT suite_id, pi_session_id, pi_session_file FROM turn_sessions WHERE conversation_id = ?").get(conversationId);
		const turns = turnDatabase.prepare("SELECT attempt_id, state FROM turn_attempts WHERE conversation_id = ? ORDER BY sequence").all(conversationId);
		const sessionFile = join(sessionDirectory, mapping.piSessionFile);
		if (binding?.suite_id !== mapping.suiteId || binding?.pi_session_id !== mapping.piSessionId
			|| binding?.pi_session_file !== mapping.piSessionFile
			|| turns.length !== mapping.attemptCount || turns.some((turn, index) => turn.attempt_id !== mapping.attemptIds[index] || turn.state !== "succeeded")
			|| digest(await readFile(sessionFile)) !== mapping.piSessionSha256) {
			throw new Error(`Staged conversation mapping failed readback: ${conversationId}`);
		}
		const manager = SessionManager.open(sessionFile, sessionDirectory, process.cwd());
		if (manager.getSessionId() !== mapping.piSessionId || manager.buildSessionContext().messages.length !== mapping.messageCount) {
			throw new Error(`Staged Pi history failed readback: ${conversationId}`);
		}
	}
	const receipt = {
		format: "z-pet-conversation-migration-receipt",
		version: 1,
		completedAt: new Date().toISOString(),
		sourceSha256: sourceDatabaseHash,
		sourceSessionCount: sessionRows.length,
		sourceMessageCount: sourceDatabaseCount(targetRoot),
		targetSessionCount: targetChat.prepare("SELECT count(*) AS count FROM chat_sessions").get().count,
		targetMessageCount: targetChat.prepare("SELECT count(*) AS count FROM chat_messages").get().count,
		targetHostedSessionCount: turnDatabase.prepare("SELECT count(*) AS count FROM turn_sessions").get().count,
		targetHostedAttemptCount: turnDatabase.prepare("SELECT count(*) AS count FROM turn_attempts").get().count,
		migratedSessionCount: migrated.length,
		migratedMessageCount: migrated.reduce((sum, [, result]) => sum + result.messageCount, 0),
		migratedAttemptCount: migrated.reduce((sum, [, result]) => sum + result.attemptCount, 0),
		skipped,
		mappings: Object.fromEntries(migrated),
		stagingDirectory: basename(targetRoot),
	};
	await atomicJson(join(targetRoot, RECEIPT_FILE), receipt);
	return receipt;
	} finally {
		sourceDatabase.close();
		targetChat?.close();
		turnDatabase?.close();
		if (sessionDirectory && await exists(sessionDirectory)) {
			for (const entry of await readdir(sessionDirectory, { withFileTypes: true })) {
				if (entry.isDirectory() && entry.name.startsWith(".migration-")) {
					await rm(join(sessionDirectory, entry.name), { recursive: true, force: true });
				}
			}
		}
	}
}

function sourceDatabaseCount(targetRoot) {
	const database = new DatabaseSync(join(targetRoot, CHAT_DATABASE), { readOnly: true });
	try {
		return database.prepare("SELECT count(*) AS count FROM chat_messages").get().count;
	} finally {
		database.close();
	}
}

function parseArguments(args) {
	const options = {};
	for (let index = 0; index < args.length; index += 1) {
		if (args[index] === "--source") options.sourceDirectory = args[++index];
		else if (args[index] === "--target") options.targetDirectory = args[++index];
		else throw new Error(`Unknown argument: ${args[index]}`);
	}
	if (!options.sourceDirectory || !options.targetDirectory) {
		throw new Error("Usage: node ops/migrate-legacy-conversations.mjs --source <verified-backup/data/data/conversations> --target <staging/data/conversations>");
	}
	return options;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		const receipt = await migrateLegacyConversations(parseArguments(process.argv.slice(2)));
		process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
	} catch (error) {
		process.stderr.write(`${error.message}\n`);
		process.exitCode = 1;
	}
}
