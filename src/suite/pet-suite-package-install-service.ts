import { invoke } from '@tauri-apps/api/core';
import { generateSuiteAvatarImage } from '../asset-store/suite-avatar-image';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
	deleteAppDataAsset,
	garbageCollectAppDataAssetStore,
	loadAppDataAssetStoreIndex,
	type AppDataAssetStoreDriver,
} from '../asset-store/pet-app-data-asset-store';
import { buildInstalledUserAssetRegistry } from '../asset-store/pet-installed-asset-store';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import type { PetPreferences } from '../state/pet-preferences';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { createNextImportedSuiteId } from '../state/pet-preferences-suite-library';
import {
	beginImportTransaction,
	finishImportTransaction,
	markImportAssetsInstalled,
	markImportPreferencesCommitted,
} from '../state/pet-preferences-imports-journal';
import { parsePetSuitePackageArchive, readPetSuitePackageArchiveManifestJson } from './pet-suite-package-archive';
import type { PetSuitePackageBundle } from './pet-suite-package-bundle';
import {
	diagnosePetSuitePackageBundleEntriesFailureReason,
	importPetSuitePackageBundleWithResult,
	mapManifestIssueToFailureReason,
} from './pet-suite-package-import';
import { diagnosePetSuitePackageManifest } from './pet-suite-package-manifest';
import {
	createPetSuitePackageBundleFromEntries,
	type PetSuitePackageSourceEntries,
} from './pet-suite-package-source';
import {
	isInstallJobTerminal,
	type InstallJobClient,
	type InstallJobOrigin,
	type InstallJobSnapshot,
	type InstallJobStatus,
	type InstallJobSummary,
} from './pet-install-job-client';

/**
 * Shared online install service (ZP-2026-0153 / ADR 0010).
 *
 * Every entry point (console, assistant/hatch, external client) submits the
 * same app-owned job. The `main` webview registers as the single executor and
 * performs parsing, asset installation and the canonical commit; nobody else
 * writes canonical state or holds an install transaction in a chat turn.
 */

export type PackageInstallFailureReason =
	| 'invalid-arguments'
	| 'not-found'
	| 'unsafe-path'
	| 'invalid-extension'
	| 'unsupported-file-type'
	| 'payload-too-large'
	| 'install-queue-full'
	| 'preferences-unavailable'
	| 'suite-not-found'
	| 'recovery-slot-unavailable'
	| 'recovery-slot-corrupt'
	| 'operation-identity-mismatch'
	| 'payload-hash-mismatch'
	| 'required-appearance-missing'
	| 'legacy-package-version'
	| 'missing-action-routes'
	| 'invalid-action-routes'
	| 'invalid-action-templates'
	| 'invalid-manifest'
	| 'install-job-not-found'
	| 'execution-ownership-lost'
	| 'revision-conflict'
	| 'storage-failure'
	| 'install-failed';

export interface PackageInstallPlan {
	suiteName: string;
	assetCount: number;
	routeCount: number;
	hasPersona: boolean;
	hasKnowledgeSkill: boolean;
}

export type PackageInstallOutcome =
	| {
			status: 'committed';
			job: InstallJobSummary;
			suiteId: string;
			suiteName: string;
			assetCount: number;
			committedRevision: number;
			plan?: PackageInstallPlan;
	  }
	| { status: 'pending'; job: InstallJobSummary; plan?: PackageInstallPlan }
	| { status: 'failed'; job?: InstallJobSummary; reason: string; plan?: PackageInstallPlan };

export interface PackageInstallSubmitOptions {
	origin?: InstallJobOrigin;
	operationId?: string;
	operationKind?: 'install' | 'upgrade' | 'restore';
	suiteId?: string;
	expectedRevision?: number;
	expectedPayloadSha256?: string;
	/**
	 * How long this caller waits for a terminal result before returning
	 * `pending`. The job stays accepted and keeps running either way.
	 */
	waitMs?: number;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
}

export interface PackageInstallPreferencesPort {
	getSnapshot(): PetPreferences | null;
	getRevision(): number | null;
	reload(): Promise<void>;
}

export interface PackageInstallExecutorIdentity {
	id: string;
}

export interface PackageInstallServiceOptions {
	client: InstallJobClient;
	preferences: PackageInstallPreferencesPort;
	/** Required only by the `main` executor; submit-only callers omit them. */
	operations?: Pick<PetPreferencesOperations, 'appendImportedSuite'> & Partial<Pick<PetPreferencesOperations, 'replaceSuitePackage'>>;
	driver?: AppDataAssetStoreDriver;
	installedAssetRegistry?: InstalledAssetRegistry;
	/** Present only in the `main` webview: the single writer allowed to execute. */
	executor?: PackageInstallExecutorIdentity;
	createOperationId?: () => string;
	createSuiteId?: (preferences: PetPreferences) => string;
	waitPollMs?: number;
	fallbackScanMs?: number;
}

export interface PackageInstallServiceEvent {
	operationId: string;
	status: InstallJobStatus;
	job?: InstallJobSummary;
}

export interface PackageInstallService {
	/** Reads and validates a package without creating a job (optional summary). */
	inspect(input: { path: string; requiredAppearanceSlots?: readonly PetVisualSlot[] }): Promise<
		{ status: 'available'; plan: PackageInstallPlan } | { status: 'failed'; reason: string }
	>;
	submit(
		input: { path?: string; hatchTaskId?: string },
		options?: PackageInstallSubmitOptions,
	): Promise<PackageInstallOutcome>;
	status(operationId: string): Promise<PackageInstallOutcome>;
	list(): Promise<InstallJobSummary[]>;
	/** Starts the single executor loop; only the `main` webview calls this. */
	startExecutor(): Promise<void>;
	stopExecutor(): void;
	/** Drains queued jobs now (wake hint, startup or test hooks). */
	drainNow(): Promise<void>;
	subscribe(listener: (event: PackageInstallServiceEvent) => void): () => void;
}

const DEFAULT_WAIT_MS = 20_000;
const DEFAULT_POLL_MS = 120;
const DEFAULT_FALLBACK_SCAN_MS = 60_000;
const CONTENT_POLICY_PERSONA_IMPORTED = true;

function defaultOperationId(): string {
	const random = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
	return `op-${Date.now().toString(36)}${random}`;
}


function packageInstanceIdFor(operationKind: 'install' | 'upgrade' | 'restore', operationId: string): string {
	if (operationKind === 'install') return `install-${operationId}`;
	let hash = 0xcbf29ce484222325n;
	for (const byte of new TextEncoder().encode(operationId)) {
		hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
	}
	return `${operationKind}-${hash.toString(16).padStart(16, '0')}`;
}

function normalizeBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}

function failureReasonFromCode(code: string | undefined): PackageInstallFailureReason {
	const known: PackageInstallFailureReason[] = [
		'invalid-arguments',
		'not-found',
		'unsafe-path',
		'invalid-extension',
		'unsupported-file-type',
		'payload-too-large',
		'install-queue-full',
		'preferences-unavailable',
		'suite-not-found',
		'recovery-slot-unavailable',
		'recovery-slot-corrupt',
		'operation-identity-mismatch',
		'payload-hash-mismatch',
		'required-appearance-missing',
		'legacy-package-version',
		'missing-action-routes',
		'invalid-action-routes',
		'invalid-action-templates',
		'invalid-manifest',
		'install-job-not-found',
		'execution-ownership-lost',
		'revision-conflict',
		'storage-failure',
		'install-failed',
	];
	return known.find((reason) => reason === code) ?? 'install-failed';
}

function summarizeBundle(bundle: PetSuitePackageBundle): PackageInstallPlan {
	const routes = bundle.manifest.suite.actionRoutes?.routes;
	return {
		suiteName: bundle.manifest.suite.name || bundle.manifest.metadata.name,
		assetCount: Object.keys(bundle.manifest.assets).length,
		routeCount: Array.isArray(routes) ? routes.length : 0,
		hasPersona: Boolean(bundle.manifest.suite.aiPersona),
		hasKnowledgeSkill: Boolean(bundle.manifest.suite.knowledgeSkill),
	};
}

async function readBundleFromPath(path: string): Promise<
	{ bundle: PetSuitePackageBundle } | { reason: PackageInstallFailureReason }
> {
	try {
		const bytes = normalizeBytes(await invoke<ArrayBuffer | number[]>('read_suite_package_file', { path }));
		const bundle = await parsePetSuitePackageArchive(bytes);
		if (bundle) {
			return { bundle };
		}
		const manifestJson = await readPetSuitePackageArchiveManifestJson(bytes);
		const issue = manifestJson ? diagnosePetSuitePackageManifest(manifestJson) : null;
		return { reason: failureReasonFromCode(mapManifestIssueToFailureReason(issue) ?? 'invalid-manifest') };
	} catch (error) {
		return { reason: failureReasonFromCode(errorCodeOf(error)) };
	}
}

async function readBundleFromDirectory(path: string): Promise<
	{ bundle: PetSuitePackageBundle } | { reason: PackageInstallFailureReason }
> {
	try {
		const entries = await invoke<Array<{ path: string; bytes: ArrayBuffer | number[] }>>(
			'read_suite_package_directory',
			{ path },
		);
		const normalized: PetSuitePackageSourceEntries = {};
		for (const entry of entries) {
			normalized[entry.path] = normalizeBytes(entry.bytes);
		}
		const bundle = createPetSuitePackageBundleFromEntries(normalized);
		if (bundle) {
			return { bundle };
		}
		return {
			reason: failureReasonFromCode(
				diagnosePetSuitePackageBundleEntriesFailureReason(normalized) ?? 'invalid-manifest',
			),
		};
	} catch (error) {
		return { reason: failureReasonFromCode(errorCodeOf(error)) };
	}
}

function errorCodeOf(error: unknown): string | undefined {
	if (typeof error === 'string') {
		return error;
	}
	if (error && typeof error === 'object' && 'code' in error) {
		const code = (error as { code?: unknown }).code;
		return typeof code === 'string' ? code : undefined;
	}
	return undefined;
}

export function createPackageInstallService(
	options: PackageInstallServiceOptions,
): PackageInstallService {
	const {
		client,
		preferences,
		operations,
		driver,
		installedAssetRegistry,
		executor,
		createOperationId = defaultOperationId,
		createSuiteId = (snapshot: PetPreferences) =>
			createNextImportedSuiteId(snapshot.suiteLibrary.suites),
		waitPollMs = DEFAULT_POLL_MS,
		fallbackScanMs = DEFAULT_FALLBACK_SCAN_MS,
	} = options;

	const listeners = new Set<(event: PackageInstallServiceEvent) => void>();
	/**
	 * Operation identity is the idempotency key: a repeated submit inside this
	 * window (e.g. "prepare install" followed by "install") reuses the planned
	 * suite identity instead of tripping the native identity check.
	 */
	const plannedIdentities = new Map<string, { suiteId: string; packageInstanceId: string; operationKind: 'install' | 'upgrade' | 'restore'; expectedRevision?: number; expectedPayloadSha256?: string }>();
	let draining = false;
	let drainRequested = false;
	let unlistenChanged: (() => void) | undefined;
	let unlistenWake: (() => void) | undefined;
	let fallbackTimer: ReturnType<typeof setInterval> | undefined;
	let started = false;
	const knownJobs = new Map<string, InstallJobSummary>();

	function emit(event: PackageInstallServiceEvent): void {
		for (const listener of listeners) {
			try {
				listener(event);
			} catch {
				// A UI listener must not break the executor loop.
			}
		}
	}

	function remember(job: InstallJobSummary): void {
		knownJobs.set(job.operationId, job);
	}

	const planCache = new Map<string, PackageInstallPlan>();

	function planFromJob(job: InstallJobSummary | undefined): PackageInstallPlan | undefined {
		if (!job?.result) {
			return undefined;
		}
		const known = planCache.get(job.operationId);
		return known;
	}

	function outcomeFromJob(
		job: InstallJobSummary,
		plan?: PackageInstallPlan,
	): PackageInstallOutcome {
		remember(job);
		const resolvedPlan = plan ?? planFromJob(job);
		const planPatch = resolvedPlan ? { plan: resolvedPlan } : {};
		if (job.status === 'committed' && job.result) {
			return {
				status: 'committed',
				job,
				suiteId: job.result.suiteId,
				suiteName: job.result.suiteName,
				assetCount: job.result.assetCount,
				committedRevision: job.result.committedRevision,
				...planPatch,
			};
		}
		if (job.status === 'failed') {
			return {
				status: 'failed',
				job,
				reason: failureReasonFromCode(job.errorCode),
				...planPatch,
			};
		}
		return { status: 'pending', job, ...planPatch };
	}

	async function inspect(
		input: { path: string; requiredAppearanceSlots?: readonly PetVisualSlot[] },
	): Promise<{ status: 'available'; plan: PackageInstallPlan } | { status: 'failed'; reason: string }> {
		const kind = await readSourceKind(input.path);
		if (!kind) {
			return { status: 'failed', reason: 'not-found' };
		}
		const loaded = kind === 'directory'
			? await readBundleFromDirectory(input.path)
			: await readBundleFromPath(input.path);
		if ('reason' in loaded) {
			return { status: 'failed', reason: loaded.reason };
		}
		if (!hasRequiredAppearanceSlots(loaded.bundle, input.requiredAppearanceSlots)) {
			return { status: 'failed', reason: 'required-appearance-missing' };
		}
		return { status: 'available', plan: summarizeBundle(loaded.bundle) };
	}

	async function submit(
		input: { path?: string; hatchTaskId?: string },
		submitOptions: PackageInstallSubmitOptions = {},
	): Promise<PackageInstallOutcome> {
		const operationKind = submitOptions.operationKind ?? 'install';
		if (operationKind === 'restore' ? (input.path || input.hatchTaskId) : (!input.path && !input.hatchTaskId)) {
			return { status: 'failed', reason: 'invalid-arguments' };
		}
		const snapshot = preferences.getSnapshot();
		if (!snapshot) {
			return { status: 'failed', reason: 'preferences-unavailable' };
		}

		let plan: PackageInstallPlan | undefined;
		if (input.path) {
			const inspected = await inspect({
				path: input.path,
				requiredAppearanceSlots: submitOptions.requiredAppearanceSlots,
			});
			if (inspected.status === 'failed') {
				return { status: 'failed', reason: inspected.reason };
			}
			plan = inspected.plan;
		}

		const operationId = submitOptions.operationId ?? createOperationId();
		if (operationKind === 'upgrade' || operationKind === 'restore') {
			if ((operationKind === 'upgrade' && (!input.path || !/^[a-f0-9]{64}$/u.test(submitOptions.expectedPayloadSha256 ?? '')))
				|| !submitOptions.suiteId || !Number.isInteger(submitOptions.expectedRevision) || submitOptions.expectedRevision! < 0) {
				return { status: 'failed', reason: 'invalid-arguments', plan };
			}
			if (!snapshot.suiteLibrary.suites.some((suite) => suite.id === submitOptions.suiteId)) {
				return { status: 'failed', reason: 'suite-not-found', plan };
			}
			if (operationKind === 'restore' && !snapshot.suiteRecoverySlots[submitOptions.suiteId]) {
				return { status: 'failed', reason: snapshot.suiteRecoveryCorruptSuiteIds.includes(submitOptions.suiteId)
					? 'recovery-slot-corrupt' : 'recovery-slot-unavailable', plan };
			}
		}
		const knownIdentity = plannedIdentities.get(operationId);
		const plannedSuiteId = knownIdentity?.suiteId ?? (operationKind !== 'install' ? submitOptions.suiteId! : createSuiteId(snapshot));
		const packageInstanceId = knownIdentity?.packageInstanceId ?? packageInstanceIdFor(operationKind, operationId);
		if (knownIdentity && (knownIdentity.operationKind !== operationKind
			|| knownIdentity.expectedRevision !== submitOptions.expectedRevision
			|| knownIdentity.expectedPayloadSha256 !== submitOptions.expectedPayloadSha256
			|| knownIdentity.suiteId !== plannedSuiteId)) {
			return { status: 'failed', reason: 'operation-identity-mismatch', plan };
		}
		plannedIdentities.set(operationId, { suiteId: plannedSuiteId, packageInstanceId, operationKind,
			...(submitOptions.expectedRevision !== undefined ? { expectedRevision: submitOptions.expectedRevision } : {}),
			...(submitOptions.expectedPayloadSha256 ? { expectedPayloadSha256: submitOptions.expectedPayloadSha256 } : {}),
		});
		let job: InstallJobSummary;
		try {
			job = await client.submit({
				...(input.path ? { path: input.path } : {}),
				...(input.hatchTaskId ? { hatchTaskId: input.hatchTaskId } : {}),
				operationId,
				plannedSuiteId,
				packageInstanceId,
				...(operationKind !== 'install' ? { operationKind } : {}),
				...(submitOptions.expectedRevision !== undefined ? { expectedRevision: submitOptions.expectedRevision } : {}),
				...(submitOptions.expectedPayloadSha256 ? { expectedPayloadSha256: submitOptions.expectedPayloadSha256 } : {}),
				origin: submitOptions.origin ?? 'console',
			});
		} catch (error) {
			return { status: 'failed', reason: failureReasonFromCode(errorCodeOf(error)), plan };
		}
		if (plan) {
			planCache.set(operationId, plan);
		}
		remember(job);
		emit({ operationId, status: job.status, job });

		if (executor) {
			void drainNow();
		}

		const terminal = isInstallJobTerminal(job.status)
			? job
			: await waitForTerminal(operationId, submitOptions.waitMs ?? DEFAULT_WAIT_MS);
		return outcomeFromJob(terminal ?? job, plan);
	}

	async function waitForTerminal(
		operationId: string,
		timeoutMs: number,
	): Promise<InstallJobSummary | undefined> {
		const deadline = Date.now() + Math.max(0, timeoutMs);
		for (;;) {
			let job: InstallJobSummary | undefined;
			try {
				job = await client.status(operationId);
			} catch {
				job = undefined;
			}
			if (job) {
				remember(job);
				if (isInstallJobTerminal(job.status)) {
					return job;
				}
			}
			if (Date.now() >= deadline) {
				return job;
			}
			await new Promise((resolve) => setTimeout(resolve, waitPollMs));
		}
	}

	async function status(operationId: string): Promise<PackageInstallOutcome> {
		try {
			const job = await client.status(operationId);
			return outcomeFromJob(job, planCache.get(operationId));
		} catch (error) {
			return { status: 'failed', reason: failureReasonFromCode(errorCodeOf(error)) };
		}
	}

	async function drainNow(): Promise<void> {
		if (!executor) {
			return;
		}
		if (draining) {
			drainRequested = true;
			return;
		}
		draining = true;
		try {
			for (;;) {
				let claimed: InstallJobSnapshot | null;
				try {
					claimed = await client.claim(executor.id);
				} catch {
					break;
				}
				if (!claimed) {
					break;
				}
				remember(claimed);
				emit({ operationId: claimed.operationId, status: claimed.status, job: claimed });
				await executeJob(claimed);
			}
		} finally {
			draining = false;
			if (drainRequested) {
				drainRequested = false;
				void drainNow();
			}
		}
	}

	async function executeJob(job: InstallJobSnapshot): Promise<void> {
		const transactionId = `install-${job.operationId}`;
		const fail = async (reason: PackageInstallFailureReason): Promise<void> => {
			await completeFailed(job, reason);
			emit({ operationId: job.operationId, status: 'failed' });
		};

		if (!executor || !operations || !driver) {
			return;
		}
		if ((job.operationKind ?? 'install') === 'upgrade' && !operations.replaceSuitePackage) {
			await fail('install-failed');
			return;
		}
		const assetDriver = driver;
		try {
			await client.markInstalling(job.operationId, executor.id);
		} catch (error) {
			// Ownership was lost (new epoch). Never write side effects for it.
			recordRendererDiagnostic({
				surface: 'main',
				category: 'install-job-ownership-lost',
				severity: 'warn',
				message: 'install job execution ownership was lost before side effects',
				payload: { operationId: job.operationId, code: errorCodeOf(error) ?? 'unknown' },
			});
			return;
		}

		const directory = job.sourceKind === 'directory';
		const loaded = directory
			? await readBundleFromDirectory(job.payloadPath)
			: await readBundleFromPath(job.payloadPath);
		if ('reason' in loaded) {
			await fail(loaded.reason);
			return;
		}
		const bundle = loaded.bundle;
		planCache.set(job.operationId, summarizeBundle(bundle));

		const snapshot = preferences.getSnapshot();
		if (!snapshot) {
			await fail('preferences-unavailable');
			return;
		}
		const operationKind = job.operationKind ?? 'install';
		if (operationKind === 'upgrade' || operationKind === 'restore') {
			if (job.expectedRevision === undefined || job.expectedRevision !== preferences.getRevision()) {
				await fail('revision-conflict');
				return;
			}
			if (!snapshot.suiteLibrary.suites.some((suite) => suite.id === job.plannedSuiteId)) {
				await fail('suite-not-found');
				return;
			}
		}
		if (operationKind === 'restore') {
			const recovery = snapshot.suiteRecoverySlots[job.plannedSuiteId];
			if (!recovery || recovery.suite.id !== job.plannedSuiteId) {
				await fail(snapshot.suiteRecoveryCorruptSuiteIds.includes(job.plannedSuiteId)
					? 'recovery-slot-corrupt' : 'recovery-slot-unavailable');
				return;
			}
			try {
				await beginImportTransaction({ transactionId, operationId: job.operationId, kind: 'suite-package-restore' });
			} catch {
				await fail('storage-failure');
				return;
			}
			const outcome = await operations.replaceSuitePackage?.(job.plannedSuiteId, recovery.suite, {
				operationId: job.operationId,
				expectedRevision: job.expectedRevision!,
				kind: 'suite-package-restore',
			});
			if (!outcome || (outcome.status !== 'committed' && outcome.status !== 'unchanged')) {
				if (outcome?.status === 'commit-outcome-unknown') return;
				await finishJournal(transactionId);
				await fail(outcome?.status === 'conflict' ? 'revision-conflict' : 'storage-failure');
				return;
			}
			await markImportPreferencesCommitted(transactionId).catch(() => undefined);
			await finishJournal(transactionId);
			await preferences.reload().catch(() => undefined);
			const committed = preferences.getSnapshot();
			if (committed) {
				await garbageCollectAppDataAssetStore(assetDriver, committed.suiteLibrary, Object.values(committed.suiteRecoverySlots).map((slot) => slot.suite)).catch(() => undefined);
			}
			await refreshInstalledAssets();
			const summary = await completeCommitted(job, {
				suiteId: job.plannedSuiteId,
				suiteName: recovery.suite.name,
				assetCount: 0,
				committedRevision: preferences.getRevision() ?? 0,
			});
			emit({ operationId: job.operationId, status: summary?.status ?? 'committed', job: summary });
			return;
		}

		try {
			// Journal is required before the first side effect: a lost intent
			// record would leave unrecoverable assets after a crash.
			await beginImportTransaction({
				transactionId,
				operationId: job.operationId,
				kind: operationKind === 'upgrade' ? 'suite-package-upgrade' : 'suite-import',
				packageIds: [job.packageInstanceId],
			});
		} catch {
			await fail('storage-failure');
			return;
		}

		const importResult = await importPetSuitePackageBundleWithResult(snapshot, bundle, assetDriver, {
			sourceKind: job.sourceKind === 'recovery' ? undefined : job.sourceKind,
			generateMissingAvatar: generateSuiteAvatarImage,
			suiteId: job.plannedSuiteId,
			createPackageInstanceId: () => job.packageInstanceId,
			...(operationKind === 'upgrade' ? { replaceSuiteId: job.plannedSuiteId } : {}),
			// ADR 0010: one content policy for every online entry point.
			trustImportedPersona: CONTENT_POLICY_PERSONA_IMPORTED,
			trustImportedKnowledgeSkill: CONTENT_POLICY_PERSONA_IMPORTED,
		});
		if (importResult.status !== 'imported') {
			await cleanupOwnedAssets(job.packageInstanceId);
			await finishJournal(transactionId);
			await fail(failureReasonFromCode(importResult.reason));
			return;
		}
		const importedSuite = importResult.preferences.suiteLibrary.suites.find(
			(suite) => suite.id === job.plannedSuiteId,
		);
		if (!importedSuite) {
			await cleanupOwnedAssets(job.packageInstanceId);
			await finishJournal(transactionId);
			await fail('install-failed');
			return;
		}

		const assetIds = await installedAssetIdsForPackage(job.packageInstanceId);
		try {
			await markImportAssetsInstalled(transactionId, assetIds);
		} catch {
			await cleanupOwnedAssets(job.packageInstanceId);
			await finishJournal(transactionId);
			await fail('storage-failure');
			return;
		}

		const outcome = operationKind === 'upgrade'
			? await operations.replaceSuitePackage!(job.plannedSuiteId, importedSuite, {
				operationId: job.operationId,
				expectedRevision: job.expectedRevision!,
				kind: 'suite-package-upgrade',
			})
			: await operations.appendImportedSuite(importedSuite, {
				operationId: job.operationId,
				suiteId: job.plannedSuiteId,
			});

		if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
			if (outcome.status === 'commit-outcome-unknown') {
				// Keep the journal and operation-owned assets for startup reconciliation.
				return;
			}
			await cleanupOwnedAssets(job.packageInstanceId);
			await finishJournal(transactionId);
			await fail(outcome.status === 'conflict' ? 'revision-conflict' : 'storage-failure');
			return;
		}

		// Commit landed: everything below is repair-only and must not fail it.
		await markImportPreferencesCommitted(transactionId).catch(() => undefined);
		await finishJournal(transactionId);
		await refreshInstalledAssets();
		if (operationKind === 'upgrade') {
			const committed = preferences.getSnapshot();
			if (committed) {
				await garbageCollectAppDataAssetStore(
					assetDriver,
					committed.suiteLibrary,
					Object.values(committed.suiteRecoverySlots).map((slot) => slot.suite),
				).catch(() => undefined);
				await refreshInstalledAssets();
			}
		}
		const committedRevision = preferences.getRevision() ?? 0;
		const summary = await completeCommitted(job, {
			suiteId: importedSuite.id,
			suiteName: importedSuite.name,
			assetCount: importResult.summary.assetCount,
			committedRevision,
			contentSummary: describeContent(importResult.summary, planCache.get(job.operationId)),
		});
		emit({ operationId: job.operationId, status: summary?.status ?? 'committed', job: summary });
	}

	async function completeCommitted(
		job: InstallJobSnapshot,
		result: {
			suiteId: string;
			suiteName: string;
			assetCount: number;
			committedRevision: number;
			contentSummary?: string;
		},
	): Promise<InstallJobSummary | undefined> {
		if (!executor) {
			return undefined;
		}
		try {
			return await client.complete({
				operationId: job.operationId,
				executorId: executor.id,
				status: 'committed',
				...result,
			});
		} catch {
			// The durable commit evidence still reconciles this job; report the
			// committed facts to the caller without pretending to have stored them.
			return {
				...job,
				status: 'committed',
				result,
			};
		}
	}

	async function completeFailed(
		job: InstallJobSnapshot,
		reason: PackageInstallFailureReason,
	): Promise<void> {
		if (!executor) {
			return;
		}
		await client.complete({
			operationId: job.operationId,
			executorId: executor.id,
			status: 'failed',
			errorCode: reason,
		}).catch(() => undefined);
	}

	async function finishJournal(transactionId: string): Promise<void> {
		await finishImportTransaction(transactionId).catch(() => undefined);
	}

	async function installedAssetIdsForPackage(packageInstanceId: string): Promise<string[]> {
		if (!driver) {
			return [];
		}
		try {
			const index = await loadAppDataAssetStoreIndex(driver);
			return index.assets
				.filter((asset) => asset.packageId === packageInstanceId)
				.map((asset) => asset.assetId);
		} catch {
			return [];
		}
	}

	/**
	 * Removes only this operation's own assets that the committed snapshot does
	 * not reference. A suite that already committed keeps every asset it uses.
	 */
	async function cleanupOwnedAssets(packageInstanceId: string): Promise<void> {
		if (!driver) {
			return;
		}
		let index;
		try {
			index = await loadAppDataAssetStoreIndex(driver);
		} catch {
			return;
		}
		await preferences.reload().catch(() => undefined);
		const current = preferences.getSnapshot();
		const referenced = current ? JSON.stringify(current) : '';
		for (const asset of index.assets) {
			if (asset.packageId !== packageInstanceId) {
				continue;
			}
			if (referenced.includes(asset.assetId)) {
				continue;
			}
			await deleteAppDataAsset(driver, asset.assetId).catch(() => undefined);
		}
	}

	async function refreshInstalledAssets(): Promise<void> {
		if (!installedAssetRegistry || !driver) {
			return;
		}
		try {
			const index = await loadAppDataAssetStoreIndex(driver);
			Object.assign(installedAssetRegistry, buildInstalledUserAssetRegistry(index));
		} catch (error) {
			recordRendererDiagnostic({
				surface: 'main',
				category: 'install-asset-refresh-failed',
				severity: 'warn',
				message: 'installed assets were not refreshed after an install',
				error,
			});
		}
	}

	async function startExecutor(): Promise<void> {
		if (!executor || started) {
			return;
		}
		started = true;
		try {
			await client.registerExecutor(executor.id);
		} catch (error) {
			started = false;
			recordRendererDiagnostic({
				surface: 'main',
				category: 'install-executor-register-failed',
				severity: 'warn',
				message: 'install executor could not register',
				error,
			});
			return;
		}
		unlistenChanged = await client.onChanged((event) => {
			const known = knownJobs.get(event.operationId);
			const job = known
				? { ...known, status: event.status }
				: undefined;
			if (job) {
				remember(job);
			}
			emit({ operationId: event.operationId, status: event.status, job });
		});
		unlistenWake = await client.onWake(() => {
			void drainNow();
		});
		fallbackTimer = setInterval(() => {
			void drainNow();
		}, fallbackScanMs);
		void drainNow();
	}

	function stopExecutor(): void {
		unlistenChanged?.();
		unlistenWake?.();
		if (fallbackTimer) {
			clearInterval(fallbackTimer);
		}
		unlistenChanged = undefined;
		unlistenWake = undefined;
		fallbackTimer = undefined;
		started = false;
	}

	return {
		inspect,
		submit,
		status,
		async list() {
			return await client.list();
		},
		startExecutor,
		stopExecutor,
		drainNow,
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

function describeContent(
	summary: { assetCount: number; galleryItemCount: number; routeCount?: number },
	plan: PackageInstallPlan | undefined,
): string {
	const parts = [`${summary.assetCount} assets`, `${summary.galleryItemCount} gallery items`];
	if (summary.routeCount !== undefined) {
		parts.push(`${summary.routeCount} routes`);
	}
	if (plan?.hasPersona) {
		parts.push('persona');
	}
	if (plan?.hasKnowledgeSkill) {
		parts.push('lore');
	}
	return parts.join(', ');
}

function hasRequiredAppearanceSlots(
	bundle: PetSuitePackageBundle,
	requiredSlots: readonly PetVisualSlot[] | undefined,
): boolean {
	return !requiredSlots || requiredSlots.every(
		(slot) => bundle.manifest.suite.appearanceRefs[slot]?.type === 'package',
	);
}

async function readSourceKind(path: string): Promise<'file' | 'directory' | undefined> {
	try {
		const kind = await invoke<string>('suite_package_source_kind', { path });
		return kind === 'directory' ? 'directory' : kind === 'file' ? 'file' : undefined;
	} catch {
		return undefined;
	}
}
