function readFrameStatistics(sample) {
	return sample?.snapshot?.frameStatistics ?? null;
}

function median(values) {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((left, right) => left - right);
	const midpoint = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 0
		? (sorted[midpoint - 1] + sorted[midpoint]) / 2
		: sorted[midpoint];
}

export function analyzeFrameStatisticsSamples(samples) {
	const valid = samples.filter((sample) => readFrameStatistics(sample));
	const first = valid[0]?.snapshot;
	const last = valid.at(-1)?.snapshot;
	const firstStats = first?.frameStatistics;
	const lastStats = last?.frameStatistics;
	const rates = valid.map((sample) => {
		const stats = readFrameStatistics(sample);
		return stats.compositionRateNumerator / stats.compositionRateDenominator;
	});
	const wallSeconds = firstStats && lastStats && firstStats.timeFrequency > 0
		? (lastStats.currentTime - firstStats.currentTime) / firstStats.timeFrequency
		: null;
	const compositionRateFps = median(rates);
	const estimatedComposedFrames = wallSeconds !== null && compositionRateFps !== null
		? wallSeconds * compositionRateFps
		: null;
	const frameTimeChanges = valid.slice(1).filter((sample, index) => (
		readFrameStatistics(sample).lastFrameTime !== readFrameStatistics(valid[index]).lastFrameTime
	)).length;
	const currentTimeChanges = valid.slice(1).filter((sample, index) => (
		readFrameStatistics(sample).currentTime !== readFrameStatistics(valid[index]).currentTime
	)).length;
	const monotonicViolations = valid.slice(1).filter((sample, index) => {
		const current = readFrameStatistics(sample);
		const previous = readFrameStatistics(valid[index]);
		return current.currentTime < previous.currentTime
			|| current.lastFrameTime < previous.lastFrameTime;
	}).length;

	return {
		sampleCount: samples.length,
		validFrameStatisticsCount: valid.length,
		missingFrameStatisticsCount: samples.length - valid.length,
		validFrameStatisticsRatio: samples.length > 0 ? valid.length / samples.length : null,
		rates: [...new Set(valid.map((sample) => {
			const stats = readFrameStatistics(sample);
			return `${stats.compositionRateNumerator}/${stats.compositionRateDenominator}`;
		}))],
		compositionRateFps,
		minCompositionRateFps: rates.length > 0 ? Math.min(...rates) : null,
		maxCompositionRateFps: rates.length > 0 ? Math.max(...rates) : null,
		wallSecondsFromCompositor: wallSeconds,
		estimatedComposedFrames,
		estimatedComposedFpsFromCompositorTime: wallSeconds ? estimatedComposedFrames / wallSeconds : null,
		frameTimeChanges,
		currentTimeChanges,
		monotonicViolations,
		timerTicksPerSecond: first && last && wallSeconds
			? (last.timerTickCount - first.timerTickCount) / wallSeconds
			: null,
		commitsPerSecond: first && last && wallSeconds
			? (last.commitCount - first.commitCount) / wallSeconds
			: null,
		engineRecoveryCountDelta: first && last
			? last.engineRecoveryCount - first.engineRecoveryCount
			: null,
		staleUpdateDropCountDelta: first && last
			? last.staleUpdateDropCount - first.staleUpdateDropCount
			: null,
		commitErrorCountDelta: first && last
			? last.commitErrorCount - first.commitErrorCount
			: null,
		lastError: last?.lastError ?? null,
	};
}
