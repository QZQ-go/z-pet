import { describe, expect, it } from "vitest";
import { analyzeFrameStatisticsSamples } from "./frame-statistics.mjs";

function createSample({
	currentTime,
	lastFrameTime,
	timerTickCount,
	commitCount,
	rateNumerator = 120,
	rateDenominator = 1,
}) {
	return {
		snapshot: {
			timerTickCount,
			commitCount,
			engineRecoveryCount: 0,
			staleUpdateDropCount: 0,
			commitErrorCount: 0,
			lastError: null,
			frameStatistics: {
				lastFrameTime,
				compositionRateNumerator: rateNumerator,
				compositionRateDenominator: rateDenominator,
				currentTime,
				timeFrequency: 10_000_000,
				nextEstimatedFrameTime: lastFrameTime + 83_333,
			},
		},
	};
}

describe("frame statistics analysis", () => {
	it("summarizes composition rate, frame progression, and commit cadence", () => {
		const analysis = analyzeFrameStatisticsSamples([
			createSample({ currentTime: 0, lastFrameTime: 0, timerTickCount: 100, commitCount: 100 }),
			createSample({ currentTime: 100_000, lastFrameTime: 83_333, timerTickCount: 106, commitCount: 106 }),
		]);

		expect(analysis.sampleCount).toBe(2);
		expect(analysis.validFrameStatisticsCount).toBe(2);
		expect(analysis.missingFrameStatisticsCount).toBe(0);
		expect(analysis.compositionRateFps).toBe(120);
		expect(analysis.wallSecondsFromCompositor).toBeCloseTo(0.01);
		expect(analysis.estimatedComposedFrames).toBeCloseTo(1.2);
		expect(analysis.frameTimeChanges).toBe(1);
		expect(analysis.currentTimeChanges).toBe(1);
		expect(analysis.monotonicViolations).toBe(0);
		expect(analysis.timerTicksPerSecond).toBeCloseTo(600);
		expect(analysis.commitsPerSecond).toBeCloseTo(600);
		expect(analysis.engineRecoveryCountDelta).toBe(0);
		expect(analysis.lastError).toBeNull();
	});

	it("reports missing frame statistics without inventing cadence", () => {
		const analysis = analyzeFrameStatisticsSamples([{ error: "failed" }]);

		expect(analysis.validFrameStatisticsCount).toBe(0);
		expect(analysis.missingFrameStatisticsCount).toBe(1);
		expect(analysis.compositionRateFps).toBeNull();
		expect(analysis.wallSecondsFromCompositor).toBeNull();
	});
});
