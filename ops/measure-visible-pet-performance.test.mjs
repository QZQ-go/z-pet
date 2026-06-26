import { describe, expect, it } from 'vitest';
import {
	calculateWindowsCounterTimeoutMs,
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

function createWindowsPayload({ zPetPid = 100, webViewPid = 110, values }) {
	return {
		Processes: [
			{
				Id: zPetPid,
				ParentProcessId: 1,
				ProcessName: 'z-pet',
				WorkingSet64: 100 * 1024 * 1024,
				PrivateMemorySize64: 60 * 1024 * 1024,
				HandleCount: 100,
				ThreadCount: 10,
				GdiObjectCount: 8,
				UserObjectCount: 4,
			},
			{
				Id: webViewPid,
				ParentProcessId: zPetPid,
				ProcessName: 'msedgewebview2',
				WorkingSet64: 200 * 1024 * 1024,
				PrivateMemorySize64: 120 * 1024 * 1024,
				HandleCount: 200,
				ThreadCount: 20,
				GdiObjectCount: 2,
				UserObjectCount: 1,
			},
		],
		CounterRows: values.map((value, index) => createCounterRow({
			timestamp: `2026-06-26T00:00:0${index}.000Z`,
			pid: webViewPid,
			value,
		})),
	};
}

describe('visible pet performance measurement ops script', () => {
	it('keeps runtime metadata separate from the script checkout commit', () => {
		const options = parseArgs([
			'--scenario',
			'idle',
			'--runtime-commit',
			'3d77a1b',
			'--renderer-backend',
			'windows-native-layered',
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
		expect(report).toContain('- Renderer backend: windows-native-layered');
		expect(report).toContain('- Window size: 464x584');
		expect(report).toContain('- Pet scale: 1');
	});

	it('renders a repeated-run summary for Windows payloads', () => {
		const options = parseArgs([
			'--scenario',
			'idle',
			'--repeat-runs',
			'2',
		]);
		const firstRun = {
			payload: createWindowsPayload({ values: [2, 4] }),
			summary: 'first run',
			command: 'first command',
		};
		const secondRun = {
			payload: createWindowsPayload({ zPetPid: 200, webViewPid: 210, values: [6, 8] }),
			summary: 'second run',
			command: 'second command',
		};
		const report = renderReport({
			options,
			repoRoot: '/repo',
			commit: 'abc1234',
			platform: 'win32',
			data: {
				...secondRun,
				runs: [firstRun, secondRun],
				command: '# Run 1\nfirst command\n\n# Run 2\nsecond command',
			},
		});

		expect(report).toContain('## Repeated Run Summary');
		expect(report).toContain('| Run | Total avg 3D % | Total max 3D % | z-pet WebView avg row % | z-pet WebView median sample % | z-pet WebView p95 sample % | z-pet WebView max row % | DWM avg row % | DWM max row % |');
		expect(report).toContain('| 1 | 3 | 4 | 3 | 2 | 4 | 4 | 0 | 0 |');
		expect(report).toContain('| 2 | 7 | 8 | 7 | 6 | 8 | 8 | 0 | 0 |');
		expect(report).toContain('| z-pet WebView avg row % | 2 | 5 | 3 | 7 | 7 |');
		expect(report).toContain('| DWM avg row % | 2 | 0 | 0 | 0 | 0 |');
		expect(report).toContain('### z-pet Process Tree Resource Summary');
		expect(report).toContain('| Run | Processes | Handles | Threads | Working set MB | Private MB | GDI objects | USER objects |');
		expect(report).toContain('| 1 | 2 | 300 | 30 | 300 | 180 | 10 | 5 |');
		expect(report).toContain('| GDI objects | 2 | 10 | 10 | 10 | 10 |');
	});

	it('rejects unknown renderer backend metadata', () => {
		expect(() => parseArgs(['--renderer-backend', 'native-ish'])).toThrow(
			'Unsupported --renderer-backend: native-ish',
		);
	});

	it('budgets Windows counter timeout for long repeated soak samples', () => {
		const options = parseArgs([
			'--scenario',
			'action',
			'--duration-seconds',
			'90',
			'--sample-interval-seconds',
			'1',
		]);

		expect(calculateWindowsCounterTimeoutMs(options)).toBe(
			(90 + 90 * 3 + 60 + 120) * 1000,
		);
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
