import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

const openDialogMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: openDialogMock }));

const memoryDriver = vi.hoisted(() => ({
	readIndexJson: vi.fn(async () => null as string | null),
	writeIndexJson: vi.fn(async (json: string) => { memoryDriver.__index = json; }),
	writeAssetFile: vi.fn(async (path: string) => path),
	deleteAssetFile: vi.fn(async (path: string) => path),
	assetPathToSrc: (path: string) => `asset://local/${path}`,
	__index: null as string | null,
}));
vi.mock('../asset-store/pet-tauri-app-data-asset-store', () => ({
	createTauriAppDataAssetStoreDriver: () => memoryDriver,
}));

import { createAssistantAppToolExecutor, type AssistantAppToolExecutorOptions } from './assistant-app-tools';
import type { AssistantAppToolClient, AssistantHostRequest } from './assistant-client';
import { serializePetSuitePackageArchive } from '../suite/pet-suite-package-archive';
import type { PetSuitePackageBundle } from '../suite/pet-suite-package-bundle';
import {
	createFixtureActionGroup,
	createFixtureActionRoute,
	createPetSuitePackageManifestFixture,
	createSanitizedFixtureActionRoutes,
	createSingleMaterial,
} from '../suite/pet-suite-package-manifest-fixture';
import { sanitizePetPreferences } from '../state/pet-preferences';

function createWebpBytes(): Uint8Array {
	// Minimal lossless WebP container accepted by the package parser.
	return new Uint8Array([
		0x52, 0x49, 0x46, 0x46,
		0x16, 0x00, 0x00, 0x00,
		0x57, 0x45, 0x42, 0x50,
		0x56, 0x50, 0x38, 0x58,
		0x0a, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00,
		0x00, 0x00, 0x00,
	]);
}

function createBundle(): PetSuitePackageBundle {
	const idleBytes = createWebpBytes();
	return {
		manifest: createPetSuitePackageManifestFixture({
			metadata: { id: 'inbox-pet', name: 'Inbox Pet' },
			suiteName: 'Inbox Pet',
			actionGroups: {
				version: 2,
				groups: [
					createFixtureActionGroup({
						id: 'idle',
						stateGroupId: 'idle',
						slotRef: 'idle',
						materials: [createSingleMaterial({ type: 'package', assetId: 'idle' })],
						source: 'system',
						returnTarget: 'idle',
						durationMs: 5000,
					}),
				],
			},
			actionRoutes: createSanitizedFixtureActionRoutes([
				createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'previous'),
			]),
		}),
		assets: {
			idle: { path: 'assets/idle.webp', mime: 'image/webp', size: idleBytes.byteLength, bytes: idleBytes },
		},
	};
}

const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
	const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
	return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
};

function createHarness(overrides: Partial<AssistantAppToolExecutorOptions> = {}) {
	const resolved: Array<{ requestId: string; result: Record<string, unknown> }> = [];
	const receipts: Array<Record<string, unknown>> = [];
	let currentSuiteId = 'pet-1';
	const client = {
		resolveAppTool: vi.fn(async (_suite: string, _task: string, requestId: string, result: Record<string, unknown>) => {
			resolved.push({ requestId, result });
		}),
		deliverInboxPayload: vi.fn(),
		writeInboxStatus: vi.fn(async (_suite: string, request: Record<string, unknown>) => {
			receipts.push(request);
		}),
		snapshot: vi.fn(),
		stopTask: vi.fn(),
		openWorkspace: vi.fn(),
		openResult: vi.fn(),
		revealResult: vi.fn(),
		chooseResource: vi.fn(),
	};
	const snapshot = sanitizePetPreferences({});
	let revision = 7;
	const preferencesService = {
		getSnapshot: () => snapshot,
		getRevision: () => revision,
		subscribe: () => () => {},
	};
	const appendImportedSuite = vi.fn(async (_suite: unknown, _options?: { operationId?: string }) => ({ status: 'committed' as const, snapshot }));
	const setActiveSuiteId = vi.fn(async () => ({ status: 'committed' as const, snapshot }));
	const executor = createAssistantAppToolExecutor({
		client: client as unknown as AssistantAppToolClient,
		preferencesService: preferencesService as never,
		preferencesOperations: { appendImportedSuite, setActiveSuiteId } as never,
		getSuiteId: () => currentSuiteId,
		getWorkspacePath: () => '/workspace',
		...overrides,
	});
	return {
		executor, client, resolved, receipts, snapshot,
		setRevision: (next: number) => { revision = next; },
		appendImportedSuite, setActiveSuiteId,
		setCurrentSuiteId(next: string) { currentSuiteId = next; },
	};
}

function hostRequest(overrides: Partial<AssistantHostRequest> = {}): AssistantHostRequest {
	return {
		id: 'host-1',
		taskId: 'task-1',
		tool: 'suite_package_inspect',

		requestId: 'req-test1',
		createdAt: 1,
		...overrides,
	};
}

async function waitUntil(condition: () => boolean): Promise<void> {
	await vi.waitFor(() => { if (!condition()) throw new Error('pending'); }, { timeout: 2000 });
}

describe('assistant app tool executor', () => {
	beforeEach(() => {
		invokeMock.mockReset();
		openDialogMock.mockReset();
		memoryDriver.readIndexJson.mockClear();
		memoryDriver.writeIndexJson.mockClear();
		memoryDriver.writeAssetFile.mockClear();
		memoryDriver.__index = null;
	});

	it.each([
		{ name: 'known package path', payloadPath: 'projects/pet/exports/new.zpet', sourceKind: undefined, picked: undefined, deliveredKind: 'zpet' },
		{ name: 'file picker', payloadPath: undefined, sourceKind: undefined, picked: '/Downloads/new.zip', deliveredKind: 'zip' },
		{ name: 'directory picker', payloadPath: undefined, sourceKind: 'directory' as const, picked: '/Downloads/new-pet', deliveredKind: 'directory' },
	])('delivers a $name once without installing', async ({ payloadPath, sourceKind, picked, deliveredKind }) => {
		const submit = vi.fn();
		const { client, executor, resolved } = createHarness({ installService: { submit } as never });
		const receipt = { requestId: 'delivery-1', sourceKind: deliveredKind, payloadBytes: 123, payloadSha256: 'a'.repeat(64) };
		client.deliverInboxPayload.mockResolvedValue(receipt);
		openDialogMock.mockResolvedValue(picked);
		const request = hostRequest({ tool: 'suite_package_select', requestId: undefined, payloadPath, sourceKind });
		executor.observe(request);
		executor.observe(request);
		await waitUntil(() => resolved.length > 0);
		if (payloadPath) {
			expect(openDialogMock).not.toHaveBeenCalled();
		} else {
			expect(openDialogMock).toHaveBeenCalledTimes(1);
			expect(openDialogMock).toHaveBeenCalledWith(sourceKind === 'directory'
				? { multiple: false, directory: true }
				: { multiple: false, filters: [{ name: 'z-pet package', extensions: ['zpet', 'zip'] }] });
		}
		expect(client.deliverInboxPayload).toHaveBeenCalledTimes(1);
		expect(client.deliverInboxPayload).toHaveBeenCalledWith('pet-1', payloadPath ?? picked);
		expect(resolved).toEqual([{ requestId: request.id, result: { ok: true, code: 'ok', ...receipt } }]);
		expect(submit).not.toHaveBeenCalled();
	});

	it('resolves a cancelled picker once without delivering or reopening it', async () => {
		const { client, executor, resolved } = createHarness();
		openDialogMock.mockResolvedValue(null);
		const request = hostRequest({ tool: 'suite_package_select', requestId: undefined });
		executor.observe(request);
		await waitUntil(() => resolved.length > 0);
		executor.observe(request);
		expect(openDialogMock).toHaveBeenCalledTimes(1);
		expect(client.deliverInboxPayload).not.toHaveBeenCalled();
		expect(resolved).toEqual([{ requestId: request.id, result: { ok: false, code: 'user-declined' } }]);
	});

	it('installs a known package path directly and records the staged inbox result', async () => {
		const submit = vi.fn(async () => ({ status: 'committed', job: { operationId: 'op-staged' }, suiteId: 'new', suiteName: 'New pet', assetCount: 1 }));
		const { client, executor, receipts, resolved, setActiveSuiteId } = createHarness({ installService: { submit } as never });
		client.deliverInboxPayload.mockResolvedValue({ requestId: 'req-staged', operationId: 'op-staged', payload: 'payload.zpet', payloadSha256: 'a'.repeat(64) });
		const request = hostRequest({ tool: 'suite_package_install', requestId: undefined, payloadPath: 'projects/pet/exports/new.zpet' });
		executor.observe(request);
		await waitUntil(() => resolved.length > 0);
		expect(openDialogMock).not.toHaveBeenCalled();
		expect(client.deliverInboxPayload).toHaveBeenCalledWith('pet-1', request.payloadPath);
		expect(submit).toHaveBeenCalledWith({ path: '/workspace/inbox/req-staged/payload.zpet' }, { origin: 'assistant', operationId: 'op-staged', waitMs: 15_000 });
		expect(resolved[0].result).toMatchObject({ requestId: 'req-staged', status: 'committed', suiteId: 'new' });
		expect(receipts[0]).toMatchObject({ requestId: 'req-staged', status: 'installed' });
		expect(setActiveSuiteId).not.toHaveBeenCalled();
	});

	it.each(['suite_package_upgrade', 'suite_package_restore'] as const)(
		'refuses %s for the built-in pet before touching the inbox or install queue', async (tool) => {
			const submit = vi.fn();
			const harness = createHarness({ installService: { submit } as never });
			const request = hostRequest({ tool, suiteId: 'default-suite', requestId: undefined, payloadPath: 'exports/pet.zpet' });
			await harness.executor.observe(request);
			expect(harness.resolved[0].result).toEqual({ ok: false, code: 'suite-protected' });
			expect(harness.client.deliverInboxPayload).not.toHaveBeenCalled();
			expect(harness.client.writeInboxStatus).not.toHaveBeenCalled();
			expect(submit).not.toHaveBeenCalled();
		},
	);

	it('inspects a delivered archive and returns a low-sensitive summary', async () => {
		const bundle = createBundle();
		bundle.manifest.metadata.author = '';
		const archive = await serializePetSuitePackageArchive(bundle);
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const harness = createHarness();
		harness.executor.observe(hostRequest({
			inbox: {
				sourceKind: 'zpet',
				payloadSha256: await sha256Hex(archive),
				payloadBytes: archive.byteLength,
				operationId: 'op-test',
			},
		}));
		await waitUntil(() => harness.resolved.length > 0);
		const result = harness.resolved[0].result;
		expect(result).toMatchObject({ ok: true, code: 'ok', requestId: 'req-test1', packageName: 'Inbox Pet', author: null, assetCount: 1, routeCount: 1 });
		expect(String(result.personaSummary)).toBe('null');
		expect(result.interactionOrigin).toBeNull();
		expect(result.interactionRoutes).toEqual([{ token: 'pet-click.body', actionGroupId: 'idle' }]);
	});

	it('inspects and previews a hatch v2 package with role-aware routes end to end', async () => {
		// Mirrors what the standalone z-pet-tool repository's package_run
		// writes for a high-cold
		// profile (upper body -> rest-looking, lower body unbound, shy
		// forbidden): v2 portable groups plus profile-derived actionRoutes.
		const manifest = createPetSuitePackageManifestFixture({
			metadata: { id: 'hatch-guard', name: '守夜人', author: 'Z-Pet Hatch', version: '' },
			suiteName: '守夜人',
			appearanceRefs: {
				idle: { type: 'package', assetId: 'idle' },
				'free-activity': { type: 'package', assetId: 'rest-looking' },
				'feedback-shy': { type: 'package', assetId: 'feedback-shy' },
			},
			actionGroups: {
				version: 2,
				groups: [
					createFixtureActionGroup({
						id: 'idle', stateGroupId: 'idle', slotRef: 'idle',
						materials: [createSingleMaterial({ type: 'package', assetId: 'idle' })],
						source: 'imported', returnTarget: 'idle', durationMs: 5000,
					}),
					createFixtureActionGroup({
						id: 'rest-looking', stateGroupId: 'free-activity', slotRef: 'free-activity',
						materials: [createSingleMaterial({ type: 'package', assetId: 'rest-looking' })],
						source: 'imported', returnTarget: 'idle', durationMs: 5000,
					}),
					createFixtureActionGroup({
						id: 'feedback-shy', stateGroupId: 'user-feedback', slotRef: 'feedback-shy',
						materials: [createSingleMaterial({ type: 'package', assetId: 'feedback-shy' })],
						source: 'imported', returnTarget: 'previous', durationMs: 5000,
					}),
				],
			},
			actionRoutes: createSanitizedFixtureActionRoutes([
				createFixtureActionRoute('pet-click.head', { type: 'single', actionGroupId: 'rest-looking' }, 'previous'),
				createFixtureActionRoute('scheduler.free-activity', {
					type: 'pool', actionGroupIds: ['rest-looking'], policy: 'shuffle-bag', avoidImmediateRepeat: true,
				}, 'idle'),
			]),
			interactionProfile: {
				origin: 'hatch-profile',
				relationship: '高冷的男性守夜人，公事公办',
				forbiddenStates: ['shy'],
			},
			assets: {
				idle: { path: 'assets/idle.webp', mime: 'image/webp', size: 30 },
				'rest-looking': { path: 'assets/rest-looking.webp', mime: 'image/webp', size: 30 },
				'feedback-shy': { path: 'assets/feedback-shy.webp', mime: 'image/webp', size: 30 },
			},
		});
		const lookingBytes = createWebpBytes();
		const shyBytes = createWebpBytes();
		const archive = await serializePetSuitePackageArchive({
			manifest,
			assets: {
				idle: { path: 'assets/idle.webp', mime: 'image/webp', size: 30, bytes: createWebpBytes() },
				'rest-looking': { path: 'assets/rest-looking.webp', mime: 'image/webp', size: lookingBytes.byteLength, bytes: lookingBytes },
				'feedback-shy': { path: 'assets/feedback-shy.webp', mime: 'image/webp', size: shyBytes.byteLength, bytes: shyBytes },
			},
		});
		const payloadSha256 = await sha256Hex(archive);
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const harness = createHarness();
		const facts = {
			sourceKind: 'zpet' as const,
			payloadSha256,
			payloadBytes: archive.byteLength,
			operationId: 'op-hatch',
		};
		harness.executor.observe(hostRequest({ tool: 'suite_package_inspect', inbox: facts }));
		await waitUntil(() => harness.resolved.length > 0);
		const inspected = harness.resolved[0].result;
		expect(inspected).toMatchObject({ ok: true, code: 'ok', packageName: '守夜人', assetCount: 3 });
		expect(inspected.interactionOrigin).toBe('hatch-profile');
		expect(inspected.interactionRoutes).toContainEqual({ token: 'pet-click.head', actionGroupId: 'rest-looking' });
		expect(inspected.interactionRoutes).not.toContainEqual(expect.objectContaining({ token: 'pet-click.body' }));
		expect(inspected.interactionRoutes).not.toContainEqual(expect.objectContaining({ token: 'ai.expression.shy' }));

		harness.executor.observe(hostRequest({ id: 'host-2', tool: 'suite_package_preview_install', inbox: facts }));
		await waitUntil(() => harness.resolved.length > 1);
		const preview = harness.resolved[1].result;
		expect(preview).toMatchObject({ ok: true, code: 'ok', suiteName: '守夜人' });
		expect(preview.interactionOrigin).toBe('hatch-profile');
		expect(preview.risks).toContain('interaction-forbidden-states-unbound');
	});

	it('rejects a swapped archive payload with the stable mismatch code and a receipt', async () => {		const archive = await serializePetSuitePackageArchive(createBundle());
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const harness = createHarness();
		harness.executor.observe(hostRequest({
			inbox: {
				sourceKind: 'zpet',
				payloadSha256: 'a'.repeat(64),
				payloadBytes: archive.byteLength,
				operationId: 'op-test',
			},
		}));
		await waitUntil(() => harness.resolved.length > 0);
		expect(harness.resolved[0].result).toEqual({ ok: false, code: 'payload-hash-mismatch' });
		await waitUntil(() => harness.receipts.length > 0);
		expect(harness.receipts[0]).toMatchObject({ requestId: 'req-test1', status: 'failed', errorCode: 'payload-hash-mismatch' });
	});

	it('previews without a fingerprint and installs through the shared job service', async () => {
		const archive = await serializePetSuitePackageArchive(createBundle());
		const payloadSha256 = await sha256Hex(archive);
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const submit = vi.fn(async () => ({
			status: 'committed' as const,
			job: { operationId: 'op-install', packageInstanceId: 'install-op-install', sourceKind: 'zpet' },
			suiteId: 'suite-1',
			suiteName: 'Inbox Pet',
			assetCount: 1,
			committedRevision: 9,
		}));
		const harness = createHarness({ installService: { submit } as never });
		const facts = {
			sourceKind: 'zpet' as const,
			payloadSha256,
			payloadBytes: archive.byteLength,
			operationId: 'op-install',
			preferencesRevision: 7,
		};
		harness.executor.observe(hostRequest({ tool: 'suite_package_preview_install', inbox: facts }));
		await waitUntil(() => harness.resolved.length > 0);
		const preview = harness.resolved[0].result;
		expect(preview).toMatchObject({ ok: true, code: 'ok', requestId: 'req-test1', suiteName: 'Inbox Pet' });
		// ADR 0010: the preview is informational and never gates the install.
		expect(preview.previewFingerprint).toBeUndefined();
		expect(preview.personaImported).toBe(true);
		await waitUntil(() => harness.receipts.some((receipt) => receipt.status === 'previewed'));

		await harness.executor.runInstall(hostRequest({
			id: 'host-install-1',
			tool: 'suite_package_install',

			inbox: facts,
		}));
		const installed = harness.resolved[harness.resolved.length - 1].result;
		expect(installed).toMatchObject({
			ok: true,
			code: 'ok',
			operationId: 'op-install',
			requestId: 'req-test1',
			status: 'committed',
			suiteId: 'suite-1',
			suiteName: 'Inbox Pet',
			assetCount: 1,
		});
		expect(submit).toHaveBeenCalledWith(
			{ path: '/workspace/inbox/req-test1/payload.zpet' },
			{ origin: 'assistant', operationId: 'op-install', waitMs: 15_000 },
		);
		await waitUntil(() => harness.receipts.some((receipt) => receipt.status === 'installed'));
		// The chat window never commits canonical state itself.
		expect(harness.appendImportedSuite).not.toHaveBeenCalled();
	});

	it('reports a still-running install as pending instead of success', async () => {
		const archive = await serializePetSuitePackageArchive(createBundle());
		const payloadSha256 = await sha256Hex(archive);
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const submit = vi.fn(async () => ({
			status: 'pending' as const,
			job: { operationId: 'op-pending', packageInstanceId: 'install-op-pending', sourceKind: 'zpet' },
		}));
		const harness = createHarness({ installService: { submit } as never });
		await harness.executor.runInstall(hostRequest({
			id: 'host-pending-1',
			tool: 'suite_package_install',

			inbox: {
				sourceKind: 'zpet',
				payloadSha256,
				payloadBytes: archive.byteLength,
				operationId: 'op-pending',
			},
		}));
		const result = harness.resolved[harness.resolved.length - 1].result;
		expect(result).toMatchObject({ ok: true, code: 'ok', operationId: 'op-pending', status: 'pending' });
		expect(result.suiteId).toBeNull();
		expect(result.suiteName).toBeNull();
		expect(harness.receipts.some((receipt) => receipt.status === 'installed')).toBe(false);
	});

	it('fails the tool with the shared install failure reason', async () => {
		const submit = vi.fn(async () => ({ status: 'failed' as const, reason: 'invalid-manifest' }));
		const harness = createHarness({ installService: { submit } as never });
		await harness.executor.runInstall(hostRequest({
			id: 'host-fail-1',
			tool: 'suite_package_install',

			inbox: {
				sourceKind: 'zpet',
				payloadSha256: 'a'.repeat(64),
				payloadBytes: 12,
				operationId: 'op-fail',
			},
		}));
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: false,
			code: 'invalid-manifest',
		});
	});

	it('activates a suite directly on an explicit instruction and reports the previous suite', async () => {
		const harness = createHarness();
		harness.executor.observe(hostRequest({
			tool: 'suite_activate',

			requestId: undefined,
			suiteId: harness.snapshot.suiteLibrary.activeSuiteId,
		}));
		await waitUntil(() => harness.resolved.length > 0);
		expect(harness.setActiveSuiteId).toHaveBeenCalledTimes(1);
		expect(harness.setActiveSuiteId).toHaveBeenCalledWith(harness.snapshot.suiteLibrary.activeSuiteId, {
			initiatingTaskId: 'task-1',
		});
		expect(harness.resolved[harness.resolved.length - 1].result).toMatchObject({ ok: true, code: 'ok' });
		expect(harness.resolved[harness.resolved.length - 1].result.previousSuiteId).toBe(harness.snapshot.suiteLibrary.activeSuiteId);
	});

	it('resolves suite activation back to the originating suite after preferences publish the target', async () => {
		const harness = createHarness();
		const originSuiteId = harness.snapshot.suiteLibrary.activeSuiteId;
		harness.setActiveSuiteId.mockImplementation(async () => {
			harness.setCurrentSuiteId('suite-target');
			return { status: 'committed' as const, snapshot: harness.snapshot };
		});
		harness.executor.observe(hostRequest({
			tool: 'suite_activate',

			requestId: undefined,
			suiteId: originSuiteId,
		}));
		await waitUntil(() => harness.resolved.length > 0);

		expect(harness.client.resolveAppTool).toHaveBeenCalledWith(
			originSuiteId,
			'task-1',
			'host-1',
			expect.objectContaining({ ok: true, suiteId: originSuiteId, previousSuiteId: originSuiteId }),
		);
	});

	it('routes a suite activation conflict back to the originating suite', async () => {
		const harness = createHarness();
		const originSuiteId = harness.snapshot.suiteLibrary.activeSuiteId;
		harness.setActiveSuiteId.mockImplementation(async () => {
			harness.setCurrentSuiteId('suite-target');
			return { status: 'conflict' as const, reason: 'revision-conflict' } as never;
		});
		harness.executor.observe(hostRequest({
			tool: 'suite_activate',

			requestId: undefined,
			suiteId: originSuiteId,
		}));
		await waitUntil(() => harness.resolved.length > 0);

		expect(harness.client.resolveAppTool).toHaveBeenCalledWith(
			originSuiteId,
			'task-1',
			'host-1',
			expect.objectContaining({ ok: false, code: 'revision-conflict' }),
		);
	});

	it('fails an unsupported application tool', async () => {
		const harness = createHarness();
		harness.executor.observe(hostRequest({ tool: 'suite_activate_v2', requestId: undefined }));
		await waitUntil(() => harness.resolved.length > 0);
		expect(harness.resolved[0].result).toEqual({ ok: false, code: 'unsupported-tool' });
	});

	it('runs a hatch retry immediately when the host request arrives', async () => {
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'hatch_task_retry') {
				return { taskId: 'hatch-abc123', status: 'queued', phase: 'package', petName: '角色' };
			}
			if (command === 'hatch_task_start_pipeline') {
				return { taskId: 'hatch-abc123', status: 'running', phase: 'package', petName: '角色' };
			}
			return undefined;
		});
		const harness = createHarness();
		harness.executor.observe(hostRequest({
			tool: 'pet_hatch_retry',

			requestId: undefined,
			hatchTaskId: 'hatch-abc123',
			hatchRetryKind: 'repackage',
		}));
		await waitUntil(() => harness.resolved.length > 0);
		expect(harness.resolved[0].result).toMatchObject({ ok: true, code: 'ok', taskId: 'hatch-abc123' });
	});

	it('lists AI connections without exposing credential material', async () => {
		const harness = createHarness({
			aiSettingsStore: {
				getConfigurations: () => [
					// Minimal shape used by the projection.
					{ id: 'conn-1', providerId: 'openai-compatible', modelId: 'kimi-k3', serviceName: 'OpenCode', credentialRef: { kind: 'ai-connection', connectionId: 'conn-1' } },
					{ id: 'conn-2', providerId: 'openai-compatible', modelId: 'deepseek-flash', serviceName: 'Local' },
				],
			} as never,
		});
		harness.executor.observe(hostRequest({ tool: 'ai_connection_list' }));
		await waitUntil(() => harness.resolved.length > 0);
		const result = harness.resolved[0].result;
		expect(result.ok).toBe(true);
		const connections = result.connections as Array<Record<string, unknown>>;
		expect(connections).toHaveLength(2);
		expect(connections[0]).toMatchObject({ connectionId: 'conn-1', name: 'OpenCode', credentialPresent: true });
		expect(connections[1]).toMatchObject({ connectionId: 'conn-2', credentialPresent: false });
		expect(JSON.stringify(result)).not.toContain('ai-connection');
	});

	it('applies an explicit external skill source instruction directly', async () => {
		invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
			if (command === 'skills_set_external_discovery') {
				return { ok: true, code: 'ok', externalDiscovery: args?.enabled };
			}
			return undefined;
		});
		const harness = createHarness();
		harness.executor.observe(hostRequest({
			tool: 'skills_set_external_discovery',

			enabled: true,
		}));
		await waitUntil(() => harness.resolved.length > 0);
		expect(invokeMock).toHaveBeenCalledWith('skills_set_external_discovery', { enabled: true });
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: true,
			code: 'ok',
			externalDiscovery: true,
		});
	});

	it('starts a hatch generation task through the automatic host path', async () => {
		invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
			if (command === 'hatch_task_create') {
				return { taskId: 'hatch-abc123', status: 'queued', phase: 'prepare', petName: '小宠' };
			}
			if (command === 'hatch_task_start_pipeline') {
				expect(args?.taskId).toBe('hatch-abc123');
				return { taskId: 'hatch-abc123', status: 'running', phase: 'generate', petName: '小宠' };
			}
			return undefined;
		});
		const harness = createHarness();
		await harness.executor.observe(hostRequest({
			tool: 'pet_hatch_start',

			petName: '小宠',
			description: '温柔',
			style: 'Q版',
			referencePath: '/tmp/refs/ref.png',
		}));
		const createCall = invokeMock.mock.calls.find(([command]) => command === 'hatch_task_create');
		expect(createCall?.[1]).toMatchObject({
			request: {
				profileId: 'neutral-minimal',
				petName: '小宠',
				description: '温柔',
				style: 'Q版',
				reference: { kind: 'image', sourcePath: '/tmp/refs/ref.png', displayName: 'ref.png' },
			},
		});
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: true,
			code: 'ok',
			taskId: 'hatch-abc123',
			status: 'running',
			phase: 'generate',
			petName: '小宠',
		});
	});

	it('claims a versioned generation request natively using only pending request identities', async () => {
		invokeMock.mockResolvedValue({ ok: true, taskId: 'hatch-native', status: 'running' });
		const harness = createHarness();
		const request = hostRequest({ tool: 'pet_hatch_start', petName: '角色',
			generationPlan: {
				format: 'z-pet-generation-plan', version: 1, packageVersion: '1.0.0',
				provider: { id: 'grsai', model: 'gpt-image-2.5-sunburst', endpoint: 'https://grsai.dakka.com.cn', credentialRef: 'ai-connection:images' },
				parameters: { quality: 'xhigh', dimensions: '2880x2880', background: 'transparent', outputFormat: 'png' },
				references: [{ role: 'identity', sourcePath: '/tmp/reference.png' }],
				outputs: [{ groupId: 'idle', materialId: 'idle', prompt: '完整描述' }],
				budget: { maxRequests: 1, maxAttemptsPerOutput: 1 },
			},
		});
		await harness.executor.observe(request);
		await harness.executor.observe(request);
		expect(invokeMock.mock.calls).toEqual([['assistant_hatch_start_execute', { suiteId: 'pet-1', taskId: 'task-1', requestId: 'host-1' }]]);
		expect(harness.resolved).toEqual([]);
		expect(harness.executor.isHandled(request)).toBe(true);
	});

	it('dispatches an external skill request directly, at most once, using the native snapshot ID', async () => {
		invokeMock.mockResolvedValue(undefined);
		const harness = createHarness();
		const target = { suiteId: 'pet-1', conversationId: 'chat-1', attemptId: 'attempt-1' };
		const request = hostRequest({ tool: 'skill_run', skillId: 'imported/pack', target });
		await Promise.all([harness.executor.observe(request), harness.executor.observe(request)]);
		expect(invokeMock).toHaveBeenCalledExactlyOnceWith('assistant_skill_run_execute', {
			suiteId: 'pet-1', taskId: 'task-1', requestId: 'host-1', target,
		});
		expect(harness.executor.isHandled(request)).toBe(true);
		expect(harness.resolved).toEqual([]);
	});

	it('leaves a claimed native tool receipt to the original execution after chat reopens', async () => {
		invokeMock.mockRejectedValue('host-request-already-claimed');
		const harness = createHarness();
		const target = { suiteId: 'pet-1', conversationId: 'chat-1', attemptId: 'attempt-1' };
		await harness.executor.observe(hostRequest({ tool: 'skill_run', skillId: 'imported/pack', target }));
		await harness.executor.observe(hostRequest({ id: 'host-2', tool: 'pet_hatch_start', generationPlan: {} as never, target }));
		expect(invokeMock.mock.calls.map(([command]) => command)).toEqual([
			'assistant_skill_run_execute', 'assistant_hatch_start_execute',
		]);
		expect(harness.resolved).toEqual([]);
	});

	it('reports changed generation references without starting a replacement task', async () => {
		invokeMock.mockRejectedValue('resource-changed');
		const harness = createHarness();
		await harness.executor.observe(hostRequest({ tool: 'pet_hatch_start', generationPlan: {} as never }));
		expect(invokeMock).toHaveBeenCalledTimes(1);
		expect(harness.resolved[0].result).toEqual({ ok: false, code: 'resource-changed' });
	});

	it('forwards idle motion and interaction choices into the hatch create request', async () => {
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'hatch_task_create') {
				return { taskId: 'hatch-def456', status: 'queued', phase: 'prepare', petName: '守夜人' };
			}
			if (command === 'hatch_task_start_pipeline') {
				return { taskId: 'hatch-def456', status: 'running', phase: 'generate', petName: '守夜人' };
			}
			return undefined;
		});
		const harness = createHarness();
		await harness.executor.observe(hostRequest({
			tool: 'pet_hatch_start',

			petName: '守夜人',
			referencePath: '/tmp/refs/guard.png',
			idleMotionStyle: 'vertical',
			interactionProfile: {
				relationship: '高冷的男性守夜人，公事公办',
				upperBodyClick: 'observe',
				lowerBodyClick: 'none',
				freeActivity: ['grooming'],
				forbiddenStates: ['shy'],
			},
			actionPlan: {
				format: 'z-pet-action-plan',
				version: 1,
				groups: [
					{ id: 'idle-cat', display: { name: '静息', description: '自然静息' }, behavior: { stateGroupId: 'idle' }, visual: { slotRef: 'idle', materials: [{ id: 'idle-image', promptTitle: '静息', prompt: '四足猫自然坐卧', required: true }] } },
					{ id: 'grooming', display: { name: '理毛', description: '整理耳朵和脸颊' }, behavior: { stateGroupId: 'free-activity', duration: { type: 'fixed', durationMs: 4200 }, returnTarget: { type: 'previous' } }, visual: { slotRef: 'free-activity', materials: [{ id: 'grooming-image', promptTitle: '理毛', prompt: '四足猫舔舐前爪并整理脸颊' }] } },
			],
			},
		}));
		const createCall = invokeMock.mock.calls.find(([command]) => command === 'hatch_task_create');
		expect(createCall?.[1]).toMatchObject({
			request: {
				profileId: 'neutral-minimal',
				petName: '守夜人',
				idleMotionStyle: 'vertical',
				actionPlan: expect.objectContaining({ format: 'z-pet-action-plan', version: 1, groups: expect.arrayContaining([expect.objectContaining({ id: 'grooming' })]) }),
				interactionProfile: {
					relationship: '高冷的男性守夜人，公事公办',
					upperBodyClick: 'observe',
					lowerBodyClick: 'none',
					freeActivity: ['grooming'],
					forbiddenStates: ['shy'],
				},
			},
		});
	});

	it('retries only the requested material and starts its existing task once', async () => {
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'hatch_task_retry') return { taskId: 'hatch-abc123', status: 'queued' };
			if (command === 'hatch_task_start_pipeline') return { taskId: 'hatch-abc123', status: 'running', phase: 'generate', petName: '小宠' };
			throw new Error('unexpected command');
		});
		const harness = createHarness();
		const request = hostRequest({ tool: 'pet_hatch_retry', hatchTaskId: 'hatch-abc123', hatchSlotId: 'greet-main', hatchRetryKind: 'retry-slot' });
		await harness.executor.observe(request);
		await harness.executor.observe(request);
		expect(invokeMock.mock.calls.map(([command]) => command)).toEqual(['hatch_task_retry', 'hatch_task_start_pipeline']);
		expect(invokeMock.mock.calls[0][1]).toEqual({ taskId: 'hatch-abc123', slotId: 'greet-main', retryKind: 'retry-slot' });
		expect(harness.resolved[0].result).toMatchObject({ ok: true, taskId: 'hatch-abc123', status: 'running' });
	});

	it('resumes an existing submitted hatch job through the same native pipeline path', async () => {
		invokeMock.mockImplementation(async (command: string) => {
			if (command === 'hatch_task_retry') return { taskId: 'hatch-abc123', status: 'queued' };
			if (command === 'hatch_task_start_pipeline') return { taskId: 'hatch-abc123', status: 'running', phase: 'generate', petName: '小宠' };
			throw new Error('unexpected command');
		});
		const harness = createHarness();
		const request = hostRequest({ tool: 'pet_hatch_retry', hatchTaskId: 'hatch-abc123', hatchSlotId: 'greet-main', hatchRetryKind: 'resume-submission' });
		await harness.executor.observe(request);
		expect(invokeMock.mock.calls.map(([command]) => command)).toEqual(['hatch_task_retry', 'hatch_task_start_pipeline']);
		expect(invokeMock.mock.calls[0][1]).toEqual({ taskId: 'hatch-abc123', slotId: 'greet-main', retryKind: 'resume-submission' });
	});

	it('keeps a retry budget rejection terminal without starting a provider', async () => {
		invokeMock.mockRejectedValue('generation-budget-exhausted');
		const harness = createHarness();
		await harness.executor.observe(hostRequest({ tool: 'pet_hatch_retry', hatchTaskId: 'hatch-abc123', hatchSlotId: 'idle', hatchRetryKind: 'retry-slot' }));
		expect(invokeMock).toHaveBeenCalledTimes(1);
		expect(harness.resolved[0].result).toEqual({ ok: false, code: 'generation-budget-exhausted' });
	});

	it('reports a failed hatch start without inventing a task id', async () => {
		invokeMock.mockImplementation(async () => {
			throw 'Hatch task pet name is required';
		});
		const harness = createHarness();
		await harness.executor.observe(hostRequest({
			tool: 'pet_hatch_start',

			petName: '小宠',
			referencePath: '/tmp/refs/ref.png',
		}));
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: false,
			code: 'Hatch task pet name is required',
		});
	});
});
