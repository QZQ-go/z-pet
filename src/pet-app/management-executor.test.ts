import { describe, expect, it, vi } from 'vitest';
import { startMainPetManagementExecutor } from './management-executor';
import type { PetManagementClaimedRequest, PetManagementClient } from '../suite/pet-management-client';
import type { PetSuiteManagementFacade } from '../state/pet-suite-management';

/**
 * ZP-2026-0155 main 管理执行器：scan → claim → 查询应答 → 响应回写闭环。
 * 写命令在阶段 B 未开放：执行器防御性写失败回执，不触碰偏好存储。
 */

const INSTANCE_ID = 'instance-test';

function createFakeClient(options: {
	claims?: PetManagementClaimedRequest[];
	protocolVersion?: number;
} = {}) {
	const claims = [...(options.claims ?? [])];
	const calls = {
		scan: 0,
		register: [] as string[],
		responses: [] as { requestId: string; executorId: string; response: unknown }[],
		completions: [] as { operationId: string; executorId: string; receipt: unknown }[],
	};
	const client: PetManagementClient = {
		async info() {
			return {
				schemaVersion: 1,
				protocolVersion: options.protocolVersion ?? 1,
				instanceId: INSTANCE_ID,
				runEpoch: 5,
				commands: ['suite-list', 'suite-show', 'suite-delete-preview'],
			};
		},
		async scan() {
			calls.scan += 1;
			return { accepted: 0 };
		},
		async registerExecutor(executorId) {
			calls.register.push(executorId);
			return { executorId, epoch: 1 };
		},
		async claim() {
			return claims.shift() ?? null;
		},
		async writeResponse(requestId, executorId, response) {
			calls.responses.push({ requestId, executorId, response });
		},
		async complete(operationId, executorId, receipt) {
			calls.completions.push({ operationId, executorId, receipt });
		},
		async onPending() {
			return () => {};
		},
	};
	return { client, calls };
}

function createFakeFacade() {
	return {
		listSuites: vi.fn(() => ({
			status: 'ready' as const,
			revision: 7,
			coverage: 'full' as const,
			suites: [{ suiteId: 'suite-a', name: 'A', active: true, source: 'builtin' as const, assetCount: 1 }],
		})),
		showSuite: vi.fn((suiteId: string) =>
			suiteId === 'ghost'
				? { status: 'suite-not-found' as const, revision: 7 }
				: { status: 'ready' as const, revision: 7, suite: { suiteId, name: 'A', active: true, source: 'builtin' as const, assetCount: 1 } },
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
	} satisfies PetSuiteManagementFacade;
}

async function drainOnce(handle: { executorId: string }): Promise<void> {
	void handle;
	await new Promise((resolve) => setTimeout(resolve, 20));
}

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
		expect((first.result as Record<string, unknown>).revision).toBe(7);

		const second = calls.responses[1].response as Record<string, unknown>;
		expect(second.status).toBe('ok');

		const third = calls.responses[2].response as Record<string, unknown>;
		expect(third).toMatchObject({ status: 'failed', code: 'suite-not-found' });
	});

	it('writes defensive failure receipts for unopened write commands', async () => {
		const facade = createFakeFacade();
		const { client, calls } = createFakeClient({
			claims: [
				{
					requestId: 'op-1',
					kind: 'write',
					command: 'suite-activate',
					operationId: 'op-1',
					suiteId: 'suite-a',
					executionEpoch: 1,
				},
			],
		});

		const handle = await startMainPetManagementExecutor({
			client,
			facade,
			scanIntervalMs: 60_000,
		});
		await drainOnce(handle!);
		handle?.stop();

		expect(facade.activateSuite).not.toHaveBeenCalled();
		expect(calls.completions).toHaveLength(1);
		expect(calls.completions[0].receipt).toMatchObject({
			status: 'failed',
			code: 'unsupported-command',
		});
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
