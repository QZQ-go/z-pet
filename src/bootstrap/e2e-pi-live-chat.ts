import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import { normalizeAiServiceBaseURL, OPENCODE_GO_SERVICE_PRESET_BASE_URL } from '../ai/ai-service-preset-catalog';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { defaultAiChatTraceStore, type AiChatTraceEvent } from '../chat/pet-chat-observability';
import { parseTauriCommandError } from '../shell/tauri-command-policy';
import { validatePiLiveProfile } from './e2e-pi-live-view';

/**
 * ZP-2026-0129 live provider 验收的聊天侧观察者：只在隔离验收身份下挂载，驱动
 * 已经挂载的生产聊天应用发送**一条**真实消息，并核对真实 provider 回执链路
 * （唯一终态、无自动重试、回复与自动标题落库并可见）。
 *
 * 与 `e2e-pi-responses-chat`（loopback fixture，逐字断言合成回复与取消 / 失败
 * 场景）不同，本观察者不假定回复内容，也不制造取消或失败：真实 provider 的
 * 输出只核对非空、终态与归属。
 */

const RESULT_EVENT = 'z-pet://e2e/pi-live-result';
const HELLO = 'Pi live provider acceptance hello';
const REPLY_TIMEOUT_MS = 120_000;

type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };

async function until<T>(id: string, read: () => T | Promise<T>, ready: (value: T) => boolean, timeoutMs = 30_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const value = await read();
		if (ready(value)) return value;
		await new Promise<void>((resolve) => setTimeout(resolve, 60));
	}
	throw new Error(`timeout:${id}`);
}

function control(root: HTMLElement, selector: string): HTMLButtonElement {
	const button = root.querySelector<HTMLButtonElement>(selector);
	if (!button || button.disabled) throw new Error(`missing-control:${selector}`);
	return button;
}

export async function mountPiLiveChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
	const url = new URL(window.location.href);
	if (url.searchParams.get('action') !== 'pi-live-run' || !url.searchParams.has('liveModel')) return;
	const checks: Check[] = [];
	const facts: Record<string, unknown> = {};
	const traces = new Map<string, AiChatTraceEvent>();
	let phase = 'isolated-profile';
	let timer: ReturnType<typeof setInterval> | undefined;
	const check = (id: string, ok: boolean, expected?: unknown, actual?: unknown): void => {
		checks.push({ id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) });
	};
	try {
		validatePiLiveProfile(await appLocalDataDir());
		if (getCurrentWindow().label !== 'pet-chat') throw new Error('isolated-profile-required');
		const model = url.searchParams.get('liveModel') ?? '';
		const baseURL = normalizeAiServiceBaseURL(url.searchParams.get('liveBase') ?? '');
		if (baseURL !== OPENCODE_GO_SERVICE_PRESET_BASE_URL) throw new Error('live-target-required');
		if (!controller) throw new Error('production-chat-controller-missing');
		check('chat:isolated-acceptance-profile', true);
		phase = 'production-persistence';
		const driver = createConversationTauriSqliteDriver();
		await driver.initialize();
		const persistence = await bootstrapAiPersistence().whenSettled();
		if (persistence.status !== 'ready') throw new Error('ai-persistence-not-ready');
		const settings = persistence.aiSettingsStore;
		const readSession = async (): Promise<ConversationSession | undefined> => {
			const sessionId = await driver.getActiveSessionId();
			return sessionId ? driver.getSession({ sessionId }) : undefined;
		};
		const initial = await until('initial-model-selection', readSession, (session) => session?.modelSelection?.modelId === model);
		if (!initial?.modelSelection) throw new Error('selected-session-missing');
		const configuration = settings.getConfigurations().find((entry) => entry.id === initial.modelSelection!.configurationId);
		if (!configuration?.baseURL || configuration.providerId !== 'openai-compatible'
			|| configuration.servicePresetId !== 'opencode-go' || configuration.apiFormat !== 'openai-chat-completions') {
			throw new Error('saved-live-connection-required');
		}
		if (normalizeAiServiceBaseURL(configuration.baseURL) !== baseURL || !configuration.credentialRef) {
			throw new Error('saved-connection-is-not-live-target');
		}
		const titleModel = settings.getTitleTaskModel();
		check('chat:saved-live-selection', true);
		check('title:configured-same-live-connection', titleModel?.configurationId === configuration.id && titleModel.modelId === model);
		if (!checks.every((entry) => entry.ok)) throw new Error('title-model-not-configured');
		facts.modelId = model;
		facts.configurationId = configuration.id;
		facts.sessionId = initial.id;
		const idle = (): boolean => {
			const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			return !root.querySelector('[data-chat-stop]') && Boolean(input && !input.disabled && !input.readOnly);
		};
		const collect = (): void => {
			for (const trace of defaultAiChatTraceStore.listRecent()) traces.set(trace.id, trace);
		};
		collect();
		timer = setInterval(collect, 40);
		const eventsFor = (sessionId: string): AiChatTraceEvent[] => {
			collect();
			return [...traces.values()].filter((trace) => trace.conversationId === sessionId);
		};
		const terminalCount = (sessionId: string, eventType: string): number =>
			eventsFor(sessionId).filter((trace) => trace.step === 'chat-lifecycle' && trace.payloadSummary?.eventType === eventType).length;
		phase = 'real-message';
		await until('composer-idle', idle, Boolean);
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
		if (!input) throw new Error('production-composer-missing');
		input.value = HELLO;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await until('composer-send-enabled', () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean);
		control(root, '[data-chat-send]').click();
		phase = 'real-reply-and-title';
		const settled = await until('reply-and-title-persisted', () => driver.getSession({ sessionId: initial.id }), (session) => Boolean(session
			&& session.messages.some((message) => message.role === 'assistant' && message.metadata?.status === 'completed'
				&& message.content.trim().length > 0)
			&& session.titleSource === 'ai-generated' && (session.title ?? '').trim().length > 0 && idle()), REPLY_TIMEOUT_MS);
		const assistant = settled?.messages.find((message) => message.role === 'assistant');
		check('chat:real-reply-persisted', settled?.messages.length === 2 && assistant?.metadata?.status === 'completed'
			&& assistant.includeInAiHistory === true, true, settled?.messages.length ?? -1);
		// The production renderer turns markdown blocks into elements, so block
		// separators disappear from textContent. Compare whitespace-insensitively
		// and allow the DOM a moment to catch up with the persisted turn.
		const collapsed = (value: string): string => value.replace(/\s+/g, '');
		const replyText = collapsed(assistant?.content ?? '\u0000');
		const domText = (): string => collapsed(root.querySelector('[data-chat-messages]')?.textContent ?? '');
		await until('reply-visible-in-dom', domText, (value) => value.includes(replyText), 10_000).catch(() => undefined);
		const renderedText = domText();
		check('chat:reply-visible-in-dom', renderedText.includes(replyText));
		facts.replyChars = replyText.length;
		facts.renderedTextChars = renderedText.length;
		facts.replyPrefixVisible = renderedText.includes(replyText.slice(0, 12));
		check('title:automatic-title-persisted', settled?.titleSource === 'ai-generated'
			&& (settled?.title ?? '').trim().length > 0 && settled?.titleGenerationModelId === model);
		check('title:automatic-title-visible', root.textContent?.includes(settled?.title ?? '\u0000') === true);
		const starts = eventsFor(initial.id).filter((trace) => trace.step === 'chat-lifecycle'
			&& trace.payloadSummary?.eventType === 'chat-started' && trace.payloadSummary.providerId !== 'local');
		const turns = new Set(starts.map((trace) => trace.payloadSummary?.turnId));
		check('chat:one-production-chat-start-without-automatic-retry',
			starts.length === 1 && turns.size === 1 && starts[0]?.payloadSummary?.modelId === model, 1, starts.length);
		check('chat:one-completed-terminal', terminalCount(initial.id, 'chat-completed') === 1, 1, terminalCount(initial.id, 'chat-completed'));
		check('chat:no-failure-or-cancel-terminal',
			terminalCount(initial.id, 'chat-failed') === 0 && terminalCount(initial.id, 'chat-cancelled') === 0);
		check('chat:composer-idle-after-turn', idle());
		facts.replyChars = (assistant?.content ?? '').trim().length;
		facts.titleChars = (settled?.title ?? '').trim().length;
		facts.titleSource = settled?.titleSource;
		facts.messageCount = settled?.messages.length ?? -1;
		facts.sessionCount = (await driver.listSessions()).length;
	} catch (error) {
		const native = parseTauriCommandError(error);
		const safeField = (value: string): string => value.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80);
		check(`observer:${phase}`, false, 'completed', native ? `native:${safeField(native.code)}:${safeField(native.stage)}`
			: error instanceof Error && /^(?:timeout:|missing-control:|[a-z-]+$)/.test(error.message) ? error.message : 'observer-failed');
	} finally {
		if (timer !== undefined) clearInterval(timer);
		await emitTo('main', RESULT_EVENT, { ok: checks.length > 0 && checks.every((entry) => entry.ok), checks, facts });
	}
}
