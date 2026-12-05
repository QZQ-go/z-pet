import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostedChatClient, HOSTED_TURNS_CHANGED_EVENT } from './hosted-chat';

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
