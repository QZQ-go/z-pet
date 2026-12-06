import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createHostedChatClient,
	HOSTED_TURNS_CHANGED_EVENT,
	createVisibleInterruptedTurnContext,
	type HostedTurn,
} from './hosted-chat';

afterEach(() => vi.useRealTimers());

describe('hosted chat snapshots', () => {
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
