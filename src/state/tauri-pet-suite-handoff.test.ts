import { describe, expect, it } from 'vitest';
import { createTauriPetSuiteHandoffHooks } from './tauri-pet-suite-handoff';

describe('Tauri pet suite handoff hooks', () => {
	it('only probes an idle handoff without entering the ordinary draining path', async () => {
		const hooks = createTauriPetSuiteHandoffHooks(async <T>(command: string, args: Record<string, unknown>) => {
			expect(command).toBe('assistant_begin_suite_handoff');
			expect(args.onlyIfIdle).toBe(true);
			if (args.suiteId === 'busy') throw 'hosted-suite-turns-active';
			if (args.suiteId === 'legacy') throw 'suite-busy';
			if (args.suiteId === 'error') throw new Error('state-unavailable');
			return { token: args.token, requestIds: [] } as T;
		});
		await expect(hooks.tryBeginIdle!('busy', 'suite-b', 'token')).resolves.toBe(false);
		await expect(hooks.tryBeginIdle!('legacy', 'suite-b', 'token')).resolves.toBe(false);
		await expect(hooks.tryBeginIdle!('error', 'suite-b', 'token')).rejects.toThrow('state-unavailable');
		await expect(hooks.tryBeginIdle!('idle', 'suite-b', 'token')).resolves.toBe(true);
	});

	it('uses the same token for atomic enumeration, precise stop, and release', async () => {
		const calls: Array<[string, Record<string, unknown>]> = [];
		const call = async <T>(command: string, args: Record<string, unknown>): Promise<T> => {
			calls.push([command, args]);
			return (command === 'assistant_begin_suite_handoff'
				? { token: args.token, requestIds: ['request-a'] }
				: undefined) as T;
		};
		const hooks = createTauriPetSuiteHandoffHooks(call);

		await expect(hooks.begin('suite-a', 'suite-b', 'token-1')).resolves.toEqual({ token: 'token-1', requestIds: ['request-a'] });
		await expect(hooks.listActiveRequestIds('suite-a', 'suite-b', 'token-1')).resolves.toEqual(['request-a']);
		await hooks.stopRequest('suite-a', 'request-a', 'token-1');
		await hooks.end('suite-a', 'token-1', 'suite-b');
		await hooks.releaseCommitted!('suite-b');

		expect(calls).toEqual([
			['assistant_begin_suite_handoff', { suiteId: 'suite-a', targetSuiteId: 'suite-b', token: 'token-1' }],
			['assistant_begin_suite_handoff', { suiteId: 'suite-a', targetSuiteId: 'suite-b', token: 'token-1' }],
			['assistant_stop_suite_handoff_request', { suiteId: 'suite-a', requestId: 'request-a', token: 'token-1' }],
			['assistant_end_suite_handoff', { suiteId: 'suite-a', token: 'token-1' }],
			['assistant_release_committed_suite_handoffs', { activeSuiteId: 'suite-b' }],
		]);
	});
});
