import { isBuiltinPetSuiteId } from '../state/pet-suite-policy';
import type { PetStageViewportLayout } from '../runtime/pet-stage-viewport';
import {
	DEFAULT_PET_CHAT_STAGE_PROFILE,
	sanitizePetChatStageProfile,
	type PetChatStageProfile,
} from '../state/pet-chat-stage-profile';
import type { PetPreferences } from '../state/pet-preferences';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { escapeHtml } from './chat-html';
import type { PetChatCompanionStageSnapshot } from './pet-chat-companion-stage';
import type { PetChatCompanionStageLifecycleController } from './pet-chat-companion-stage-lifecycle';

function resolveCompanionStageProfile(snapshot: PetChatCompanionStageSnapshot | undefined): PetChatStageProfile | undefined {
	const library = snapshot?.preferences.suiteLibrary;
	const suite = library?.suites.find((candidate) => candidate.id === library.activeSuiteId) ?? library?.suites[0];
	return suite?.chatStage;
}

function renderCompanionStageAdjustmentPanel(
	profile: PetChatStageProfile,
	isSaving: boolean,
	notice?: string,
): string {
	return `
		<section class="pet-chat-stage-adjustment" data-chat-stage-adjustment role="dialog" aria-label="调整聊天舞台">
			<header class="pet-chat-stage-adjustment__header">
				<strong>调整聊天舞台</strong>
				<span>当前套组</span>
			</header>
			<label class="pet-chat-stage-adjustment__scale">
				<span>大小 <output data-chat-stage-scale-output aria-live="polite">${Math.round(profile.scaleMultiplier * 100)}%</output></span>
				<input data-chat-stage-scale type="range" min="0.5" max="2" step="0.01" value="${profile.scaleMultiplier}" aria-label="聊天舞台大小" aria-describedby="chat-stage-scale-range">
			</label>
			<p class="pet-chat-stage-adjustment__hint" id="chat-stage-scale-range"></p>
			<p class="pet-chat-stage-adjustment__hint">拖动桌宠调整位置 · 方向键微调</p>
			<div class="pet-chat-stage-adjustment__actions">
				<button class="pet-resize-action" data-chat-stage-recommend type="button" disabled aria-describedby="chat-stage-recommendation-hint">预览推荐位置</button>
				<span class="pet-chat-stage-adjustment__hint" id="chat-stage-recommendation-hint"></span>
			</div>
			<div class="pet-chat-stage-adjustment__actions">
				<button class="pet-resize-action pet-chat-stage-adjustment__reset" data-chat-stage-reset type="button"${isSaving ? ' disabled' : ''}>恢复默认</button>
				<span class="pet-chat-stage-adjustment__spacer"></span>
				<button class="pet-resize-action pet-chat-stage-adjustment__save" data-chat-stage-save type="button"${isSaving ? ' disabled' : ''}>${isSaving ? '保存中…' : '保存'}</button>
				<span aria-hidden="true">|</span>
				<button class="pet-resize-action pet-chat-stage-adjustment__cancel" data-chat-stage-cancel type="button"${isSaving ? ' disabled' : ''}>取消</button>
			</div>
			<p class="pet-chat-stage-adjustment__status" data-chat-stage-adjustment-status aria-live="polite">${notice ? escapeHtml(notice) : ''}</p>
		</section>
	`.trim();
}

interface CreatePetChatStageAdjustmentOptions {
	root: HTMLElement;
	snapshot: PetChatCompanionStageSnapshot | undefined;
	operations: PetPreferencesOperations | undefined;
	companionStageLifecycle: Pick<PetChatCompanionStageLifecycleController,
		'getLayout' | 'getRecommendedOffsetY' | 'prepareRecommendation' | 'setChatStageProfile'>;
	onBegin: () => void;
	render: () => void;
}

export function createPetChatStageAdjustment({
	root,
	snapshot,
	operations,
	companionStageLifecycle,
	onBegin,
	render,
}: CreatePetChatStageAdjustmentOptions) {
	let disposed = false;
	let isChatStageAdjusting = false;
	let isChatStageSaving = false;
	let chatStageAdjustmentNotice: string | undefined;
	let chatStageEditingSuiteId: string | undefined;
	let chatStageEditGeneration = 0;
	let chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
	let chatStageDraftProfile = chatStageSavedProfile;
	let chatStageDrag: {
		startX: number;
		startY: number;
		layout: PetStageViewportLayout;
		moved: boolean;
	} | undefined;
	let suppressCompanionClick = false;

	function displayedChatStageDraft(): PetChatStageProfile {
		return chatStageDraftProfile ?? {
			...DEFAULT_PET_CHAT_STAGE_PROFILE,
			offsetY: companionStageLifecycle.getRecommendedOffsetY() ?? 0,
		};
	}

	function setChatStageDraft(next: Partial<PetChatStageProfile>): void {
		if (isChatStageSaving) return;
		const sanitized = sanitizePetChatStageProfile({
			...displayedChatStageDraft(),
			...next,
			schemaVersion: 1,
		});
		if (!sanitized) return;
		chatStageDraftProfile = sanitized;
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		syncCompanionStageAdjustmentPanel();
	}

	function syncCompanionStageAdjustmentPanel(): void {
		if (disposed) return;
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		if (!stage) return;
		stage.dataset.chatCompanionStageAdjusting = isChatStageAdjusting ? 'true' : 'false';
		stage.tabIndex = 0;
		let panel = root.querySelector<HTMLElement>('[data-chat-stage-adjustment]');
		if (!isChatStageAdjusting) {
			panel?.remove();
			return;
		}
		const draft = displayedChatStageDraft();
		if (!panel) {
			root.querySelector('.pet-chat-shell')?.insertAdjacentHTML('beforeend', renderCompanionStageAdjustmentPanel(
				draft,
				isChatStageSaving,
				chatStageAdjustmentNotice,
			));
			panel = root.querySelector<HTMLElement>('[data-chat-stage-adjustment]');
		}
		const scale = panel?.querySelector<HTMLInputElement>('[data-chat-stage-scale]');
		const output = panel?.querySelector<HTMLOutputElement>('[data-chat-stage-scale-output]');
		if (scale) {
			scale.value = String(draft.scaleMultiplier);
			scale.disabled = isChatStageSaving;
		}
		const fit = companionStageLifecycle.getLayout()?.profileFit;
		const sizeRange = panel?.querySelector<HTMLElement>('#chat-stage-scale-range');
		if (sizeRange && fit) {
			const min = Math.round(Math.min(2, Math.max(0.5, fit.minMultiplier)) * 100);
			const max = Math.round(Math.min(2, Math.max(0.5, fit.maxMultiplier)) * 100);
			sizeRange.textContent = `当前有效范围 ${min}%–${max}%`;
		} else if (sizeRange) {
			sizeRange.textContent = '';
		}
		if (output) {
			const requested = Math.round(draft.scaleMultiplier * 100);
			const effective = fit ? Math.round(fit.effectiveMultiplier * 100) : requested;
			const reason = fit?.limit === 'width' ? '宽度已用满'
				: fit?.limit === 'height' ? '高度已用满'
				: fit?.limit === 'visibility' ? '已达可见下限' : '';
			const multiplier = requested === effective ? `${requested}%` : `请求 ${requested}% · 实际 ${effective}%`;
			const feedback = [multiplier, reason].filter(Boolean).join(' · ');
			if (output.value !== feedback) output.value = feedback;
		}
		companionStageLifecycle.prepareRecommendation();
		const recommendation = companionStageLifecycle.getRecommendedOffsetY();
		const recommend = panel?.querySelector<HTMLButtonElement>('[data-chat-stage-recommend]');
		const recommendationHint = panel?.querySelector<HTMLElement>('#chat-stage-recommendation-hint');
		const atRecommendation = recommendation !== undefined && Math.abs(recommendation - draft.offsetY) < 0.0001;
		if (recommend) recommend.disabled = isChatStageSaving || recommendation === undefined;
		if (recommendationHint) recommendationHint.textContent = recommendation === undefined
			? '当前暂无推荐' : atRecommendation ? '已在推荐位置' : '';
		const status = panel?.querySelector<HTMLElement>('[data-chat-stage-adjustment-status]');
		if (status) status.textContent = chatStageAdjustmentNotice ?? '';
		panel?.querySelectorAll<HTMLButtonElement>('[data-chat-stage-reset], [data-chat-stage-cancel], [data-chat-stage-save]').forEach((button) => {
			button.disabled = isChatStageSaving;
		});
		const save = panel?.querySelector<HTMLButtonElement>('[data-chat-stage-save]');
		if (save) save.textContent = isChatStageSaving ? '保存中…' : '保存';
	}

	function canAdjust(): boolean {
		return Boolean(snapshot) && !isBuiltinPetSuiteId(snapshot?.preferences.suiteLibrary.activeSuiteId);
	}

	function beginChatStageAdjustment(): void {
		if (disposed || !snapshot || isChatStageSaving || !canAdjust()) return;
		chatStageEditGeneration += 1;
		const suiteId = snapshot.preferences.suiteLibrary.activeSuiteId;
		chatStageEditingSuiteId = suiteId;
		chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
		chatStageDraftProfile = chatStageSavedProfile;
		chatStageAdjustmentNotice = undefined;
		isChatStageSaving = false;
		isChatStageAdjusting = true;
		onBegin();
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		render();
		const generation = chatStageEditGeneration;
		queueMicrotask(() => {
			if (!disposed && isChatStageAdjusting && generation === chatStageEditGeneration) {
				root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')?.focus();
			}
		});
	}

	function cancelChatStageAdjustment(): void {
		if (!isChatStageAdjusting || isChatStageSaving) return;
		chatStageDraftProfile = chatStageSavedProfile;
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		isChatStageAdjusting = false;
		chatStageAdjustmentNotice = undefined;
		chatStageEditingSuiteId = undefined;
		chatStageDrag = undefined;
		render();
		root.querySelector<HTMLElement>('[data-chat-companion-stage]')?.focus({ preventScroll: true });
	}

	function resetChatStageAdjustment(): void {
		if (isChatStageSaving) return;
		chatStageDraftProfile = undefined;
		companionStageLifecycle.setChatStageProfile(undefined);
		syncCompanionStageAdjustmentPanel();
	}

	async function saveChatStageAdjustment(): Promise<void> {
		if (!isChatStageAdjusting || isChatStageSaving) return;
		const operation = operations?.setActiveSuiteChatStage;
		if (!operation) {
			chatStageAdjustmentNotice = '当前聊天窗口暂不支持保存';
			syncCompanionStageAdjustmentPanel();
			return;
		}
		isChatStageSaving = true;
		const editGeneration = chatStageEditGeneration;
		const editingSuiteId = chatStageEditingSuiteId;
		chatStageAdjustmentNotice = '正在保存…';
		syncCompanionStageAdjustmentPanel();
		try {
			const outcome = await operation(chatStageDraftProfile, editingSuiteId);
			if (editGeneration !== chatStageEditGeneration || disposed) return;
			if (outcome.status === 'committed' || outcome.status === 'unchanged') {
				if (snapshot) snapshot.preferences = outcome.snapshot;
				chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
				chatStageDraftProfile = chatStageSavedProfile;
				isChatStageAdjusting = false;
				chatStageAdjustmentNotice = undefined;
				chatStageEditingSuiteId = undefined;
				companionStageLifecycle.setChatStageProfile(chatStageSavedProfile);
				render();
				root.querySelector<HTMLElement>('[data-chat-companion-stage]')?.focus({ preventScroll: true });
			} else {
				chatStageAdjustmentNotice = outcome.status === 'conflict'
					? '套组已更新，请取消后重新调整'
					: '保存失败，请重试';
			}
		} catch {
			if (editGeneration !== chatStageEditGeneration || disposed) return;
			chatStageAdjustmentNotice = '保存失败，请重试';
		} finally {
			if (editGeneration === chatStageEditGeneration) {
				isChatStageSaving = false;
				if (isChatStageAdjusting) syncCompanionStageAdjustmentPanel();
			}
		}
	}

	function moveChatStage(layout: PetStageViewportLayout, dx: number | undefined, dy: number | undefined): void {
		const { availableRect: available, visualRect: visual } = layout;
		if (available.width <= 0 || available.height <= 0) return;
		const next: Partial<PetChatStageProfile> = {};
		if (dx !== undefined) {
			const x = Math.min(Math.max(visual.x + dx, available.x), available.x + available.width - visual.width);
			next.offsetX = (x - (available.x + (available.width - visual.width) / 2)) / available.width;
		}
		if (dy !== undefined) {
			const y = Math.min(Math.max(visual.y + dy, available.y), available.y + available.height - visual.height);
			next.offsetY = (y - (available.y + available.height - visual.height)) / available.height;
		}
		setChatStageDraft(next);
	}

	function bind(stage: HTMLElement | null, signal: AbortSignal | undefined): void {
		stage?.addEventListener('pointerdown', (event) => {
			if (!isChatStageAdjusting || isChatStageSaving || event.button !== 0 || (event.target instanceof Element && event.target.closest('[data-chat-stage-adjustment]'))) {
				return;
			}
			const card = stage.querySelector<HTMLElement>('.pet-card');
			const cardRect = card?.getBoundingClientRect();
			if (!cardRect || event.clientX < cardRect.left || event.clientX > cardRect.right || event.clientY < cardRect.top || event.clientY > cardRect.bottom) {
				return;
			}
			const layout = companionStageLifecycle.getLayout();
			if (!layout) return;
			chatStageDrag = {
				startX: event.clientX,
				startY: event.clientY,
				layout,
				moved: false,
			};
			stage.setPointerCapture?.(event.pointerId);
			stage.focus({ preventScroll: true });
			event.preventDefault();
		}, { signal });

		stage?.addEventListener('pointermove', (event) => {
			if (!chatStageDrag) return;
			const dx = event.clientX - chatStageDrag.startX;
			const dy = event.clientY - chatStageDrag.startY;
			if (Math.abs(dx) > 2 || Math.abs(dy) > 2) chatStageDrag.moved = true;
			moveChatStage(chatStageDrag.layout, dx, dy);
			event.preventDefault();
		}, { signal });

		const finishStageDrag = (event: PointerEvent) => {
			if (!chatStageDrag) return;
			const didMove = chatStageDrag.moved;
			chatStageDrag = undefined;
			if (didMove) suppressCompanionClick = true;
			try { stage?.releasePointerCapture?.(event.pointerId); } catch { /* pointer capture may already be released */ }
		};
		stage?.addEventListener('pointerup', finishStageDrag, { signal });
		stage?.addEventListener('pointercancel', finishStageDrag, { signal });
		stage?.addEventListener('keydown', (event) => {
			if (!isChatStageAdjusting || isChatStageSaving || (event.target instanceof Element && event.target.closest('[data-chat-stage-adjustment]'))) return;
			const layout = companionStageLifecycle.getLayout();
			if (!layout || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
			event.preventDefault();
			const step = event.shiftKey ? 20 : 4;
			moveChatStage(layout, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : undefined,
				event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : undefined);
		}, { signal });

		root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')?.addEventListener('input', (event) => {
			setChatStageDraft({ scaleMultiplier: Number((event.currentTarget as HTMLInputElement).value) });
		}, { signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-recommend]')?.addEventListener('click', () => {
			const offsetY = companionStageLifecycle.getRecommendedOffsetY();
			if (chatStageDraftProfile && offsetY !== undefined) setChatStageDraft({ offsetY });
		}, { signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-reset]')?.addEventListener('click', resetChatStageAdjustment, { signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-cancel]')?.addEventListener('click', cancelChatStageAdjustment, { signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-save]')?.addEventListener('click', () => { void saveChatStageAdjustment(); }, { signal });
	}

	function syncPreferences(preferences: PetPreferences): void {
		if (disposed || !snapshot) return;
		const suiteChanged = snapshot.preferences.suiteLibrary.activeSuiteId !== preferences.suiteLibrary.activeSuiteId;
		snapshot.preferences = preferences;
		chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
		if (suiteChanged) {
			chatStageEditGeneration += 1;
			isChatStageAdjusting = false;
			isChatStageSaving = false;
			chatStageDrag = undefined;
			chatStageEditingSuiteId = undefined;
		}
		if (!isChatStageAdjusting) {
			chatStageDraftProfile = chatStageSavedProfile;
			companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		}
	}

	return {
		canAdjust,
		begin: beginChatStageAdjustment,
		cancel: cancelChatStageAdjustment,
		isAdjusting: () => isChatStageAdjusting,
		consumeClickSuppression() {
			const suppress = suppressCompanionClick;
			suppressCompanionClick = false;
			return suppress;
		},
		syncPanel: syncCompanionStageAdjustmentPanel,
		syncPreferences,
		bind,
		dispose() {
			disposed = true;
			chatStageEditGeneration += 1;
			chatStageDrag = undefined;
		},
	};
}
