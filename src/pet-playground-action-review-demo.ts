import {
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
	getPetActionEffectPresetLabel,
	PET_ACTION_REVIEW_BASE_SLOTS,
	PET_ACTION_REVIEW_DEFINITIONS,
	PET_ACTION_REVIEW_GROUPS,
	type PetActionReviewCanonicalItem,
	type PetActionEffectPreset,
	type PetActionReviewDefinition,
	type PetActionReviewGroupId,
} from './pet-playground-action-review-model';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

type PetActionReviewDemoGroupId = PetActionReviewGroupId | 'system';

interface PetActionReviewDemoGroup {
	id: PetActionReviewDemoGroupId;
	label: string;
}

interface PetActionReviewBaselineItem {
	id: 'idle-baseline';
	kind: 'baseline';
	label: string;
	englishName: string;
	description: string;
	baseSlotId: 'idle';
	baseAssetSrc: string;
	tagLabel: string;
}

type PetActionReviewSurfaceItem =
	| {
		kind: 'action';
		action: PetActionReviewDefinition;
		tagLabel: null;
	}
	| PetActionReviewBaselineItem;

interface PetActionReviewDemoState {
	activeGroup: PetActionReviewDemoGroupId;
	activeActionId: string;
	detailActionId: string | null;
	playbackMode: 'once' | 'loop';
	previewTarget:
		| {
			kind: 'action';
			actionId: string;
		}
		| {
			kind: 'baseline';
			baseSlotId: 'idle';
		};
}

const IDLE_BASELINE_SLOT_ID = 'idle' as const;
const SYSTEM_GROUP_ID = 'system' as const;

const PET_ACTION_REVIEW_DEMO_GROUPS: readonly PetActionReviewDemoGroup[] = [
	{ id: SYSTEM_GROUP_ID, label: '系统' },
	...PET_ACTION_REVIEW_GROUPS,
];

const IDLE_BASELINE_ITEM: PetActionReviewBaselineItem = {
	id: 'idle-baseline',
	kind: 'baseline',
	label: '默认待机',
	englishName: 'Idle',
	description: '用于动作语意对齐的默认基线，不属于动作提案，也不会改写 canonical action。',
	baseSlotId: IDLE_BASELINE_SLOT_ID,
	baseAssetSrc: PET_ACTION_REVIEW_BASE_SLOTS[IDLE_BASELINE_SLOT_ID].assetSrc,
	tagLabel: '基线',
};

const IDLE_BASELINE_PREVIEW_PLAYBACK_MODE = 'loop' as const;
const IDLE_BASELINE_PREVIEW_EFFECT_PRESETS = ['translate-y-bob', 'micro-tilt'] as const satisfies readonly PetActionEffectPreset[];
const IDLE_BASELINE_MISALIGNMENT_LABEL = '未对齐';
const IDLE_BASELINE_MISALIGNMENT_NOTE = '当前预览尚未对齐真实 runtime 待机动作';

function getCanonicalItemById(itemId: string): PetActionReviewCanonicalItem | undefined {
	return PET_ACTION_REVIEW_CANONICAL_ITEMS.find((item) => item.id === itemId);
}

function getPlaybackModeLabel(playbackMode: 'once' | 'loop'): string {
	return playbackMode === 'once' ? '播放一次' : '循环播放';
}

function getCurrentArtStatusLabel(requiresNewArt: boolean): string {
	return requiresNewArt ? '需要新素材' : '复用现有素材';
}

function getEffectPresetLabels(effectPresets: readonly PetActionEffectPreset[]): string {
	return effectPresets.map((preset) => getPetActionEffectPresetLabel(preset)).join('、');
}

function getEffectPresetTokens(effectPresets: readonly PetActionEffectPreset[]): string {
	return effectPresets.join(' ');
}

function renderCardSemanticItem({
	label,
	value,
	kind,
}: {
	label: string;
	value: string;
	kind: 'chinese' | 'english' | 'code' | 'effects';
}): string {
	return `<p class="pet-playground-action-review__card-semantic" data-action-review-card-semantic="${kind}">${label}：${value}</p>`;
}

function renderActionReviewCardSemantics(action: PetActionReviewDefinition): string {
	return `
		<div class="pet-playground-action-review__card-semantics">
			${renderCardSemanticItem({
				label: '中文语义',
				value: action.label,
				kind: 'chinese',
			})}
			${renderCardSemanticItem({
				label: 'English semantic',
				value: action.englishName,
				kind: 'english',
			})}
			${renderCardSemanticItem({
				label: 'Action code',
				value: action.id,
				kind: 'code',
			})}
			${renderCardSemanticItem({
				label: 'Effect mapping',
				value: getEffectPresetLabels(action.effectPresets),
				kind: 'effects',
			})}
		</div>
	`;
}

function getActionsForGroup(groupId: PetActionReviewGroupId): PetActionReviewDefinition[] {
	return PET_ACTION_REVIEW_DEFINITIONS.filter((action) => action.group === groupId);
}

function getActionById(actionId: string): PetActionReviewDefinition | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId);
}

function getFocusedAction(
	activeGroup: PetActionReviewDemoGroupId,
	activeActionId: string,
): PetActionReviewDefinition | undefined {
	if (activeGroup === SYSTEM_GROUP_ID) {
		return undefined;
	}

	return getActionById(activeActionId) ?? getActionsForGroup(activeGroup)[0];
}

function getReviewItemsForGroup(groupId: PetActionReviewDemoGroupId): PetActionReviewSurfaceItem[] {
	if (groupId === SYSTEM_GROUP_ID) {
		const idleBaselineItem = getCanonicalItemById(IDLE_BASELINE_ITEM.id);

		if (!idleBaselineItem) {
			return [IDLE_BASELINE_ITEM];
		}

		return [{
			...IDLE_BASELINE_ITEM,
			id: idleBaselineItem.id as 'idle-baseline',
			label: idleBaselineItem.label,
			englishName: idleBaselineItem.englishName,
			description: idleBaselineItem.description,
			baseAssetSrc: idleBaselineItem.baseAssetSrc,
			baseSlotId: 'idle',
		}];
	}

	return getActionsForGroup(groupId).map((action) => ({
		kind: 'action' as const,
		action,
		tagLabel: null,
	}));
}

function renderActionReviewGroupNav(activeGroup: PetActionReviewDemoGroupId): string {
	return PET_ACTION_REVIEW_DEMO_GROUPS.map(
		(group) => `
			<button
				type="button"
				data-action-review-group-nav="${group.id}"
				aria-pressed="${group.id === activeGroup ? 'true' : 'false'}"
			>
				${group.label}
			</button>
		`,
	).join('');
}

function renderActionReviewDetailPanel(
	action: PetActionReviewDefinition,
	playbackMode: 'once' | 'loop',
): string {
	const baseSlot = PET_ACTION_REVIEW_BASE_SLOTS[action.baseSlot];

	return `
		<section class="pet-playground-action-review__detail-panel" data-action-review-detail-panel data-playback-mode="${playbackMode}">
			<div class="pet-playground-action-review__detail-header">
				<p class="pet-playground-action-review__detail-eyebrow">低频评审信息</p>
				<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-detail-close>收起详情</button>
			</div>
			<div class="pet-playground-action-review__detail-metadata">
				<p class="pet-playground-action-review__detail-meta">基础姿态：${baseSlot.label}</p>
				<p class="pet-playground-action-review__detail-meta">素材状态：${getCurrentArtStatusLabel(action.requiresNewArt)}</p>
				<p class="pet-playground-action-review__detail-meta">评审素材：${action.baseAssetSrc}</p>
				<p class="pet-playground-action-review__detail-meta">效果预设：${getEffectPresetLabels(action.effectPresets)}</p>
				<p class="pet-playground-action-review__detail-meta">时长：${action.durationMs}ms</p>
				<p class="pet-playground-action-review__detail-meta">播放模式：${getPlaybackModeLabel(playbackMode)}</p>
				<p class="pet-playground-action-review__detail-notes">备注：${action.notes}</p>
			</div>
		</section>
	`;
}

function renderActionReviewCard(
	item: PetActionReviewSurfaceItem,
	selectedActionId: string | null,
	detailActionId: string | null,
	playbackMode: 'once' | 'loop',
): string {
	const cardId = item.kind === 'action' ? item.action.id : item.id;
	const title = item.kind === 'action' ? item.action.label : `${item.label} · ${item.englishName}`;
	const englishName = item.kind === 'action' ? item.action.englishName : item.englishName;
	const description = item.kind === 'action' ? item.action.description : item.description;
	const isActive = item.kind === 'action' ? item.action.id === selectedActionId : false;
	const isDetailExpanded = item.kind === 'action' && item.action.id === detailActionId;
	const controlsMarkup = item.kind === 'action'
		? `
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-trigger="${item.action.id}">查看详情</button>
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-playback="once" data-action-review-card-playback-action="${item.action.id}">播放一次</button>
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-playback="loop" data-action-review-card-playback-action="${item.action.id}">循环播放</button>
		`
		: `
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-trigger="${item.id}">查看基线</button>
		`;
	const semanticsMarkup = item.kind === 'action' ? renderActionReviewCardSemantics(item.action) : '';
	const metaMarkup = item.kind === 'action'
		? `
			<p class="pet-playground-action-review__card-status" data-action-review-card-status>${getCurrentArtStatusLabel(item.action.requiresNewArt)}</p>
			<p class="pet-playground-action-review__card-effects">预设：${getEffectPresetLabels(item.action.effectPresets)}</p>
		`
		: `
			<p class="pet-playground-action-review__card-status" data-action-review-card-status>基础姿态：${PET_ACTION_REVIEW_BASE_SLOTS[item.baseSlotId].label}</p>
			<p class="pet-playground-action-review__card-effects">base slot id · ${item.baseSlotId}</p>
		`;
	const itemRole = item.kind === 'action'
		? getCanonicalItemById(item.action.id)?.role ?? 'action-template'
		: getCanonicalItemById(item.id)?.role ?? 'system-baseline';

	return `
		<article class="pet-playground-action-review__card" data-action-review-card="${cardId}" data-action-review-item-role="${itemRole}" data-selected="${isActive ? 'true' : 'false'}">
			<div class="pet-playground-action-review__card-copy">
				<h3 class="pet-playground-action-review__card-title" data-action-review-card-title>${title}</h3>
				<p class="pet-playground-action-review__card-english-name">${englishName}</p>
				${item.tagLabel ? `<p class="pet-playground-action-review__card-status" data-action-review-card-tag="baseline">${item.tagLabel}</p>` : ''}
				${item.kind === 'baseline' ? `<p class="pet-playground-action-review__card-status" data-action-review-card-tag="misaligned-preview">${IDLE_BASELINE_MISALIGNMENT_LABEL}</p>` : ''}
				<p class="pet-playground-action-review__card-intention" data-action-review-card-intention>${description}</p>
			</div>
			${semanticsMarkup}
			<div class="pet-playground-action-review__card-meta">
				${metaMarkup}
			</div>
			${isDetailExpanded ? renderActionReviewDetailPanel(item.action, playbackMode) : ''}
			<div class="pet-playground-action-review__card-controls" data-action-review-card-controls>
				${controlsMarkup}
			</div>
		</article>
	`;
}

function renderIdleBaselinePreview(): string {
	const idleBaseSlot = PET_ACTION_REVIEW_BASE_SLOTS[IDLE_BASELINE_SLOT_ID];

	return `
		<section class="pet-playground-action-review__preview-pane" data-action-review-preview-pane>
			<div class="pet-playground-action-review__preview-copy">
				<p class="pet-playground-action-review__preview-eyebrow">基础姿态基线</p>
				<h2 class="pet-playground-action-review__preview-title">默认待机</h2>
				<p class="pet-playground-action-review__preview-english-name">${idleBaseSlot.englishName}</p>
				<p class="pet-playground-action-review__preview-caption">当前查看动作语意对齐用的默认基线；它只代表基础姿态，不属于任何动作提案。</p>
				<p class="pet-playground-action-review__card-status">${IDLE_BASELINE_MISALIGNMENT_NOTE}</p>
			</div>
			<div
				class="pet-playground-action-review__preview-stage"
				data-action-review-preview-stage
				data-preview-kind="baseline"
				data-base-slot-id="${idleBaseSlot.id}"
				data-playback-mode="${IDLE_BASELINE_PREVIEW_PLAYBACK_MODE}"
				data-effect-presets="${getEffectPresetTokens(IDLE_BASELINE_PREVIEW_EFFECT_PRESETS)}"
			>
				<div class="pet-playground-action-review__preview-halo" aria-hidden="true"></div>
				<div class="pet-playground-action-review__preview-frame" data-action-review-preview-media>
					<div class="pet-playground-action-review__preview-tilt">
						<div class="pet-playground-action-review__preview-scale">
							<div class="pet-playground-action-review__preview-mask">
								<img class="pet-playground-action-review__preview-image" src="${idleBaseSlot.assetSrc}" alt="默认待机" />
							</div>
						</div>
					</div>
				</div>
			</div>
			<div class="pet-playground-action-review__preview-status">
				<span class="pet-playground-action-review__preview-chip">preview kind · baseline</span>
				<span class="pet-playground-action-review__preview-chip">base slot id · ${idleBaseSlot.id}</span>
				<span class="pet-playground-action-review__preview-chip">${getPlaybackModeLabel(IDLE_BASELINE_PREVIEW_PLAYBACK_MODE)}</span>
				<span class="pet-playground-action-review__preview-chip" data-action-review-preview-chip="misaligned-preview">${IDLE_BASELINE_MISALIGNMENT_LABEL}</span>
			</div>
		</section>
	`;
}

function renderActionReviewPreview(
	action: PetActionReviewDefinition,
	playbackMode: 'once' | 'loop',
): string {
	const baseSlot = PET_ACTION_REVIEW_BASE_SLOTS[action.baseSlot];

	return `
		<section class="pet-playground-action-review__preview-pane" data-action-review-preview-pane>
			<div class="pet-playground-action-review__preview-copy">
				<p class="pet-playground-action-review__preview-eyebrow">效果预览</p>
				<h2 class="pet-playground-action-review__preview-title">${action.label}</h2>
				<p class="pet-playground-action-review__preview-english-name">${action.englishName}</p>
				<p class="pet-playground-action-review__preview-caption">当前以${getPlaybackModeLabel(playbackMode)}查看「${baseSlot.label} · ${baseSlot.englishName}」基础姿态上的动作提案。</p>
			</div>
			<div
				class="pet-playground-action-review__preview-stage"
				data-action-review-preview-stage
				data-preview-kind="action"
				data-action-id="${action.id}"
				data-base-slot-id="${baseSlot.id}"
				data-playback-mode="${playbackMode}"
				data-effect-presets="${getEffectPresetTokens(action.effectPresets)}"
			>
				<div class="pet-playground-action-review__preview-halo" aria-hidden="true"></div>
				<div class="pet-playground-action-review__preview-frame" data-action-review-preview-media>
					<div class="pet-playground-action-review__preview-tilt">
						<div class="pet-playground-action-review__preview-scale">
							<div class="pet-playground-action-review__preview-mask">
								<img class="pet-playground-action-review__preview-image" src="${action.baseAssetSrc}" alt="${action.label}" />
							</div>
						</div>
					</div>
				</div>
			</div>
			<div class="pet-playground-action-review__preview-status">
				<span class="pet-playground-action-review__preview-chip">action id · ${action.id}</span>
				<span class="pet-playground-action-review__preview-chip">base slot id · ${baseSlot.id}</span>
				<span class="pet-playground-action-review__preview-chip">${getPlaybackModeLabel(playbackMode)}</span>
			</div>
		</section>
	`;
}

function renderActionReviewSurface(state: PetActionReviewDemoState): string {
	const focusedAction = getFocusedAction(state.activeGroup, state.activeActionId);
	const selectedActionId = state.previewTarget.kind === 'action' ? state.previewTarget.actionId : null;
	const previewMarkup = state.previewTarget.kind === 'baseline'
		? renderIdleBaselinePreview()
		: focusedAction
			? renderActionReviewPreview(focusedAction, state.playbackMode)
			: '<section data-action-review-preview-pane></section>';

	return `
		<section data-action-review-shell>
			<div class="pet-playground-action-review__layout" data-action-review-layout>
				${previewMarkup}
				<aside class="pet-playground-action-review__review-panel" data-action-review-review-panel>
					<nav class="pet-playground-action-review__group-nav-list" data-action-review-group-nav-list>
						${renderActionReviewGroupNav(state.activeGroup)}
					</nav>
					<div class="pet-playground-action-review__grid" data-action-review-grid>
						${getReviewItemsForGroup(state.activeGroup)
							.map((item) => renderActionReviewCard(item, selectedActionId, state.detailActionId, state.playbackMode))
							.join('')}
					</div>
				</aside>
			</div>
		</section>
	`;
}

function mountPetActionReviewSurface(root: HTMLElement): () => void {
	const state: PetActionReviewDemoState = {
		activeGroup: 'healing',
		activeActionId: 'soft-breath',
		detailActionId: null,
		playbackMode: 'loop',
		previewTarget: {
			kind: 'action',
			actionId: 'soft-breath',
		},
	};

	const render = (): void => {
		root.innerHTML = renderActionReviewSurface(state);
		bindEvents();
	};

	const bindEvents = (): void => {
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-group-nav]')) {
			button.addEventListener('click', () => {
				const nextGroup = button.dataset.actionReviewGroupNav as PetActionReviewDemoGroupId | undefined;

				if (!nextGroup) {
					return;
				}

				state.activeGroup = nextGroup;
				state.detailActionId = null;

				if (state.activeGroup === SYSTEM_GROUP_ID) {
					state.previewTarget = {
						kind: 'baseline',
						baseSlotId: IDLE_BASELINE_SLOT_ID,
					};
				} else {
					state.activeActionId = getActionsForGroup(state.activeGroup)[0]?.id ?? state.activeActionId;
					state.previewTarget = {
						kind: 'action',
						actionId: state.activeActionId,
					};
				}

				render();
			});
		}

		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-card-trigger]')) {
			button.addEventListener('click', () => {
				const nextActionId = button.dataset.actionReviewCardTrigger;

				if (!nextActionId) {
					return;
				}

				if (nextActionId === IDLE_BASELINE_ITEM.id) {
					state.activeGroup = SYSTEM_GROUP_ID;
					state.detailActionId = null;
					state.previewTarget = {
						kind: 'baseline',
						baseSlotId: IDLE_BASELINE_SLOT_ID,
					};
					render();
					return;
				}

				const nextAction = getActionById(nextActionId);

				if (!nextAction) {
					return;
				}

				state.activeGroup = nextAction.group;
				state.activeActionId = nextAction.id;
				state.detailActionId = nextAction.id;
				state.previewTarget = {
					kind: 'action',
					actionId: nextAction.id,
				};
				render();
			});
		}

		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-card-playback]')) {
			button.addEventListener('click', () => {
				const nextPlaybackMode = button.dataset.actionReviewCardPlayback as
					| 'once'
					| 'loop'
					| undefined;
				const nextActionId = button.dataset.actionReviewCardPlaybackAction;

				if (!nextPlaybackMode || !nextActionId) {
					return;
				}

				const nextAction = getActionById(nextActionId);

				if (!nextAction) {
					return;
				}

				state.activeGroup = nextAction.group;
				state.activeActionId = nextAction.id;
				state.detailActionId = state.detailActionId ? nextAction.id : null;
				state.playbackMode = nextPlaybackMode;
				state.previewTarget = {
					kind: 'action',
					actionId: nextAction.id,
				};
				render();
			});
		}

		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-detail-close]')) {
			button.addEventListener('click', () => {
				state.detailActionId = null;
				render();
			});
		}
	};

	render();

	return () => {
		root.innerHTML = '';
	};
}

export const petPlaygroundActionReviewDemo: PetPlaygroundDemoDefinition = {
	id: 'pet-action-review',
	label: '桌宠动作评审',
	description: '先按分组评审桌宠伪动画点子，再决定哪些要进入正式运行时。',
	render: () =>
		'<section class="pet-playground-demo pet-playground-action-review" data-action-review-demo-root></section>',
	setup: (container) => {
		const mountPoint = container.querySelector<HTMLElement>('[data-action-review-demo-root]');

		if (!mountPoint) {
			throw new Error('桌宠动作评审 demo 挂载失败');
		}

		return mountPetActionReviewSurface(mountPoint);
	},
};

export function mountPetActionReviewDemo(root: HTMLElement): () => void {
	root.innerHTML = petPlaygroundActionReviewDemo.render();
	return petPlaygroundActionReviewDemo.setup(root);
}
