import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { analyzeFrameStatisticsSamples } from "../analyze/frame-statistics.mjs";
import { connectCdpTarget, invokeTauri } from "../cdp.mjs";
import {
	DEFAULT_CDP_PORT,
	DEFAULT_DURATION_MS,
	DEFAULT_INTERVAL_MS,
	DEFAULT_SNAPSHOT_COMMAND,
	DEFAULT_TARGET_URL,
} from "../args.mjs";

export async function sampleDcompFrameStatistics({
	cdpPort = DEFAULT_CDP_PORT,
	targetUrl = DEFAULT_TARGET_URL,
	durationMs = DEFAULT_DURATION_MS,
	intervalMs = DEFAULT_INTERVAL_MS,
	snapshotCommand = DEFAULT_SNAPSHOT_COMMAND,
	output = null,
} = {}) {
	const cdp = await connectCdpTarget({ port: cdpPort, targetUrl });
	const startedAtMs = Date.now();
	const samples = [];
	try {
		while (Date.now() - startedAtMs < durationMs) {
			try {
				samples.push({
					at: new Date().toISOString(),
					elapsedMs: Date.now() - startedAtMs,
					snapshot: await invokeTauri(cdp, snapshotCommand),
				});
			} catch (error) {
				samples.push({
					at: new Date().toISOString(),
					elapsedMs: Date.now() - startedAtMs,
					error: error instanceof Error ? error.message : String(error),
				});
			}
			await new Promise((resolve) => setTimeout(resolve, intervalMs));
		}
	} finally {
		cdp.close();
	}

	const payload = {
		startedAt: new Date(startedAtMs).toISOString(),
		endedAt: new Date().toISOString(),
		analysis: analyzeFrameStatisticsSamples(samples),
		samples,
	};
	if (output) {
		await mkdir(path.dirname(output), { recursive: true });
		await writeFile(output, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
	}
	return payload;
}
