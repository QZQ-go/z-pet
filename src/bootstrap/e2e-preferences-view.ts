import { invoke } from '@tauri-apps/api/core';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { mountPetTheme } from '../pet-theme';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { PetThemePreference } from '../state/pet-preferences-types';

/**
 * ZP-2026-0069 隔离 E2E view：`?view=e2e-preferences`（Rust 侧由
 * `ZPET_PREFERENCES_E2E=1` 导航进入）。
 *
 * action=read 采集低敏摘要（bootstrap 状态、revision、套组数、activeSuiteId、
 * dividerPercent、themePreference），action=set-divider 提交一次 CAS 写入，
 * action=set-theme（ZP-2026-0097）提交一次 light/dark 主题偏好写入；结果经
 * `e2e_report_result` 打印到 stdout（编排脚本捕获 `ZPET_E2E_RESULT:` 行），
 * `ZPET_E2E_EXIT=1` 时自动退出进程。
 *
 * ZP-2026-0097 原生多窗口主题同步（action=cross-window / 二级窗口
 * action=observe&role=theme）：主窗口打开 `pet-chat` 标签的第二真实窗口（复用
 * `default` capability 的既有窗口白名单与事件权限，不改权限、不改产品路由），
 * 二级窗口用同一 bootstrap + 生产 `mountPetTheme` 应用 `data-pet-theme` 并回报；
 * 主窗口提交一次主题翻转后，二级窗口必须经原生 `preferences-revision-changed`
 * 广播 → repository reload → service publish 链路把 DOM 主题追平。二级窗口只经
 * Tauri event 把脱敏摘要发回主窗口，由主窗口聚合上报。
 */

const THEME_OBSERVE_READY_EVENT = 'z-pet://e2e/preferences-theme-observe-ready';
const THEME_OBSERVE_DONE_EVENT = 'z-pet://e2e/preferences-theme-observe-done';
const SECONDARY_WINDOW_TIMEOUT_MS = 60_000;

type E2eCheckDetail = string | number | boolean | null;

type E2eCheck = {
	id: string;
	ok: boolean;
	expected?: E2eCheckDetail;
	actual?: E2eCheckDetail;
};

interface E2ePreferencesSummary {
	status: string;
	revision: number | null;
	suiteCount: number | null;
	activeSuiteId: string | null;
	dividerPercent: number | null;
	themePreference: string | null;
	operation?: string;
	checks?: E2eCheck[];
	facts?: Record<string, E2eCheckDetail>;
	error?: string;
}

/** 二级窗口 → 主窗口的脱敏主题观察摘要（与 ai-persistence observe 同一报告边界）。 */
interface ThemeObservePayload {
	role?: string;
	domTheme?: string | null;
	themePreference?: string | null;
	revision?: number | null;
	dividerPercent?: number | null;
	documentBackground?: string | null;
	bodyBackground?: string | null;
	appBackground?: string | null;
	colorScheme?: string | null;
	timedOut?: boolean;
	error?: string;
}

type ThemeSurfaceProbe = Pick<
	ThemeObservePayload,
	'documentBackground' | 'bodyBackground' | 'appBackground' | 'colorScheme'
>;

class E2eRecorder {
	private readonly checks: E2eCheck[] = [];

	check(id: string, ok: boolean, expected?: E2eCheckDetail, actual?: E2eCheckDetail): boolean {
		this.checks.push({ id, ok, ...(expected !== undefined ? { expected } : {}), ...(actual !== undefined ? { actual } : {}) });
		return ok;
	}

	equal(id: string, expected: E2eCheckDetail, actual: E2eCheckDetail): boolean {
		return this.check(id, expected === actual, expected, actual);
	}

	allOk(): boolean {
		return this.checks.every((check) => check.ok);
	}

	toJSON(): E2eCheck[] {
		return this.checks;
	}
}

async function report(root: HTMLElement, summary: E2ePreferencesSummary): Promise<void> {
	root.dataset.e2ePreferencesStatus = summary.status;
	try {
		await invoke('e2e_report_result', { payload: JSON.stringify(summary) });
	} catch {
		// 通道失败时结果仍留在 DOM，供人工检查。
	}
}

function parseThemePreference(value: string | null): PetThemePreference | null {
	return value === 'light' || value === 'dark' ? value : null;
}

function readThemeSurfaceProbe(): ThemeSurfaceProbe {
	const readBackground = (element: Element | null): string | null =>
		element ? getComputedStyle(element).backgroundColor || null : null;
	const app = document.getElementById('app');
	return {
		documentBackground: readBackground(document.documentElement),
		bodyBackground: readBackground(document.body),
		appBackground: readBackground(app),
		colorScheme: app ? getComputedStyle(app).colorScheme || null : null,
	};
}

function isTransparentBackground(value: string | null | undefined): boolean {
	return value === 'transparent' || value === 'rgba(0, 0, 0, 0)' || value === 'rgba(0,0,0,0)';
}

function recordThemeSurfaceChecks(
	recorder: E2eRecorder,
	prefix: string,
	theme: PetThemePreference,
	payload: ThemeObservePayload,
): void {
	recorder.check(
		`${prefix}:document-transparent`,
		isTransparentBackground(payload.documentBackground),
		true,
		payload.documentBackground ?? null,
	);
	recorder.check(
		`${prefix}:body-transparent`,
		isTransparentBackground(payload.bodyBackground),
		true,
		payload.bodyBackground ?? null,
	);
	recorder.check(
		`${prefix}:app-transparent`,
		isTransparentBackground(payload.appBackground),
		true,
		payload.appBackground ?? null,
	);
	recorder.equal(`${prefix}:color-scheme`, theme, payload.colorScheme ?? null);
}

function waitForEvent<T>(event: string, timeoutMs: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let settled = false;
		let unlisten: (() => void) | undefined;
		let timer: ReturnType<typeof setTimeout>;
		const cleanup = (): void => {
			clearTimeout(timer);
			void unlisten?.();
		};
		const fail = (error: unknown): void => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(error);
		};
		timer = setTimeout(() => fail(new Error(`timed out waiting for ${event}`)), timeoutMs);
		void listen<T>(event, (payload) => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(payload.payload);
		}).then((stop) => {
			unlisten = stop;
			if (settled) void stop();
		}, fail);
	});
}

async function openSecondaryThemeObserveWindow(): Promise<WebviewWindow> {
	const url = new URL(window.location.href);
	url.searchParams.set('action', 'observe');
	url.searchParams.set('role', 'theme');
	url.searchParams.delete('value');
	const secondary = new WebviewWindow('pet-chat', {
		url: url.toString(),
		title: 'z-pet E2E',
		width: 480,
		height: 320,
		resizable: false,
		focus: false,
	});
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error('secondary window (pet-chat) creation timed out'));
		}, SECONDARY_WINDOW_TIMEOUT_MS);
		secondary.once('tauri://created', () => {
			clearTimeout(timer);
			resolve();
		});
		secondary.once('tauri://error', (error) => {
			clearTimeout(timer);
			reject(new Error(`secondary window (pet-chat) error: ${JSON.stringify(error.payload)}`));
		});
	});
	return secondary;
}

async function closeSecondaryWindow(secondary: WebviewWindow | undefined): Promise<void> {
	if (!secondary) {
		return;
	}
	try {
		await secondary.close();
	} catch {
		// 进程即将退出；关闭失败不视为失败。
	}
}

// ---------------------------------------------------------------------------
// 主窗口 action=cross-window：打开二级窗口 → 观察初始主题 → 主窗口提交翻转 →
// 断言二级窗口经原生 revision 广播追平 DOM 主题。
// ---------------------------------------------------------------------------

async function runCrossWindowThemeAction(
	root: HTMLElement,
	service: PetPreferencesRepositoryService,
	operations: PetPreferencesOperations,
): Promise<void> {
	const recorder = new E2eRecorder();
	const snapshot = service.getSnapshot();
	if (!snapshot) {
		await report(root, {
			status: 'cross-window-no-snapshot',
			revision: null,
			suiteCount: null,
			activeSuiteId: null,
			dividerPercent: null,
			themePreference: null,
			operation: 'cross-window',
			checks: [],
		});
		return;
	}

	const initialTheme = parseThemePreference(snapshot.themePreference) ?? 'light';
	const targetTheme: PetThemePreference = initialTheme === 'dark' ? 'light' : 'dark';
	const initialDivider = snapshot.dividerPercent;
	const initialRevision = service.getRevision();
	let secondary: WebviewWindow | undefined;
	try {
		secondary = await openSecondaryThemeObserveWindow();
		const ready = await waitForEvent<ThemeObservePayload>(THEME_OBSERVE_READY_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		recorder.equal('cross-window:secondary-boot-theme', initialTheme, ready.themePreference ?? null);
		recorder.equal('cross-window:secondary-initial-dom-theme', initialTheme, ready.domTheme ?? null);
		recorder.equal('cross-window:secondary-boot-revision', initialRevision, ready.revision ?? null);
		recorder.equal('cross-window:secondary-boot-divider', initialDivider, ready.dividerPercent ?? null);
		recordThemeSurfaceChecks(recorder, 'cross-window:secondary-boot-surface', initialTheme, ready);

		// 先注册 done 监听再提交：原生 commit 命令在返回前就广播 revision 事件。
		const donePromise = waitForEvent<ThemeObservePayload>(THEME_OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		const outcome = await operations.setThemePreference(targetTheme);
		recorder.equal('cross-window:main-commit-status', 'committed', outcome.status);
		const done = await donePromise;
		recorder.equal('cross-window:secondary-propagated-theme', targetTheme, done.themePreference ?? null);
		recorder.equal('cross-window:secondary-propagated-dom-theme', targetTheme, done.domTheme ?? null);
		const committedRevision = service.getRevision();
		recorder.check(
			'cross-window:secondary-revision-caught-up',
			typeof done.revision === 'number' && done.revision === committedRevision,
			committedRevision,
			done.revision ?? null,
		);
		recorder.equal('cross-window:secondary-divider-not-regressed', initialDivider, done.dividerPercent ?? null);
		recorder.check('cross-window:secondary-no-timeout', done.timedOut !== true, false, done.timedOut ?? false);
		recordThemeSurfaceChecks(recorder, 'cross-window:secondary-propagated-surface', targetTheme, done);

		await closeSecondaryWindow(secondary);
		secondary = undefined;
		const finalSnapshot = service.getSnapshot();
		await report(root, {
			status: recorder.allOk() ? 'cross-window-ok' : 'cross-window-failed',
			revision: service.getRevision(),
			suiteCount: finalSnapshot ? finalSnapshot.suiteLibrary.suites.length : null,
			activeSuiteId: finalSnapshot ? finalSnapshot.suiteLibrary.activeSuiteId : null,
			dividerPercent: finalSnapshot ? finalSnapshot.dividerPercent : null,
			themePreference: finalSnapshot ? finalSnapshot.themePreference : null,
			operation: 'cross-window',
			checks: recorder.toJSON(),
			facts: { initialTheme, targetTheme },
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		await report(root, {
			status: 'cross-window-error',
			revision: service.getRevision(),
			suiteCount: null,
			activeSuiteId: null,
			dividerPercent: null,
			themePreference: null,
			operation: 'cross-window',
			checks: recorder.toJSON(),
			facts: { initialTheme, targetTheme },
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

// ---------------------------------------------------------------------------
// 二级窗口（pet-chat 标签）action=observe&role=theme：真实 bootstrap + 生产
// mountPetTheme，观察跨窗口主题传播并经 Tauri event 回报主窗口。
// ---------------------------------------------------------------------------

async function runThemeObserveRole(root: HTMLElement): Promise<void> {
	const reportToMainWindow = async (event: string, payload: ThemeObservePayload): Promise<void> => {
		try {
			await emitTo('main', event, payload);
		} catch {
			// 主窗口定向事件不可用时退回全局广播，便于保留脱敏诊断结果。
			await emit(event, payload);
		}
	};

	const role = new URL(window.location.href).searchParams.get('role') ?? 'theme';
	if (role !== 'theme') {
		await reportToMainWindow(THEME_OBSERVE_DONE_EVENT, { role, error: 'unknown-role' });
		root.dataset.e2ePreferencesStatus = 'observe-unknown-role';
		return;
	}

	try {
		const bootstrap = await bootstrapPetPreferences();
		if (bootstrap.status !== 'ready') {
			await reportToMainWindow(THEME_OBSERVE_DONE_EVENT, { role, error: `bootstrap-${bootstrap.status}` });
			root.dataset.e2ePreferencesStatus = `observe-bootstrap-${bootstrap.status}`;
			return;
		}

		const { service } = bootstrap;
		const snapshot = service.getSnapshot();
		if (!snapshot) {
			await reportToMainWindow(THEME_OBSERVE_DONE_EVENT, { role, error: 'no-snapshot' });
			root.dataset.e2ePreferencesStatus = 'observe-no-snapshot';
			return;
		}

		// 生产 helper：初始快照立即应用到 data-pet-theme，并跟随后续 publish。
		const disposeTheme = mountPetTheme(service);
		const initialTheme = parseThemePreference(snapshot.themePreference) ?? 'light';
		const initialDomTheme = document.documentElement.dataset.petTheme ?? null;
		const initialSurface = readThemeSurfaceProbe();

		// 先注册传播观察（mountPetTheme 先订阅，DOM 已更新后再读），再宣告 ready。
		let settled = false;
		let propagationTimer: ReturnType<typeof setTimeout> | undefined;
		const unsubscribeObserver = service.subscribe((next) => {
			if (settled || next.themePreference === initialTheme) {
				return;
			}
			void finishObserve({
				role,
				domTheme: document.documentElement.dataset.petTheme ?? null,
				themePreference: parseThemePreference(next.themePreference),
				revision: service.getRevision(),
				dividerPercent: next.dividerPercent,
				...readThemeSurfaceProbe(),
			});
		});

		async function finishObserve(payload: ThemeObservePayload): Promise<void> {
			if (settled) {
				return;
			}
			settled = true;
			if (propagationTimer) {
				clearTimeout(propagationTimer);
			}
			unsubscribeObserver();
			disposeTheme();
			await reportToMainWindow(THEME_OBSERVE_DONE_EVENT, payload);
			root.dataset.e2ePreferencesStatus = payload.timedOut ? 'observe-timeout' : 'observe-done';
		}

		propagationTimer = setTimeout(() => {
			void finishObserve({
				role,
				timedOut: true,
				domTheme: document.documentElement.dataset.petTheme ?? null,
				themePreference: service.getSnapshot()?.themePreference ?? null,
				revision: service.getRevision(),
				dividerPercent: service.getSnapshot()?.dividerPercent ?? null,
				...readThemeSurfaceProbe(),
			});
		}, SECONDARY_WINDOW_TIMEOUT_MS);

		await reportToMainWindow(THEME_OBSERVE_READY_EVENT, {
			role,
			domTheme: initialDomTheme,
			themePreference: initialTheme,
			revision: service.getRevision(),
			dividerPercent: snapshot.dividerPercent,
			...initialSurface,
		});
		root.dataset.e2ePreferencesStatus = 'observe-ready';
		// 保持挂载等待主窗口提交后的原生 revision 广播；主窗口随后关闭本窗口。
	} catch (error) {
		await reportToMainWindow(THEME_OBSERVE_DONE_EVENT, {
			role,
			error: error instanceof Error ? error.message : String(error),
		});
		root.dataset.e2ePreferencesStatus = 'observe-error';
	}
}

export async function mountE2ePreferencesView(root: HTMLElement): Promise<void> {
	const params = new URL(window.location.href).searchParams;
	const action = params.get('action') ?? 'read';
	if (action === 'ipc-policy') {
		const { mountIpcPolicyE2eView } = await import('./e2e-ipc-policy-view');
		await mountIpcPolicyE2eView(root);
		return;
	}

	if (action === 'observe') {
		await runThemeObserveRole(root);
		return;
	}

	const bootstrap = await bootstrapPetPreferences();

	if (bootstrap.status !== 'ready') {
		await report(root, {
			status: `bootstrap-${bootstrap.status}`,
			revision: null,
			suiteCount: null,
			activeSuiteId: null,
			dividerPercent: null,
			themePreference: null,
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
		themePreference: snapshot ? snapshot.themePreference : null,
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

	if (action === 'set-theme') {
		// 与 set-divider 同一 app-field CAS 管线；非法值只报告，不提交。
		const theme = parseThemePreference(params.get('value') ?? 'dark');
		if (!theme) {
			await report(root, { ...base, status: 'invalid-theme-value', operation: 'set-theme' });
			return;
		}

		const outcome = await operations.setThemePreference(theme);
		await report(root, {
			...base,
			status: `write-${outcome.status}`,
			revision: service.getRevision(),
			themePreference: service.getSnapshot()?.themePreference ?? theme,
			operation: 'set-theme',
		});
		return;
	}

	if (action === 'cross-window') {
		await runCrossWindowThemeAction(root, service, operations);
		return;
	}

	await report(root, base);
}
