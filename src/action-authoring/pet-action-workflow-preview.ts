import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createPetRuntimeProjection } from '../pet-app/runtime-projection';
import { createActionPreviewSession, type ActionPreviewRequest } from '../runtime/action-preview-session';
import { DEFAULT_PET_SCHEDULER_CONFIG, type PetRuntimePlaybackEvent } from '../runtime/pet-runtime-contract';
import type { PetPerformanceProfile } from '../runtime/pet-performance-profile';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import { applySavedAppearanceSources } from '../state/pet-appearance-preferences';
import { projectPetActionEditorInputsFromActionGroupsV2 } from '../suite/pet-action-group-v2';
import { createPetRuntimeMaterialSelector } from '../runtime/pet-runtime-material-selector';
import { isPetClickSource } from '../runtime/pet-feedback-target';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import {
	resolveActionGroupAssetSources,
	resolveActionGroupMaterialPoolSources,
	resolveSuiteAppearanceSources,
} from '../suite/pet-suite-asset-resolver';
import type { PetSuite } from '../suite/pet-suite-model';
import { resolveSuiteAvatarIdleSource } from '../suite/resolve-suite-avatar-src';
import { createBuiltinPetSuite } from '../suite/pet-system-suite-template';
import { DEFAULT_PET_TRIGGER_BINDINGS, sanitizePetTriggerBindings } from '../suite/pet-trigger-bindings';
import { clonePetActionDescriptions, clonePetActionLines, petActionClipDurationMs, type PetActionLine } from '../suite/pet-action-lines';
import {
	createPetActionOrchestrationWorkflowViewModel,
	SCHEDULER_POOL_TRIGGER_ID,
	type PetActionWorkflowActionGroup,
	type PetActionWorkflowChain,
} from './pet-action-orchestration-workflow-view-model';
import { createPreviewCaption } from './pet-action-preview-caption';
import type { PreviewBubbleEdit } from './pet-action-preview-bubble';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';

export function createActionWorkflowPreviewData(
	suite: PetSuite = createBuiltinPetSuite(),
	installedAssetRegistry: InstalledAssetRegistry = {},
	performanceProfile?: PetPerformanceProfile,
	options: { idleMotionStyle?: PetIdleMotionStyle; petScale?: number } = {},
) {
	const appearanceSources = resolveSuiteAppearanceSources({
		appearanceRefs: suite.appearanceRefs,
		appearanceSources: suite.appearanceSources,
		installedAssetRegistry,
	});
	if (suite.clips && !suite.appearanceRefs.idle && !appearanceSources.idle) {
		const idle = resolveSuiteAvatarIdleSource(suite, installedAssetRegistry);
		if (idle) appearanceSources.idle = idle.src;
	}
	const actionGroups = resolveActionGroupAssetSources(suite.actionGroups ?? [], installedAssetRegistry);
	const createdActionGroups = resolveActionGroupAssetSources(suite.createdActionGroups, installedAssetRegistry);
	// Explicit pools need the stable V2 binding ids. Preserve the original
	// slot renderer for single portraits and in-memory example overrides.
	const canonicalPools = new Map(projectPetActionEditorInputsFromActionGroupsV2(suite.actionGroupsV2)
		?.actionGroupMaterialPools.map(pool => [pool.actionGroupId, pool]));
	const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
		suite.actionGroupMaterialPools?.map(pool => canonicalPools.get(pool.actionGroupId) ?? pool) ?? [],
		installedAssetRegistry,
	);
	const triggerBindings = sanitizePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);
	const inputs = {
		...suite,
		suiteId: suite.id,
		installedAssetRegistry,
		actionGroups,
		createdActionGroups,
		appearanceSources,
		actionGroupMaterialPools,
		triggerBindings,
	};
	const model = createDesktopPetActionEditorModel({
		...inputs,
		actionGroupSettings: suite.actionEditorActionGroupSettings,
	});
	const viewModel = createPetActionOrchestrationWorkflowViewModel({
		suiteName: suite.name,
		model,
		triggerBindings,
		actionRoutes: suite.actionRoutes,
		speechPose: suite.speechPose,
	});
	const canonicalGroups = new Map((suite.actionGroupsV2?.groups ?? []).map(group => [group.id, group]));
	for (const stateGroup of viewModel.stateGroups) {
		for (const action of stateGroup.actions) {
			const canonical = canonicalGroups.get(action.id);
			if (!canonical) continue;
			// Built-in editor help is not an authored public description.
			action.description = canonical.display.description ?? '';
			action.lines = clonePetActionLines(canonical.lines) ?? [];
			action.descriptions = clonePetActionDescriptions(canonical.descriptions) ?? [];
			const pool = model.actionGroups.find(group => group.id === action.id)?.materialPool;
			const materials = canonical.visual.materialPool.materials;
			action.lineMaterials = materials.map((material, index) => {
				const resolved = pool?.usesLegacySingleMaterial && materials.length === 1
					? pool.materials[0] : pool?.materials.find(candidate => candidate.id === material.id);
				return {
					id: material.id,
					runtimeId: resolved?.id ?? material.id,
					label: material.label || resolved?.label || `素材 ${index + 1}`,
					enabled: material.enabled && !!resolved?.src,
					clipId: material.clipRef?.id,
					clipEnabled: material.clipRef?.enabled,
				};
			});
		}
	}
	return {
		performanceProfile,
		petScale: options.petScale,
		// The bundled pet keeps its idle motion choice in the profile, not in the suite record.
		idleMotionStyle: options.idleMotionStyle ?? suite.idleMotionStyle,
		schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
		appearance: applySavedAppearanceSources(createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES), appearanceSources),
		projection: createPetRuntimeProjection(inputs),
		viewModel,
	};
}

/** A material trial pins the exact candidate within the draft's compiled group.
 * It never enters the canvas route queue or the desktop scheduler. */
export function mountActionMaterialPreview(
	host: HTMLElement,
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	target: { actionGroupId: string; materialId: string; clipId?: string },
	onPlaybackEvent: (event: PetRuntimePlaybackEvent) => void,
	onError: (message: string) => void,
	getLines?: () => readonly PetActionLine[],
	bubbleEdit?: (index: number) => PreviewBubbleEdit | undefined,
) {
	const caption = createPreviewCaption(host, data.petScale, bubbleEdit);
	const action = data.viewModel.stateGroups.flatMap(group => group.actions)
		.find(group => group.id === target.actionGroupId);
	const material = action?.lineMaterials?.find(candidate => candidate.id === target.materialId);
	const slot = data.projection.runtimeActionGroups.find(group => group.id === target.actionGroupId)?.slot;
	const trigger = slot === 'feedback-head-pat'
		? action?.triggerTokens.find(isPetClickSource) ?? 'pet-click.head'
		: 'scheduler.free-activity';
	const source = () => ({
		trigger,
		touch: 'single',
		materialId: target.materialId,
		lines: getLines?.() ?? action?.lines ?? [],
	} as const);
	const session = createActionPreviewSession({
		host,
		appearance: data.appearance,
		projection: data.projection,
		performanceProfile: data.performanceProfile,
		idleMotionStyle: data.idleMotionStyle,
		label: `${data.viewModel.suiteName}素材试演`,
		onPlaybackEvent(event) {
			caption.handle(event, event.type === 'visible' ? source() : undefined);
			onPlaybackEvent(event);
		},
		onStateChange(next) {
			if (next.phase === 'error') onError(next.message ?? '素材试演失败');
		},
	});
	return {
		play(presentation: 'clip' | 'static', startAtMs?: number) {
			session.play({
				id: JSON.stringify([target.actionGroupId, target.materialId, presentation, target.clipId]),
				actionGroupId: target.actionGroupId,
				materialId: material?.runtimeId ?? target.materialId,
				presentation,
				...(presentation === 'clip' ? { clipId: target.clipId, playbackMode: 'once', startAtMs } : {}),
				loopHold: 'group-duration',
			});
		},
		stop() { caption.clear(); session.stop(); },
		seek: session.seek,
		pause: session.pause,
		resume: session.resume,
		isPaused: session.isPaused,
		cancelBubbleDrag: caption.cancelBubbleDrag,
		refreshLines() { caption.refreshLines(source()); },
		destroy() { caption.clear(); session.destroy(); },
	};
}

export type WorkflowPreviewPhase = 'idle' | 'trigger' | 'action' | 'hold' | 'fallback' | 'error';

export interface WorkflowPreviewState {
	phase: WorkflowPreviewPhase;
	chain: PetActionWorkflowChain | null;
	clipDurationMs?: number;
	lastChain: PetActionWorkflowChain | null;
	message: string | null;
}

export const WORKFLOW_PREVIEW_PHASE_LABELS: Record<WorkflowPreviewPhase, string> = {
	idle: '静息', trigger: '翻牌入场', action: '动作执行', hold: '姿态保持', fallback: '回到静息', error: '试演失败',
};

interface WorkflowPreviewRequest extends ActionPreviewRequest {
	chain: PetActionWorkflowChain;
	line?: PetActionLine;
}

function previewLineSource(request: WorkflowPreviewRequest | null, runtimeId: string) {
	if (!request) return;
	const { chain: { trigger, action }, line } = request;
	const token = line?.trigger ?? (trigger.id === SCHEDULER_POOL_TRIGGER_ID ? 'scheduler.free-activity' : trigger.token);
	if (token !== 'pet-click.head' && token !== 'pet-click.body' && token !== 'scheduler.free-activity') return;
	const material = action.lineMaterials?.find(candidate => candidate.runtimeId === runtimeId);
	return {
		trigger: token,
		materialId: material?.id ?? runtimeId,
		touch: line && 'text' in line ? line.touch : 'single',
		// Explicit single-line trials bypass alternative draws. A clip that
		// falls back to its portrait may still have a separate static line.
		lines: line && 'text' in line ? [line] : action.lines ?? [],
	} as const;
}

export function mountActionWorkflowPreview(
	host: HTMLElement,
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	onChange: (state: WorkflowPreviewState) => void,
) {
	const caption = createPreviewCaption(host, data.petScale);
	const selectMaterial = createPetRuntimeMaterialSelector(Math.random);
	let request: WorkflowPreviewRequest | null = null;
	let captionsEnabled = true;
	const session = createActionPreviewSession<WorkflowPreviewRequest>({
		host,
		appearance: data.appearance,
		projection: data.projection,
		performanceProfile: data.performanceProfile,
		idleMotionStyle: data.idleMotionStyle,
		label: `${data.viewModel.suiteName}试演`,
		isRequestPlayable: (request) => request.chain.trigger.bound || Boolean(request.chain.previewOnly),
		messages: {
			unavailable: '该线路没有可用动作素材',
			dispatchRejected: '该动作暂时无法试演',
			dispatchFailed: '动作试演失败',
			imageError: '素材加载失败',
		},
		resolveActionGroup(trial, group) {
			if (!trial.line || !trial.materialId) return group;
			const pool = group.materialPool;
			const item = pool.materials.find(candidate => candidate.id === trial.materialId);
			if (!item?.src || (item.enabled && (!trial.clipId || item.clipRef?.enabled))) return group;
			// Explicit author trials can inspect disabled bindings locally.
			const material = { ...item, enabled: true };
			if (trial.clipId && item.clipRef) material.clipRef = { ...item.clipRef, enabled: true };
			return { ...group, materialPool: { ...pool, enabledMaterials: [material] } };
		},
		onPlaybackEvent(event) {
			if (!captionsEnabled) return;
			caption.handle(event, event.type === 'visible' ? previewLineSource(request, event.selection.materialId) : undefined);
		},
		onStateChange: (next) => {
			request = next.request;
			if (!request) caption.clear();
			const clip = request?.clipId && data.projection.clipSource?.clips.find(item => item.id === request?.clipId);
			onChange({
				phase: next.phase,
				chain: next.request?.chain ?? null,
				clipDurationMs: clip && !next.message ? petActionClipDurationMs(clip) : undefined,
				lastChain: next.lastRequest?.chain ?? null,
				message: next.message,
			});
		},
	});
	const playChain = (chain: PetActionWorkflowChain): void => {
		captionsEnabled = true;
		const group = data.projection.runtimeActionGroups.find(candidate => candidate.id === chain.action.id);
		const activity = chain.trigger.id === SCHEDULER_POOL_TRIGGER_ID || chain.trigger.token === 'scheduler.free-activity';
		const token = chain.trigger.token;
		const click = isPetClickSource(token) ? token : undefined;
		const source = activity ? 'automatic' : click;
		const selected = group && source ? selectMaterial(group, undefined, source)?.selection : undefined;
		const clip = selected?.kind === 'clip-candidate';
		session.play({
			id: chain.id,
			actionGroupId: chain.action.id,
			materialId: selected?.materialId,
			presentation: clip ? 'clip' : 'static',
			clipId: clip ? selected.clipRef.id : undefined,
			playbackMode: clip ? 'once' : group?.summary.previewRuntimePlaybackType ?? 'once',
			// The blueprint is an authoring view of the runtime, so a looping
			// action still has to land back on the hub: keep the runtime's loop
			// motion but let the action group hold end it, like a real trigger.
			loopHold: 'group-duration',
			chain,
		});
	};
	return {
		play: playChain,
		dismissLines() {
			// Folding preserves pose playback. A late visible event or a queued
			// request must not restore its captions when the panel reopens.
			captionsEnabled = false;
			caption.clear();
		},
		stop() { caption.clear(); session.stop(); },
		playAction(action: PetActionWorkflowActionGroup) {
			const headPat = action.stateGroupId === 'user-feedback' && action.lineMaterials?.some(item => item.clipEnabled);
			const token = headPat ? action.triggerTokens.find(isPetClickSource) ?? 'pet-click.head' : undefined;
			playChain({
				id: `preview-action-${action.id}`,
				previewOnly: true,
				trigger: { id: 'manual-preview', name: '动作试演', source: '手动', bound: false, token },
				action,
				fallback: action.fallback,
			});
		},
		playLine(action: PetActionWorkflowActionGroup, line: PetActionLine, cueIndex?: number) {
			captionsEnabled = true;
			const chain: WorkflowPreviewRequest['chain'] = {
				id: 'preview-line-' + action.id + '-' + (cueIndex ?? 0),
				previewOnly: true,
				trigger: { id: 'manual-line-preview', name: '指定台词试演', source: '手动', bound: false },
				action,
				fallback: action.fallback,
			};
			const material = line.materialId
				? action.lineMaterials?.find(item => item.id === line.materialId)
				: action.lineMaterials?.find(item => item.enabled) ?? action.lineMaterials?.[0];
			const group = data.projection.runtimeActionGroups.find(item => item.id === action.id);
			const clipId = 'cues' in line ? line.clipId
				: group?.slot === 'feedback-head-pat' && material?.clipEnabled ? material.clipId : undefined;
			session.play({
				id: chain.id,
				actionGroupId: action.id,
				chain, line,
				materialId: material?.runtimeId ?? line.materialId,
				clipId,
				presentation: clipId ? 'clip' : 'static',
				playbackMode: clipId ? 'once' : undefined,
				loopHold: 'group-duration',
				...('cues' in line && cueIndex !== undefined && line.cues[cueIndex]
					? { startAtMs: line.cues[cueIndex].atMs } : {}),
			});
		},
		replay() { captionsEnabled = true; session.replay(); },
		destroy() { caption.clear(); session.destroy(); },
	};
}
