import { getAppliedPetActionGroups } from './pet-applied-actions';
import {
	PET_ACTION_REVIEW_BASE_SLOTS,
	PET_ACTION_REVIEW_DEFINITIONS,
	PET_ACTION_REVIEW_GROUPS,
	type PetActionEffectPreset,
	type PetActionReviewDefinition,
	type PetActionReviewGroupId,
} from './pet-playground-action-review-model';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface PetActionReviewDemoState {
	activeGroup: PetActionReviewGroupId;
	activeActionId: string;
	playbackMode: 'once' | 'loop';
}

const PET_ACTION_EFFECT_PRESET_LABELS: Record<PetActionEffectPreset, string> = {
	'translate-y-bob': '上下轻晃',
	'scale-pulse': '轻微缩放',
	'micro-tilt': '细小歪头',
	'overshoot-bounce': '回弹过冲',
	'freeze-then-release': '停顿后释放',
	'peek-hide-reveal': '探头显隐',
	'soft-opacity-breath': '呼吸明暗',
	'alert-pop': '警觉弹起',
};

function getPlaybackModeLabel(playbackMode: 'once' | 'loop'): string {
	return playbackMode === 'once' ? '播放一次' : '循环播放';
}

function getCurrentArtStatusLabel(requiresNewArt: boolean): string {
	return requiresNewArt ? '需要新素材' : '复用现有素材';
}

function getEffectPresetLabels(effectPresets: readonly PetActionEffectPreset[]): string {
	return effectPresets.map((preset) => PET_ACTION_EFFECT_PRESET_LABELS[preset]).join('、');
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

function getFocusedAction(
	activeGroup: PetActionReviewGroupId,
	activeActionId: string,
): PetActionReviewDefinition | undefined {
	return getActionById(activeActionId) ?? getActionsForGroup(activeGroup)[0];
}

function renderActionReviewGroupNav(activeGroup: PetActionReviewGroupId): string {
	return PET_ACTION_REVIEW_GROUPS.map(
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

function renderActionReviewCard(action: PetActionReviewDefinition, activeActionId: string): string {
	const isActive = action.id === activeActionId;

	return `
		<article class="pet-playground-action-review__card" data-action-review-card="${action.id}" data-selected="${isActive ? 'true' : 'false'}">
			<div class="pet-playground-action-review__card-copy">
				<h3 class="pet-playground-action-review__card-title">${action.label}</h3>
				<p class="pet-playground-action-review__card-intention" data-action-review-card-intention>${action.description}</p>
			</div>
			<div class="pet-playground-action-review__card-meta">
				<p class="pet-playground-action-review__card-status" data-action-review-card-status>${getCurrentArtStatusLabel(action.requiresNewArt)}</p>
				<p class="pet-playground-action-review__card-effects">预设：${getEffectPresetLabels(action.effectPresets)}</p>
			</div>
			<div class="pet-playground-action-review__card-controls" data-action-review-card-controls>
				<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-trigger="${action.id}">查看详情</button>
				<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-playback="once" data-action-review-card-playback-action="${action.id}">播放一次</button>
				<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-card-playback="loop" data-action-review-card-playback-action="${action.id}">循环播放</button>
			</div>
		</article>
	`;
}

function renderActionReviewPreview(
	action: PetActionReviewDefinition,
	playbackMode: 'once' | 'loop',
): string {
	return `
		<section class="pet-playground-action-review__preview-pane" data-action-review-preview-pane>
			<div class="pet-playground-action-review__preview-copy">
				<p class="pet-playground-action-review__preview-eyebrow">效果预览</p>
				<h2 class="pet-playground-action-review__preview-title">${action.label}</h2>
				<p class="pet-playground-action-review__preview-caption">当前以${getPlaybackModeLabel(playbackMode)}查看 ${PET_ACTION_REVIEW_BASE_SLOTS[action.baseSlot].label} 姿态上的动作提案。</p>
			</div>
			<div
				class="pet-playground-action-review__preview-stage"
				data-action-review-preview-stage
				data-action-id="${action.id}"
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
				<span class="pet-playground-action-review__preview-chip">基础姿态 · ${PET_ACTION_REVIEW_BASE_SLOTS[action.baseSlot].label}</span>
				<span class="pet-playground-action-review__preview-chip">${getPlaybackModeLabel(playbackMode)}</span>
			</div>
		</section>
	`;
}

function renderActionReviewFocus(
	action: PetActionReviewDefinition,
	playbackMode: 'once' | 'loop',
): string {
	return `
		<section class="pet-playground-action-review__focus" data-action-review-focus data-playback-mode="${playbackMode}">
			<div class="pet-playground-action-review__focus-copy">
				<p class="pet-playground-action-review__focus-eyebrow">动作评审</p>
				<h2 class="pet-playground-action-review__focus-title" data-action-review-focus-title>${action.label}</h2>
				<p class="pet-playground-action-review__focus-description">${action.description}</p>
			</div>
			<div class="pet-playground-action-review__focus-metadata">
				<p class="pet-playground-action-review__focus-meta" data-action-review-focus-base-slot>基础姿态：${PET_ACTION_REVIEW_BASE_SLOTS[action.baseSlot].label}</p>
				<p class="pet-playground-action-review__focus-meta" data-action-review-focus-review-asset>评审素材：${action.baseAssetSrc}</p>
				<p class="pet-playground-action-review__focus-meta" data-action-review-focus-effect-presets>效果预设：${getEffectPresetLabels(action.effectPresets)}</p>
				<p class="pet-playground-action-review__focus-meta" data-action-review-focus-duration>时长：${action.durationMs}ms</p>
				<p class="pet-playground-action-review__focus-meta" data-action-review-focus-loop-mode>播放模式：${getPlaybackModeLabel(playbackMode)}</p>
				<p class="pet-playground-action-review__focus-notes">${action.notes}</p>
			</div>
			<div class="pet-playground-action-review__focus-controls" data-action-review-focus-controls>
				<button class="pet-playground-action-review__primary-action" type="button" data-action-review-playback="once">播放一次</button>
				<button class="pet-playground-action-review__secondary-action" type="button" data-action-review-playback="loop">循环播放</button>
			</div>
		</section>
	`;
}

function renderAppliedActionSection(): string {
	return `
		<section class="pet-playground-action-review__applied" data-action-review-applied>
			<div class="pet-playground-action-review__applied-header">
				<p class="pet-playground-action-review__focus-eyebrow">已落地</p>
				<h2 class="pet-playground-action-review__focus-title" data-action-review-applied-title>桌宠动作已应用</h2>
			</div>
			<div class="pet-playground-action-review__applied-groups">
				${getAppliedPetActionGroups()
					.map(
						(group) => `
							<section class="pet-playground-action-review__applied-group" data-action-review-applied-group="${group.id}">
								<div class="pet-playground-action-review__applied-group-copy">
									<h3 class="pet-playground-action-review__card-title">${group.label}</h3>
									<p class="pet-playground-action-review__card-intention">${group.description}</p>
								</div>
								<div class="pet-playground-action-review__applied-grid">
									${group.entries
										.map(
											(action) => `
												<article class="pet-playground-action-review__applied-card" data-action-review-applied-card="${action.reviewActionId}">
													<div class="pet-playground-action-review__card-copy">
														<h4 class="pet-playground-action-review__card-title">${action.label}</h4>
														<p class="pet-playground-action-review__card-intention">当前落到 ${PET_ACTION_REVIEW_BASE_SLOTS[action.mode].label} 这条桌宠行为上。</p>
													</div>
													<div class="pet-playground-action-review__card-meta">
														<p class="pet-playground-action-review__card-status">触发方式：${action.triggerType === 'automatic' ? '自动切换' : '手动触发'}</p>
														<p class="pet-playground-action-review__card-effects">预设：${getEffectPresetLabels(action.effectPresets)}</p>
													</div>
												</article>
											`,
										)
										.join('')}
								</div>
							</section>
						`,
					)
					.join('')}
			</div>
		</section>
	`;
}

function renderActionReviewSurface(state: PetActionReviewDemoState): string {
	const focusedAction = getFocusedAction(state.activeGroup, state.activeActionId);
	const previewMarkup = focusedAction
		? renderActionReviewPreview(focusedAction, state.playbackMode)
		: '<section data-action-review-preview-pane></section>';
	const focusMarkup = focusedAction
		? renderActionReviewFocus(focusedAction, state.playbackMode)
		: '<section data-action-review-focus></section>';

	return `
		<section data-action-review-shell>
			<div class="pet-playground-action-review__layout" data-action-review-layout>
				${previewMarkup}
				<aside class="pet-playground-action-review__review-panel" data-action-review-review-panel>
					<nav class="pet-playground-action-review__group-nav-list" data-action-review-group-nav-list>
						${renderActionReviewGroupNav(state.activeGroup)}
					</nav>
					${renderAppliedActionSection()}
					<div class="pet-playground-action-review__grid" data-action-review-grid>
						${getActionsForGroup(state.activeGroup)
							.map((action) => renderActionReviewCard(action, focusedAction?.id ?? state.activeActionId))
							.join('')}
					</div>
					${focusMarkup}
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
	};

	const render = (): void => {
		root.innerHTML = renderActionReviewSurface(state);
		bindEvents();
	};

	const bindEvents = (): void => {
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-group-nav]')) {
			button.addEventListener('click', () => {
				const nextGroup = button.dataset.actionReviewGroupNav as PetActionReviewGroupId | undefined;

				if (!nextGroup) {
					return;
				}

				state.activeGroup = nextGroup;
				state.activeActionId = getActionsForGroup(state.activeGroup)[0]?.id ?? state.activeActionId;
				render();
			});
		}

		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-card-trigger]')) {
			button.addEventListener('click', () => {
				const nextActionId = button.dataset.actionReviewCardTrigger;

				if (!nextActionId) {
					return;
				}

				const nextAction = getActionById(nextActionId);

				if (!nextAction) {
					return;
				}

				state.activeGroup = nextAction.group;
				state.activeActionId = nextAction.id;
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
				render();
			});
		}

		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action-review-playback]')) {
			button.addEventListener('click', () => {
				const nextPlaybackMode = button.dataset.actionReviewPlayback as
					| 'once'
					| 'loop'
					| undefined;

				if (!nextPlaybackMode) {
					return;
				}

				state.playbackMode = nextPlaybackMode;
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
