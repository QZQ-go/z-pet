export const DEFAULT_CDP_PORT = 9223;
export const DEFAULT_TARGET_URL = "http://localhost:1420/";
export const DEFAULT_DURATION_MS = 35_000;
export const DEFAULT_INTERVAL_MS = 100;
export const DEFAULT_SNAPSHOT_COMMAND = "read_native_pet_dcomp_surface_spike_snapshot";

export function parsePerfMonitorArgs(argv) {
	const command = argv[0] ?? "doctor";
	const passthroughIndex = argv.indexOf("--");
	const optionArgs = passthroughIndex >= 0 ? argv.slice(1, passthroughIndex) : argv.slice(1);
	const passthrough = passthroughIndex >= 0 ? argv.slice(passthroughIndex + 1) : [];
	const options = {
		command,
		cdpPort: DEFAULT_CDP_PORT,
		targetUrl: DEFAULT_TARGET_URL,
		durationMs: DEFAULT_DURATION_MS,
		intervalMs: DEFAULT_INTERVAL_MS,
		snapshotCommand: DEFAULT_SNAPSHOT_COMMAND,
		output: null,
		gpuOutput: null,
		framestatsOutput: null,
		summaryOutput: null,
		markdownOutput: null,
		passthrough,
	};

	for (let index = 0; index < optionArgs.length; index += 1) {
		const arg = optionArgs[index];
		const readValue = () => {
			const value = optionArgs[index + 1];
			if (value === undefined) {
				throw new Error(`Missing value for ${arg}`);
			}
			index += 1;
			return value;
		};
		if (arg === "--cdp-port") {
			options.cdpPort = Number(readValue());
		} else if (arg === "--target-url") {
			options.targetUrl = readValue();
		} else if (arg === "--duration-ms") {
			options.durationMs = Number(readValue());
		} else if (arg === "--interval-ms") {
			options.intervalMs = Number(readValue());
		} else if (arg === "--snapshot-command") {
			options.snapshotCommand = readValue();
		} else if (arg === "--output") {
			options.output = readValue();
		} else if (arg === "--gpu-output") {
			options.gpuOutput = readValue();
		} else if (arg === "--framestats-output") {
			options.framestatsOutput = readValue();
		} else if (arg === "--summary-output") {
			options.summaryOutput = readValue();
		} else if (arg === "--markdown-output") {
			options.markdownOutput = readValue();
		} else if (arg === "--help" || arg === "-h") {
			options.help = true;
		} else {
			throw new Error(`Unknown option: ${arg}`);
		}
	}

	if (!Number.isInteger(options.cdpPort) || options.cdpPort <= 0) {
		throw new Error("--cdp-port must be a positive integer");
	}
	if (!Number.isFinite(options.durationMs) || options.durationMs <= 0) {
		throw new Error("--duration-ms must be a positive number");
	}
	if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
		throw new Error("--interval-ms must be a positive number");
	}
	return options;
}
