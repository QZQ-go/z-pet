import type {
	PetActionEditorActionGroup,
	PetActionEditorModel,
	PetActionEditorStateGroupId,
} from '../suite/pet-action-editor-model';
import {
	PET_TRIGGER_TOKENS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerBindings,
	type PetTriggerToken,
} from '../state/pet-trigger-bindings';

export type PetActionWorkflowTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export type PetActionWorkflowTriggerSourceKey = 'user' | 'scheduler' | 'ai';

export interface PetActionWorkflowMaterial {
	name: string;
	enabled: boolean;
	src: string | null;
	isCover: boolean;
}

export interface PetActionWorkflowTemplateOption {
	id: string;
	label: string;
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
	canEditDuration: boolean;
	canEditTemplate: boolean;
	canBindToTriggers: boolean;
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
}

interface TriggerSemantic {
	label: string;
	source: string;
	sourceKey: PetActionWorkflowTriggerSourceKey;
	domainStateGroupId: PetActionEditorStateGroupId;
}

const TRIGGER_SEMANTICS: Record<PetTriggerToken, TriggerSemantic> = {
	'pet-click.head': { label: '摸头', source: '用户互动', sourceKey: 'user', domainStateGroupId: 'user-feedback' },
	'pet-click.body': { label: '点击身体', source: '用户互动', sourceKey: 'user', domainStateGroupId: 'user-feedback' },
	'context-menu.feedback': { label: '菜单反馈', source: '用户互动', sourceKey: 'user', domainStateGroupId: 'user-feedback' },
	'scheduler.free-activity': { label: '随机自由活动池', source: '调度器', sourceKey: 'scheduler', domainStateGroupId: 'free-activity' },
	'ai.action.expression': { label: 'AI 动作 · 星星眼', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-singing': { label: 'AI 动作 · 唱歌', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-crying': { label: 'AI 动作 · 大哭', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-angry': { label: 'AI 动作 · 生气', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-happy': { label: 'AI 动作 · 开心', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-sleepy': { label: 'AI 动作 · 困倦', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-smug': { label: 'AI 动作 · 得意', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.action.expression-confused': { label: 'AI 动作 · 疑惑', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.expression.happy': { label: 'AI 情绪 · 开心', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'expression' },
	'ai.expression.shy': { label: 'AI 情绪 · 害羞', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'user-feedback' },
	'ai.presence.thinking': { label: '等待回复思考', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'user-feedback' },
	'ai.presence.working': { label: '外部工作信号', source: 'AI 聊天', sourceKey: 'ai', domainStateGroupId: 'working' },
};

export const PET_ACTION_WORKFLOW_TRIGGER_OPTIONS: PetActionWorkflowTriggerOption[] = PET_TRIGGER_TOKENS.map(
	(token) => ({
		token,
		label: TRIGGER_SEMANTICS[token].label,
		source: TRIGGER_SEMANTICS[token].source,
		sourceKey: TRIGGER_SEMANTICS[token].sourceKey,
	}),
);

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

function formatDurationLabel(durationMs: number): string {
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

function resolvePrimaryTriggerToken(
	actionGroup: PetActionEditorActionGroup,
	triggerBindings: PetTriggerBindings,
): PetTriggerToken | null {
	for (const token of PET_TRIGGER_TOKENS) {
		const binding = triggerBindings[token];
		if (
			token === 'scheduler.free-activity' &&
			binding === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
		) {
			if (actionGroup.summary.stateGroupId === 'free-activity') {
				return token;
			}
			continue;
		}

		if (binding === actionGroup.id) {
			return token;
		}
	}

	return null;
}

function projectActionGroup(
	actionGroup: PetActionEditorActionGroup,
	triggerBindings: PetTriggerBindings,
): PetActionWorkflowActionGroup {
	const { statusLabel, tone } = resolveActionGroupStatus(actionGroup);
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

	return {
		id: actionGroup.id,
		name: actionGroup.definition.name,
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
		templateOptions: actionGroup.summary.availableAppliedActions.map((option) => ({
			id: option.id,
			label: option.label,
		})),
		canEditDuration: actionGroup.authoringPolicy?.canEditDuration ?? true,
		canEditTemplate: actionGroup.summary.canSwitchAction
			&& (actionGroup.authoringPolicy?.canEditTemplate ?? true),
		canBindToTriggers: actionGroup.authoringPolicy?.canBindToTriggers ?? true,
		stateGroupId: actionGroup.summary.stateGroupId,
		templateHint,
		playbackLabel: actionGroup.summary.selectedTemplatePlaybackLabel,
		effectSummary: actionGroup.summary.selectedAppliedActionEffectPresets
			|| actionGroup.summary.previewAppliedActionEffectPresets
			|| null,
		requiredMotionDurationMs: actionGroup.summary.requiredMotionDurationMs,
		templateCompatibility: actionGroup.summary.selectedTemplateCompatibility,
		templateFailureReason: actionGroup.summary.selectedTemplateFailureReason,
		primaryTriggerToken: resolvePrimaryTriggerToken(actionGroup, triggerBindings),
		triggerTokens: PET_TRIGGER_TOKENS.filter((token) => triggerBindings[token] === actionGroup.id
			|| (token === 'scheduler.free-activity'
				&& triggerBindings[token] === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
				&& actionGroup.summary.stateGroupId === 'free-activity')),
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
): PetActionWorkflowChain {
	return {
		id: createChainId(prefix, actionGroup.id),
		trigger,
		action: projectActionGroup(actionGroup, triggerBindings),
		fallback: STATE_GROUP_FALLBACK_LABEL[actionGroup.summary.stateGroupId],
	};
}

function createUnboundChain(token: PetTriggerToken): PetActionWorkflowChain {
	const semantic = TRIGGER_SEMANTICS[token];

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
			canEditDuration: false,
			canEditTemplate: false,
			canBindToTriggers: false,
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

export function createPetActionOrchestrationWorkflowViewModel({
	suiteName,
	model,
	triggerBindings,
}: {
	suiteName: string;
	model: PetActionEditorModel;
	triggerBindings: PetTriggerBindings;
}): PetActionWorkflowViewModel {
	const actionGroupById = new Map(
		model.actionGroups.map((actionGroup) => [actionGroup.id, actionGroup]),
	);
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

		const semantic = TRIGGER_SEMANTICS[token];
		const boundActionGroupId = triggerBindings[token];

		if (boundActionGroupId == null) {
			fallbackChainsFor(semantic.domainStateGroupId).push(createUnboundChain(token));
			continue;
		}

		const actionGroup = actionGroupById.get(boundActionGroupId);
		if (!actionGroup) {
			fallbackChainsFor(semantic.domainStateGroupId).push(createUnboundChain(token));
			continue;
		}

		fallbackChainsFor(actionGroup.summary.stateGroupId).push(
			createBoundChain(token, {
				id: `trigger-${token}`,
				token,
				name: semantic.label,
				source: semantic.source,
				bound: true,
			}, actionGroup, triggerBindings),
		);
	}

	const freeActivityPoolBinding = triggerBindings['scheduler.free-activity'];
	const freeActivitySeeds = stateGroupSeeds.filter(
		(seed) => seed.stateGroupId === 'free-activity',
	);
	const freeActivityActionGroups = freeActivitySeeds.flatMap((seed) => seed.actionGroups);
	const poolTrigger: PetActionWorkflowTrigger = {
		id: 'trigger-scheduler-pool',
		name: TRIGGER_SEMANTICS['scheduler.free-activity'].label,
		source: TRIGGER_SEMANTICS['scheduler.free-activity'].source,
		bound: true,
	};

	if (freeActivityPoolBinding === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
		for (const actionGroup of freeActivityActionGroups) {
			fallbackChainsFor('free-activity').push(
				createBoundChain('pool', poolTrigger, actionGroup, triggerBindings),
			);
		}
	} else if (freeActivityPoolBinding) {
		const actionGroup = actionGroupById.get(freeActivityPoolBinding);
		if (actionGroup) {
			fallbackChainsFor(actionGroup.summary.stateGroupId).push(
				createBoundChain('pool', poolTrigger, actionGroup, triggerBindings),
			);
		} else {
			fallbackChainsFor('free-activity').push(createUnboundChain('scheduler.free-activity'));
		}
	} else {
		fallbackChainsFor('free-activity').push(createUnboundChain('scheduler.free-activity'));
	}

	const workingSeeds = stateGroupSeeds.filter((seed) => seed.stateGroupId === 'working');
	for (const actionGroup of workingSeeds.flatMap((seed) => seed.actionGroups)) {
		fallbackChainsFor('working').push(
			createBoundChain('signal', {
				id: 'trigger-working-signal',
				name: '外部工作信号',
				source: '系统信号',
				bound: true,
			}, actionGroup, triggerBindings),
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
			}, actionGroup, triggerBindings),
		);
	}

	const stateGroups: PetActionWorkflowStateGroup[] = [];
	for (const [stateGroupId, chains] of chainsByStateGroupId) {
		const seed = stateGroupSeeds.find((candidate) => candidate.stateGroupId === stateGroupId);
		if (!seed) {
			continue;
		}

		const actions = seed.actionGroups.map((actionGroup) => {
			const action = projectActionGroup(actionGroup, triggerBindings);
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
	};
}
