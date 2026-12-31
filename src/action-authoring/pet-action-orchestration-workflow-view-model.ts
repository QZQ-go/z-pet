import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetActionRoutesV1 } from '../suite/pet-action-routes';
import {
	sanitizePetSpeechPoseConfig,
	type PetSpeechPoseConfig,
} from '../suite/pet-speech-pose';
import type {
	PetActionEditorActionGroup,
	PetActionEditorModel,
	PetActionEditorStateGroupId,
	PetActionTemplateCandidateScope,
} from '../suite/pet-action-editor-model';
import {
	PET_TRIGGER_SEMANTICS_BY_TOKEN,
	PET_TRIGGER_TOKENS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerBindings,
	type PetTriggerSourceKey,
	type PetTriggerToken,
} from '../state/pet-trigger-bindings';
import type { PetActionDescription, PetActionLine } from '../suite/pet-action-lines';

export type PetActionWorkflowTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export type PetActionWorkflowTriggerSourceKey = PetTriggerSourceKey;

export interface PetActionWorkflowMaterial {
	name: string;
	enabled: boolean;
	src: string | null;
	isCover: boolean;
}

export interface PetActionWorkflowLineMaterial {
	id: string;
	label: string;
	enabled: boolean;
	runtimeId: string;
	clipId?: string;
	clipEnabled?: boolean;
}

export interface PetActionWorkflowTemplateOption {
	id: string;
	label: string;
	baseSlot: PetVisualSlot;
}

export interface PetActionWorkflowTemplateOptionGroup {
	scope: PetActionTemplateCandidateScope;
	label: string;
	options: PetActionWorkflowTemplateOption[];
}

export interface PetActionWorkflowBindableActionGroup {
	id: string;
	name: string;
	stateGroupId: PetActionEditorStateGroupId;
	stateGroupLabel: string;
}

export interface PetActionWorkflowTriggerOption {
	token: PetTriggerToken;
	label: string;
	source: string;
	sourceKey: PetActionWorkflowTriggerSourceKey;
}

export interface PetActionWorkflowActionGroup {
	id: string;
	name: string;
	description: string;
	coverSrc: string | null;
	materialCount: number;
	enabledCount: number;
	template: string;
	/** 当前动作模板的稳定 id；只在技术详情中展示。 */
	templateId: string | null;
	/** 动作模板声明的基础姿态槽位。 */
	templateBaseSlot: string | null;
	duration: string;
	statusLabel: string;
	tone: PetActionWorkflowTone;
	materials: PetActionWorkflowMaterial[];
	durationMs: number;
	selectedAppliedActionId: string | null;
	usesSystemDefault: boolean;
	templateOptions: PetActionWorkflowTemplateOption[];
	templateOptionGroups: PetActionWorkflowTemplateOptionGroup[];
	canEditDuration: boolean;
	canEditTemplate: boolean;
	canBindToTriggers: boolean;
	/** 当前套组的快捷回复说话池包含该动作组；成员可以位于任意状态组。 */
	speakingPoolMember: boolean;
	stateGroupId: PetActionEditorStateGroupId;
	templateHint: string | null;
	playbackLabel: string | null;
	effectSummary: string | null;
	requiredMotionDurationMs: number | null;
	templateCompatibility: 'system-default' | 'compatible' | 'fallback';
	templateFailureReason: string | null;
	primaryTriggerToken: PetTriggerToken | null;
	triggerTokens: PetTriggerToken[];
	connected: boolean;
	canDelete: boolean;
	fallback: string;
	/** Author-authored local lines and descriptions, projected from the canonical V2 group. */
	lines?: PetActionLine[];
	descriptions?: PetActionDescription[];
	lineMaterials?: PetActionWorkflowLineMaterial[];
}

export interface PetActionWorkflowTrigger {
	id: string;
	token?: PetTriggerToken;
	name: string;
	source: string;
	bound: boolean;
}

export interface PetActionWorkflowChain {
	id: string;
	previewOnly?: boolean;
	trigger: PetActionWorkflowTrigger;
	action: PetActionWorkflowActionGroup;
	fallback: string;
}

export interface PetActionWorkflowStateGroup {
	id: PetActionEditorStateGroupId;
	navLabel: string;
	navMeta: string;
	ruleSummary: string;
	actions: PetActionWorkflowActionGroup[];
	chains: PetActionWorkflowChain[];
}

export interface PetActionWorkflowViewModel {
	suiteName: string;
	source: 'pet-action-editor-model';
	stateGroups: PetActionWorkflowStateGroup[];
	bindableActionGroups: PetActionWorkflowBindableActionGroup[];
	/** 规范化后的快捷回复说话配置副本；套组从未配置时为 undefined。 */
	speechPose?: PetSpeechPoseConfig;
}

export const PET_ACTION_WORKFLOW_TRIGGER_OPTIONS: PetActionWorkflowTriggerOption[] = PET_TRIGGER_TOKENS.map(
	(token) => ({
		token,
		label: PET_TRIGGER_SEMANTICS_BY_TOKEN[token].label,
		source: PET_TRIGGER_SEMANTICS_BY_TOKEN[token].source,
		sourceKey: PET_TRIGGER_SEMANTICS_BY_TOKEN[token].sourceKey,
	}),
);

export const SCHEDULER_POOL_TRIGGER_ID = 'trigger-scheduler-pool';

export function getFreeActivityPoolChains(group: PetActionWorkflowStateGroup): PetActionWorkflowChain[] {
	return group.id === 'free-activity'
		? group.chains.filter((chain) => chain.trigger.bound && chain.trigger.id === SCHEDULER_POOL_TRIGGER_ID)
		: [];
}

/**
 * 快捷回复说话池的画布入口（ZP-2026-0229）。说话由本地播放按套组 `speechPose`
 * 驱动，不是触发 token，所以这里只有一个 UI 专用 id：每个成员动作各画一条
 * hub→动作线路，不折叠成汇总节点，也不进入 triggerBindings。
 */
export const SPEECH_POOL_TRIGGER_ID = 'trigger-speech-pool';
export const SPEECH_POOL_TRIGGER_NAME = '快捷回复说话';
export const SPEECH_POOL_TRIGGER_SOURCE = '快捷回复';

export function isSpeechPoolChain(chain: PetActionWorkflowChain): boolean {
	return chain.trigger.bound && chain.trigger.id === SPEECH_POOL_TRIGGER_ID;
}

/** 成员可以位于任意状态组，所以不像自由活动池那样按 group.id 过滤。 */
export function getSpeechPoolChains(group: PetActionWorkflowStateGroup): PetActionWorkflowChain[] {
	return group.chains.filter(isSpeechPoolChain);
}

const STATE_GROUP_ORDER: PetActionEditorStateGroupId[] = [
	'idle',
	'free-activity',
	'user-feedback',
	'expression',
	'working',
];

const STATE_GROUP_FALLBACK_LABEL: Record<PetActionEditorStateGroupId, string> = {
	idle: '停留静息',
	'free-activity': '回到静息',
	'user-feedback': '回到静息',
	expression: '回到静息',
	working: '跟随工作信号',
};

export function formatDurationLabel(durationMs: number): string {
	const seconds = Math.round(durationMs / 100) / 10;
	return `${seconds} 秒`;
}

function resolveActionGroupTemplateLabel(actionGroup: PetActionEditorActionGroup): string {
	return actionGroup.summary.selectedAppliedActionLabel ?? '系统默认';
}

function resolveActionGroupStatus(
	actionGroup: PetActionEditorActionGroup,
): { statusLabel: string; tone: PetActionWorkflowTone } {
	if (actionGroup.definition.isFallbackAnchor || actionGroup.slot === 'idle') {
		return { statusLabel: '静息回落', tone: 'info' };
	}

	const enabledMaterialCount = actionGroup.materialPool?.enabledMaterials.length ?? 0;
	if (enabledMaterialCount === 0) {
		return { statusLabel: '无素材', tone: 'warning' };
	}

	if (actionGroup.summary.selectedTemplateCompatibility === 'fallback') {
		return { statusLabel: '模板回退', tone: 'warning' };
	}

	if (actionGroup.summary.usesSystemDefault) {
		return { statusLabel: '系统默认', tone: 'neutral' };
	}

	return { statusLabel: '已绑定', tone: 'success' };
}

function resolveTriggerTokens(
	actionGroup: PetActionEditorActionGroup,
	triggerBindings: PetTriggerBindings,
	schedulerMemberIds: ReadonlySet<string>,
): PetTriggerToken[] {
	return PET_TRIGGER_TOKENS.filter((token) => token === 'scheduler.free-activity'
		? schedulerMemberIds.has(actionGroup.id)
		: triggerBindings[token] === actionGroup.id);
}

function projectActionGroup(
	actionGroup: PetActionEditorActionGroup,
	triggerBindings: PetTriggerBindings,
	schedulerMemberIds: ReadonlySet<string>,
	speechPoolMemberIds: ReadonlySet<string>,
): PetActionWorkflowActionGroup {
	const { statusLabel, tone } = resolveActionGroupStatus(actionGroup);
	const templateCandidateGroups = actionGroup.summary.templateCandidateGroups ?? [];
	const templateOptions = templateCandidateGroups.length > 0
		? templateCandidateGroups.flatMap((group) => group.options.map((option) => ({
			id: option.id,
			label: option.label,
			baseSlot: option.baseSlot,
		})))
		: (actionGroup.summary.availableAppliedActions ?? []).map((option) => ({
			id: option.id,
			label: option.label,
			baseSlot: actionGroup.slot,
		}));
	const materialPool = actionGroup.materialPool ?? {
		materials: [],
		enabledMaterials: [],
		coverMaterial: null,
	};
	const templateHint = actionGroup.summary.selectedTemplateFailureReason
		?? (actionGroup.summary.availableAppliedActions.length === 0
			? '该动作组尚未注册模板。'
			: '修改后会在下次进入该动作组时生效。');
	const templateId = actionGroup.summary.selectedAppliedActionId ?? actionGroup.summary.previewAppliedActionId;
	const templateEntry = templateId
		? (actionGroup.summary.templateCatalogEntries ?? []).find((entry) => entry.id === templateId)
		: undefined;
	const triggerTokens = resolveTriggerTokens(actionGroup, triggerBindings, schedulerMemberIds);

	return {
		id: actionGroup.id,
		name: actionGroup.definition.name,
		description: actionGroup.definition.description,
		coverSrc: materialPool.coverMaterial?.src ?? null,
		materialCount: materialPool.materials.length,
		enabledCount: materialPool.enabledMaterials.length,
		template: resolveActionGroupTemplateLabel(actionGroup),
		templateId,
		templateBaseSlot: templateEntry?.baseSlot ?? actionGroup.slot,
		duration: formatDurationLabel(actionGroup.editable.durationMs),
		statusLabel,
		tone,
		materials: materialPool.materials.map((material, index) => ({
			name: material.label ?? `素材 ${index + 1}`,
			enabled: material.enabled,
			src: material.src,
			isCover: material.id === materialPool.coverMaterial?.id,
		})),
		durationMs: actionGroup.editable.durationMs,
		selectedAppliedActionId: actionGroup.summary.selectedAppliedActionId,
		usesSystemDefault: actionGroup.summary.usesSystemDefault,
		templateOptions,
		templateOptionGroups: templateCandidateGroups.map((group) => ({
			scope: group.scope,
			label: group.label,
			options: group.options.map((option) => ({
				id: option.id,
				label: option.label,
				baseSlot: option.baseSlot,
			})),
		})),
		canEditDuration: actionGroup.authoringPolicy?.canEditDuration ?? true,
		canEditTemplate: actionGroup.summary.canSwitchAction
			&& (actionGroup.authoringPolicy?.canEditTemplate ?? true),
		canBindToTriggers: actionGroup.authoringPolicy?.canBindToTriggers ?? true,
		speakingPoolMember: speechPoolMemberIds.has(actionGroup.id),
		stateGroupId: actionGroup.summary.stateGroupId,
		templateHint,
		playbackLabel: actionGroup.summary.selectedTemplatePlaybackLabel,
		effectSummary: actionGroup.summary.selectedAppliedActionEffectPresets
			|| actionGroup.summary.previewAppliedActionEffectPresets
			|| null,
		requiredMotionDurationMs: actionGroup.summary.requiredMotionDurationMs,
		templateCompatibility: actionGroup.summary.selectedTemplateCompatibility,
		templateFailureReason: actionGroup.summary.selectedTemplateFailureReason,
		primaryTriggerToken: triggerTokens[0] ?? null,
		triggerTokens,
		connected: false,
		canDelete: actionGroup.authoringPolicy?.canDelete ?? !actionGroup.definition.isFallbackAnchor,
		fallback: STATE_GROUP_FALLBACK_LABEL[actionGroup.summary.stateGroupId],
	};
}

function createChainId(prefix: string, key: string): string {
	return `chain-${prefix}-${key}`;
}

function createBoundChain(
	prefix: string,
	trigger: PetActionWorkflowTrigger,
	actionGroup: PetActionEditorActionGroup,
	triggerBindings: PetTriggerBindings,
	schedulerMemberIds: ReadonlySet<string>,
	speechPoolMemberIds: ReadonlySet<string>,
): PetActionWorkflowChain {
	return {
		id: createChainId(prefix, actionGroup.id),
		trigger,
		action: projectActionGroup(actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		fallback: STATE_GROUP_FALLBACK_LABEL[actionGroup.summary.stateGroupId],
	};
}

function createUnboundChain(token: PetTriggerToken): PetActionWorkflowChain {
	const semantic = PET_TRIGGER_SEMANTICS_BY_TOKEN[token];

	return {
		id: createChainId('unbound', token),
		trigger: {
			id: `trigger-${token}`,
			token,
			name: semantic.label,
			source: semantic.source,
			bound: false,
		},
		action: {
			id: `unbound-${token}`,
			name: '未绑定动作组',
				description: '此触发尚未绑定动作组。',
			coverSrc: null,
			materialCount: 0,
			enabledCount: 0,
			template: '—',
			duration: '—',
			statusLabel: '未绑定',
			tone: 'neutral',
			materials: [],
			durationMs: 0,
			selectedAppliedActionId: null,
			usesSystemDefault: false,
			templateId: null,
			templateBaseSlot: null,
			templateOptions: [],
			templateOptionGroups: [],
			canEditDuration: false,
			canEditTemplate: false,
			canBindToTriggers: false,
			speakingPoolMember: false,
			stateGroupId: semantic.domainStateGroupId,
			templateHint: null,
			playbackLabel: null,
			effectSummary: null,
			requiredMotionDurationMs: null,
			templateCompatibility: 'system-default',
			templateFailureReason: null,
			primaryTriggerToken: null,
			triggerTokens: [],
			connected: false,
			canDelete: false,
			fallback: STATE_GROUP_FALLBACK_LABEL[semantic.domainStateGroupId],
		},
		fallback: STATE_GROUP_FALLBACK_LABEL[semantic.domainStateGroupId],
	};
}

function resolveSchedulerMemberIds(
	model: PetActionEditorModel,
	actionRoutes: PetActionRoutesV1 | undefined,
	legacySchedulerBinding: string | null | undefined,
): Set<string> {
	if (actionRoutes) {
		const selection = actionRoutes.routes.find((route) => route.trigger.token === 'scheduler.free-activity')?.selection;
		if (!selection) return new Set();
		return new Set(selection.type === 'pool' ? selection.actionGroupIds : [selection.actionGroupId]);
	}
	if (legacySchedulerBinding === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
		return new Set(model.actionGroups.filter((action) => action.summary.stateGroupId === 'free-activity').map((action) => action.id));
	}
	return new Set(legacySchedulerBinding ? [legacySchedulerBinding] : []);
}

export function createPetActionOrchestrationWorkflowViewModel({
	suiteName,
	model,
	triggerBindings,
	actionRoutes,
	speechPose: speechPoseInput,
}: {
	suiteName: string;
	model: PetActionEditorModel;
	triggerBindings: PetTriggerBindings;
	actionRoutes?: PetActionRoutesV1;
	speechPose?: PetSpeechPoseConfig;
}): PetActionWorkflowViewModel {
	const actionGroupById = new Map(
		model.actionGroups.map((actionGroup) => [actionGroup.id, actionGroup]),
	);
	const legacySchedulerBinding = triggerBindings['scheduler.free-activity'];
	const schedulerMemberIds = resolveSchedulerMemberIds(model, actionRoutes, legacySchedulerBinding);
	// 套组字段按同一规则规范化后再投影；无效配置视同从未配置，不画任何说话线路。
	const speechPose = sanitizePetSpeechPoseConfig(speechPoseInput);
	const speechPoolMemberIds = new Set(speechPose?.actionGroupIds ?? []);
	const stateGroupSeeds = STATE_GROUP_ORDER.map((stateGroupId) => {
		const actionGroups = model.actionGroups.filter(
			(actionGroup) => actionGroup.summary.stateGroupId === stateGroupId,
		);
		const first = actionGroups[0];

		return {
			stateGroupId,
			actionGroups,
			navLabel: first?.definition.stateGroupTag ?? stateGroupId,
			ruleSummary: first?.definition.stateGroupRuleSummary ?? '',
		};
	});

	const chainsByStateGroupId = new Map<PetActionEditorStateGroupId, PetActionWorkflowChain[]>(
		stateGroupSeeds.map((seed) => [seed.stateGroupId, [] as PetActionWorkflowChain[]]),
	);
	const fallbackChainsFor = (stateGroupId: PetActionEditorStateGroupId): PetActionWorkflowChain[] => {
		let chains = chainsByStateGroupId.get(stateGroupId);
		if (!chains) {
			chains = [];
			chainsByStateGroupId.set(stateGroupId, chains);
		}
		return chains;
	};

	for (const token of PET_TRIGGER_TOKENS) {
		if (token === 'scheduler.free-activity') {
			continue;
		}

		const semantic = PET_TRIGGER_SEMANTICS_BY_TOKEN[token];
		const boundActionGroupId = triggerBindings[token];

		const actionGroup = boundActionGroupId == null ? undefined : actionGroupById.get(boundActionGroupId);
		if (!actionGroup) {
			// 悬停自带轻反馈，未设置专属动作也完整可用，仍可在检查器里添加。
			if (token !== 'pet-hover') {
				fallbackChainsFor(semantic.domainStateGroupId).push(createUnboundChain(token));
			}
			continue;
		}

		fallbackChainsFor(actionGroup.summary.stateGroupId).push(
			createBoundChain(token, {
				id: `trigger-${token}`,
				token,
				name: semantic.label,
				source: semantic.source,
				bound: true,
			}, actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		);
	}

	const poolTrigger: PetActionWorkflowTrigger = {
		id: SCHEDULER_POOL_TRIGGER_ID,
		name: PET_TRIGGER_SEMANTICS_BY_TOKEN['scheduler.free-activity'].label,
		source: PET_TRIGGER_SEMANTICS_BY_TOKEN['scheduler.free-activity'].source,
		bound: true,
	};

	const schedulerMembers = [...schedulerMemberIds]
		.map((id) => actionGroupById.get(id))
		.filter((action): action is PetActionEditorActionGroup => Boolean(action));
	for (const actionGroup of schedulerMembers) {
		fallbackChainsFor(actionGroup.summary.stateGroupId).push(
			createBoundChain('pool', poolTrigger, actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		);
	}
	if (schedulerMembers.length === 0 && (actionRoutes || legacySchedulerBinding !== SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID)) {
		fallbackChainsFor('free-activity').push(createUnboundChain('scheduler.free-activity'));
	}

	// 快捷回复说话池：每个成员在自己的状态组里各画一条线路；失效的引用不画占位节点。
	const speechPoolTrigger: PetActionWorkflowTrigger = {
		id: SPEECH_POOL_TRIGGER_ID,
		token: undefined,
		name: SPEECH_POOL_TRIGGER_NAME,
		source: SPEECH_POOL_TRIGGER_SOURCE,
		bound: true,
	};
	for (const actionGroupId of speechPose?.actionGroupIds ?? []) {
		const actionGroup = actionGroupById.get(actionGroupId);
		if (!actionGroup) continue;
		fallbackChainsFor(actionGroup.summary.stateGroupId).push(
			createBoundChain('speech', speechPoolTrigger, actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		);
	}

	const workingSeeds = stateGroupSeeds.filter((seed) => seed.stateGroupId === 'working');
	for (const actionGroup of workingSeeds.flatMap((seed) => seed.actionGroups)) {
		fallbackChainsFor('working').push(
			createBoundChain('signal', {
				id: 'trigger-working-signal',
				name: '外部工作信号',
				source: '系统信号',
				bound: true,
			}, actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		);
	}

	const idleSeeds = stateGroupSeeds.filter((seed) => seed.stateGroupId === 'idle');
	for (const actionGroup of idleSeeds.flatMap((seed) => seed.actionGroups)) {
		fallbackChainsFor('idle').push(
			createBoundChain('anchor', {
				id: 'trigger-system-idle',
				name: '系统静息',
				source: '系统信号',
				bound: true,
			}, actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds),
		);
	}

	const stateGroups: PetActionWorkflowStateGroup[] = [];
	for (const [stateGroupId, chains] of chainsByStateGroupId) {
		const seed = stateGroupSeeds.find((candidate) => candidate.stateGroupId === stateGroupId);
		if (!seed) {
			continue;
		}

		const actions = seed.actionGroups.map((actionGroup) => {
			const action = projectActionGroup(actionGroup, triggerBindings, schedulerMemberIds, speechPoolMemberIds);
			action.connected = chains.some((chain) => chain.trigger.bound && chain.action.id === action.id);
			if (!action.connected) {
				action.statusLabel = '未连接';
				action.tone = 'neutral';
			}
			return action;
		});
		const actionById = new Map(actions.map((action) => [action.id, action]));
		for (const chain of chains) {
			chain.action = actionById.get(chain.action.id) ?? chain.action;
		}
		const defaultLabels = { idle: '静息', 'free-activity': '自由活动', 'user-feedback': '用户反馈', expression: '表情', working: '工作' };
		stateGroups.push({
			id: stateGroupId,
			navLabel: seed.actionGroups.length ? seed.navLabel : defaultLabels[stateGroupId],
			navMeta: stateGroupId === 'free-activity' ? '随机池' : `${chains.length} 条链路`,
			ruleSummary: seed.ruleSummary,
			actions,
			chains,
		});
	}

	return {
		suiteName,
		source: 'pet-action-editor-model',
		stateGroups,
		bindableActionGroups: model.actionGroups
			.filter((actionGroup) => actionGroup.authoringPolicy?.canBindToTriggers ?? true)
			.map((actionGroup) => ({
				id: actionGroup.id,
				name: actionGroup.definition.name,
				stateGroupId: actionGroup.summary.stateGroupId,
				stateGroupLabel: actionGroup.definition.stateGroupTag,
			})),
		...(speechPose ? { speechPose } : {}),
	};
}
