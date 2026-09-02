import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runGpuEngineSampler, DEFAULT_REPO_ROOT } from "./gpu-engine.mjs";
import { sampleDcompFrameStatistics } from "./samplers/dcomp-frame-statistics.mjs";

function defaultReportPaths(repoRoot) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
	const directory = path.join(repoRoot, "local", "performance", "visible-pet");
	return {
		gpuOutput: path.join(directory, `zpet-perf-gpu-${timestamp}.md`),
		framestatsOutput: path.join(directory, `zpet-perf-framestats-${timestamp}.json`),
		summaryOutput: path.join(directory, `zpet-perf-summary-${timestamp}.json`),
		markdownOutput: path.join(directory, `zpet-perf-summary-${timestamp}.md`),
	};
}

async function writeTextIfRequested(filePath, content) {
	if (!filePath) {
		return;
	}
	await mkdir(path.dirname(filePath), { recursive: true });
	await writeFile(filePath, content, "utf8");
}

export async function runPerformanceReport(options, { repoRoot = DEFAULT_REPO_ROOT } = {}) {
	const defaults = defaultReportPaths(repoRoot);
	const gpuOutput = options.gpuOutput ?? defaults.gpuOutput;
	const framestatsOutput = options.framestatsOutput ?? defaults.framestatsOutput;
	const summaryOutput = options.summaryOutput ?? defaults.summaryOutput;
	const markdownOutput = options.markdownOutput ?? defaults.markdownOutput;
	const gpuArgs = options.passthrough.length > 0
		? options.passthrough
		: [
			"--scenario", "idle",
			"--duration-seconds", String(Math.max(1, Math.ceil(options.durationMs / 1000))),
			"--sample-interval-seconds", "1",
			"--renderer-backend", "windows-native-dcomp",
			"--output", gpuOutput,
		];

	const [frameStatistics] = await Promise.all([
		sampleDcompFrameStatistics({
			cdpPort: options.cdpPort,
			targetUrl: options.targetUrl,
			durationMs: options.durationMs,
			intervalMs: options.intervalMs,
			snapshotCommand: options.snapshotCommand,
			output: framestatsOutput,
		}),
		runGpuEngineSampler(gpuArgs, { repoRoot }),
	]);
	const summary = {
		generatedAt: new Date().toISOString(),
		outputs: {
			gpu: gpuOutput,
			frameStatistics: framestatsOutput,
		},
		frameStatistics: frameStatistics.analysis,
	};
	await writeTextIfRequested(summaryOutput, `${JSON.stringify(summary, null, 2)}\n`);
	await writeTextIfRequested(
		markdownOutput,
		[
			"# z-pet Performance Monitor Summary",
			"",
			`- Generated at: ${summary.generatedAt}`,
			`- GPU report: ${gpuOutput}`,
			`- Frame statistics report: ${framestatsOutput}`,
			`- frameStatistics samples: ${frameStatistics.analysis.validFrameStatisticsCount}/${frameStatistics.analysis.sampleCount}`,
			`- Composition rate FPS: ${frameStatistics.analysis.compositionRateFps}`,
			`- Commit rate /s: ${frameStatistics.analysis.commitsPerSecond}`,
			`- Error deltas: recovery=${frameStatistics.analysis.engineRecoveryCountDelta}, stale=${frameStatistics.analysis.staleUpdateDropCountDelta}, commit=${frameStatistics.analysis.commitErrorCountDelta}`,
			"",
		].join("\n"),
	);
	return summary;
}
