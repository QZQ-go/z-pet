import {
	adaptAppliedPetActionForMode,
	type PetAppliedPetAction,
} from '../runtime/pet-applied-actions';
import { resolveAppliedActionLivePlaybackMode } from '../runtime/pet-motion-lifecycle';
import { renderPetMotionLayerStack } from '../runtime/pet-stage';
import { getPetModeClass, type PetMode } from '../runtime/pet-state';
import {
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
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

interface PetActionReviewDemoState {
	activeGroup: PetActionReviewDemoGroupId;
	activeActionId: string;
	playbackMode: 'once' | 'loop';
	previewTarget:
		| {
			kind: 'action';
			actionId: string;
		}
		| {
			kind: 'baseline';
			itemId: string;
		};
}

const SYSTEM_GROUP_ID = 'system' as const;

const PET_ACTION_REVIEW_DEMO_GROUPS: readonly PetActionReviewDemoGroup[] = [
	{ id: SYSTEM_GROUP_ID, label: '系统' },
	...PET_ACTION_REVIEW_GROUPS,
];

const IDLE_BASELINE_MISALIGNMENT_LABEL = '未对齐';

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function isSystemBaselineItem(item: PetActionReviewCanonicalItem): boolean {
	return item.role === 'system-baseline';
}

function getSystemBaselineItem(): PetActionReviewCanonicalItem {
	const baselineItem = PET_ACTION_REVIEW_CANONICAL_ITEMS.find(isSystemBaselineItem);

	if (!baselineItem) {
		throw new Error('Missing system baseline action review item.');
	}

	return baselineItem;
}

function getSystemBaselineItemById(itemId: string): PetActionReviewCanonicalItem {
	const baselineItem = PET_ACTION_REVIEW_CANONICAL_ITEMS.find(
		(item) => item.id === itemId && isSystemBaselineItem(item),
	);

	if (!baselineItem) {
		throw new Error(`Missing system baseline action review item: ${itemId}.`);
	}

	return baselineItem;
}

function getPlaybackModeLabel(playbackMode: 'once' | 'loop'): string {
	return playbackMode === 'once' ? '播放一次' : '循环播放';
}

function getEffectPresetTokens(effectPresets: readonly PetActionEffectPreset[]): string {
	return effectPresets.join(' ');
}

function getActionsForGroup(groupId: PetActionReviewGroupId): PetActionReviewDefinition[] {
	return PET_ACTION_REVIEW_DEFINITIONS.filter((action) => action.group === groupId);
}

function getActionById(actionId: string): PetActionReviewDefinition | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId);
}

function getCanonicalItemById(itemId: string): PetActionReviewCanonicalItem | undefined {
	return PET_ACTION_REVIEW_CANONICAL_ITEMS.find((item) => item.id === itemId);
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

function getReviewItemsForGroup(groupId: PetActionReviewDemoGroupId): PetActionReviewCanonicalItem[] {
	return PET_ACTION_REVIEW_CANONICAL_ITEMS.filter((item) => item.group === groupId);
}

function renderActionReviewGroupSelect(activeGroup: PetActionReviewDemoGroupId): string {
	return `
		<label class="pet-playground-action-review__group-select-wrap">
			<span class="pet-playground-action-review__group-select-label">动作分组</span>
			<select class="pet-playground-action-review__group-select" data-action-review-group-select aria-label="动作分组">
				${PET_ACTION_REVIEW_DEMO_GROUPS.map(
					(group) => `
						<option value="${group.id}"${group.id === activeGroup ? ' selected' : ''}>${group.label}</option>
					`,
				).join('')}
			</select>
		</label>
	`;
}

function renderActionDevelopmentPreviewSummary(
	item: PetActionReviewCanonicalItem,
	playbackMode: 'once' | 'loop',
): string {
	if (item.role === 'system-baseline') {
		return `
			<div class="pet-playground-action-review__preview-summary" data-action-console-preview-summary>
				<p class="pet-playground-action-review__preview-eyebrow">基础姿态基线</p>
				<h2 class="pet-playground-action-review__preview-title">${item.label}</h2>
				<p class="pet-playground-action-review__preview-english-name">${item.englishName}</p>
				<p class="pet-playground-action-review__preview-caption">${item.description}</p>
			</div>
		`;
	}

	const baseSlot = PET_ACTION_REVIEW_BASE_SLOTS[item.baseSlot];

	return `
		<div class="pet-playground-action-review__preview-summary" data-action-console-preview-summary>
			<p class="pet-playground-action-review__preview-eyebrow">效果预览</p>
			<h2 class="pet-playground-action-review__preview-title">${item.label}</h2>
			<p class="pet-playground-action-review__preview-english-name">${item.englishName}</p>
			<p class="pet-playground-action-review__preview-caption">当前以${getPlaybackModeLabel(playbackMode)}查看「${baseSlot.label} · ${baseSlot.englishName}」基础姿态上的动作提案。</p>
		</div>
	`;
}

function renderActionDevelopmentConsoleField({
	field,
	label,
	value,
}: {
	field: string;
	label: string;
	value: string;
}): string {
	return `
		<p class="pet-playground-action-review__console-field" data-action-console-canonical-field="${field}">
			<span>${label}</span>
			<strong>${escapeHtml(value)}</strong>
		</p>
	`;
}

function renderActionDevelopmentCanonicalPane(
	item: PetActionReviewCanonicalItem,
	playbackMode: 'once' | 'loop',
): string {
	const baseSlot = PET_ACTION_REVIEW_BASE_SLOTS[item.baseSlot];
	const motionTokens = item.effectPresets.join(' ');

	return `
		<section
			class="pet-playground-action-review__compare-pane pet-playground-action-review__canonical-pane"
			data-action-development-console-pane="canonical"
			data-action-console-selected-action-id="${escapeHtml(item.id)}"
		>
			<div class="pet-playground-action-review__compare-copy">
				<p class="pet-playground-action-review__preview-eyebrow">Canonical action definition</p>
				<h2 class="pet-playground-action-review__compare-title">动作定义</h2>
				${renderActionDevelopmentPreviewSummary(item, playbackMode)}
			</div>
			<div class="pet-playground-action-review__console-fields">
				${renderActionDevelopmentConsoleField({
					field: 'action-id',
					label: 'Action ID',
					value: item.id,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'label-zh',
					label: '中文名',
					value: item.label,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'name-en',
					label: 'English name',
					value: item.englishName,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'base-slot',
					label: 'Base slot',
					value: `${baseSlot.id} · ${baseSlot.label} · ${baseSlot.englishName}`,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'motion-tokens',
					label: 'Motion tokens',
					value: motionTokens,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'duration-ms',
					label: 'Duration',
					value: `${item.durationMs}ms`,
				})}
				${renderActionDevelopmentConsoleField({
					field: 'notes',
					label: 'Notes',
					value: item.notes,
				})}
			</div>
		</section>
	`;
}

function renderActionReviewCard(
	item: PetActionReviewCanonicalItem,
	selectedActionId: string | null,
	playbackMode: 'once' | 'loop',
): string {
	const isSystemBaseline = isSystemBaselineItem(item);
	const cardId = item.id;
	const title = isSystemBaseline ? `${item.label} · ${item.englishName}` : item.label;
	const englishName = item.englishName;
	const isActive = item.id === selectedActionId;
	const controlsMarkup = item.role === 'action-template'
		? `
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-trigger="${item.id}">切换</button>
			<button class="pet-playground-action-review__secondary-action" type="button" aria-pressed="${isActive && playbackMode === 'once' ? 'true' : 'false'}" data-action-review-card-playback="once" data-action-review-card-playback-action="${item.id}">一次</button>
			<button class="pet-playground-action-review__secondary-action" type="button" aria-pressed="${isActive && playbackMode === 'loop' ? 'true' : 'false'}" data-action-review-card-playback="loop" data-action-review-card-playback-action="${item.id}">循环</button>
		`
		: `
			<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-trigger="${item.id}">切换基线</button>
		`;

	return `
		<article class="pet-playground-action-review__card" data-action-review-card="${cardId}" data-action-review-item-role="${item.role}" data-action-review-item-group="${item.group}" data-action-review-item-base-slot="${item.baseSlot}" data-selected="${isActive ? 'true' : 'false'}">
			<div class="pet-playground-action-review__card-copy">
				<h3 class="pet-playground-action-review__card-title" data-action-review-card-title>${title}</h3>
				<p class="pet-playground-action-review__card-english-name">${englishName}</p>
			</div>
			<div class="pet-playground-action-review__card-controls" data-action-review-card-controls>
				${controlsMarkup}
			</div>
		</article>
	`;
}

function renderIdleBaselinePreview(item: PetActionReviewCanonicalItem): string {
	const idleBaseSlot = PET_ACTION_REVIEW_BASE_SLOTS[item.baseSlot];
	const playbackMode = item.playbackType;
	const effectPresetTokens = getEffectPresetTokens(item.effectPresets);

	return `
		<section class="pet-playground-action-review__preview-pane" data-action-review-preview-pane>
			<div
				class="pet-playground-action-review__preview-stage"
				data-action-review-preview-stage
				data-action-review-preview-item-id="${item.id}"
				data-action-review-preview-item-role="${item.role}"
				data-action-review-preview-item-group="${item.group}"
				data-preview-kind="baseline"
				data-base-slot-id="${idleBaseSlot.id}"
				data-playback-mode="${playbackMode}"
				data-effect-presets="${effectPresetTokens}"
			>
				<div class="pet-playground-action-review__preview-halo" aria-hidden="true"></div>
				<div class="pet-playground-action-review__preview-frame" data-action-review-preview-media>
					<div class="pet-playground-action-review__preview-tilt">
						<div class="pet-playground-action-review__preview-scale">
							<div class="pet-playground-action-review__preview-mask">
								<img class="pet-playground-action-review__preview-image" src="${item.baseAssetSrc}" alt="${item.label}" />
							</div>
						</div>
					</div>
				</div>
			</div>
			<div class="pet-playground-action-review__preview-status">
				<span class="pet-playground-action-review__preview-chip">preview kind · baseline</span>
				<span class="pet-playground-action-review__preview-chip">base slot id · ${idleBaseSlot.id}</span>
				<span class="pet-playground-action-review__preview-chip">${getPlaybackModeLabel(playbackMode)}</span>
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

function resolveRuntimeActionForItem(item: PetActionReviewCanonicalItem): PetAppliedPetAction | null {
	if (item.role !== 'action-template' || !item.runtimeRegistered) {
		return null;
	}

	return adaptAppliedPetActionForMode(item.id, item.baseSlot as PetMode);
}

function renderRuntimeStage({
	action,
	baseAssetSrc,
}: {
	action: PetAppliedPetAction;
	baseAssetSrc: string;
}): string {
	const livePlaybackMode = resolveAppliedActionLivePlaybackMode(action) ?? action.playbackMode;
	const cardModeClass = action.mode === 'working' ? 'pet-card--working' : 'pet-card--idle';
	const escapedActionId = escapeHtml(action.reviewActionId);
	const escapedRuntimeLabel = escapeHtml(action.label);
	const escapedEffectPresets = escapeHtml(action.effectPresets.join(' '));
	const escapedPlaybackMode = escapeHtml(livePlaybackMode);
	const escapedMode = escapeHtml(action.mode);
	const escapedModeClass = escapeHtml(getPetModeClass({ mode: action.mode }));
	const escapedBaseAssetSrc = escapeHtml(baseAssetSrc);

	return `
		<div
			class="pet-stage ${escapedModeClass} pet-playground-action-review__runtime-stage"
			data-action-review-runtime-stage
			data-runtime-kind="action"
			data-action-review-runtime-lifecycle="snapshot"
			data-action-id="${escapedActionId}"
			data-base-slot-id="${escapedMode}"
			data-pet-applied-action-id="${escapedActionId}"
			data-pet-applied-action-label="${escapedRuntimeLabel}"
			data-pet-effect-presets="${escapedEffectPresets}"
			data-pet-playback-mode="${escapedPlaybackMode}"
		>
			<div class="pet-card ${cardModeClass} pet-card--front-visible">
				<div class="pet-card__flip-layer">
					<div class="pet-card__face pet-card__face--front pet-card__face--idle" data-pet-face-visibility="visible">
						${renderPetMotionLayerStack(
							`<img class="pet-image pet-playground-action-review__runtime-image pet-card__image pet-card__image--front" src="${escapedBaseAssetSrc}" alt="${escapedRuntimeLabel}" draggable="false" />`,
						)}
					</div>
				</div>
			</div>
		</div>
	`;
}

function renderActionDevelopmentRuntimePane(item: PetActionReviewCanonicalItem): string {
	const runtimeAction = resolveRuntimeActionForItem(item);
	const registrationState = runtimeAction ? 'registered' : 'missing';
	const livePlaybackMode = runtimeAction
		? resolveAppliedActionLivePlaybackMode(runtimeAction) ?? runtimeAction.playbackMode
		: null;
	const lifecycleCopy = runtimeAction?.playbackMode === 'once'
		? `handoff · clears after ${runtimeAction.definition.durationMs}ms`
		: 'handoff · continuous';

	return `
		<section
			class="pet-playground-action-review__compare-pane pet-playground-action-review__runtime-pane"
			data-action-development-console-pane="runtime"
			data-action-console-selected-action-id="${escapeHtml(item.id)}"
			data-action-console-runtime-registration="${registrationState}"
		>
			<div class="pet-playground-action-review__compare-copy">
				<p class="pet-playground-action-review__preview-eyebrow">Runtime actual rendering</p>
				<h2 class="pet-playground-action-review__compare-title">运行时投影</h2>
				<p class="pet-playground-action-review__preview-caption">这里显示 runtime 会消费的 label、motion token 与 stage 数据。</p>
			</div>
			${
				runtimeAction
					? `
						${renderRuntimeStage({
							action: runtimeAction,
							baseAssetSrc: item.baseAssetSrc,
						})}
						<div class="pet-playground-action-review__preview-status">
							<span class="pet-playground-action-review__preview-chip">runtime label · ${escapeHtml(runtimeAction.label)}</span>
							<span class="pet-playground-action-review__preview-chip">action id · ${escapeHtml(runtimeAction.reviewActionId)}</span>
							<span class="pet-playground-action-review__preview-chip">live playback · ${escapeHtml(livePlaybackMode ?? runtimeAction.playbackMode)}</span>
							<span class="pet-playground-action-review__preview-chip">${escapeHtml(lifecycleCopy)}</span>
						</div>
					`
					: `
						<div class="pet-playground-action-review__runtime-empty" data-action-review-runtime-missing="${escapeHtml(item.id)}">
							<p>runtime 未注册</p>
							<span>canonical 与 authoring preview 仍可审阅，但不会在这里伪造真实 runtime stage。</span>
						</div>
					`
			}
		</section>
	`;
}

function renderActionReviewSurface(state: PetActionReviewDemoState): string {
	const focusedAction = getFocusedAction(state.activeGroup, state.activeActionId);
	const selectedActionId = state.previewTarget.kind === 'action' ? state.previewTarget.actionId : null;
	const selectedItem = state.previewTarget.kind === 'baseline'
		? getSystemBaselineItemById(state.previewTarget.itemId)
		: selectedActionId
			? getCanonicalItemById(selectedActionId)
			: null;
	const previewMarkup = state.previewTarget.kind === 'baseline'
		? renderIdleBaselinePreview(getSystemBaselineItemById(state.previewTarget.itemId))
		: focusedAction
			? renderActionReviewPreview(focusedAction, state.playbackMode)
			: '<section data-action-review-preview-pane></section>';

	return `
		<section data-action-review-shell data-action-development-console-root data-action-development-console-id="pet-action-review">
			<div class="pet-playground-action-review__console-header">
				<p class="pet-playground-action-review__preview-eyebrow">Action development console</p>
				<h1 class="pet-playground-action-review__console-title">桌宠动作开发控制台</h1>
				<p class="pet-playground-action-review__preview-caption">同一个动作 id 的 canonical、authoring preview 与 runtime 三层对照。</p>
			</div>
			<div class="pet-playground-action-review__layout" data-action-review-layout>
				<div class="pet-playground-action-review__compare-stack" data-action-development-console-compare-stack>
					${selectedItem ? renderActionDevelopmentCanonicalPane(selectedItem, state.playbackMode) : ''}
					<section
						class="pet-playground-action-review__compare-pane"
						data-action-development-console-pane="authoring-preview"
						data-action-console-selected-action-id="${escapeHtml(selectedItem?.id ?? '')}"
					>
						<div class="pet-playground-action-review__compare-copy">
							<p class="pet-playground-action-review__preview-eyebrow">Authoring preview rendering</p>
							<h2 class="pet-playground-action-review__compare-title">开发预览</h2>
							<p class="pet-playground-action-review__preview-caption">这里只保留 authoring preview 的视觉结果，动作说明集中在左侧。</p>
						</div>
						${previewMarkup}
					</section>
					${selectedItem ? renderActionDevelopmentRuntimePane(selectedItem) : ''}
				</div>
				<aside class="pet-playground-action-review__review-panel" data-action-review-review-panel data-action-review-switcher-panel="true">
					${renderActionReviewGroupSelect(state.activeGroup)}
					<div class="pet-playground-action-review__grid" data-action-review-grid>
						${getReviewItemsForGroup(state.activeGroup)
							.map((item) => renderActionReviewCard(item, selectedActionId, state.playbackMode))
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
		const groupSelect = root.querySelector<HTMLSelectElement>('[data-action-review-group-select]');

		if (groupSelect) {
			groupSelect.addEventListener('change', () => {
				const nextGroup = groupSelect.value as PetActionReviewDemoGroupId;

				if (!nextGroup) {
					return;
				}

				state.activeGroup = nextGroup;

				if (state.activeGroup === SYSTEM_GROUP_ID) {
					const baselineItem = getSystemBaselineItem();
					state.previewTarget = {
						kind: 'baseline',
						itemId: baselineItem.id,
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

				if (nextActionId === getSystemBaselineItem().id) {
					const baselineItem = getSystemBaselineItem();
					state.activeGroup = SYSTEM_GROUP_ID;
					state.previewTarget = {
						kind: 'baseline',
						itemId: baselineItem.id,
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
				state.playbackMode = nextPlaybackMode;
				state.previewTarget = {
					kind: 'action',
					actionId: nextAction.id,
				};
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
	label: '桌宠动作开发控制台',
	description: '同屏对照 canonical、authoring preview 与 runtime 的动作开发表面。',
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
