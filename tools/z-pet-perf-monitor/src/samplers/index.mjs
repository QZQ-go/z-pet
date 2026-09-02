export const PERF_MONITOR_SAMPLERS = [
	{
		id: "gpu-engine-windows",
		status: "available",
		description: "Windows GPU Engine utilization via the existing ops performance script",
	},
	{
		id: "dcomp-frame-statistics",
		status: "available",
		description: "DirectComposition/DWM compositor frame statistics via Tauri CDP snapshot",
	},
	{
		id: "memory-windows",
		status: "planned",
		description: "Future per-process memory and allocation monitoring for complex animation workloads",
	},
];

export function listPerfMonitorSamplers() {
	return PERF_MONITOR_SAMPLERS.map((sampler) => ({ ...sampler }));
}
