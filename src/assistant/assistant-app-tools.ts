import { invoke } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import type { AssistantAppToolClient, AssistantHostRequest, AssistantInboxFacts } from './assistant-client';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { createTauriSkillRegistryClient } from '../skills/pet-skill-registry-client';
import type { PetPreferences } from '../state/pet-preferences';
import {
	createPetSuitePackageBundleFromEntries,
	type PetSuitePackageSourceEntries,
} from '../suite/pet-suite-package-source';
import { parsePetSuitePackageArchive, readPetSuitePackageArchiveManifestJson } from '../suite/pet-suite-package-archive';
import {
	diagnosePetSuitePackageBundleEntriesFailureReason,
	mapManifestIssueToFailureReason,
} from '../suite/pet-suite-package-import';
import { diagnosePetSuitePackageManifest } from '../suite/pet-suite-package-manifest';
import type { PetSuitePackageBundle } from '../suite/pet-suite-package-bundle';
import {
	createPackageInstallService,
	type PackageInstallOutcome,
	type PackageInstallService,
} from '../suite/pet-suite-package-install-service';
import { createTauriInstallJobClient } from '../suite/pet-install-job-client';

/** Host-side executor for assistant application tools (ZP-2026-0073). */
export interface AssistantAppToolExecutorOptions {
	client: AssistantAppToolClient;
	aiSettingsStore?: AiSettingsStore;
	preferencesService?: PetPreferencesRepositoryService;
	preferencesOperations?: PetPreferencesOperations;
	installedAssetRegistry?: InstalledAssetRegistry;
	skillsClient?: PetSkillRegistryClient;
	getSuiteId(): string | undefined;
	getWorkspacePath(): string | undefined;
	sha256Hex?: (bytes: Uint8Array) => Promise<string>;
	createPackageInstanceId?: () => string;
	/** Shared install service (ZP-2026-0153); defaults to a submit-only instance. */
	installService?: PackageInstallService;
}

export interface InboxPreviewSummary {
	requestId: string;
	fingerprint: string;
	revision: number;
	suiteName: string;
	assetCount: number;
	routeCount: number;
	packageName: string | null;
	hasPersona: boolean;
	hasKnowledgeSkill: boolean;
	interactionOrigin: 'hatch-profile' | 'hatch-default' | null;
	interactionRoutes: readonly { token: string; actionGroupId: string | null }[];
}

type AppToolResult = Record<string, unknown>;

const webcryptoSha256Hex = async (bytes: Uint8Array): Promise<string> => {
	const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
	return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
};

function normalizeTauriBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}

function stablePackageOperationId(prefix: string, value: string): string {
	let hash = 0xcbf29ce484222325n;
	for (const byte of new TextEncoder().encode(value)) {
		hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
	}
	return `${prefix}-${hash.toString(16).padStart(16, '0')}`;
}

export function createAssistantAppToolExecutor(options: AssistantAppToolExecutorOptions) {
	const { client } = options;
	const sha256Hex = options.sha256Hex ?? webcryptoSha256Hex;
	const skillsClient = options.skillsClient ?? createTauriSkillRegistryClient();
	const bundles = new Map<string, PetSuitePackageBundle>();
	const handled = new Set<string>();
	const running = new Set<string>();
	// Confirm requests this host build can still operate (ZP-2026-0183);
	// anything else fails immediately so the waiting turn can finish.
	const CONFIRM_TOOLS = new Set(['pet_hatch_start', 'pet_hatch_retry', 'skill_run']);

	function preferences(): PetPreferences | null {
		return options.preferencesService?.getSnapshot() ?? null;
	}

	async function resolveTool(request: AssistantHostRequest, result: AppToolResult, targetSuiteId?: string): Promise<void> {
		if (handled.has(request.id)) return;
		handled.add(request.id);
		bundles.delete(request.id);
		const suiteId = request.target?.suiteId ?? targetSuiteId ?? options.getSuiteId();
		if (!suiteId) return;
		try {
			if (request.target) await client.resolveAppTool(suiteId, request.taskId, request.id, result, request.target);
			else await client.resolveAppTool(suiteId, request.taskId, request.id, result);
		} catch {
			// The task may have finished; the waiting state is cleaned up natively.
		}
	}

	async function claimHostedRequest(request: AssistantHostRequest): Promise<boolean> {
		if (!request.target) return true;
		try {
			await invoke('assistant_claim_hosted_app_tool', {
				suiteId: request.target.suiteId, taskId: request.taskId, requestId: request.id, target: request.target,
			});
			return true;
		} catch {
			return false;
		}
	}

	async function failTool(request: AssistantHostRequest, code: string, receipt?: boolean, targetSuiteId?: string): Promise<void> {
		if (receipt && request.requestId) {
			const suiteId = targetSuiteId ?? options.getSuiteId();
			if (suiteId) {
				try {
					await client.writeInboxStatus(suiteId, {
						requestId: request.requestId,
						status: 'failed',
						summary: `Tool ${request.tool} failed: ${code}`,
						errorCode: code,
					});
				} catch { /* Receipts are best-effort evidence. */ }
			}
		}
		await resolveTool(request, { ok: false, code }, targetSuiteId);
	}

	function payloadPath(request: AssistantHostRequest): string | null {
		const workspace = options.getWorkspacePath();
		const facts = request.inbox;
		if (!workspace || !facts || !request.requestId) return null;
		const name = facts.sourceKind === 'directory' ? 'package' : `payload.${facts.sourceKind}`;
		return `${workspace}/inbox/${request.requestId}/${name}`;
	}

	async function loadBundle(request: AssistantHostRequest): Promise<
		{ bundle: PetSuitePackageBundle } | { code: string }
	> {
		const path = payloadPath(request);
		const facts = request.inbox!;
		if (!path) return { code: 'request-not-found' };
		if (facts.sourceKind === 'directory') {
			try {
				const entries = await invoke<Array<{ path: string; bytes: ArrayBuffer | number[] }>>(
					'read_suite_package_directory',
					{ path },
				);
				const normalized: PetSuitePackageSourceEntries = {};
				for (const entry of entries) {
					normalized[entry.path] = normalizeTauriBytes(entry.bytes);
				}
				const bundle = createPetSuitePackageBundleFromEntries(normalized);
				if (!bundle) {
					return { code: diagnosePetSuitePackageBundleEntriesFailureReason(normalized) ?? 'invalid-manifest' };
				}
				return { bundle };
			} catch {
				return { code: 'payload-missing' };
			}
		}
		try {
			const bytes = normalizeTauriBytes(await invoke<ArrayBuffer | number[]>('read_suite_package_file', { path }));
			const digest = await sha256Hex(bytes);
			if (digest !== facts.payloadSha256) {
				return { code: 'payload-hash-mismatch' };
			}
			const bundle = await parsePetSuitePackageArchive(bytes);
			if (!bundle) {
				const manifestJson = await readPetSuitePackageArchiveManifestJson(bytes);
				const issue = manifestJson ? diagnosePetSuitePackageManifest(manifestJson) : null;
				return { code: mapManifestIssueToFailureReason(issue) ?? 'invalid-manifest' };
			}
			return { bundle };
		} catch {
			return { code: 'payload-missing' };
		}
	}

	const SCHEDULER_POOL_SENTINEL = 'scheduler.free-activity.pool';

	function bundleInteractionFacts(bundle: PetSuitePackageBundle): {
		interactionOrigin: 'hatch-profile' | 'hatch-default' | null;
		interactionRoutes: { token: string; actionGroupId: string | null }[];
	} {
		const routes = bundle.manifest.suite.actionRoutes?.routes ?? [];
		return {
			interactionOrigin: bundle.manifest.suite.interactionProfile?.origin ?? null,
			interactionRoutes: routes.slice(0, 16).map((route) => ({
				token: route.trigger.token,
				actionGroupId: route.selection.type === 'single'
					? route.selection.actionGroupId
					: route.selection.actionGroupIds.length > 1
						? SCHEDULER_POOL_SENTINEL
						: route.selection.actionGroupIds[0] ?? null,
			})),
		};
	}

	function bundleFacts(bundle: PetSuitePackageBundle, facts: AssistantInboxFacts) {
		const metadata = bundle.manifest.metadata;
		const routes = bundle.manifest.suite.actionRoutes;
		const routeCount = Array.isArray(routes?.routes) ? routes.routes.length : 0;
		const persona = bundle.manifest.suite.aiPersona ?? null;
		const knowledgeSkill = bundle.manifest.suite.knowledgeSkill ?? null;
		return {
			packageName: metadata.name,
			packageId: `sha256-${facts.payloadSha256.slice(0, 32)}`,
			author: metadata.author || null,
			version: metadata.version || null,
			assetCount: Object.keys(bundle.assets).length,
			routeCount,
			personaSummary: persona ? persona.identity.name : null,
			hasPersona: Boolean(persona),
			hasKnowledgeSkill: Boolean(knowledgeSkill),
		};
	}

	/** Runs the native host requests classified as automatic. */
	async function runAuto(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id) || !running.has(request.id)) return;
		try {
			if (!CONFIRM_TOOLS.has(request.tool) && !await claimHostedRequest(request)) return;
			if (request.tool === 'ai_connection_list') {
				const configurations = options.aiSettingsStore?.getConfigurations() ?? [];
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					connections: configurations.map((configuration) => ({
						connectionId: configuration.id,
						name: configuration.serviceName || configuration.modelId,
						provider: configuration.providerId,
						defaultModel: configuration.modelId,
						credentialPresent: Boolean(configuration.credentialRef),
						available: true,
						reason: null,
					})),
				});
				return;
			}
			if (request.tool === 'suite_activate') {
				await activateSuite(request);
				return;
			}
			if (request.tool === 'skills_set_external_discovery') {
				await setExternalDiscovery(request);
				return;
			}
			// ZP-2026-0183: native classifies these as auto when an approved
			// generation plan covers them or the bundled script identity checks out.
			if (request.tool === 'pet_hatch_start') {
				await executeHatchStart(request);
				return;
			}
			if (request.tool === 'pet_hatch_retry') {
				await executeHatchRetry(request);
				return;
			}
			if (request.tool === 'skill_run') {
				await executeSkillRun(request);
				return;
			}
			if (request.tool === 'suite_package_select') {
				await selectPackage(request);
				return;
			}
			if (request.tool === 'suite_package_inspect') {
				const outcome = await loadBundle(request);
				if ('code' in outcome) {
					await failTool(request, outcome.code, true);
					return;
				}
				bundles.set(request.id, outcome.bundle);
				const facts = bundleFacts(outcome.bundle, request.inbox!);
				const interaction = bundleInteractionFacts(outcome.bundle);
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					requestId: request.requestId,
					packageName: facts.packageName,
					packageId: facts.packageId,
					author: facts.author,
					version: facts.version,
					assetCount: facts.assetCount,
					routeCount: facts.routeCount,
					personaSummary: facts.personaSummary,
					interactionOrigin: interaction.interactionOrigin,
					interactionRoutes: interaction.interactionRoutes,
					warnings: [
						...(facts.hasPersona ? ['persona-requires-trust'] : []),
						...(facts.hasKnowledgeSkill ? ['knowledge-skill-requires-trust'] : []),
					],
				});
				return;
			}
			if (request.tool === 'suite_package_preview_install') {
				let bundle = bundles.get(request.id);
				if (!bundle) {
					const outcome = await loadBundle(request);
					if ('code' in outcome) {
						await failTool(request, outcome.code, true);
						return;
					}
					bundle = outcome.bundle;
					bundles.set(request.id, bundle);
				}
				const facts = bundleFacts(bundle, request.inbox!);
				const interaction = bundleInteractionFacts(bundle);
				const interactionProfile = bundle.manifest.suite.interactionProfile ?? null;
				const suiteName = facts.packageName || facts.packageId;
				const suiteId = options.getSuiteId();
				if (suiteId && request.requestId) {
					try {
						await client.writeInboxStatus(suiteId, {
							requestId: request.requestId,
							status: 'previewed',
							summary: `Previewed ${suiteName} (${facts.assetCount} assets)`,
						});
					} catch { /* Best-effort receipt. */ }
				}
				// Informational only (ADR 0010): no fingerprint and no install gate.
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					requestId: request.requestId,
					suiteId: null,
					suiteName,
					assetCount: facts.assetCount,
					routeCount: facts.routeCount,
					personaImported: true,
					knowledgeSkillImported: facts.hasKnowledgeSkill,
					interactionOrigin: interaction.interactionOrigin,
					interactionRoutes: interaction.interactionRoutes,
					risks: [
						'creates-a-new-suite',
						'active-pet-unchanged',
						...(interactionProfile === null
							? ['interaction-bindings-unknown']
							: interactionProfile.origin === 'hatch-default'
								? ['interaction-defaults-applied']
								: []),
						...(interactionProfile?.forbiddenStates?.length ? ['interaction-forbidden-states-unbound'] : []),
					],
				});
				return;
			}
			if (request.tool === 'suite_package_install') {
				await runInstall(request);
				return;
			}
			if (request.tool === 'suite_package_upgrade') {
				await runInstall(request, 'upgrade');
				return;
			}
			if (request.tool === 'suite_package_restore') {
				await runRestore(request);
				return;
			}
			await failTool(request, 'unsupported-tool');
		} catch (error) {
			await failTool(request, error instanceof Error && error.message === 'cancelled' ? 'cancelled' : 'host-error');
		}
	}

	/**
	 * Unified online install (ZP-2026-0153 / ADR 0010). The chat window only
	 * submits the app-owned job: validation, asset writes and the canonical
	 * commit run in the `main` executor, so closing this chat cannot cancel an
	 * accepted install. Never reports success before the job is committed.
	 */
	let installService = options.installService;
	function resolveInstallService(): PackageInstallService | undefined {
		if (installService) {
			return installService;
		}
		const service = options.preferencesService;
		if (!service) {
			return undefined;
		}
		installService = createPackageInstallService({
			client: createTauriInstallJobClient(),
			preferences: {
				getSnapshot: () => service.getSnapshot(),
				getRevision: () => service.getRevision(),
				reload: () => service.reload(),
			},
		});
		return installService;
	}

	async function runInstall(request: AssistantHostRequest, operationKind: 'install' | 'upgrade' = 'install'): Promise<void> {
		if (handled.has(request.id)) {
			return;
		}
		running.add(request.id);
		const service = resolveInstallService();
		if (!service) {
			await failTool(request, 'host-unavailable');
			return;
		}

		let operationId = request.inbox?.operationId;
		let expectedPackageSha256 = request.inbox?.payloadSha256;
		let path = payloadPath(request);
		if (!path) {
			const requestedPath = request.payloadPath;
			const suiteId = options.getSuiteId();
			const workspace = options.getWorkspacePath();
			if (!suiteId || !workspace || !requestedPath) {
				await failTool(request, 'invalid-arguments');
				return;
			}
			try {
				// A supplied path still enters the managed inbox first; that is
				// the delivery step, not an install confirmation.
				const delivery = await client.deliverInboxPayload(suiteId, requestedPath);
				request = { ...request, requestId: delivery.requestId };
				operationId = delivery.operationId;
				expectedPackageSha256 = delivery.payloadSha256;
				path = `${workspace}/inbox/${delivery.requestId}/${delivery.payload}`;
			} catch (error) {
				await failTool(request, typeof error === 'string' ? error : 'deliver-failed');
				return;
			}
		}
		if (operationKind === 'upgrade') {
			operationId = stablePackageOperationId('upgrade', request.id);
		}

		let outcome: PackageInstallOutcome;
		const expectedRevision = operationKind === 'upgrade'
			? request.inbox?.preferencesRevision ?? options.preferencesService?.getRevision() ?? undefined
			: undefined;
		if (operationKind === 'upgrade' && (!request.suiteId || expectedRevision === undefined || !/^[a-f0-9]{64}$/u.test(expectedPackageSha256 ?? ''))) {
			await failTool(request, 'invalid-arguments', true);
			return;
		}
		try {
			outcome = await service.submit(
				{ path },
				{
					origin: 'assistant',
					...(operationId ? { operationId } : {}),
					...(operationKind === 'upgrade' ? { operationKind, suiteId: request.suiteId!, expectedRevision: expectedRevision! } : {}),
				...(operationKind === 'upgrade' ? { expectedPayloadSha256: expectedPackageSha256 } : {}),
					waitMs: 15_000,
				},
			);
		} catch {
			await failTool(request, 'install-failed');
			return;
		}

		if (outcome.status === 'failed') {
			await failTool(request, outcome.reason, true);
			return;
		}

		const committed = outcome.status === 'committed' ? outcome : null;
		const suiteId = options.getSuiteId();
		if (committed && suiteId && request.requestId) {
			try {
				await client.writeInboxStatus(suiteId, {
					requestId: request.requestId,
					status: 'installed',
					summary: `Installed suite ${committed.suiteName} (${committed.assetCount} assets)`,
				});
			} catch { /* Best-effort receipt. */ }
		}

		await resolveTool(request, {
			ok: true,
			code: 'ok',
			operationId: outcome.job.operationId,
			...(operationKind !== 'install' ? { operationKind } : {}),
			requestId: request.requestId ?? null,
			status: committed ? 'committed' : 'pending',
			suiteId: committed ? committed.suiteId : null,
			suiteName: committed ? committed.suiteName : null,
			assetCount: committed ? committed.assetCount : null,
		});
	}

	async function runRestore(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id)) return;
		running.add(request.id);
		const service = resolveInstallService();
		const suiteId = request.suiteId;
		const snapshot = options.preferencesService?.readSnapshot();
		if (!service || !suiteId || !snapshot) {
			await failTool(request, 'host-unavailable');
			return;
		}
		if (!snapshot.preferences.suiteRecoverySlots[suiteId]) {
			await failTool(request, snapshot.preferences.suiteRecoveryCorruptSuiteIds.includes(suiteId)
				? 'recovery-slot-corrupt' : 'recovery-slot-unavailable');
			return;
		}
		const outcome = await service.submit({}, {
			origin: 'assistant',
			operationId: stablePackageOperationId('restore', request.id),
			operationKind: 'restore',
			suiteId,
			expectedRevision: snapshot.revision,
			waitMs: 15_000,
		});
		if (outcome.status === 'failed') {
			await failTool(request, outcome.reason);
			return;
		}
		const committed = outcome.status === 'committed' ? outcome : null;
		await resolveTool(request, {
			ok: true,
			code: 'ok',
			operationId: outcome.job.operationId,
			operationKind: 'restore',
			requestId: null,
			status: committed ? 'committed' : 'pending',
			suiteId: committed ? committed.suiteId : null,
			suiteName: committed ? committed.suiteName : null,
			assetCount: committed ? committed.assetCount : null,
		});
	}

	async function selectPackage(request: AssistantHostRequest): Promise<void> {
		const suiteId = options.getSuiteId();
		if (!suiteId) {
			await failTool(request, 'host-unavailable');
			return;
		}
		let path = request.payloadPath;
		if (!path) {
			try {
				const picked = request.sourceKind === 'directory'
					? await openFileDialog({ multiple: false, directory: true })
					: await openFileDialog({ multiple: false, filters: [{ name: 'z-pet package', extensions: ['zpet', 'zip'] }] });
				if (typeof picked !== 'string' || !picked.trim()) {
					await failTool(request, 'user-declined');
					return;
				}
				path = picked;
			} catch {
				await failTool(request, 'selection-failed');
				return;
			}
		}
		try {
			const delivery = await client.deliverInboxPayload(suiteId, path);
			await resolveTool(request, {
				ok: true,
				code: 'ok',
				requestId: delivery.requestId,
				sourceKind: delivery.sourceKind,
				payloadBytes: delivery.payloadBytes,
				payloadSha256: delivery.payloadSha256,
			});
		} catch (error) {
			const code = typeof error === 'string' ? error : 'deliver-failed';
			await failTool(request, code);
		}
	}

	/**
	 * Switches the active suite on an explicit chat instruction (ZP-2026-0183).
	 * The model activates only a uniquely named suite; the card is gone, so the
	 * host executes directly and reports the real outcome.
	 */
	async function activateSuite(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id)) return;
		running.add(request.id);
		const target = request.suiteId;
		if (!target || !options.preferencesOperations) {
			await failTool(request, 'host-unavailable');
			return;
		}
		const snapshot = preferences();
		if (!snapshot?.suiteLibrary.suites.some((suite) => suite.id === target)) {
			await failTool(request, 'suite-not-found');
			return;
		}
		const originSuiteId = snapshot.suiteLibrary.activeSuiteId;
		const previousSuiteId = snapshot.suiteLibrary.activeSuiteId;
		let outcome;
		try {
			outcome = await options.preferencesOperations.setActiveSuiteId(target, { initiatingTaskId: request.taskId });
		} catch (error) {
			const code = typeof error === 'object' && error !== null && 'phase' in error
				? `suite-handoff-${String((error as { phase: unknown }).phase)}-failed`
				: 'activate-failed';
			await failTool(request, code, false, originSuiteId);
			return;
		}
		if (outcome.status === 'committed' || outcome.status === 'unchanged') {
			await resolveTool(request, {
				ok: true,
				code: 'ok',
				suiteId: target,
				previousSuiteId,
			}, originSuiteId);
			return;
		}
		await failTool(request, outcome.status === 'conflict' ? 'revision-conflict' : 'activate-failed', false, originSuiteId);
	}

	/** Applies an explicit external-skill-source instruction directly (ZP-2026-0183). */
	async function setExternalDiscovery(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id)) return;
		running.add(request.id);
		const enabled = request.enabled;
		if (typeof enabled !== 'boolean') {
			await failTool(request, 'invalid-arguments');
			return;
		}
		try {
			const ack = await skillsClient.setExternalDiscovery(enabled);
			if (!ack) {
				await failTool(request, 'skill-set-failed');
				return;
			}
			await resolveTool(request, { ok: true, code: 'ok', externalDiscovery: ack.externalDiscovery });
		} catch (error) {
			const code = typeof error === 'string' ? error : 'skill-set-failed';
			await failTool(request, code);
		}
	}

	/**
	 * Executes a confirmed or auto-qualified skill_run request (ZP-2026-0158 B).
	 * Native owns the snapshot, runtime supervision and the pending-host
	 * resolution; this call only triggers execution and returns the receipt.
	 */
	async function executeSkillRun(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id)) return;
		running.add(request.id);
		const suiteId = request.target?.suiteId ?? options.getSuiteId();
		if (!suiteId) {
			await failTool(request, 'host-unavailable');
			return;
		}
		try {
			await invoke('assistant_skill_run_execute', {
				suiteId,
				taskId: request.taskId,
				requestId: request.id,
				...(request.target ? { target: request.target } : {}),
			});
			handled.add(request.id);
		} catch (error) {
			const code = typeof error === 'string' ? error : 'skill-run-failed';
			await failTool(request, code);
		}
	}

	async function executeHatchRetry(request: AssistantHostRequest): Promise<void> {
		// `observe` already marks every request running; only a resolved
		// request may not run again.
		if (handled.has(request.id)) return;
		running.add(request.id);
		if (!await claimHostedRequest(request)) return;
		const taskId = request.hatchTaskId;
		const retryKind = request.hatchRetryKind;
		if (!taskId || !retryKind || (retryKind === 'retry-slot' || retryKind === 'resume-submission') !== Boolean(request.hatchSlotId)) {
			await failTool(request, 'invalid-arguments'); return;
		}
		try {
			await invoke('hatch_task_retry', { taskId, retryKind, ...(request.hatchSlotId ? { slotId: request.hatchSlotId } : {}) });
			const started = await invoke<Record<string, unknown>>('hatch_task_start_pipeline', { taskId });
			await resolveTool(request, { ok: true, code: 'ok', taskId,
				status: typeof started.status === 'string' ? started.status : 'unknown',
				phase: typeof started.phase === 'string' ? started.phase : 'unknown',
				petName: typeof started.petName === 'string' ? started.petName : '桌宠',
			});
		} catch (error) { await failTool(request, typeof error === 'string' ? error : 'hatch-command-failed'); }
	}

	async function executeHatchStart(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id)) return;
		running.add(request.id);
		if (request.generationPlan) {
			const suiteId = request.target?.suiteId ?? options.getSuiteId();
			if (!suiteId) { await failTool(request, 'host-unavailable'); return; }
			try {
				await invoke('assistant_hatch_start_execute', {
					suiteId, taskId: request.taskId, requestId: request.id, ...(request.target ? { target: request.target } : {}),
				});
				handled.add(request.id);
			} catch (error) {
				await failTool(request, typeof error === 'string' ? error : 'hatch-command-failed');
			}
			return;
		}
		if (!await claimHostedRequest(request)) return;
		const petName = request.petName;
		const referencePath = request.referencePath;
		if (!petName || (!referencePath && !request.generationPlan)) {
			await failTool(request, 'invalid-arguments');
			return;
		}
		const displayName = referencePath?.split(/[\\/]/).pop() ?? 'reference';
		try {
			const createRequest = {
				profileId: 'neutral-minimal',
				petName,
				...(request.description ? { description: request.description } : {}),
				...(request.style ? { style: request.style } : {}),
				...(request.idleMotionStyle ? { idleMotionStyle: request.idleMotionStyle } : {}),
				...(request.interactionProfile ? { interactionProfile: request.interactionProfile } : {}),
				...(request.actionPlan ? { actionPlan: request.actionPlan } : {}),
				...(request.generationPlan ? { generationPlan: request.generationPlan } : {}),
				...(referencePath ? { reference: { kind: 'image' as const, sourcePath: referencePath, displayName } } : {}),
			};
			const created = await invoke<Record<string, unknown>>('hatch_task_create', { request: createRequest });
			const taskId = typeof created.taskId === 'string' ? created.taskId : undefined;
			if (!taskId) {
				await failTool(request, 'hatch-command-failed');
				return;
			}
			const started = await invoke<Record<string, unknown>>('hatch_task_start_pipeline', { taskId });
			await resolveTool(request, {
				ok: true,
				code: 'ok',
				taskId,
				status: typeof started.status === 'string' ? started.status : 'unknown',
				phase: typeof started.phase === 'string' ? started.phase : 'unknown',
				petName: typeof started.petName === 'string' ? started.petName : petName,
			});
		} catch (error) {
			const code = typeof error === 'string' ? error : 'hatch-command-failed';
			await failTool(request, code);
		}
	}

	return {
		/** Marks a host request as observed; auto requests execute immediately. */
		observe(request: AssistantHostRequest): void {
			if (handled.has(request.id) || running.has(request.id)) return;
			running.add(request.id);
			if (request.kind === 'auto') {
				void runAuto(request);
				return;
			}
			// A confirm request this build cannot operate fails immediately, so
			// the turn ends with a readable reason instead of a dead placeholder.
			if (!CONFIRM_TOOLS.has(request.tool)) void failTool(request, 'unsupported-tool');
		},
		isHandled(request: AssistantHostRequest): boolean {
			return handled.has(request.id);
		},
		async decline(request: AssistantHostRequest): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			const suiteId = options.getSuiteId();
			if (suiteId && request.requestId) {
				try {
					await client.writeInboxStatus(suiteId, {
						requestId: request.requestId,
						status: 'rejected',
						summary: `User declined ${request.tool}`,
					});
				} catch { /* Best-effort receipt. */ }
			}
			await resolveTool(request, { ok: false, code: 'user-declined' });
		},
		suiteNameOf(suiteId: string | undefined): string | undefined {
			if (!suiteId) return undefined;
			return preferences()?.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.name;
		},
		activeSuiteId(): string | undefined {
			return preferences()?.suiteLibrary.activeSuiteId;
		},
		/** Unified online install; see runInstall above. */
		runInstall,
		/**
		 * Starts a hatch generation task after the user confirmed the card.
		 * Reuses the existing hatch task facade commands; the model only ever
		 * sees the opaque taskId and the low-sensitive snapshot projection.
		 */
		async runHatchRetry(request: AssistantHostRequest): Promise<void> {
			await executeHatchRetry(request);
		},
		async runHatchStart(request: AssistantHostRequest): Promise<void> {
			await executeHatchStart(request);
		},
		async runSkillRun(request: AssistantHostRequest): Promise<void> {
			await executeSkillRun(request);
		},
	};
}

export type AssistantAppToolExecutor = ReturnType<typeof createAssistantAppToolExecutor>;
