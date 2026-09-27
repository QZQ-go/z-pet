import { invoke } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import type { AssistantAppToolClient, AssistantHostRequest, AssistantInboxFacts } from './assistant-client';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { createTauriSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { createTauriAppDataAssetStoreDriver } from '../asset-store/pet-tauri-app-data-asset-store';
import { loadAppDataAssetStoreIndex } from '../asset-store/pet-app-data-asset-store';
import { buildInstalledUserAssetRegistry } from '../asset-store/pet-installed-asset-store';
import type { PetPreferences } from '../state/pet-preferences';
import {
	createPetSuitePackageBundleFromEntries,
	type PetSuitePackageSourceEntries,
} from '../suite/pet-suite-package-source';
import { parsePetSuitePackageArchive, readPetSuitePackageArchiveManifestJson } from '../suite/pet-suite-package-archive';
import {
	diagnosePetSuitePackageBundleEntriesFailureReason,
	importPetSuitePackageBundleWithResult,
	mapManifestIssueToFailureReason,
} from '../suite/pet-suite-package-import';
import { diagnosePetSuitePackageManifest } from '../suite/pet-suite-package-manifest';
import type { PetSuitePackageBundle } from '../suite/pet-suite-package-bundle';
import { createNextImportedSuiteId } from '../state/pet-preferences-suite-library';
import {
	beginImportTransaction,
	finishImportTransaction,
	markImportAssetsInstalled,
	markImportPreferencesCommitted,
} from '../state/pet-preferences-imports-journal';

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

export function createAssistantAppToolExecutor(options: AssistantAppToolExecutorOptions) {
	const { client } = options;
	const sha256Hex = options.sha256Hex ?? webcryptoSha256Hex;
	const skillsClient = options.skillsClient ?? createTauriSkillRegistryClient();
	const driver = createTauriAppDataAssetStoreDriver();
	const bundles = new Map<string, PetSuitePackageBundle>();
	const previews = new Map<string, InboxPreviewSummary>();
	const handled = new Set<string>();
	const running = new Set<string>();

	function preferences(): PetPreferences | null {
		return options.preferencesService?.getSnapshot() ?? null;
	}

	async function resolveTool(request: AssistantHostRequest, result: AppToolResult): Promise<void> {
		if (handled.has(request.id)) return;
		handled.add(request.id);
		bundles.delete(request.id);
		const suiteId = options.getSuiteId();
		if (!suiteId) return;
		try {
			await client.resolveAppTool(suiteId, request.taskId, request.id, result);
		} catch {
			// The task may have finished; the waiting state is cleaned up natively.
		}
	}

	async function failTool(request: AssistantHostRequest, code: string, receipt?: boolean): Promise<void> {
		if (receipt && request.requestId) {
			const suiteId = options.getSuiteId();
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
		await resolveTool(request, { ok: false, code });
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
			author: metadata.author,
			version: metadata.version || null,
			assetCount: Object.keys(bundle.assets).length,
			routeCount,
			personaSummary: persona ? persona.identity.name : null,
			hasPersona: Boolean(persona),
			hasKnowledgeSkill: Boolean(knowledgeSkill),
		};
	}

	/** Auto tools: connection list, package inspect and install preview. */
	async function runAuto(request: AssistantHostRequest): Promise<void> {
		if (handled.has(request.id) || !running.has(request.id)) return;
		try {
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
				const snapshot = preferences();
				const facts = bundleFacts(bundle, request.inbox!);
				const interaction = bundleInteractionFacts(bundle);
				const interactionProfile = bundle.manifest.suite.interactionProfile ?? null;
				const suiteName = facts.packageName || facts.packageId;
				const plannedSuiteId = snapshot
					? createNextImportedSuiteId(snapshot.suiteLibrary.suites)
					: facts.packageId;
				const revision = request.inbox?.preferencesRevision
					?? options.preferencesService?.getRevision()
					?? 0;
				const fingerprint = await sha256Hex(new TextEncoder().encode(
					`${request.inbox!.payloadSha256}|${request.requestId}|${request.inbox!.operationId}|${revision}|${plannedSuiteId}`,
				));
				const summary: InboxPreviewSummary = {
					requestId: request.requestId!,
					fingerprint,
					revision,
					suiteName,
					assetCount: facts.assetCount,
					routeCount: facts.routeCount,
					packageName: facts.packageName,
					hasPersona: facts.hasPersona,
					hasKnowledgeSkill: facts.hasKnowledgeSkill,
					interactionOrigin: interaction.interactionOrigin,
					interactionRoutes: interaction.interactionRoutes,
				};
				previews.set(request.requestId!, summary);
				const suiteId = options.getSuiteId();
				if (suiteId && request.requestId) {
					try {
						await client.writeInboxStatus(suiteId, {
							requestId: request.requestId,
							status: 'previewed',
							summary: `Previewed ${suiteName} (${facts.assetCount} assets)`,
							previewFingerprint: fingerprint,
						});
					} catch { /* Best-effort receipt. */ }
				}
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					requestId: request.requestId,
					suiteId: plannedSuiteId,
					suiteName,
					assetCount: facts.assetCount,
					routeCount: facts.routeCount,
					personaImported: false,
					knowledgeSkillImported: false,
					interactionOrigin: interaction.interactionOrigin,
					interactionRoutes: interaction.interactionRoutes,
					risks: [
						'creates-a-new-suite',
						'active-pet-unchanged',
						...(facts.hasPersona ? ['persona-not-imported-by-default'] : []),
						...(facts.hasKnowledgeSkill ? ['knowledge-skill-not-imported-by-default'] : []),
						...(interactionProfile === null
							? ['interaction-bindings-unknown']
							: interactionProfile.origin === 'hatch-default'
								? ['interaction-defaults-applied']
								: []),
						...(interactionProfile?.forbiddenStates?.length ? ['interaction-forbidden-states-unbound'] : []),
					],
					previewFingerprint: fingerprint,
				});
				return;
			}
			await failTool(request, 'unsupported-tool');
		} catch (error) {
			await failTool(request, error instanceof Error && error.message === 'cancelled' ? 'cancelled' : 'host-error');
		}
	}

	async function deliver(path: string, request: AssistantHostRequest): Promise<void> {
		const suiteId = options.getSuiteId();
		if (!suiteId) {
			await failTool(request, 'host-unavailable');
			return;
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

	return {
		/** Marks a host request as observed; auto requests execute immediately. */
		observe(request: AssistantHostRequest): void {
			if (handled.has(request.id) || running.has(request.id)) return;
			running.add(request.id);
			if (request.kind === 'auto') void runAuto(request);
		},
		isHandled(request: AssistantHostRequest): boolean {
			return handled.has(request.id);
		},
		async selectWithPicker(request: AssistantHostRequest, kind: 'file' | 'directory'): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			try {
				const picked = kind === 'directory'
					? await openFileDialog({ multiple: false, directory: true })
					: await openFileDialog({
						multiple: false,
						filters: [{ name: 'z-pet package', extensions: ['zpet', 'zip'] }],
					});
				if (typeof picked !== 'string' || !picked.trim()) {
					await resolveTool(request, { ok: false, code: 'user-declined' });
					return;
				}
				await deliver(picked, request);
			} catch {
				await failTool(request, 'selection-failed');
			}
		},
		async deliverRequestedPath(request: AssistantHostRequest): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			const path = request.payloadPath;
			if (!path) {
				await failTool(request, 'invalid-arguments');
				return;
			}
			await deliver(path, request);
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
		previewSummary(requestId: string | undefined): InboxPreviewSummary | undefined {
			return requestId ? previews.get(requestId) : undefined;
		},
		suiteNameOf(suiteId: string | undefined): string | undefined {
			if (!suiteId) return undefined;
			return preferences()?.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.name;
		},
		activeSuiteId(): string | undefined {
			return preferences()?.suiteLibrary.activeSuiteId;
		},
		/** Installs a previewed package after the user confirmed the host card. */
		async runInstall(request: AssistantHostRequest, confirm: {
			trustPersona: boolean;
			trustKnowledgeSkill: boolean;
		}): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			const suiteId = options.getSuiteId();
			const facts = request.inbox;
			const preview = request.requestId ? previews.get(request.requestId) : undefined;
			if (!suiteId || !facts || !request.requestId) {
				await failTool(request, 'request-not-found');
				return;
			}
			if (!preview) {
				await failTool(request, 'preview-required', true);
				return;
			}
			if (request.previewFingerprint && request.previewFingerprint !== preview.fingerprint) {
				await failTool(request, 'preview-mismatch', true);
				return;
			}
			const currentRevision = facts.preferencesRevision ?? options.preferencesService?.getRevision() ?? 0;
			if (currentRevision !== preview.revision) {
				await failTool(request, 'preview-expired', true);
				return;
			}
			const snapshot = preferences();
			if (!snapshot || !options.preferencesOperations) {
				await failTool(request, 'preferences-unavailable', true);
				return;
			}
			let bundle = bundles.get(request.id);
			if (!bundle) {
				const outcome = await loadBundle(request);
				if ('code' in outcome) {
					await failTool(request, outcome.code, true);
					return;
				}
				bundle = outcome.bundle;
			}
			const transactionId = `inbox-${request.requestId}`;
			const journal = async (action: () => Promise<void>): Promise<void> => {
				try { await action(); } catch { /* Journal is best-effort evidence. */ }
			};
			await journal(() => beginImportTransaction({
				transactionId,
				operationId: facts.operationId,
				kind: 'suite-import',
				packageIds: [],
			}));
			const packageInstanceId = options.createPackageInstanceId?.() ?? `inbox-${facts.payloadSha256.slice(0, 16)}`;
			try {
				const importResult = await importPetSuitePackageBundleWithResult(snapshot, bundle, driver, {
					sourceKind: facts.sourceKind,
					trustImportedPersona: confirm.trustPersona,
					trustImportedKnowledgeSkill: confirm.trustKnowledgeSkill,
					createPackageInstanceId: () => packageInstanceId,
				});
				if (importResult.status !== 'imported') {
					await failTool(request, importResult.reason ?? 'install-failed', true);
					await journal(() => finishImportTransaction(transactionId));
					return;
				}
				const imported = importResult.preferences.suiteLibrary.suites.find(
					(suite) => suite.id === importResult.importedSuiteId,
				);
				if (!imported) {
					await failTool(request, 'install-failed', true);
					await journal(() => finishImportTransaction(transactionId));
					return;
				}
				const assetIndex = await loadAppDataAssetStoreIndex(driver);
				const installedAssetIds = [
					...new Set(
						assetIndex.assets
							.map((asset) => (asset.packageId === packageInstanceId ? asset.assetId : null))
							.filter((assetId): assetId is string => Boolean(assetId)),
					),
				];
				await journal(() => markImportAssetsInstalled(transactionId, installedAssetIds));
				const outcome = await options.preferencesOperations.appendImportedSuite(imported, {
					operationId: facts.operationId,
				});
				if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
					await failTool(request, outcome.status === 'conflict' ? 'revision-conflict' : 'storage-failure', true);
					await journal(() => finishImportTransaction(transactionId));
					return;
				}
				await journal(() => markImportPreferencesCommitted(transactionId));
				await journal(() => finishImportTransaction(transactionId));
				if (options.installedAssetRegistry) {
					Object.assign(options.installedAssetRegistry, buildInstalledUserAssetRegistry(assetIndex));
				}
				try {
					await client.writeInboxStatus(suiteId, {
						requestId: request.requestId!,
						status: 'installed',
						summary: `Installed suite ${imported.name} (${importResult.summary.assetCount} assets)`,
						previewFingerprint: preview.fingerprint,
					});
				} catch { /* Best-effort receipt. */ }
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					requestId: request.requestId,
					suiteId: importResult.importedSuiteId,
					suiteName: imported.name,
					assetCount: importResult.summary.assetCount,
				});
			} catch {
				await failTool(request, 'install-failed', true);
				await journal(() => finishImportTransaction(transactionId));
			}
		},
		/** Switches the active suite after the user confirmed the host card. */
		async runActivate(request: AssistantHostRequest): Promise<void> {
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
			const previousSuiteId = snapshot.suiteLibrary.activeSuiteId;
			const outcome = await options.preferencesOperations.setActiveSuiteId(target);
			if (outcome.status === 'committed' || outcome.status === 'unchanged') {
				await resolveTool(request, {
					ok: true,
					code: 'ok',
					suiteId: target,
					previousSuiteId,
				});
				return;
			}
			await failTool(request, outcome.status === 'conflict' ? 'revision-conflict' : 'activate-failed');
		},
		/** Applies a skill invocation change after the user confirmed the card. */
		async runSkillInvocation(request: AssistantHostRequest): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			const suiteId = options.getSuiteId();
			const skillId = request.skillId;
			const invocation = request.invocation;
			if (!suiteId || !skillId || !invocation) {
				await failTool(request, 'invalid-arguments');
				return;
			}
			try {
				const ack = await skillsClient.setInvocation(suiteId, skillId, invocation as 'off' | 'explicit' | 'auto');
				if (!ack) {
					await failTool(request, 'skill-set-failed');
					return;
				}
				await resolveTool(request, { ok: true, code: 'ok', skillId: ack.skillId, invocation: ack.invocation });
			} catch (error) {
				const code = typeof error === 'string' ? error : 'skill-set-failed';
				await failTool(request, code);
			}
		},
		/** Toggles the external skill source policy after the user confirmed the card. */
		async runSkillExternalDiscovery(request: AssistantHostRequest): Promise<void> {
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
		},
		/**
		 * Starts a hatch generation task after the user confirmed the card.
		 * Reuses the existing hatch task facade commands; the model only ever
		 * sees the opaque taskId and the low-sensitive snapshot projection.
		 */
		async runHatchStart(request: AssistantHostRequest): Promise<void> {
			if (handled.has(request.id)) return;
			running.add(request.id);
			const petName = request.petName;
			const referencePath = request.referencePath;
			if (!petName || !referencePath) {
				await failTool(request, 'invalid-arguments');
				return;
			}
			const displayName = referencePath.split(/[\\/]/).pop() ?? 'reference';
			try {
				const createRequest = {
					profileId: 'single-image-suite',
					petName,
					...(request.description ? { description: request.description } : {}),
					...(request.style ? { style: request.style } : {}),
					...(request.interactionProfile ? { interactionProfile: request.interactionProfile } : {}),
					reference: {
						kind: 'image' as const,
						sourcePath: referencePath,
						displayName,
					},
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
		},
	};
}

export type AssistantAppToolExecutor = ReturnType<typeof createAssistantAppToolExecutor>;
