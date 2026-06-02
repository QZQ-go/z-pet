import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TRACE_STORAGE_KEY = "z-pet:ai-chat-trace-events";
const SMOKE_TRACE_ID = "chat:smoke-conversation:smoke-message";
const REQUIRED_STEPS = [
	"event-emit",
	"event-listen",
	"adapter-dispatch",
	"runtime-command",
	"render-snapshot",
];

function parseArgs(argv) {
	const options = {
		mode: "dev",
		timeoutMs: 90_000,
	};

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--mode") {
			options.mode = argv[index + 1];
			index += 1;
		} else if (arg === "--timeout-ms") {
			options.timeoutMs = Number(argv[index + 1]);
			index += 1;
		}
	}

	if (options.mode !== "dev" && options.mode !== "prod") {
		throw new Error(`Unsupported smoke mode: ${options.mode}`);
	}

	if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
		throw new Error(`Invalid --timeout-ms: ${options.timeoutMs}`);
	}

	return options;
}

function findLocalStorageDatabases(root) {
	if (!fs.existsSync(root)) {
		return [];
	}

	const databases = [];
	const entries = fs.readdirSync(root, { withFileTypes: true });

	for (const entry of entries) {
		const absolutePath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			databases.push(...findLocalStorageDatabases(absolutePath));
		} else if (
			entry.name === "localstorage.sqlite3"
			&& absolutePath.includes(`${path.sep}LocalStorage${path.sep}`)
		) {
			databases.push(absolutePath);
		}
	}

	return databases;
}

function getCandidateDatabases(mode) {
	const home = os.homedir();
	const bundleId = mode === "dev" ? "z-pet" : "com.qzq.zpet";
	const roots = [
		path.join(home, "Library", "WebKit", bundleId, "WebsiteData", "Default"),
	];

	return roots.flatMap(findLocalStorageDatabases);
}

function runSqlite(dbPath, sql) {
	return execFileSync("sqlite3", [dbPath, sql], {
		encoding: "utf8",
		maxBuffer: 20_000_000,
		stdio: ["ignore", "pipe", "ignore"],
	});
}

function clearTraceStorage(mode) {
	for (const dbPath of getCandidateDatabases(mode)) {
		try {
			runSqlite(
				dbPath,
				`delete from ItemTable where key='${TRACE_STORAGE_KEY}';`,
			);
		} catch {
			// A stale or locked localStorage database should not block the smoke.
		}
	}
}

function readTraceEvents(dbPath) {
	let hexValue = "";

	try {
		hexValue = runSqlite(
			dbPath,
			`select hex(value) from ItemTable where key='${TRACE_STORAGE_KEY}';`,
		).trim();
	} catch {
		return [];
	}

	if (!hexValue) {
		return [];
	}

	try {
		const jsonText = Buffer.from(hexValue, "hex").toString("utf16le");
		const parsed = JSON.parse(jsonText);

		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function readSmokeCandidates(mode) {
	return getCandidateDatabases(mode)
		.map((dbPath) => ({
			dbPath,
			events: readTraceEvents(dbPath).filter(
				(event) => event.traceId === SMOKE_TRACE_ID,
			),
		}))
		.filter((candidate) => candidate.events.length > 0);
}

function hasRequiredTrace(events) {
	return REQUIRED_STEPS.every((step) =>
		events.some((event) => event.step === step && event.result === "ok"),
	);
}

function createCommand(mode, cwd) {
	if (mode === "dev") {
		return {
			command: "npm",
			args: ["run", "tauri", "dev"],
		};
	}

	const command = path.join(
		cwd,
		"src-tauri",
		"target",
		"release",
		"bundle",
		"macos",
		"z-pet.app",
		"Contents",
		"MacOS",
		"z-pet",
	);

	if (!fs.existsSync(command)) {
		throw new Error(
			`Production app binary was not found: ${command}. Run npm run tauri:build -- --bundles app first.`,
		);
	}

	return {
		command,
		args: [],
	};
}

function summarizeEvents(events) {
	return events.map((event) => ({
		createdAt: event.createdAt,
		step: event.step,
		sourceWindow: event.sourceWindow,
		result: event.result,
		payloadSummary: event.payloadSummary,
	}));
}

function sleep(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const cwd = process.cwd();
	const { command, args } = createCommand(options.mode, cwd);

	clearTraceStorage(options.mode);

	const child = spawn(command, args, {
		cwd,
		detached: true,
		env: {
			...process.env,
			Z_PET_CHAT_TRANSPORT_SMOKE: "1",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";

	child.stdout.on("data", (chunk) => {
		output += chunk.toString();
	});
	child.stderr.on("data", (chunk) => {
		output += chunk.toString();
	});

	try {
		const deadline = Date.now() + options.timeoutMs;
		let passedCandidate;

		while (Date.now() < deadline) {
			const candidates = readSmokeCandidates(options.mode);
			passedCandidate = candidates.find((candidate) =>
				hasRequiredTrace(candidate.events),
			);

			if (passedCandidate) {
				break;
			}

			await sleep(500);
		}

		if (!passedCandidate) {
			const candidates = readSmokeCandidates(options.mode);
			throw new Error(
				[
					`${options.mode} chat transport smoke did not observe all required steps.`,
					`Candidates: ${JSON.stringify(
						candidates.map((candidate) => ({
							dbPath: candidate.dbPath,
							steps: REQUIRED_STEPS.map((step) => [
								step,
								candidate.events.some(
									(event) => event.step === step && event.result === "ok",
								),
							]),
							latest: candidate.events.at(-1)?.createdAt,
						})),
					)}`,
					`Process output tail: ${output.slice(-4_000)}`,
				].join("\n"),
			);
		}

		const latest = passedCandidate.events.reduce(
			(max, event) => (event.createdAt > max ? event.createdAt : max),
			"",
		);
		const summary = {
			mode: options.mode,
			status: "passed",
			traceId: SMOKE_TRACE_ID,
			latest,
			eventCount: passedCandidate.events.length,
			dbPath: passedCandidate.dbPath,
			steps: REQUIRED_STEPS.map((step) => ({
				step,
				ok: passedCandidate.events.some(
					(event) => event.step === step && event.result === "ok",
				),
			})),
			events: summarizeEvents(passedCandidate.events),
		};

		console.log(JSON.stringify(summary, null, 2));
	} finally {
		if (child.pid) {
			try {
				process.kill(-child.pid, "SIGINT");
			} catch {
				// Process may have already exited.
			}
			await sleep(1_500);
			try {
				process.kill(-child.pid, "SIGTERM");
			} catch {
				// Process may have already exited.
			}
		}
	}
}

main().catch((error) => {
	console.error(error.stack ?? String(error));
	process.exitCode = 1;
});
