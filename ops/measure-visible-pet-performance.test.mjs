import { describe, expect, it } from 'vitest';
import {
	parseArgs,
	renderReport,
	summarizeWindowsCounters,
} from './measure-visible-pet-performance.mjs';

function createCounterRow({ timestamp = '2026-06-26T00:00:00.000Z', pid, value }) {
	return {
		Timestamp: timestamp,
		Path: `\\\\host\\gpu engine(pid_${pid}_luid_0x0_0x0_phys_0_eng_0_engtype_3d)\\utilization percentage`,
		InstanceName: `pid_${pid}_luid_0x0_0x0_phys_0_eng_0_engtype_3d`,
		CookedValue: value,
	};
}

describe('visible pet performance measurement ops script', () => {
	it('keeps runtime metadata separate from the script checkout commit', () => {
		const options = parseArgs([
			'--scenario',
			'idle',
			'--runtime-commit',
			'3d77a1b',
			'--window-size',
			'464x584',
			'--pet-scale',
			'1',
			'--dry-run',
		]);
		const report = renderReport({
			options,
			repoRoot: '/repo',
			commit: '18ef95b',
			data: {
				summary: '_No sample._',
				command: 'dry-run',
			},
		});

		expect(report).toContain('- Commit: 18ef95b');
		expect(report).toContain('- Runtime commit: 3d77a1b');
		expect(report).toContain('- Window size: 464x584');
		expect(report).toContain('- Pet scale: 1');
	});

	it('separates z-pet process-tree WebView2 rows from unrelated WebView2 rows', () => {
		const summary = summarizeWindowsCounters({
			Processes: [
				{ Id: 100, ParentProcessId: 1, ProcessName: 'z-pet' },
				{ Id: 110, ParentProcessId: 100, ProcessName: 'msedgewebview2' },
				{ Id: 111, ParentProcessId: 110, ProcessName: 'msedgewebview2' },
				{ Id: 220, ParentProcessId: 1, ProcessName: 'msedgewebview2' },
				{ Id: 300, ParentProcessId: 1, ProcessName: 'dwm' },
			],
			CounterRows: [
				createCounterRow({ timestamp: '2026-06-26T00:00:00.000Z', pid: 110, value: 2 }),
				createCounterRow({ timestamp: '2026-06-26T00:00:00.000Z', pid: 111, value: 3 }),
				createCounterRow({ timestamp: '2026-06-26T00:00:01.000Z', pid: 110, value: 7 }),
				createCounterRow({ timestamp: '2026-06-26T00:00:00.000Z', pid: 220, value: 11 }),
				createCounterRow({ timestamp: '2026-06-26T00:00:00.000Z', pid: 300, value: 7 }),
			],
		});

		expect(Array.from(summary.zPetProcessTreeIds).sort((left, right) => left - right)).toEqual([
			100,
			110,
			111,
		]);
		expect(summary.zPetTreeByProcess.get('msedgewebview2')).toEqual({
			sum: 12,
			count: 3,
			max: 7,
		});
		expect(Array.from(summary.zPetTreeByProcessSamples.values()).sort((left, right) => left - right)).toEqual([
			5,
			7,
		]);
		expect(summary.zPetTreeByProcess.has('dwm')).toBe(false);
		expect(summary.relatedByProcess.get('msedgewebview2')).toEqual({
			sum: 23,
			count: 4,
			max: 11,
		});
		expect(summary.relatedByProcess.get('dwm')).toEqual({
			sum: 7,
			count: 1,
			max: 7,
		});
	});
});
