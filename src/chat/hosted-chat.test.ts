import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createHostedChatClient,
	HOSTED_TURNS_CHANGED_EVENT,
	createVisibleInterruptedTurnContext,
	type HostedTurn,
	type HostedChatTurnRequest,
	RECEIPT_PENDING,
} from './hosted-chat';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function mockSnapshotCommand(readVersion: () => number) {
	const invoke = vi.fn(async () => ({ version: readVersion(), turns: [], forkCreationEnabled: true }));
	return invoke as typeof invoke & NonNullable<Parameters<typeof createHostedChatClient>[0]>;
}

describe('hosted chat snapshots', () => {
	it('reconciles a lost receipt on the original day without another submission', async () => {
		const target = { suiteId: 'pet', conversationId: 'old', attemptId: 'original' };
		const turn = { target, submissionId: 'key' };
		const invoke = vi.fn().mockRejectedValueOnce(new Error('receipt lost')).mockResolvedValueOnce({
			version: 2, turns: [{ ...turn, target: { ...target, conversationId: 'other' } }, turn],
		});
		const client = createHostedChatClient(invoke);
		const request = { suiteId: 'pet', conversationId: 'old', submissionId: 'key', message: 'hello' };
		await expect(client.submit(request, {} as HostedChatTurnRequest)).resolves.toEqual({ status: 'replay', turn });
		expect(invoke.mock.calls.map(([command]) => command)).toEqual(['chat_turn_submit', 'chat_turn_list']);
		expect(invoke.mock.calls[1][1]).toEqual({ suiteId: 'pet', conversationId: 'old' });
	});

	it('checks an unresolved companion submission on its original day before sending again', async () => {
		const target = { suiteId: 'pet', conversationId: 'yesterday', attemptId: 'attempt' };
		const turn = { target, submissionId: 'first' };
		const invoke = vi.fn().mockRejectedValueOnce(new Error('lost'))
			.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('still offline'))
			.mockResolvedValueOnce({ version: 5, turns: [turn] });
		const client = createHostedChatClient(invoke);
		const companion = { day: '2026-12-24', modelVersion: 1, modelSelection: { configurationId: 'a', modelId: 'm' } };
		const first = { suiteId: 'pet', conversationId: 'yesterday', submissionId: 'first', message: 'do once', companion };
		const next = { ...first, conversationId: 'today', submissionId: 'next', companion: { ...companion, day: '2026-12-25' } };
		const request = {} as HostedChatTurnRequest;
		await expect(client.submit(first, request)).rejects.toThrow(RECEIPT_PENDING);
		await expect(client.submit(next, request)).rejects.toThrow(RECEIPT_PENDING);
		await expect(client.submit(next, request)).resolves.toEqual({ status: 'replay', turn });
		expect(invoke.mock.calls.filter(([cmd]) => cmd === 'chat_turn_submit')).toHaveLength(1);
		expect(invoke.mock.calls.slice(1).every(([, args]) => args.conversationId === 'yesterday')).toBe(true);
	});

	it('catches a change during the initial read, ignores duplicates and repairs a lost event', async () => {
		vi.useFakeTimers();
		type Snapshot = { version: number; turns: []; forkCreationEnabled: boolean };
		let receiveHint: ((event: { payload: unknown }) => void) | undefined;
		let resolveInitial: ((snapshot: Snapshot) => void) | undefined;
		const initial = new Promise<Snapshot>((resolve) => { resolveInitial = resolve; });
		const unlisten = vi.fn();
		const listen = vi.fn(async (_event: string, handler: typeof receiveHint) => {
			receiveHint = handler;
			return unlisten;
		});
		let version = 4;
		const invoke = vi.fn().mockImplementationOnce(() => initial)
			.mockImplementation(async () => ({ version, turns: [], forkCreationEnabled: false }));
		const receive = vi.fn();
		const stop = createHostedChatClient(invoke, listen, 1000).subscribe('pet-a', receive);
		await vi.advanceTimersByTimeAsync(0);
		expect(listen).toHaveBeenCalledWith(HOSTED_TURNS_CHANGED_EVENT, expect.any(Function));
		expect(invoke).toHaveBeenCalledTimes(1);

		receiveHint?.({ payload: { suiteId: 'pet-a', version: 4 } });
		resolveInitial?.({ version: 2, turns: [], forkCreationEnabled: false });
		await vi.advanceTimersByTimeAsync(0);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.revision)).toEqual([2, 4]);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.forkCreationEnabled)).toEqual([false, false]);

		receiveHint?.({ payload: { suiteId: 'pet-a', version: 4 } });
		receiveHint?.({ payload: { suiteId: 'pet-b', version: 9 } });
		expect(invoke).toHaveBeenCalledTimes(2);
		version = 6;
		await vi.advanceTimersByTimeAsync(1000);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.revision)).toEqual([2, 4, 6]);
		stop();
		expect(unlisten).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(1000);
		expect(invoke).toHaveBeenCalledTimes(3);
	});

	it('drops an in-flight snapshot after switching away', async () => {
		let resolve: ((snapshot: { version: number; turns: []; forkCreationEnabled: boolean }) => void) | undefined;
		const pending = new Promise((complete) => { resolve = complete; });
		const receive = vi.fn();
		const listen = async () => () => {};
		const invoke = vi.fn(() => pending) as Parameters<typeof createHostedChatClient>[0];
		const stop = createHostedChatClient(invoke, listen).subscribe('pet-a', receive);
		await Promise.resolve();
		stop();
		resolve?.({ version: 1, turns: [], forkCreationEnabled: true });
		await pending;
		expect(receive).not.toHaveBeenCalled();
	});

	it('keeps a healthy desktop subscription idle and reconciles a gap in the global change sequence', async () => {
		vi.useFakeTimers();
		let receiveHint: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (_event: string, handler: typeof receiveHint) => {
			receiveHint = handler;
			return () => {};
		});
		let version = 2;
		const invoke = mockSnapshotCommand(() => version);
		const receive = vi.fn();
		const stop = createHostedChatClient(invoke, listen).subscribe('pet-a', receive, undefined, { eventDriven: true });

		await vi.advanceTimersByTimeAsync(60_000);
		expect(invoke).toHaveBeenCalledExactlyOnceWith('chat_turn_list', { suiteId: 'pet-a', conversationId: undefined });

		receiveHint?.({ payload: { suiteId: 'pet-b', version: 3 } });
		expect(invoke).toHaveBeenCalledTimes(1);
		// An update to pet-a at version 4 was missed.
		version = 5;
		receiveHint?.({ payload: { suiteId: 'pet-b', version: 5 } });
		await vi.advanceTimersByTimeAsync(60_000);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.revision)).toEqual([2, 5]);
		expect(invoke).toHaveBeenCalledTimes(2);
		stop();
	});

	it('retries a failed listener and failed desktop reads, then stops polling once recovered', async () => {
		vi.useFakeTimers();
		const unlisten = vi.fn();
		const listen = vi.fn(async () => unlisten).mockRejectedValueOnce(new Error('listen failed'));
		const invoke = mockSnapshotCommand(() => 2)
			.mockRejectedValueOnce(new Error('initial read failed'))
			.mockRejectedValueOnce(new Error('read failed during reconnect'));
		const onError = vi.fn();
		const receive = vi.fn();
		const stop = createHostedChatClient(invoke, listen, 1000).subscribe('pet-a', receive, onError, { eventDriven: true });

		await vi.advanceTimersByTimeAsync(0);
		expect(listen).toHaveBeenCalledTimes(1);
		expect(invoke).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(listen).toHaveBeenCalledTimes(2);
		expect(invoke).toHaveBeenCalledTimes(3);
		expect(onError).toHaveBeenCalledTimes(3);
		expect(receive).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: 2 }));
		stop();
		expect(unlisten).toHaveBeenCalledOnce();
	});

	it('reconciles a redelivered terminal hint once even when the original arrives during the read', async () => {
		vi.useFakeTimers();
		let receiveHint: ((event: { payload: unknown }) => void) | undefined;
		const listen = async (_event: string, handler: typeof receiveHint) => {
			receiveHint = handler;
			return () => {};
		};
		let version = 1;
		const invoke = mockSnapshotCommand(() => version);
		const receive = vi.fn();
		const stop = createHostedChatClient(invoke, listen).subscribe('pet-a', receive, undefined, { eventDriven: true });

		await vi.advanceTimersByTimeAsync(0);
		version = 2;
		const hint = { suiteId: 'pet-a', version };
		receiveHint?.({ payload: { ...hint, deliveryAttempt: 2 } });
		receiveHint?.({ payload: hint });
		await vi.advanceTimersByTimeAsync(60_000);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.revision)).toEqual([1, 2]);
		expect(invoke).toHaveBeenCalledTimes(2);
		stop();
	});

	it('reconciles desktop state on return to visibility or connection and removes resume listeners on dispose', async () => {
		vi.useFakeTimers();
		const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
		const view = Object.assign(new EventTarget(), { document });
		vi.stubGlobal('window', view);
		let version = 1;
		const invoke = mockSnapshotCommand(() => version);
		const receive = vi.fn();
		const stop = createHostedChatClient(invoke, async () => () => {})
			.subscribe('pet-a', receive, undefined, { eventDriven: true });

		await vi.advanceTimersByTimeAsync(0);
		document.visibilityState = 'hidden';
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(0);
		expect(invoke).toHaveBeenCalledTimes(1);

		version = 2;
		document.visibilityState = 'visible';
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(0);
		version = 3;
		view.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(0);
		expect(receive.mock.calls.map(([snapshot]) => snapshot.revision)).toEqual([1, 2, 3]);

		stop();
		view.dispatchEvent(new Event('online'));
		view.dispatchEvent(new Event('pageshow'));
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(60_000);
		expect(invoke).toHaveBeenCalledTimes(3);
	});
});

describe('visible interrupted turn context', () => {
	const interruptedTurn: HostedTurn = {
		target: { suiteId: 'pet', conversationId: 'chat', attemptId: 'attempt' },
		submissionId: 'submission', messageId: 'user-message', message: '检查 yoga 的 D 盘',
		createdAt: '2026-12-06T02:49:39.956Z', state: 'interrupted', projectionPending: false,
		worked: true, liveReply: '已连接，正在读取 Skill。',
	};

	it('adds the visible request and partial reply while marking old tool results unavailable', () => {
		const context = createVisibleInterruptedTurnContext(interruptedTurn)!;

		expect(context).toContain(JSON.stringify(interruptedTurn.message));
		expect(context).toContain(JSON.stringify(interruptedTurn.liveReply));
		expect(context).toContain('工具调用和结果没有提供');
	});

	it('does not add completed turns or retry branches as continuation context', () => {
		expect(createVisibleInterruptedTurnContext({ ...interruptedTurn, state: 'succeeded' })).toBeUndefined();
		expect(createVisibleInterruptedTurnContext(undefined)).toBeUndefined();
	});

	it('bounds long visible turn content', () => {
		const context = createVisibleInterruptedTurnContext({ ...interruptedTurn, message: '原'.repeat(7000) })!;

		expect(context).toContain('…[截断]');
		expect(context.length).toBeLessThan(10000);
	});
});
