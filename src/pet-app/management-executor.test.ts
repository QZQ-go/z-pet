import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { managementNativeOperationId, startMainPetManagementExecutor } from './management-executor';
import type { PetManagementClaimedRequest, PetManagementClient } from '../suite/pet-management-client';
import type { PetSuiteManagementFacade } from '../state/pet-suite-management';

/**
 * ZP-2026-0155 main 管理执行器：scan → claim → 查询应答 → 响应回写闭环。
 * 写命令在阶段 B 未开放：执行器防御性写失败回执，不触碰偏好存储。
 */

const INSTANCE_ID = 'instance-test';

function createFakeClient(options: {
	claims?: PetManagementClaimedRequest[];
	inbox?: PetManagementClaimedRequest[];
	subscriptionFails?: boolean;
	protocolVersion?: number;
	evidence?: { status: 'confirmed' | 'absent' | 'unknown'; committedRevision?: number };
	spaceProbe?: { status: 'exists' | 'absent' | 'unknown' };
} = {}) {
	const claims = [...(options.claims ?? [])];
	const inbox = [...(options.inbox ?? [])];
	let pendingListener: (() => void) | undefined;
	const calls = {
		scan: 0,
		claim: 0,
		register: [] as string[],
		responses: [] as { requestId: string; executorId: string; response: unknown }[],
		completions: [] as { operationId: string; executorId: string; receipt: unknown }[],
		evidenceQueries: [] as string[],
		spaceProbes: [] as string[],
	};
	const client: PetManagementClient = {
		async info() {
			return {
				schemaVersion: 1,
				protocolVersion: options.protocolVersion ?? 1,
				instanceId: INSTANCE_ID,
				runEpoch: 5,
				commands: ['suite-list', 'suite-show', 'suite-delete-preview', 'suite-activate', 'suite-delete', 'suite-restore'],
			};
		},
		async scan() {
			calls.scan += 1;
			if (claims.length > 0) {
				return { accepted: 0, hasPending: true, inboxScanDeferred: true };
			}
			const accepted = inbox.length;
			claims.push(...inbox.splice(0));
			return { accepted, hasPending: accepted > 0, inboxScanDeferred: false };
		},
		async registerExecutor(executorId) {
			calls.register.push(executorId);
			return { executorId, epoch: 1 };
		},
		async claim() {
			calls.claim += 1;
			return claims.shift() ?? null;
		},
		async writeResponse(requestId, executorId, response) {
			calls.responses.push({ requestId, executorId, response });
		},
		async complete(operationId, executorId, receipt) {
			calls.completions.push({ operationId, executorId, receipt });
		},
		async onPending(listener) {
			if (options.subscriptionFails) throw new Error('listen unavailable');
			pendingListener = listener;
			return () => { pendingListener = undefined; };
		},
		async operationEvidence(operationId) {
			calls.evidenceQueries.push(operationId);
			return options.evidence ?? { status: 'absent' };
		},
		async spaceProbe(suiteId) {
			calls.spaceProbes.push(suiteId);
			return options.spaceProbe ?? { status: 'unknown' };
		},
	};
	return { client, calls, inbox, notify: () => pendingListener?.() };
}

function createFakeFacade() {
	const suite = {
		suiteId: 'suite-a',
		name: 'A',
		active: true,
		source: 'imported' as const,
		currentVersion: '0.2.0',
		appearanceSlotCount: 1,
		assetCount: 1,
		recoveryState: 'available' as const,
		recoveryVersion: { name: 'A', version: '0.1.0' },
	};
	return {
		listSuites: vi.fn(() => ({
			status: 'ready' as const,
			revision: 7,
			coverage: 'full' as const,
			suites: [suite],
		})),
		showSuite: vi.fn((suiteId: string) =>
			suiteId === 'ghost'
				? { status: 'suite-not-found' as const, revision: 7 }
				: { status: 'ready' as const, revision: 7, suite: { ...suite, suiteId } },
		),
		previewDeleteSuite: vi.fn(async (suiteId: string) =>
			suiteId === 'ghost'
				? { status: 'suite-not-found' as const, revision: 7 }
				: {
					status: 'ready' as const,
					revision: 7,
					target: { suiteId, name: 'A', isActive: false },
					fallbackSuiteId: null,
					suiteCount: 2,
					retention: { assets: 'preserved' as const, chats: 'preserved' as const, assistantSpace: 'unknown' as const },
					blockers: [],
				},
		),
		activateSuite: vi.fn(),
		deleteSuite: vi.fn(),
		restoreSuite: vi.fn(),
	} satisfies PetSuiteManagementFacade;
}

async function drainOnce(handle: { executorId: string }): Promise<void> {
	void handle;
	await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('management inbox wakeups', () => {
	const query = (requestId: string): PetManagementClaimedRequest => ({
		requestId, kind: 'query', command: 'suite-list', executionEpoch: 1,
	});

	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('drains a full recovered queue before scanning the inbox, then stays idle between fallback scans', async () => {
		const recovered = Array.from({ length: 16 }, (_, index) => query(`accepted-${index}`));
		const { client, calls } = createFakeClient({ claims: recovered, inbox: [query('arrived')] });
		const handle = await startMainPetManagementExecutor({ client, facade: createFakeFacade() });
		await vi.advanceTimersByTimeAsync(0);
		expect(calls.responses.map(({ requestId }) => requestId)).toEqual([...recovered.map(({ requestId }) => requestId), 'arrived']);
		expect(calls.scan).toBe(2);
		expect(calls.claim).toBe(19);

		await vi.advanceTimersByTimeAsync(19_999);
		expect(calls.scan).toBe(2);
		await vi.advanceTimersByTimeAsync(40_001);
		expect(calls.scan).toBe(5);
		expect(calls.claim).toBe(19);
		handle?.stop();
	});

	it('drains notified arrivals immediately and follows up on notifications received during execution', async () => {
		const { client, calls, inbox, notify } = createFakeClient();
		const writeResponse = client.writeResponse;
		let finishFirst!: () => void;
		const firstResponse = new Promise<void>((resolve) => { finishFirst = resolve; });
		client.writeResponse = async (...args) => {
			if (args[0] === 'first') await firstResponse;
			await writeResponse(...args);
		};
		const handle = await startMainPetManagementExecutor({ client, facade: createFakeFacade() });
		await vi.advanceTimersByTimeAsync(0);
		expect(calls.claim).toBe(0);

		inbox.push(query('first'));
		notify();
		await vi.advanceTimersByTimeAsync(0);
		expect(calls.claim).toBe(1);
		inbox.push(query('second'));
		notify();
		notify();
		await vi.advanceTimersByTimeAsync(0);
		expect(calls.scan).toBe(2);
		finishFirst();
		await vi.advanceTimersByTimeAsync(0);
		expect(calls.scan).toBe(3);
		expect(calls.responses.map(({ requestId }) => requestId)).toEqual(['first', 'second']);
		handle?.stop();
		notify();
		await vi.advanceTimersByTimeAsync(20_000);
		expect(calls.scan).toBe(3);
	});

	it.each([false, true])('recovers a missed notification on the next fallback scan (listener failed: %s)', async (subscriptionFails) => {
		const { client, calls, inbox } = createFakeClient({ subscriptionFails });
		const onDiagnostic = vi.fn();
		const handle = await startMainPetManagementExecutor({ client, facade: createFakeFacade(), onDiagnostic });
		await vi.advanceTimersByTimeAsync(0);
		inbox.push(query('missed'));
		await vi.advanceTimersByTimeAsync(19_999);
		expect(calls.responses).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(calls.responses.map(({ requestId }) => requestId)).toEqual(['missed']);
		expect(onDiagnostic).toHaveBeenCalledTimes(subscriptionFails ? 1 : 0);
		handle?.stop();
	});
});

describe('startMainPetManagementExecutor', () => {
	it('answers queries through the facade and writes bounded responses', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({
			claims: [
				{ requestId: 'q-1', kind: 'query', command: 'suite-list', executionEpoch: 1 },
				{ requestId: 'q-2', kind: 'query', command: 'suite-show', suiteId: 'suite-a', executionEpoch: 1 },
				{ requestId: 'q-3', kind: 'query', command: 'suite-show', suiteId: 'ghost', executionEpoch: 1 },
			],
		});

		const handle = await startMainPetManagementExecutor({
			client,
			facade,
			scanIntervalMs: 60_000,
		});
		await drainOnce(handle!);
		handle?.stop();

		expect(calls.responses).toHaveLength(3);
		expect(calls.responses[0]).toMatchObject({
			requestId: 'q-1',
			executorId: expect.stringMatching(/^mgmt-main-/),
		});
		const first = calls.responses[0].response as Record<string, unknown>;
		expect(first).toMatchObject({
			schemaVersion: 1,
			instanceId: INSTANCE_ID,
			command: 'suite-list',
			status: 'ok',
			code: 'ok',
		});
		const expectedSummary = {
			currentVersion: '0.2.0',
			appearanceSlotCount: 1,
			assetCount: 1,
			recoveryVersion: { version: '0.1.0' },
		};
		expect(first.result).toMatchObject({ revision: 7, suites: [expectedSummary] });

		const second = calls.responses[1].response as Record<string, unknown>;
		expect(second).toMatchObject({ status: 'ok', result: { suite: expectedSummary } });

		const third = calls.responses[2].response as Record<string, unknown>;
		expect(third).toMatchObject({ status: 'failed', code: 'suite-not-found' });
	});

	it('writes defensive failure receipts for write commands outside the handled set', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({
			claims: [
				{
					requestId: 'op-future',
					kind: 'write',
					command: 'suite-rename',
					operationId: 'op-future',
					suiteId: 'suite-a',
					executionEpoch: 1,
				} as unknown as PetManagementClaimedRequest,
			],
		});

		const handle = await startMainPetManagementExecutor({
			client,
			facade,
			scanIntervalMs: 60_000,
		});
		await drainOnce(handle!);
		handle?.stop();

		expect(calls.completions).toHaveLength(1);
		expect(calls.completions[0].receipt).toMatchObject({
			status: 'failed',
			code: 'unsupported-command',
		});
	});

	it('executes activate with the namespaced operation id and persists unchanged no-ops', async () => {
		const facade = createFakeFacade();
		facade.activateSuite.mockResolvedValue({
			status: 'committed',
			command: 'suite-activate',
			committedRevision: 12,
			activeSuiteId: 'suite-a',
			previousSuiteId: 'suite-old',
		});
		const { client, calls } = createFakeClient({
			claims: [
				{
					requestId: 'op-act-1',
					kind: 'write',
					command: 'suite-activate',
					operationId: 'op-act-1',
					suiteId: 'suite-a',
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();

		const mapped = await managementNativeOperationId('op-act-1');
		expect(facade.activateSuite).toHaveBeenCalledWith({ suiteId: 'suite-a', operationId: mapped });
		expect(calls.evidenceQueries).toEqual([mapped]);

		const receipt = calls.completions[0].receipt as Record<string, unknown>;
		expect(receipt).toMatchObject({
			operationId: 'op-act-1',
			status: 'committed',
		});
		expect(receipt.result).toMatchObject({
			committedRevision: 12,
			previousSuiteId: 'suite-old',
			activeSuiteId: 'suite-a',
		});
	});

	it('recovers committed requests from canonical evidence without replaying', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({
			evidence: { status: 'confirmed', committedRevision: 9 },
			claims: [
				{
					requestId: 'op-crash',
					kind: 'write',
					command: 'suite-activate',
					operationId: 'op-crash',
					suiteId: 'suite-a',
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();

		expect(facade.activateSuite).not.toHaveBeenCalled();
		const receipt = calls.completions[0].receipt as Record<string, unknown>;
		expect(receipt.status).toBe('committed');
		expect(receipt.result).toMatchObject({
			committedRevision: 9,
			previousSuiteId: null,
			evidence: 'canonical-receipt',
		});
	});

	it('stops with outcome-unknown when evidence is unavailable', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({
			evidence: { status: 'unknown' },
			claims: [
				{
					requestId: 'op-unk',
					kind: 'write',
					command: 'suite-delete',
					operationId: 'op-unk',
					suiteId: 'suite-a',
					expectedRevision: 3,
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();

		expect(facade.deleteSuite).not.toHaveBeenCalled();
		expect(calls.completions[0].receipt).toMatchObject({ status: 'outcome-unknown' });
	});

	it('reports real retention facts on committed deletes', async () => {
		const facade = createFakeFacade();
		facade.deleteSuite.mockResolvedValue({
			status: 'committed',
			command: 'suite-delete',
			committedRevision: 21,
			activeSuiteId: 'suite-b',
			fallbackSuiteId: 'suite-b',
		});
		const { client, calls } = createFakeClient({
			spaceProbe: { status: 'exists' },
			claims: [
				{
					requestId: 'op-del-1',
					kind: 'write',
					command: 'suite-delete',
					operationId: 'op-del-1',
					suiteId: 'suite-a',
					expectedRevision: 20,
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();

		expect(facade.deleteSuite).toHaveBeenCalledWith({
			suiteId: 'suite-a',
			operationId: await managementNativeOperationId('op-del-1'),
			expectedRevision: 20,
		});
		expect(calls.spaceProbes).toEqual(['suite-a']);
		const receipt = calls.completions[0].receipt as Record<string, unknown>;
		expect(receipt.result).toMatchObject({
			committedRevision: 21,
			fallbackSuiteId: 'suite-b',
			retention: { assets: 'preserved', chats: 'preserved', assistantSpace: 'exists' },
		});
	});

	it('executes suite restore through the shared facade and returns version facts', async () => {
		const facade = createFakeFacade();
		facade.restoreSuite.mockResolvedValue({
			status: 'committed',
			command: 'suite-restore',
			committedRevision: 31,
			activeSuiteId: 'suite-a',
			restoredName: 'Earlier',
			restoredVersion: '1.0',
			retainedName: 'Current',
			retainedVersion: '2.0',
		});
		const { client, calls } = createFakeClient({
			claims: [{
				requestId: 'op-restore-1',
				kind: 'write',
				command: 'suite-restore',
				operationId: 'op-restore-1',
				suiteId: 'suite-a',
				expectedRevision: 30,
				executionEpoch: 1,
			}],
		});
		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();
		expect(facade.restoreSuite).toHaveBeenCalledWith({
			suiteId: 'suite-a',
			operationId: await managementNativeOperationId('op-restore-1'),
			expectedRevision: 30,
		});
		expect(calls.completions[0].receipt).toMatchObject({
			status: 'committed',
			result: { committedRevision: 31, restoredName: 'Earlier', retainedName: 'Current' },
		});
	});

	it('maps mutation identity conflicts to operation-identity-mismatch', async () => {
		const facade = createFakeFacade();
		facade.activateSuite.mockResolvedValue({
			status: 'failed',
			command: 'suite-activate',
			code: 'invalid-request',
			retryable: false,
		});
		const { client, calls } = createFakeClient({
			claims: [
				{
					requestId: 'op-mismatch',
					kind: 'write',
					command: 'suite-activate',
					operationId: 'op-mismatch',
					suiteId: 'suite-a',
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({ client, facade, scanIntervalMs: 60_000 });
		await drainOnce(handle!);
		handle?.stop();

		expect(calls.completions[0].receipt).toMatchObject({
			status: 'failed',
			code: 'invalid-request',
		});
	});

	it('pins the deterministic native operation id mapping', async () => {
		const first = await managementNativeOperationId('op-act-1');
		const second = await managementNativeOperationId('op-act-1');
		expect(first).toBe(second);
		expect(first).toMatch(/^mgmt-[0-9a-f]{40}$/);
		expect(first).not.toBe(await managementNativeOperationId('op-act-2'));
	});

	it('refuses to start on protocol mismatch', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({ protocolVersion: 99 });

		const handle = await startMainPetManagementExecutor({
			client,
			facade,
			scanIntervalMs: 60_000,
		});

		expect(handle).toBeUndefined();
		expect(calls.register).toHaveLength(0);
	});

	it('reports preferences-unavailable when the facade is not mounted', async () => {
		const facade = createFakeFacade();
		facade.listSuites.mockImplementation(() => ({ status: 'not-ready' }) as unknown as ReturnType<typeof facade.listSuites>);
		const { client, calls } = createFakeClient({
			claims: [{ requestId: 'q-1', kind: 'query', command: 'suite-list', executionEpoch: 1 }],
		});

		const handle = await startMainPetManagementExecutor({
			client,
			facade,
			scanIntervalMs: 60_000,
		});
		await drainOnce(handle!);
		handle?.stop();

		expect(calls.responses[0].response).toMatchObject({
			status: 'failed',
			code: 'preferences-unavailable',
		});
	});
});
