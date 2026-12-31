import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';
import type { AppDataAssetStoreDriver } from '../asset-store/pet-app-data-asset-store';
import type { InstallJobClient, InstallJobSnapshot } from './pet-install-job-client';
import { createBuiltinPetSuite } from './pet-system-suite-template';
import { serializePetSuitePackageArchive } from './pet-suite-package-archive';
import { createPetSuitePackageBundle } from './pet-suite-package-bundle';
import { createSystemBackedPetSuiteManifest } from './pet-suite-package-factory';
import { createPackageInstallService } from './pet-suite-package-install-service';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

it.each(['committed', 'commit-outcome-unknown'] as const)(
	'keeps the install journal aligned with a %s repository outcome',
	async (commitStatus) => {
		const suite = { ...createBuiltinPetSuite(), id: 'suite-imported', provenance: { type: 'imported' as const } };
		const snapshot = {
			suiteLibrary: { suites: [createBuiltinPetSuite()] },
			suiteRecoverySlots: {},
			suiteRecoveryCorruptSuiteIds: [],
		};
		const metadata = { id: 'test-suite', name: suite.name, author: '', version: '', description: '' };
		const bundle = createPetSuitePackageBundle(createSystemBackedPetSuiteManifest(metadata), {});
		if (!bundle) throw new Error('Expected a valid test package');
		vi.mocked(invoke).mockResolvedValue(Array.from(await serializePetSuitePackageArchive(bundle)));

		const job: InstallJobSnapshot = {
			operationId: 'operation-install',
			requestId: 'request-install',
			instanceId: 'instance-test',
			origin: 'console',
			sourceKind: 'zpet',
			payloadPath: '/package.zpet',
			payloadSha256: 'a'.repeat(64),
			payloadBytes: 1,
			contentPolicyVersion: 1,
			plannedSuiteId: suite.id,
			packageInstanceId: 'install-operation-install',
			status: 'queued',
			attempt: 1,
			executionEpoch: 1,
			createdAt: 0,
			updatedAt: 0,
		};
		const events: string[] = [];
		const complete = vi.fn(async () => {
			events.push('job-completed');
			return { ...job, status: 'committed' as const };
		});
		const client: InstallJobClient = {
			submit: vi.fn(),
			status: vi.fn(),
			list: vi.fn(),
			registerExecutor: vi.fn(),
			claim: vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null),
			markInstalling: vi.fn().mockResolvedValue(job),
			complete,
			onChanged: vi.fn(),
			onWake: vi.fn(),
		};
		const driver: AppDataAssetStoreDriver = {
			readIndexJson: vi.fn().mockResolvedValue(null),
			writeIndexJson: vi.fn(),
			writeAssetFile: vi.fn(),
			deleteAssetFile: vi.fn(),
			assetPathToSrc: (path) => path,
		};
		const service = createPackageInstallService({
			client,
			preferences: {
				getSnapshot: () => snapshot,
				getRevision: () => 8,
				reload: vi.fn(),
			},
			executor: {
				id: 'main-test',
				driver,
				journal: {
					async begin(input) {
						expect(input).toMatchObject({
							kind: 'suite-import',
							operationId: job.operationId,
							packageIds: [job.packageInstanceId],
						});
						events.push('journal-begun');
					},
					async markAssetsInstalled() { events.push('assets-recorded'); },
					async markPreferencesCommitted() { events.push('commit-recorded'); },
					async finish() { events.push('journal-finished'); },
				},
				async stageImport(capturedSnapshot, _bundle, assetDriver, options) {
					expect(capturedSnapshot).toBe(snapshot);
					expect(assetDriver).toBe(driver);
					expect(options).toMatchObject({
						suiteId: suite.id,
						trustImportedPersona: true,
						trustImportedKnowledgeSkill: true,
					});
					expect(options.createPackageInstanceId?.()).toBe(job.packageInstanceId);
					events.push('package-staged');
					return {
						status: 'imported',
						suite,
						summary: { suiteName: suite.name, assetCount: 0, galleryItemCount: 0, hasPreview: false },
					};
				},
				operations: {
					async appendImportedSuite(imported, options) {
						expect(imported).toEqual({ ...suite, importedPackageSha256: job.payloadSha256 });
						expect(options).toEqual({ operationId: job.operationId, suiteId: suite.id });
						events.push('commit-attempted');
						return { status: commitStatus };
					},
				},
				readAssetReferenceSnapshot: () => JSON.stringify(snapshot),
			},
		});

		await service.drainNow();

		expect(events.slice(0, 4)).toEqual(['journal-begun', 'package-staged', 'assets-recorded', 'commit-attempted']);
		expect(events.slice(4)).toEqual(commitStatus === 'committed'
			? ['commit-recorded', 'journal-finished', 'job-completed']
			: []);
		if (commitStatus === 'committed') {
			expect(complete).toHaveBeenCalledWith(expect.objectContaining({
				operationId: job.operationId,
				suiteId: suite.id,
				committedRevision: 8,
			}));
		}
		expect(driver.deleteAssetFile).not.toHaveBeenCalled();
	},
);

it('restores the recovery snapshot without trying to open a nonexistent archive', async () => {
  const current = { ...createBuiltinPetSuite(), id: 'suite-imported', provenance: { type: 'imported' as const } };
  const recovered = { ...current, name: 'Previous version' };
  const snapshot = {
    suiteLibrary: { suites: [createBuiltinPetSuite(), current] },
    suiteRecoverySlots: { [current.id]: { suite: recovered } },
    suiteRecoveryCorruptSuiteIds: [],
  };
  const job: InstallJobSnapshot = {
    operationId: 'restore-snapshot', requestId: 'request-restore', instanceId: 'test',
    origin: 'console', sourceKind: 'recovery', payloadPath: '', payloadSha256: '', payloadBytes: 0,
    contentPolicyVersion: 1, plannedSuiteId: current.id, packageInstanceId: 'restore-snapshot',
    operationKind: 'restore', expectedRevision: 8, status: 'queued', attempt: 1, executionEpoch: 1,
    createdAt: 0, updatedAt: 0,
  };
  const replace = vi.fn().mockResolvedValue({ status: 'committed' });
  const complete = vi.fn().mockResolvedValue({ ...job, status: 'committed' });
  const stageImport = vi.fn();
  vi.mocked(invoke).mockClear();
  const service = createPackageInstallService({
    client: {
      submit: vi.fn(), status: vi.fn(), list: vi.fn(), registerExecutor: vi.fn(),
      claim: vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null),
      markInstalling: vi.fn().mockResolvedValue(job), complete, onChanged: vi.fn(), onWake: vi.fn(),
    },
    preferences: {
      getSnapshot: () => snapshot, getRevision: () => 8, reload: vi.fn().mockResolvedValue(undefined),
    },
    executor: {
      id: 'main-test', stageImport,
      journal: {
        begin: async () => {}, markAssetsInstalled: vi.fn(), markPreferencesCommitted: async () => {}, finish: async () => {},
      },
      driver: {
        readIndexJson: async () => null, writeIndexJson: vi.fn(), writeAssetFile: vi.fn(),
        deleteAssetFile: vi.fn(), assetPathToSrc: path => path,
      },
      operations: { appendImportedSuite: vi.fn(), replaceSuitePackage: replace },
      readAssetReferenceSnapshot: () => JSON.stringify(snapshot),
    },
  });
  await service.drainNow();
  expect(invoke).not.toHaveBeenCalled();
  expect(stageImport).not.toHaveBeenCalled();
  expect(replace).toHaveBeenCalledWith(current.id, recovered, expect.objectContaining({ kind: 'suite-package-restore' }));
  expect(complete).toHaveBeenCalledWith(expect.objectContaining({ status: 'committed', suiteName: recovered.name }));
});

it.each(['install', 'upgrade', 'restore'] as const)(
	'rejects both submitted and already queued %s jobs targeting the built-in identity', async (operationKind) => {
		const builtin = createBuiltinPetSuite();
		const snapshot = {
			suiteLibrary: { suites: [builtin] },
			suiteRecoverySlots: { [builtin.id]: { suite: builtin } },
			suiteRecoveryCorruptSuiteIds: [],
		};
		const job: InstallJobSnapshot = {
			operationId: 'protected', requestId: 'request', instanceId: 'test', origin: 'external',
			sourceKind: operationKind === 'restore' ? 'recovery' : 'zpet', payloadPath: '/test.zpet',
			payloadSha256: 'a'.repeat(64), payloadBytes: 1, contentPolicyVersion: 1, plannedSuiteId: builtin.id,
			packageInstanceId: 'claim', operationKind, expectedRevision: 8, status: 'queued',
			attempt: 1, executionEpoch: 1, createdAt: 0, updatedAt: 0,
		};
		const client: InstallJobClient = {
			submit: vi.fn(), status: vi.fn(), list: vi.fn(), registerExecutor: vi.fn(),
			claim: vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null),
			markInstalling: vi.fn(), complete: vi.fn().mockResolvedValue({ ...job, status: 'failed' }),
			onChanged: vi.fn(), onWake: vi.fn(),
		};
		const write = vi.fn();
		const service = createPackageInstallService({
			client,
			preferences: { getSnapshot: () => snapshot, getRevision: () => 8, reload: vi.fn() },
			executor: {
				id: 'main', stageImport: write,
				journal: { begin: write, markAssetsInstalled: write, markPreferencesCommitted: write, finish: write },
				driver: {
					readIndexJson: async () => null, writeIndexJson: write, writeAssetFile: write,
					deleteAssetFile: write, assetPathToSrc: path => path,
				},
				operations: { appendImportedSuite: write, replaceSuitePackage: write },
				readAssetReferenceSnapshot: () => JSON.stringify(snapshot),
			},
		});
		vi.mocked(invoke).mockClear();
		const submitted = await service.submit(operationKind === 'restore' ? {} : { path: job.payloadPath }, {
			operationKind, origin: 'assistant', suiteId: builtin.id, expectedRevision: 8, expectedPayloadSha256: job.payloadSha256,
		});
		expect(submitted).toEqual({ status: 'failed', reason: 'suite-protected' });
		expect(client.submit).not.toHaveBeenCalled();
		await service.drainNow();
		expect(client.complete).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', errorCode: 'suite-protected' }));
		expect(invoke).not.toHaveBeenCalled();
		expect(client.markInstalling).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	},
);
