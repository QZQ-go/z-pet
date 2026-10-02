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
	const client = {
		resolveAppTool: vi.fn(async (_suite: string, _task: string, requestId: string, result: Record<string, unknown>) => {
			resolved.push({ requestId, result });
		}),
		deliverInboxPayload: vi.fn(),
		writeInboxStatus: vi.fn(async (_suite: string, request: Record<string, unknown>) => {
			receipts.push(request);
		}),
		snapshot: vi.fn(),
		setPermission: vi.fn(),
		resolveApproval: vi.fn(),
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
		getSuiteId: () => 'pet-1',
		getWorkspacePath: () => '/workspace',
		...overrides,
	});
	return {
		executor, client, resolved, receipts, snapshot,
		setRevision: (next: number) => { revision = next; },
		appendImportedSuite, setActiveSuiteId,
	};
}

function hostRequest(overrides: Partial<AssistantHostRequest> = {}): AssistantHostRequest {
	return {
		id: 'host-1',
		taskId: 'task-1',
		tool: 'suite_package_inspect',
		kind: 'auto',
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

	it('inspects a delivered archive and returns a low-sensitive summary', async () => {
		const archive = await serializePetSuitePackageArchive(createBundle());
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
		expect(result).toMatchObject({ ok: true, code: 'ok', requestId: 'req-test1', packageName: 'Inbox Pet', assetCount: 1, routeCount: 1 });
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
				'rest-looking': { type: 'package', assetId: 'rest-looking' },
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
						id: 'rest-looking', stateGroupId: 'free-activity', slotRef: 'rest-looking',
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

	it('previews with a bound fingerprint and installs through the journal after confirmation', async () => {
		const archive = await serializePetSuitePackageArchive(createBundle());
		const payloadSha256 = await sha256Hex(archive);
		const commands: string[] = [];
		invokeMock.mockImplementation(async (command: string) => {
			commands.push(command);
			if (command === 'read_suite_package_file') return archive;
			return undefined;
		});
		const harness = createHarness();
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
		expect(String(preview.previewFingerprint)).toMatch(/^[a-f0-9]{64}$/);
		await waitUntil(() => harness.receipts.some((receipt) => receipt.status === 'previewed'));

		// Install without a matching preview is rejected; the confirmed install
		// goes through the imports journal with the bound operation id.
		await harness.executor.runInstall(hostRequest({
			id: 'host-install-1',
			tool: 'suite_package_install',
			kind: 'confirm',
			previewFingerprint: 'b'.repeat(64),
			inbox: facts,
		}), { trustPersona: false, trustKnowledgeSkill: false });
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({ ok: false, code: 'preview-mismatch' });

		await harness.executor.runInstall(hostRequest({
			id: 'host-install-2',
			tool: 'suite_package_install',
			kind: 'confirm',
			previewFingerprint: String(preview.previewFingerprint),
			inbox: facts,
		}), { trustPersona: false, trustKnowledgeSkill: false });
		const installed = harness.resolved[harness.resolved.length - 1].result;
		expect(installed).toMatchObject({ ok: true, code: 'ok', requestId: 'req-test1', suiteName: 'Inbox Pet', assetCount: 1 });
		expect(String(installed?.suiteId)).toMatch(/^(suite|imported)-/);
		await waitUntil(() => harness.receipts.some((receipt) => receipt.status === 'installed'));
		expect(commands).toContain('preferences_imports_begin');
		expect(commands).toContain('preferences_imports_finish');
		expect(harness.appendImportedSuite).toHaveBeenCalledTimes(1);
		const [suite, options] = harness.appendImportedSuite.mock.calls[0] as [{ name?: string }, { operationId?: string }];
		expect(suite.name).toBe('Inbox Pet');
		expect(options).toEqual({ operationId: 'op-install' });
	});

	it('expires a preview when the preferences revision moved on', async () => {
		const archive = await serializePetSuitePackageArchive(createBundle());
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
			operationId: 'op-expire',
			preferencesRevision: 7,
		};
		harness.executor.observe(hostRequest({ tool: 'suite_package_preview_install', inbox: facts }));
		await waitUntil(() => harness.resolved.length > 0);
		const fingerprint = String(harness.resolved[0].result.previewFingerprint);
		await harness.executor.runInstall(hostRequest({
			id: 'host-expire-1',
			tool: 'suite_package_install',
			kind: 'confirm',
			previewFingerprint: fingerprint,
			inbox: { ...facts, preferencesRevision: 9 },
		}), { trustPersona: false, trustKnowledgeSkill: false });
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({ ok: false, code: 'preview-expired' });
	});

	it('declines with user-declined and a rejected receipt', async () => {
		const harness = createHarness();
		await harness.executor.decline(hostRequest({ kind: 'confirm', tool: 'suite_package_install' }));
		expect(harness.resolved[0].result).toEqual({ ok: false, code: 'user-declined' });
		await waitUntil(() => harness.receipts.length > 0);
		expect(harness.receipts[0]).toMatchObject({ status: 'rejected' });
	});

	it('activates a suite after confirmation and reports the previous suite', async () => {
		const harness = createHarness();
		await harness.executor.runActivate(hostRequest({
			tool: 'suite_activate',
			kind: 'confirm',
			suiteId: harness.snapshot.suiteLibrary.activeSuiteId,
		}));
		expect(harness.setActiveSuiteId).toHaveBeenCalledTimes(1);
		expect(harness.resolved[harness.resolved.length - 1].result).toMatchObject({ ok: true, code: 'ok' });
		expect(harness.resolved[harness.resolved.length - 1].result.previousSuiteId).toBe(harness.snapshot.suiteLibrary.activeSuiteId);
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

	it('applies a confirmed skill invocation change for the active suite', async () => {
		invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
			if (command === 'skills_set_invocation') {
				expect(args?.suiteId).toBe('pet-1');
				return { ok: true, code: 'ok', skillId: args?.skillId, invocation: args?.invocation };
			}
			return undefined;
		});
		const harness = createHarness();
		await harness.executor.runSkillInvocation(hostRequest({
			tool: 'skills_set_invocation',
			kind: 'confirm',
			skillId: 'builtin/hatch-pet',
			invocation: 'auto',
		}));
		expect(invokeMock).toHaveBeenCalledWith('skills_set_invocation', {
			suiteId: 'pet-1',
			skillId: 'builtin/hatch-pet',
			invocation: 'auto',
		});
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: true,
			code: 'ok',
			skillId: 'builtin/hatch-pet',
			invocation: 'auto',
		});
	});

	it('fails a confirmed skill invocation change when the native ack is missing', async () => {
		invokeMock.mockImplementation(async () => undefined);
		const harness = createHarness();
		await harness.executor.runSkillInvocation(hostRequest({
			tool: 'skills_set_invocation',
			kind: 'confirm',
			skillId: 'builtin/hatch-pet',
			invocation: 'auto',
		}));
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({ ok: false, code: 'skill-set-failed' });
	});

	it('toggles the external skill source after confirmation', async () => {
		invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
			if (command === 'skills_set_external_discovery') {
				return { ok: true, code: 'ok', externalDiscovery: args?.enabled };
			}
			return undefined;
		});
		const harness = createHarness();
		await harness.executor.runSkillExternalDiscovery(hostRequest({
			tool: 'skills_set_external_discovery',
			kind: 'confirm',
			enabled: true,
		}));
		expect(invokeMock).toHaveBeenCalledWith('skills_set_external_discovery', { enabled: true });
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: true,
			code: 'ok',
			externalDiscovery: true,
		});
	});

	it('starts a hatch generation task through the facade after confirmation', async () => {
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
		await harness.executor.runHatchStart(hostRequest({
			tool: 'pet_hatch_start',
			kind: 'confirm',
			petName: '小宠',
			description: '温柔',
			style: 'Q版',
			referencePath: '/tmp/refs/ref.png',
		}));
		const createCall = invokeMock.mock.calls.find(([command]) => command === 'hatch_task_create');
		expect(createCall?.[1]).toMatchObject({
			request: {
				profileId: 'single-image-suite',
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

	it('forwards the confirmed interaction profile into the hatch create request', async () => {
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
		await harness.executor.runHatchStart(hostRequest({
			tool: 'pet_hatch_start',
			kind: 'confirm',
			petName: '守夜人',
			referencePath: '/tmp/refs/guard.png',
			interactionProfile: {
				relationship: '高冷的男性守夜人，公事公办',
				upperBodyClick: 'observe',
				lowerBodyClick: 'none',
				freeActivity: ['rest-tiptoe', 'rest-looking'],
				forbiddenStates: ['shy'],
			},
		}));
		const createCall = invokeMock.mock.calls.find(([command]) => command === 'hatch_task_create');
		expect(createCall?.[1]).toMatchObject({
			request: {
				profileId: 'single-image-suite',
				petName: '守夜人',
				interactionProfile: {
					relationship: '高冷的男性守夜人，公事公办',
					upperBodyClick: 'observe',
					lowerBodyClick: 'none',
					freeActivity: ['rest-tiptoe', 'rest-looking'],
					forbiddenStates: ['shy'],
				},
			},
		});
	});

	it('reports a failed hatch start without inventing a task id', async () => {
		invokeMock.mockImplementation(async () => {
			throw 'Hatch task pet name is required';
		});
		const harness = createHarness();
		await harness.executor.runHatchStart(hostRequest({
			tool: 'pet_hatch_start',
			kind: 'confirm',
			petName: '小宠',
			referencePath: '/tmp/refs/ref.png',
		}));
		expect(harness.resolved[harness.resolved.length - 1].result).toEqual({
			ok: false,
			code: 'Hatch task pet name is required',
		});
	});
});
