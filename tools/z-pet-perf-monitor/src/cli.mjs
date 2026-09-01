#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePerfMonitorArgs } from "./args.mjs";
import { runGpuEngineSampler, DEFAULT_REPO_ROOT } from "./gpu-engine.mjs";
import { sampleDcompFrameStatistics } from "./samplers/dcomp-frame-statistics.mjs";
import { listPerfMonitorSamplers } from "./samplers/index.mjs";
import { runPerformanceReport } from "./report.mjs";

function printHelp() {
	console.log(`Usage:
  zpet-perf doctor
  zpet-perf gpu -- [ops/measure-visible-pet-performance args]
  zpet-perf framestats [--cdp-port 9223] [--target-url http://localhost:1420/] [--duration-ms 35000] [--interval-ms 100] [--output path]
  zpet-perf report [--gpu-output path] [--framestats-output path] [--summary-output path] [--markdown-output path] [-- gpu args]`);
}

function printDoctor() {
	for (const sampler of listPerfMonitorSamplers()) {
		console.log(`${sampler.id}\t${sampler.status}\t${sampler.description}`);
	}
}

export async function runPerfMonitorCli(argv, { repoRoot = DEFAULT_REPO_ROOT } = {}) {
	if (argv[0] === "gpu") {
		const gpuArgs = argv[1] === "--" ? argv.slice(2) : argv.slice(1);
		await runGpuEngineSampler(gpuArgs, { repoRoot });
		return null;
	}
	const options = parsePerfMonitorArgs(argv);
	if (options.help) {
		printHelp();
		return null;
	}
	if (options.command === "doctor") {
		printDoctor();
		return null;
	}
	if (options.command === "framestats") {
		return sampleDcompFrameStatistics({
			cdpPort: options.cdpPort,
			targetUrl: options.targetUrl,
			durationMs: options.durationMs,
			intervalMs: options.intervalMs,
			snapshotCommand: options.snapshotCommand,
			output: options.output,
		});
	}
	if (options.command === "report") {
		return runPerformanceReport(options, { repoRoot });
	}
	throw new Error(`Unknown command: ${options.command}`);
}

const isDirectRun = process.argv[1]
	&& path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
	runPerfMonitorCli(process.argv.slice(2)).catch((error) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	});
}
