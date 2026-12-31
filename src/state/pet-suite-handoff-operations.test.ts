import { describe, expect, it, vi } from 'vitest';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from './pet-preferences-repository-service';
import { createPetPreferencesOperations, type PetSuiteHandoffHooks } from './pet-preferences-service-operations';

async function createHarness() {
	const repository = createFakePreferencesRepository();
	let operationId = 0;
	const service = createPetPreferencesRepositoryService({ repository, createOperationId: () => `suite-switch-op-${++operationId}` });
	await service.mount();
	await service.submit({
		kind: 'library-restore',
		fingerprintSource: 'add-second-suite',
		recompute: (current) => {
			const first = current.suiteLibrary.suites[0];
			const second = { ...first, id: 'suite-b', name: 'B', provenance: { type: 'user' as const }, galleryItems: [] };
			return { ...current, suiteLibrary: { ...current.suiteLibrary, suites: [...current.suiteLibrary.suites, second] } };
		},
	});
	return { repository, service };
}

describe('suite handoff in preferences operations', () => {
	it('switches after a download only if the expected pet is still active and idle', async () => {
		const { repository, service } = await createHarness();
		const hooks = {
			createToken: () => 'idle-gate',
			begin: vi.fn(),
			tryBeginIdle: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
			listActiveRequestIds: vi.fn(),
			stopRequest: vi.fn(),
			end: vi.fn(),
		};
		const operations = createPetPreferencesOperations(service, { suiteHandoff: hooks });
		const options = { onlyIfIdle: true, expectedActiveSuiteId: 'default-suite' };
		await expect(operations.setActiveSuiteId('suite-b', options)).resolves.toMatchObject({
			status: 'conflict', reason: 'suite-busy',
		});
		expect(hooks.end).not.toHaveBeenCalled();
		expect(service.getSnapshot()!.suiteLibrary.activeSuiteId).toBe('default-suite');
		repository.setNextCommitFault('storage-failure');
		await expect(operations.setActiveSuiteId('suite-b', options)).resolves.toMatchObject({ status: 'storage-failure' });
		expect(hooks.end).toHaveBeenCalledWith('default-suite', 'idle-gate');
		await expect(operations.setActiveSuiteId('suite-b', options)).resolves.toMatchObject({ status: 'committed' });
		expect(hooks.end).toHaveBeenCalledTimes(2);
		await expect(operations.setActiveSuiteId('default-suite', options)).resolves.toMatchObject({
			status: 'conflict', reason: 'revision-conflict',
		});
		expect(service.getSnapshot()!.suiteLibrary.activeSuiteId).toBe('suite-b');
		expect(hooks.tryBeginIdle).toHaveBeenCalledTimes(3);
		expect(hooks.begin).not.toHaveBeenCalled();
		expect(hooks.stopRequest).not.toHaveBeenCalled();
		expect(hooks.listActiveRequestIds).not.toHaveBeenCalled();
	});

	it('drains the active suite before create, duplicate, and active-suite delete changes identity', async () => {
		const { service } = await createHarness();
		const transitions: Array<[string, string]> = [];
		const operations = createPetPreferencesOperations(service, {
			suiteHandoff: {
				createToken: () => `handoff-${transitions.length + 1}`,
				begin: async (oldSuiteId, targetSuiteId, token) => {
					transitions.push([oldSuiteId, targetSuiteId]);
					return { token, requestIds: [] };
				},
				listActiveRequestIds: async () => [],
				stopRequest: async () => {},
				end: async () => {},
			},
		});

		const first = await operations.createSuite('Created');
		expect(first.status).toBe('committed');
		const createdId = service.getSnapshot()!.suiteLibrary.activeSuiteId;

		const second = await operations.duplicateActiveSuite('Copy');
		expect(second.status).toBe('committed');
		const copyId = service.getSnapshot()!.suiteLibrary.activeSuiteId;

		const deleted = await operations.deleteSuite(copyId);
		expect(deleted.status).toBe('committed');
		expect(service.getSnapshot()!.suiteLibrary.activeSuiteId).toBe('default-suite');
		expect(transitions).toEqual([
			['default-suite', createdId],
			[createdId, copyId],
			[copyId, 'default-suite'],
		]);
	});

	it('does not commit when stop confirmation fails and reuses the gate token on retry', async () => {
		const { repository, service } = await createHarness();
		let activeTaskIds = ['task-a'];
		const begin = vi.fn(async (_suiteId: string, _targetSuiteId: string, token: string) => ({ token, requestIds: [...activeTaskIds] }));
		const stopRequest = vi.fn(async () => {});
		let tokenSequence = 0;
		const operations = createPetPreferencesOperations(service, {
			suiteHandoff: {
				createToken: () => `handoff-${++tokenSequence}`,
				begin,
				listActiveRequestIds: async () => activeTaskIds,
			stopRequest: async (_suiteId, _taskId, _token) => stopRequest(),
				end: vi.fn(async () => {}),
			},
		});
		const initialRevision = repository.readDecodedEnvelope()!.revision;

		await expect(operations.setActiveSuiteId('suite-b')).rejects.toMatchObject({
			name: 'PetSuiteHandoffError',
			phase: 'verify',
			token: 'handoff-1',
		});
		expect(repository.readDecodedEnvelope()!.revision).toBe(initialRevision);
		expect(service.getSnapshot()!.suiteLibrary.activeSuiteId).not.toBe('suite-b');

		activeTaskIds = [];
		const retried = await operations.setActiveSuiteId('suite-b');
		expect(retried.status).toBe('committed');
		expect(begin.mock.calls.map((call) => call[2])).toEqual(['handoff-1', 'handoff-1']);
		expect(stopRequest).toHaveBeenCalledTimes(1);
	});

	it('resumes the native canonical token after the preferences view is recreated', async () => {
		const { repository, service } = await createHarness();
		let activeRequestIds = ['request-old'];
		let nativeGate: { targetSuiteId: string; token: string } | undefined;
		const beginTokens: string[] = [];
		const ended: string[] = [];
		const createHooks = (requestedToken: string, shouldFailStop: boolean): PetSuiteHandoffHooks => ({
			createToken: () => requestedToken,
			begin: async (_oldSuiteId, targetSuiteId, token) => {
				beginTokens.push(token);
				if (nativeGate && nativeGate.targetSuiteId !== targetSuiteId) throw new Error('suite-handoff-active');
				nativeGate ??= { targetSuiteId, token };
				return { ...nativeGate, requestIds: [...activeRequestIds] };
			},
			listActiveRequestIds: async () => [...activeRequestIds],
			stopRequest: async () => {
				if (shouldFailStop) throw new Error('request-stop-timeout');
			},
			end: async (_suiteId, token) => {
				expect(nativeGate?.token).toBe(token);
				ended.push(token);
				nativeGate = undefined;
			},
		});
		const firstViewOperations = createPetPreferencesOperations(service, { suiteHandoff: createHooks('webview-token', true) });
		await expect(firstViewOperations.setActiveSuiteId('suite-b')).rejects.toMatchObject({ phase: 'stop' });
		expect(repository.readDecodedEnvelope()!.preferences.suiteLibrary.activeSuiteId).toBe('default-suite');

		activeRequestIds = [];
		const recreatedViewOperations = createPetPreferencesOperations(service, { suiteHandoff: createHooks('new-webview-token', false) });
		const outcome = await recreatedViewOperations.setActiveSuiteId('suite-b');

		expect(outcome.status).toBe('committed');
		expect(beginTokens).toEqual(['webview-token', 'new-webview-token']);
		expect(ended).toEqual(['webview-token']);
	});

	it('stops and verifies all non-exempt tasks before committing and releasing the gate', async () => {
		const { repository, service } = await createHarness();
		let activeTaskIds = ['task-initiator', 'task-a', 'task-b'];
		const events: string[] = [];
		const operations = createPetPreferencesOperations(service, {
			suiteHandoff: {
				createToken: () => 'handoff-token',
				begin: async (_suiteId, _targetSuiteId, token) => { events.push('begin'); return { token, requestIds: [...activeTaskIds] }; },
				listActiveRequestIds: async () => { events.push('list'); return [...activeTaskIds]; },
				stopRequest: async (_suiteId, taskId, _token) => {
					events.push(`stop:${taskId}`);
					activeTaskIds = activeTaskIds.filter((id) => id !== taskId);
				},
				end: async (_suiteId, token, nextSuiteId) => {
					events.push(`end:${token}:${nextSuiteId}`);
				},
			},
		});
		const outcome = await operations.setActiveSuiteId('suite-b', { initiatingTaskId: 'task-initiator' });

		expect(outcome.status).toBe('committed');
		expect(events).toEqual([
			'begin', 'list', 'list', 'stop:task-a', 'list', 'stop:task-b', 'list', 'end:handoff-token:suite-b',
		]);
		expect(repository.readDecodedEnvelope()!.preferences.suiteLibrary.activeSuiteId).toBe('suite-b');
	});

	it('keeps the gate available for retry when the preference commit fails', async () => {
		const { repository, service } = await createHarness();
		let activeTaskIds: string[] = [];
		const beginTokens: string[] = [];
		const end = vi.fn(async () => {});
		const operations = createPetPreferencesOperations(service, {
			suiteHandoff: {
				createToken: () => 'retry-token',
				begin: async (_suiteId, _targetSuiteId, token) => { beginTokens.push(token); return { token, requestIds: [] }; },
				listActiveRequestIds: async () => activeTaskIds,
				stopRequest: async () => {},
				end,
			},
		});
		repository.setNextCommitFault('storage-failure');
		const failed = await operations.setActiveSuiteId('suite-b');
		expect(failed.status).toBe('storage-failure');
		expect(end).not.toHaveBeenCalled();

		const retried = await operations.setActiveSuiteId('suite-b');
		expect(retried.status).toBe('committed');
		expect(beginTokens).toEqual(['retry-token', 'retry-token']);
		expect(end).toHaveBeenCalledTimes(1);
	});

	it('retries gate release when the preference commit already switched suites', async () => {
		const { service } = await createHarness();
		let releaseFails = true;
		const end = vi.fn(async () => {
			if (releaseFails) throw new Error('native release response was lost');
		});
		const operations = createPetPreferencesOperations(service, {
			suiteHandoff: {
				createToken: () => 'release-token',
				begin: async (_suiteId, _targetSuiteId, token) => ({ token, requestIds: [] }),
				listActiveRequestIds: async () => [],
				stopRequest: async () => {},
				end,
			},
		});

		await expect(operations.setActiveSuiteId('suite-b')).rejects.toMatchObject({ phase: 'release', token: 'release-token' });
		expect(service.getSnapshot()!.suiteLibrary.activeSuiteId).toBe('suite-b');

		releaseFails = false;
		const retried = await operations.setActiveSuiteId('suite-b');
		expect(retried.status).toBe('unchanged');
		expect(end).toHaveBeenCalledTimes(2);
	});
});
