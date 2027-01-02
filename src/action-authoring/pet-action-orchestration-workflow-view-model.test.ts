// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { getRuntimeActionTemplateCatalog } from '../runtime/pet-applied-actions';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	type PetTriggerBindings,
} from '../state/pet-trigger-bindings';
import type { PetSpeechPoseConfig } from '../suite/pet-speech-pose';
import {
	createPetActionOrchestrationWorkflowViewModel,
	getSpeechPoolChains,
	PET_ACTION_WORKFLOW_TRIGGER_OPTIONS,
	SPEECH_POOL_TRIGGER_ID,
} from './pet-action-orchestration-workflow-view-model';

function createModelWithDefaults(overrides: Partial<Parameters<typeof createDesktopPetActionEditorModel>[0]> = {}) {
	return createDesktopPetActionEditorModel({
		appearanceSources: {},
		actionGroupSettings: {},
		...overrides,
	});
}

describe('pet-action-orchestration-workflow-view-model', () => {
	it('offers optional hover on existing actions without a pending notice for unconfigured suites', () => {
		const model = createModelWithDefaults();
		const view = (target: string | null) => createPetActionOrchestrationWorkflowViewModel({
			suiteName: '已有套组', model,
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-hover': target },
		}).stateGroups.flatMap((group) => group.chains);
		expect(PET_ACTION_WORKFLOW_TRIGGER_OPTIONS).toContainEqual(expect.objectContaining({
			token: 'pet-hover', label: '鼠标悬停', sourceKey: 'user',
		}));
		expect(view(null).some((chain) => chain.trigger.token === 'pet-hover')).toBe(false);
		const hover = view('expression-happy').find((chain) => chain.trigger.token === 'pet-hover');
		expect(hover?.action.id).toBe('expression-happy');
		expect(hover?.action.triggerTokens).toContain('ai.action.expression-happy');
	});

	it('keeps actions independent of their incoming triggers and shares one node across multiple paths', () => {
		const model = createModelWithDefaults();
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model,
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-click.head': null },
		});
		expect(view.stateGroups.flatMap((group) => group.actions.map((action) => action.id)).sort())
			.toEqual(model.actionGroups.map((action) => action.id).sort());
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const head = feedback.actions.find((action) => action.id === 'feedback-head-pat')!;
		expect(head).toMatchObject({ connected: false, statusLabel: '未连接', tone: 'neutral' });
		expect(feedback.chains.some((chain) => chain.action.id === head.id)).toBe(false);
		const shy = feedback.actions.find((action) => action.id === 'feedback-shy')!;
		const incoming = feedback.chains.filter((chain) => chain.action.id === shy.id);
		expect(incoming).toHaveLength(2);
		expect(incoming.every((chain) => chain.action === shy)).toBe(true);
		expect(shy.triggerTokens).toEqual(['pet-click.body', 'ai.expression.shy']);
	});

	it('keeps all free-activity actions when the scheduler pool is disconnected', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': null },
		});
		const group = view.stateGroups.find((candidate) => candidate.id === 'free-activity')!;
		expect(group.actions).toHaveLength(3);
		expect(group.actions.every((action) => !action.connected)).toBe(true);
		expect(group.chains.every((chain) => !chain.trigger.bound)).toBe(true);
	});
	it('projects default trigger bindings into per-state-group chains', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		expect(viewModel.source).toBe('pet-action-editor-model');
		expect(viewModel.suiteName).toBe('默认桌宠');

		const stateGroupIds = viewModel.stateGroups.map((group) => group.id);
		expect(stateGroupIds).toEqual(['idle', 'free-activity', 'user-feedback', 'expression', 'working']);

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		expect(userFeedback).toBeDefined();
		expect(userFeedback?.navLabel).toBe('用户反馈');
		expect(userFeedback?.ruleSummary).toContain('回到原状态');

		const headPatChain = userFeedback?.chains.find((chain) => chain.trigger.id === 'trigger-pet-click.head');
		expect(headPatChain?.trigger.name).toBe('点击上半身');
		expect(headPatChain?.trigger.source).toBe('用户互动');
		expect(headPatChain?.action.name).toBe('摸头反馈组');
		expect(headPatChain?.action).toMatchObject({ templateId: 'happy-sway', template: '快乐摇摆', playbackLabel: '循环播放' });
		expect(headPatChain?.fallback).toBe('回到静息');
	});

	it.each([
		{ templateId: 'expression-singing-pop', label: '探头显现', playbackLabel: '单次播放' },
		{ templateId: 'happy-sway', label: '快乐摇摆', playbackLabel: '循环播放' },
	])('presents $templateId with the same playback on feedback, expression and free-activity groups', ({ templateId, label, playbackLabel }) => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults({
				actionGroupSettings: {
					'feedback-head-pat': { durationMs: 5000, selectedAppliedActionId: templateId },
					'expression-crying': { durationMs: 5000, selectedAppliedActionId: templateId },
					'free-activity': { durationMs: 5000, selectedAppliedActionId: templateId },
				},
			}),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});
		for (const actionGroupId of ['feedback-head-pat', 'expression-crying', 'rest-phone']) {
			const action = view.stateGroups.flatMap((group) => group.actions).find((candidate) => candidate.id === actionGroupId)!;
			expect(action).toMatchObject({ templateId, template: label, playbackLabel, templateCompatibility: 'compatible' });
			expect(action.templateOptions).toEqual(expect.arrayContaining([
				expect.objectContaining({ id: 'expression-singing-pop', label: '探头显现' }),
				expect.objectContaining({ id: 'happy-sway', label: '快乐摇摆' }),
			]));
		}
	});

	it('connects a direct scheduler target in the state group that owns its node', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': 'feedback-shy' },
		});
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const chain = feedback.chains.find((candidate) => candidate.trigger.id === 'trigger-scheduler-pool')!;
		expect(chain.trigger.bound).toBe(true);
		expect(chain.action).toBe(feedback.actions.find((action) => action.id === 'feedback-shy'));
		expect(view.stateGroups.find((group) => group.id === 'free-activity')!.actions.every((action) => !action.connected)).toBe(true);
	});

	it('keeps a missing scheduler target available for rebinding', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': 'missing-action' },
		});
		const group = view.stateGroups.find((candidate) => candidate.id === 'free-activity')!;
		expect(group.chains).toHaveLength(1);
		expect(group.chains[0].trigger).toMatchObject({ token: 'scheduler.free-activity', bound: false });
		expect(group.actions.every((action) => !action.connected)).toBe(true);
	});

	it('projects the scheduler random pool as one shared trigger over free-activity groups', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const freeActivity = viewModel.stateGroups.find((group) => group.id === 'free-activity');
		expect(freeActivity?.navMeta).toBe('随机池');
		expect(freeActivity?.chains.length).toBe(3);
		for (const chain of freeActivity?.chains ?? []) {
			expect(chain.trigger.name).toBe('随机自由活动池');
			expect(chain.trigger.source).toBe('调度器');
			expect(chain.trigger.bound).toBe(true);
			expect(chain.fallback).toBe('回到静息');
		}
		expect(new Set(freeActivity?.chains.map((chain) => chain.action.name))).toEqual(
			new Set(['随机动作组 1', '随机动作组 2', '随机动作组 3']),
		);
	});

	it('marks groups without materials as no-material and idle as fallback anchor', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const idle = viewModel.stateGroups.find((group) => group.id === 'idle');
		expect(idle?.chains[0].action.name).toBe('默认动作组');
		expect(idle?.chains[0].action.statusLabel).toBe('静息回落');
		expect(idle?.chains[0].action.tone).toBe('info');
		expect(idle?.chains[0].fallback).toBe('停留静息');

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		for (const chain of userFeedback?.chains ?? []) {
			expect(chain.action.statusLabel).toBe('无素材');
			expect(chain.action.enabledCount).toBe(0);
			expect(chain.action.coverSrc).toBeNull();
		}
	});

	it('projects unbound triggers as explicit unbound chains in their domain state group', () => {
		const unboundHead: PetTriggerBindings = {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			'pet-click.head': null,
		};
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: unboundHead,
		});

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		const unboundChain = userFeedback?.chains.find((chain) => chain.trigger.id === 'trigger-pet-click.head');
		expect(unboundChain?.trigger.bound).toBe(false);
		expect(unboundChain?.action.name).toBe('未绑定动作组');
		expect(unboundChain?.action.statusLabel).toBe('未绑定');
		expect(unboundChain?.action.materials).toHaveLength(0);
	});

	it('projects duration, template label and material rows from the editor model', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const working = viewModel.stateGroups.find((group) => group.id === 'working');
		const chain = working?.chains[0];
		expect(chain?.trigger.name).toBe('外部工作信号');
		expect(chain?.action.duration).toBe('5 秒');
		expect(typeof chain?.action.template).toBe('string');
		expect(chain?.action.templateId).not.toBeNull();
		expect(chain?.action.templateBaseSlot).not.toBeNull();
		expect(chain?.action.requiredMotionDurationMs).toBeGreaterThan(0);
		expect(chain?.action.templateCompatibility).toBe('compatible');
	});

	it('groups action template choices by local and cross-slot reuse scope', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const freeActivity = viewModel.stateGroups.find((group) => group.id === 'free-activity');
		const phone = freeActivity?.actions.find((action) => action.id === 'rest-phone');

		expect(phone?.templateOptionGroups.map(({ scope, label }) => ({ scope, label }))).toEqual([
			{ scope: 'slot-local', label: '当前动作组模板' },
			{ scope: 'shared-representative', label: '共享代表模板' },
			{ scope: 'cross-slot', label: '其他动作组模板' },
		]);
		expect(phone?.templateOptionGroups[0].options).toEqual([
			{
				id: 'sleepy-float',
				label: '昏昏漂浮',
				baseSlot: 'free-activity',
			},
		]);
		expect(
			phone?.templateOptionGroups.flatMap((group) => group.options.map((option) => option.id)).sort(),
		).toEqual(getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId).sort());
	});

	it('exposes expression-pop as the shared representative for head-pat templates', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		const headPat = userFeedback?.actions.find((action) => action.id === 'feedback-head-pat');
		const groups = headPat?.templateOptionGroups ?? [];

		expect(groups.map(({ scope, label }) => ({ scope, label }))).toEqual([
			{ scope: 'slot-local', label: '当前动作组模板' },
			{ scope: 'shared-representative', label: '共享代表模板' },
			{ scope: 'cross-slot', label: '其他动作组模板' },
		]);
		expect(groups.find((group) => group.scope === 'slot-local')?.options.map((option) => option.id)).toEqual(
			expect.arrayContaining(['happy-sway', 'notice-loop']),
		);
		expect(groups.find((group) => group.scope === 'shared-representative')?.options).toEqual([
			{
				id: 'expression-pop',
				label: '弹起回落',
				baseSlot: 'expression',
			},
		]);
		expect(groups.find((group) => group.scope === 'cross-slot')?.options.map((option) => option.id)).toEqual(
			expect.arrayContaining(['soft-breath']),
		);
		expect(headPat?.templateOptions).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: 'expression-pop', label: '弹起回落', baseSlot: 'expression' }),
		]));
	});

	it('draws one speech pool line per member in the state group that owns the action', () => {
		const speechPose: PetSpeechPoseConfig = {
			version: 1,
			actionGroupIds: ['feedback-shy', 'rest-phone'],
			frequency: 'paragraph',
		};
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
			speechPose,
		});

		expect(view.speechPose).toEqual(speechPose);
		expect(view.speechPose).not.toBe(speechPose);

		const speechChains = view.stateGroups.flatMap((group) => group.chains)
			.filter((chain) => chain.trigger.id === SPEECH_POOL_TRIGGER_ID);
		// 线路落在各自状态组里，所以按状态组顺序（自由活动先于用户反馈）出现。
		expect(speechChains.map((chain) => chain.id)).toEqual(['chain-speech-rest-phone', 'chain-speech-feedback-shy']);
		for (const chain of speechChains) {
			expect(chain.trigger).toEqual({
				id: 'trigger-speech-pool',
				token: undefined,
				name: '快捷回复说话',
				source: '快捷回复',
				bound: true,
			});
			expect(chain.fallback).toBe('回到静息');
		}

		// 成员分布在两个状态组：各自的组里只有自己的那条线路，并与节点共享同一个动作对象。
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const freeActivity = view.stateGroups.find((group) => group.id === 'free-activity')!;
		expect(getSpeechPoolChains(feedback).map((chain) => chain.action.id)).toEqual(['feedback-shy']);
		expect(getSpeechPoolChains(freeActivity).map((chain) => chain.action.id)).toEqual(['rest-phone']);
		expect(getSpeechPoolChains(view.stateGroups.find((group) => group.id === 'expression')!)).toEqual([]);
		expect(getSpeechPoolChains(feedback)[0]?.action).toBe(feedback.actions.find((action) => action.id === 'feedback-shy'));

		const actionsById = new Map(view.stateGroups.flatMap((group) => group.actions).map((action) => [action.id, action]));
		expect(actionsById.get('feedback-shy')).toMatchObject({ speakingPoolMember: true, connected: true });
		expect(actionsById.get('rest-phone')?.speakingPoolMember).toBe(true);
		expect(actionsById.get('feedback-head-pat')?.speakingPoolMember).toBe(false);
		expect(actionsById.get('feedback-head-pat')?.connected).toBe(true);
		// 非成员不被改写：仍保留原有触发线路与状态。
		expect(feedback.chains.filter((chain) => chain.action.id === 'feedback-head-pat').map((chain) => chain.trigger.id))
			.toEqual(['trigger-pet-click.head']);
		// 说话线路是追加的入口，原有触发线路不受影响。
		expect(feedback.chains.filter((chain) => chain.action.id === 'feedback-shy').map((chain) => chain.trigger.id))
			.toEqual(['trigger-pet-click.body', 'trigger-ai.expression.shy', SPEECH_POOL_TRIGGER_ID]);
	});

	it('connects a speech pool member that has no other trigger', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-click.head': null },
			speechPose: { version: 1, actionGroupIds: ['feedback-head-pat'], frequency: 'reply' },
		});
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const headPat = feedback.actions.find((action) => action.id === 'feedback-head-pat')!;
		expect(headPat).toMatchObject({ speakingPoolMember: true, connected: true });
		expect(feedback.chains.filter((chain) => chain.action.id === headPat.id).map((chain) => chain.id))
			.toEqual(['chain-speech-feedback-head-pat']);
		// 说话池不是触发 token，不会出现在触发方式选择器里。
		expect(headPat.triggerTokens).toEqual([]);
	});

	it('normalizes the speech pose config and skips dangling member references', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
			speechPose: { version: 1, actionGroupIds: ['missing-action', 'feedback-shy', 'feedback-shy', ''], frequency: 'reply' },
		});
		expect(view.speechPose).toEqual({ version: 1, actionGroupIds: ['missing-action', 'feedback-shy'], frequency: 'reply' });
		const speechChains = view.stateGroups.flatMap((group) => group.chains)
			.filter((chain) => chain.trigger.id === SPEECH_POOL_TRIGGER_ID);
		expect(speechChains.map((chain) => chain.action.id)).toEqual(['feedback-shy']);
		expect(view.stateGroups.flatMap((group) => group.chains).some((chain) => chain.action.id === 'unbound-')).toBe(false);
	});

	it('treats an absent or invalid speech pose config as never configured', () => {
		for (const speechPose of [undefined, { version: 1, actionGroupIds: ['feedback-shy'], frequency: 'sometimes' }]) {
			const view = createPetActionOrchestrationWorkflowViewModel({
				suiteName: '测试',
				model: createModelWithDefaults(),
				triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
				speechPose: speechPose as PetSpeechPoseConfig | undefined,
			});
			expect(view.speechPose).toBeUndefined();
			expect(view.stateGroups.flatMap((group) => group.chains).some((chain) => chain.trigger.id === SPEECH_POOL_TRIGGER_ID)).toBe(false);
			expect(view.stateGroups.flatMap((group) => group.actions).some((action) => action.speakingPoolMember)).toBe(false);
		}
	});

	it('keeps an explicitly unbound speech pose distinct from a missing one', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
			speechPose: { version: 1, actionGroupIds: [], frequency: 'reply' },
		});
		expect(view.speechPose).toEqual({ version: 1, actionGroupIds: [], frequency: 'reply' });
		expect(view.stateGroups.flatMap((group) => group.chains).some((chain) => chain.trigger.id === SPEECH_POOL_TRIGGER_ID)).toBe(false);
	});

	it('keeps technical ids out of user-facing labels', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const labels = viewModel.stateGroups.flatMap((group) =>
			group.chains.flatMap((chain) => [
				chain.trigger.name,
				chain.trigger.source,
				chain.action.name,
				chain.action.template,
				chain.fallback,
				group.navLabel,
				group.ruleSummary,
			]),
		);

		for (const label of labels) {
			expect(label).not.toMatch(/pet-click|ai\.action|scheduler\.|feedback-|expression-|motion/i);
		}
	});
});
