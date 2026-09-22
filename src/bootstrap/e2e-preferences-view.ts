import { invoke } from '@tauri-apps/api/core';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';

/**
 * ZP-2026-0069 隔离 E2E view：`?view=e2e-preferences`（Rust 侧由
 * `ZPET_PREFERENCES_E2E=1` 导航进入）。
 *
 * action=read 采集低敏摘要（bootstrap 状态、revision、套组数、activeSuiteId、
 * dividerPercent），action=set-divider 提交一次 CAS 写入；结果经
 * `e2e_report_result` 打印到 stdout（编排脚本捕获 `ZPET_E2E_RESULT:` 行），
 * `ZPET_E2E_EXIT=1` 时自动退出进程。
 */

interface E2ePreferencesSummary {
	status: string;
	revision: number | null;
	suiteCount: number | null;
	activeSuiteId: string | null;
	dividerPercent: number | null;
	operation?: string;
}

async function report(root: HTMLElement, summary: E2ePreferencesSummary): Promise<void> {
	root.dataset.e2ePreferencesStatus = summary.status;
	try {
		await invoke('e2e_report_result', { payload: JSON.stringify(summary) });
	} catch {
		// 通道失败时结果仍留在 DOM，供人工检查。
	}
}

export async function mountE2ePreferencesView(root: HTMLElement): Promise<void> {
	const params = new URL(window.location.href).searchParams;
	const action = params.get('action') ?? 'read';

	const bootstrap = await bootstrapPetPreferences();

	if (bootstrap.status !== 'ready') {
		await report(root, {
			status: `bootstrap-${bootstrap.status}`,
			revision: null,
			suiteCount: null,
			activeSuiteId: null,
			dividerPercent: null,
		});
		return;
	}

	const { service, operations } = bootstrap;
	const snapshot = service.getSnapshot();
	const base = {
		status: 'ready',
		revision: service.getRevision(),
		suiteCount: snapshot ? snapshot.suiteLibrary.suites.length : null,
		activeSuiteId: snapshot ? snapshot.suiteLibrary.activeSuiteId : null,
		dividerPercent: snapshot ? snapshot.dividerPercent : null,
	};

	if (action === 'set-divider') {
		const value = Number.parseInt(params.get('value') ?? '62', 10);
		if (!Number.isFinite(value) || value < 0 || value > 100) {
			await report(root, { ...base, status: 'invalid-divider-value', operation: 'set-divider' });
			return;
		}

		const outcome = await operations.setDividerPercent(value);
		await report(root, {
			...base,
			status: `write-${outcome.status}`,
			revision: service.getRevision(),
			dividerPercent: service.getSnapshot()?.dividerPercent ?? value,
			operation: 'set-divider',
		});
		return;
	}

	await report(root, base);
}
