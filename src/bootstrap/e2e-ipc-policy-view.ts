import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { load } from '@tauri-apps/plugin-store';
import { parseTauriCommandError, tauriFileWriteOptions } from '../shell/tauri-command-policy';
import { emitPetChatPresenceFeedback, listenToPetChatPresenceFeedback } from '../chat/pet-chat-action-events';
import type { AiChatPresenceFeedbackSignal } from '../chat/pet-chat-presence-feedback-router';

const REPORT_EVENT = 'z-pet://e2e/ipc-policy/report';
const REQUEST_EVENT = 'z-pet://chat/companion-stage-requested';
const READY_EVENT = 'z-pet://chat/companion-stage-ready';
const RESIZE_INIT_EVENT = 'pet-resize-editor:init';
const RESIZE_READY_EVENT = 'pet-resize-editor:ready';
const RESIZE_APPLY_EVENT = 'pet-resize-editor:apply';
const UNTRUSTED_LABEL = 'ipc-e2e-untrusted';
const TIMEOUT_MS = 20_000;
const FORMAL_LABELS = [
	'pet-console', 'pet-quick-input', 'pet-story', 'pet-gallery-preview',
	'pet-lab', 'pet-resize-editor', 'pet-assistant-space', 'pet-chat',
];
const STORE_LABELS = new Set(['pet-console', 'pet-chat', 'pet-quick-input', 'pet-story']);
const PRESENCE_LABELS = new Set(['main', 'pet-console', 'pet-chat', 'pet-quick-input']);
const PACKAGE_READ_LABELS = new Set(['main', 'pet-console', 'pet-chat', 'pet-story', 'pet-gallery-preview']);

interface Check { id: string; ok: boolean; actual?: string }
interface ProbeReport { label: string; checks: Check[]; error?: string }
interface RelayPayload {
	handoffId: string;
	sourceWindow: string;
	targetWindow: string;
	nativeRelayToken?: string;
	nativeRelaySignature?: string;
	transportId?: string;
	petScale?: number;
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error);
}

async function allowed(checks: Check[], id: string, run: () => Promise<unknown>): Promise<void> {
	try { await run(); checks.push({ id, ok: true }); }
	catch (error) { checks.push({ id, ok: false, actual: errorText(error) }); }
}

async function commandDenied(checks: Check[], id: string, code: string, ...args: Parameters<typeof invoke>): Promise<void> {
	try {
		await invoke(...args);
		checks.push({ id, ok: false, actual: 'command unexpectedly succeeded' });
	} catch (error) {
		const parsed = parseTauriCommandError(error);
		checks.push({ id, ok: parsed?.code === code && parsed.retryable === false, actual: parsed?.code ?? errorText(error) });
	}
}

async function pluginDenied(checks: Check[], id: string, run: () => Promise<unknown>): Promise<void> {
	try { await run(); checks.push({ id, ok: false, actual: 'plugin unexpectedly succeeded' }); }
	catch (error) {
		const actual = errorText(error);
		checks.push({ id, ok: /not allowed|not permitted|denied/i.test(actual), actual });
	}
}

async function waitFor<T>(eventName: string, matches: (payload: T) => boolean): Promise<T> {
	let finish!: (value: T) => void;
	let fail!: (error: Error) => void;
	const done = new Promise<T>((resolve, reject) => { finish = resolve; fail = reject; });
	const stop = await listen<T>(eventName, (event) => {
		if (matches(event.payload)) finish(event.payload);
	}, { target: { kind: 'WebviewWindow', label: getCurrentWindow().label } });
	const timer = setTimeout(() => fail(new Error(`Timed out waiting for ${eventName}`)), TIMEOUT_MS);
	return done.finally(() => { clearTimeout(timer); stop(); });
}

async function checkStore(checks: Check[], label: string): Promise<void> {
	const open = () => load(`ipc-e2e-${label}.json`, { autoSave: false, defaults: {} });
	if (!STORE_LABELS.has(label)) {
		await pluginDenied(checks, `${label}:store-denied`, open);
		return;
	}
	await allowed(checks, `${label}:store-live`, async () => {
		const store = await open();
		await store.set('window', label);
		await store.save();
		if (await store.get('window') !== label) throw new Error('Store value did not round trip');
	});
}

async function checkPresence(checks: Check[], label: string): Promise<void> {
	for (const command of ['read_pet_presence_snapshot', 'show_main_pet_from_presence', 'refresh_system_presence_menu']) {
		if (PRESENCE_LABELS.has(label)) await allowed(checks, `${label}:${command}`, () => invoke(command));
		else await commandDenied(checks, `${label}:${command}-denied`, 'caller-window-not-allowed', command);
	}
}

async function installChatResponder(checks: Check[]): Promise<void> {
	const token = await invoke<string>('read_chat_event_relay_token');
	await listen<RelayPayload>(REQUEST_EVENT, async (event) => {
		const request = event.payload;
		if (!request.handoffId.startsWith('ipc-e2e-')) return;
		const relayChecks: Check[] = [{ id: 'pet-chat:handoff-authenticated', ok: request.nativeRelayToken === token && request.sourceWindow === 'main' && request.targetWindow === 'pet-chat' }];
		relayChecks.push({ id: 'pet-chat:handoff-forged-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: REQUEST_EVENT, payload: { ...request, handoffId: `${request.handoffId}-forged` } }) === false });
		relayChecks.push({ id: 'pet-chat:handoff-signature-verified', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: REQUEST_EVENT, payload: request }) === true });
		relayChecks.push({ id: 'pet-chat:handoff-verification-replay-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: REQUEST_EVENT, payload: request }) === false });
		const payload = { handoffId: request.handoffId, sourceWindow: 'pet-chat', targetWindow: 'main', stage: 'companion', supports: ['idle', 'thinking'] };
		await allowed(relayChecks, 'pet-chat:handoff-ready', () => invoke('relay_chat_runtime_event', { eventName: READY_EVENT, payload }));
		await commandDenied(relayChecks, 'pet-chat:handoff-replay-denied', 'relay-replayed-event', 'relay_chat_runtime_event', { eventName: READY_EVENT, payload });
		await emitTo('main', REPORT_EVENT, { label: 'pet-chat-handoff', checks: relayChecks } satisfies ProbeReport);
	}, { target: { kind: 'WebviewWindow', label: 'pet-chat' } });
	checks.push({ id: 'pet-chat:handoff-listener', ok: true });
}

async function installResizeResponder(checks: Check[]): Promise<void> {
	const token = await invoke<string>('read_chat_event_relay_token');
	await listen<RelayPayload>(RESIZE_INIT_EVENT, async (event) => {
		const request = event.payload;
		if (!request.handoffId.startsWith('ipc-e2e-resize-')) return;
		const resizeChecks: Check[] = [{ id: 'pet-resize-editor:init-authenticated', ok: request.nativeRelayToken === token && request.sourceWindow === 'main' && request.targetWindow === 'pet-resize-editor' }];
		resizeChecks.push({ id: 'pet-resize-editor:init-forged-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_INIT_EVENT, payload: { ...request, petScale: 9 } }) === false });
		resizeChecks.push({ id: 'pet-resize-editor:init-signature-verified', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_INIT_EVENT, payload: request }) === true });
		resizeChecks.push({ id: 'pet-resize-editor:init-verification-replay-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_INIT_EVENT, payload: request }) === false });
		const ready = { handoffId: request.handoffId, transportId: `${request.handoffId}-ready`, sourceWindow: 'pet-resize-editor', targetWindow: 'main', phase: 'preview' };
		await allowed(resizeChecks, 'pet-resize-editor:ready-relay', () => invoke('relay_chat_runtime_event', { eventName: RESIZE_READY_EVENT, payload: ready }));
		await commandDenied(resizeChecks, 'pet-resize-editor:ready-replay-denied', 'relay-replayed-event', 'relay_chat_runtime_event', { eventName: RESIZE_READY_EVENT, payload: ready });
		const apply = { handoffId: request.handoffId, transportId: `${request.handoffId}-apply`, sourceWindow: 'pet-resize-editor', targetWindow: 'main', petScale: 1.25 };
		await commandDenied(resizeChecks, 'pet-resize-editor:apply-source-mismatch-denied', 'relay-source-mismatch', 'relay_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: { ...apply, sourceWindow: 'main' } });
		await commandDenied(resizeChecks, 'pet-resize-editor:init-source-denied', 'relay-source-not-allowed', 'relay_chat_runtime_event', { eventName: RESIZE_INIT_EVENT, payload: { ...ready, targetWindow: 'pet-resize-editor' } });
		await allowed(resizeChecks, 'pet-resize-editor:apply-relay', () => invoke('relay_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: apply }));
		await commandDenied(resizeChecks, 'pet-resize-editor:apply-replay-denied', 'relay-replayed-event', 'relay_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: apply });
		await emitTo('main', REPORT_EVENT, { label: 'pet-resize-editor-handoff', checks: resizeChecks } satisfies ProbeReport);
	}, { target: { kind: 'WebviewWindow', label: 'pet-resize-editor' } });
	checks.push({ id: 'pet-resize-editor:handoff-listener', ok: true });
}

async function runProbe(root: HTMLElement): Promise<void> {
	const label = getCurrentWindow().label;
	const checks: Check[] = [{ id: `${label}:global-api-disabled`, ok: !('__TAURI__' in window) }];
	let error: string | undefined;
	try {
		if (label === UNTRUSTED_LABEL) {
			await commandDenied(checks, `${label}:preferences-denied`, 'caller-window-not-allowed', 'preferences_load');
			await pluginDenied(checks, `${label}:window-hide-denied`, () => getCurrentWindow().hide());
		} else {
			await allowed(checks, `${label}:preferences-read`, () => invoke('preferences_load'));
		}
		await checkPresence(checks, label);
		await commandDenied(checks, `${label}:exit-denied`, 'caller-window-not-allowed', 'exit_app');
		await commandDenied(checks, `${label}:window-write-denied`, 'caller-window-not-allowed', 'write_pet_window_state', { position: { x: 10, y: 10 }, layout: null });
		await commandDenied(checks, `${label}:window-sync-denied`, 'caller-window-not-allowed', 'sync_pet_window_frame', { position: { x: 10, y: 10 }, size: { width: 100, height: 100 } });
		const forbiddenPath = new URL(window.location.href).searchParams.get('forbiddenPath') ?? '/tmp/ipc-e2e-forbidden.zpet';
		await commandDenied(checks, `${label}:suite-read-denied`, PACKAGE_READ_LABELS.has(label) ? 'path-not-authorized' : 'caller-window-not-allowed', 'read_suite_package_file', { path: forbiddenPath });
		await commandDenied(checks, `${label}:suite-write-denied`, label === 'pet-console' ? 'path-not-authorized' : 'caller-window-not-allowed', 'write_suite_package_file', new Uint8Array([1, 2, 3]), tauriFileWriteOptions(forbiddenPath));
		await checkStore(checks, label);
		if (label === 'pet-quick-input') {
			await allowed(checks, `${label}:asset-index-read`, () => invoke('read_app_data_asset_index'));
			for (const slot of ['thinking', 'working'] as const) {
				const signal = { type: 'presence-started', slot, conversationId: 'ipc-e2e', messageId: 'quick-turn' } as const;
				const { ack } = await emitPetChatPresenceFeedback(signal, { sourceWindow: label });
				checks.push({ id: `${label}:${slot}-ack`, ok: ack?.status === 'received' && ack.targetWindow === label });
			}
		}
		if (label === 'pet-chat') {
			// ZP-2026-0195.7：窗口写历史的命令随窗口执行路径退役，宿主是唯一的消息写入者。
			for (const command of ['assistant_set_permission', 'assistant_resolve_approval', 'chat_turn_resolve_approval',
				'chat_append_message', 'chat_update_message_content', 'chat_replace_tail', 'chat_fork_session']) {
				await commandDenied(checks, `${label}:${command}-retired`, 'command-not-allowed', command);
			}
			await installChatResponder(checks);
		}
		if (label === 'pet-resize-editor') await installResizeResponder(checks);
	} catch (cause) { error = errorText(cause); }
	root.dataset.e2eIpcPolicyStatus = error || checks.some((check) => !check.ok) ? 'failed' : 'ready';
	await emitTo('main', REPORT_EVENT, { label, checks, ...(error ? { error } : {}) } satisfies ProbeReport);
}

async function openProbe(label: string, forbiddenPath: string): Promise<WebviewWindow> {
	const url = new URL(window.location.href);
	url.searchParams.set('role', 'ipc-probe');
	url.searchParams.set('forbiddenPath', forbiddenPath);
	const secondary = new WebviewWindow(label, { url: url.toString(), title: `z-pet IPC E2E ${label}`, width: 320, height: 220, focus: false });
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Window creation timed out: ${label}`)), TIMEOUT_MS);
		void secondary.once('tauri://created', () => { clearTimeout(timer); resolve(); });
		void secondary.once('tauri://error', (event) => { clearTimeout(timer); reject(new Error(errorText(event.payload))); });
	});
	return secondary;
}

export async function mountIpcPolicyE2eView(root: HTMLElement): Promise<void> {
	const params = new URL(window.location.href).searchParams;
	if (params.get('role') === 'ipc-probe') { await runProbe(root); return; }
	const checks: Check[] = [{ id: 'main:global-api-disabled', ok: !('__TAURI__' in window) }];
	const windows: WebviewWindow[] = [];
	const labels: string[] = [];
	let error: string | undefined;
	const quickInputSlots: string[] = [];
	let stopPresenceListener: (() => void) | undefined;
	try {
		stopPresenceListener = await listenToPetChatPresenceFeedback((event) => {
			const signal = event as AiChatPresenceFeedbackSignal;
			if (signal.conversationId === 'ipc-e2e' && signal.messageId === 'quick-turn' && signal.type === 'presence-started') {
				quickInputSlots.push(signal.slot);
			}
		});
		await allowed(checks, 'main:window-show', () => getCurrentWindow().show());
		await allowed(checks, 'main:preferences-read', () => invoke('preferences_load'));
		await checkPresence(checks, 'main');
		await checkStore(checks, 'main');
		const forbiddenPath = params.get('value') ?? '/tmp/ipc-e2e-forbidden.zpet';
		await commandDenied(checks, 'main:suite-read-denied', 'path-not-authorized', 'read_suite_package_file', { path: forbiddenPath });
		for (const label of [...FORMAL_LABELS, UNTRUSTED_LABEL]) {
			const report = waitFor<ProbeReport>(REPORT_EVENT, (payload) => payload.label === label);
			windows.push(await openProbe(label, forbiddenPath));
			const probe = await report;
			labels.push(label);
			checks.push(...probe.checks);
			if (probe.error) throw new Error(`${label}: ${probe.error}`);
		}
		checks.push({ id: 'main:quick-input-presence', ok: quickInputSlots.join(',') === 'thinking,working' });
		const handoffId = `ipc-e2e-${Date.now()}`;
		const token = await invoke<string>('read_chat_event_relay_token');
		const ready = waitFor<RelayPayload>(READY_EVENT, (payload) => payload.handoffId === handoffId);
		const report = waitFor<ProbeReport>(REPORT_EVENT, (payload) => payload.label === 'pet-chat-handoff');
		await invoke('relay_chat_runtime_event', { eventName: REQUEST_EVENT, payload: { handoffId, sourceWindow: 'main', targetWindow: 'pet-chat', createdAt: new Date().toISOString() } });
		const reply = await ready;
		checks.push({ id: 'main:handoff-authenticated', ok: reply.nativeRelayToken === token && reply.sourceWindow === 'pet-chat' && reply.targetWindow === 'main' });
		checks.push({ id: 'main:handoff-forged-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: READY_EVENT, payload: { ...reply, handoffId: `${handoffId}-forged` } }) === false });
		checks.push({ id: 'main:handoff-signature-verified', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: READY_EVENT, payload: reply }) === true });
		checks.push({ id: 'main:handoff-verification-replay-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: READY_EVENT, payload: reply }) === false });
		checks.push(...(await report).checks);
		const resizeId = `ipc-e2e-resize-${Date.now()}`;
		const resizeReady = waitFor<RelayPayload>(RESIZE_READY_EVENT, (payload) => payload.handoffId === resizeId);
		const resizeApply = waitFor<RelayPayload>(RESIZE_APPLY_EVENT, (payload) => payload.handoffId === resizeId);
		const resizeReport = waitFor<ProbeReport>(REPORT_EVENT, (payload) => payload.label === 'pet-resize-editor-handoff');
		await commandDenied(checks, 'main:resize-apply-source-denied', 'relay-source-not-allowed', 'relay_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: { handoffId: resizeId, transportId: `${resizeId}-wrong`, sourceWindow: 'main', targetWindow: 'main', petScale: 2 } });
		await invoke('relay_chat_runtime_event', { eventName: RESIZE_INIT_EVENT, payload: { handoffId: resizeId, transportId: `${resizeId}-init`, sourceWindow: 'main', targetWindow: 'pet-resize-editor', petScale: 1 } });
		const readyPayload = await resizeReady;
		checks.push({ id: 'main:resize-ready-authenticated', ok: readyPayload.nativeRelayToken === token && readyPayload.sourceWindow === 'pet-resize-editor' && readyPayload.targetWindow === 'main' });
		checks.push({ id: 'main:resize-ready-signature-verified', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_READY_EVENT, payload: readyPayload }) === true });
		const applyPayload = await resizeApply;
		checks.push({ id: 'main:resize-apply-authenticated', ok: applyPayload.nativeRelayToken === token && applyPayload.sourceWindow === 'pet-resize-editor' && applyPayload.handoffId === resizeId && applyPayload.petScale === 1.25 });
		checks.push({ id: 'main:resize-apply-forged-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: { ...applyPayload, petScale: 9 } }) === false });
		checks.push({ id: 'main:resize-apply-signature-verified', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: applyPayload }) === true });
		checks.push({ id: 'main:resize-apply-verification-replay-denied', ok: await invoke<boolean>('verify_chat_runtime_event', { eventName: RESIZE_APPLY_EVENT, payload: applyPayload }) === false });
		checks.push(...(await resizeReport).checks);
	} catch (cause) { error = errorText(cause); }
	stopPresenceListener?.();
	for (const secondary of windows) {
		try { await secondary.close(); } catch { /* The isolated process exits after reporting. */ }
	}
	const status = !error && checks.every((check) => check.ok) ? 'ipc-policy-passed' : 'ipc-policy-failed';
	root.dataset.e2eIpcPolicyStatus = status;
	await invoke('e2e_report_result', { payload: JSON.stringify({ status, labels, checks, ...(error ? { error } : {}) }) });
}
