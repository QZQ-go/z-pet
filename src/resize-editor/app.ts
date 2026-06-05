import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { resolvePetLayoutContract } from "../pet-app/layout";
import { renderPetSubjectStage } from "../runtime/pet-stage";
import {
	MAX_PET_SCALE,
	MIN_PET_SCALE,
	clampPetScale,
} from "../state/pet-preferences";
import {
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_CLOSED_EVENT,
	PET_RESIZE_EDITOR_INIT_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
} from "./events";

function formatScaleLabel(scale: number, maxScale: number): string {
	const effectiveMaxScale = Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScale));
	const labelRange = effectiveMaxScale - MIN_PET_SCALE;

	if (labelRange <= 0) {
		return "100%";
	}

	const normalizedScale = (scale - MIN_PET_SCALE) / labelRange;
	const clampedPercentage = Math.max(0, Math.min(1, normalizedScale));
	return `${Math.round(5 + clampedPercentage * 95)}%`;
}

function resolveScaleFromPercentage(percentage: number, maxScale: number): number {
	const effectiveMaxScale = Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScale));
	const clampedPercentage = Math.max(5, Math.min(100, percentage));
	const normalizedScale = (clampedPercentage - 5) / 95;

	return clampPetScale(
		MIN_PET_SCALE + normalizedScale * (effectiveMaxScale - MIN_PET_SCALE),
		{ max: effectiveMaxScale },
	);
}

function resolvePercentageFromScale(scale: number, maxScale: number): number {
	const effectiveMaxScale = Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScale));
	const labelRange = effectiveMaxScale - MIN_PET_SCALE;

	if (labelRange <= 0) {
		return 100;
	}

	const normalizedScale = (scale - MIN_PET_SCALE) / labelRange;
	return Math.round(5 + Math.max(0, Math.min(1, normalizedScale)) * 95);
}

function closeEditorWindow(): void {
	try {
		void getCurrentWindow().close();
	} catch {
		window.close();
	}
}

export async function mountPetResizeEditorApp(root: HTMLElement): Promise<void> {
	let activePayload: PetResizeEditorInitPayload | null = null;
	let draftScale = 1;
	let hasSentTerminalEvent = false;

	function syncSubjectPosition(subject: HTMLElement, payload: PetResizeEditorInitPayload): void {
		const initialMainLeft =
			(payload.mainWindow.outerPositionPhysicalPx.x - payload.overlay.originPhysicalPx.x) /
			payload.overlay.scaleFactor;
		const initialMainTop =
			(payload.mainWindow.outerPositionPhysicalPx.y - payload.overlay.originPhysicalPx.y) /
			payload.overlay.scaleFactor;
		const initialLayout = resolvePetLayoutContract(payload.petScale, false);
		const initialAnchor = {
			x:
				initialMainLeft +
				initialLayout.subjectFrameOffset.x +
				initialLayout.subjectFrameSize.width / 2,
			y:
				initialMainTop +
				initialLayout.subjectFrameOffset.y +
				initialLayout.subjectFrameSize.height,
		};
		const draftLayout = resolvePetLayoutContract(draftScale, false);

		subject.style.left = `${Math.round(initialAnchor.x - draftLayout.subjectFrameSize.width / 2)}px`;
		subject.style.top = `${Math.round(initialAnchor.y - draftLayout.subjectFrameSize.height)}px`;
	}

	function syncScaleUi(): void {
		if (!activePayload) {
			return;
		}

		const subject = root.querySelector<HTMLElement>("[data-resize-editor-subject]");
		const stage = root.querySelector<HTMLElement>("[data-embedded-pet-stage]");
		const scaleLabel = root.querySelector<HTMLElement>("[data-resize-editor-scale]");
		const slider = root.querySelector<HTMLInputElement>("[data-resize-editor-slider]");

		if (!subject || !stage || !scaleLabel || !slider) {
			return;
		}

		const layout = resolvePetLayoutContract(draftScale, false);
		stage.style.setProperty("--pet-scale", String(draftScale));
		stage.style.setProperty("--pet-subject-frame-width", `${layout.subjectFrameSize.width}px`);
		stage.style.setProperty("--pet-subject-frame-height", `${layout.subjectFrameSize.height}px`);
		subject.style.setProperty("--pet-scale", String(draftScale));
		subject.style.setProperty("--pet-subject-frame-width", `${layout.subjectFrameSize.width}px`);
		subject.style.setProperty("--pet-subject-frame-height", `${layout.subjectFrameSize.height}px`);
		scaleLabel.textContent = formatScaleLabel(draftScale, activePayload.maxPetScale);
		slider.value = String(resolvePercentageFromScale(draftScale, activePayload.maxPetScale));
		syncSubjectPosition(subject, activePayload);
	}

	function emitReady(phase: PetResizeEditorReadyPayload["phase"], handoffId?: string): void {
		void emit(PET_RESIZE_EDITOR_READY_EVENT, { handoffId, phase });
	}

	function cancelEditor(): void {
		if (hasSentTerminalEvent) {
			return;
		}
		hasSentTerminalEvent = true;
		void emit(PET_RESIZE_EDITOR_CANCEL_EVENT, {
			handoffId: activePayload?.handoffId,
		}).finally(closeEditorWindow);
	}

	function render(payload: PetResizeEditorInitPayload): void {
		activePayload = payload;
		draftScale = clampPetScale(payload.petScale, { max: payload.maxPetScale });
		root.innerHTML = `
			<div class="pet-resize-editor-root">
				<div class="pet-resize-editor-subject" data-resize-editor-subject>
					${renderPetSubjectStage({
						visualSnapshot: payload.visualSnapshot,
						petScale: draftScale,
						label: "Desktop pet resize preview",
					})}
					<div class="pet-resize-overlay">
						<div class="pet-visual-frame" aria-hidden="true"></div>
						<div class="pet-resize-actions">
							<div class="pet-resize-scale-label" data-resize-editor-scale></div>
							<input class="pet-resize-editor-slider" data-resize-editor-slider type="range" min="5" max="100" step="1" aria-label="目标大小百分比" />
							<button class="pet-resize-action" type="button" data-resize-editor-action="apply">保存</button>
							<button class="pet-resize-action" type="button" data-resize-editor-action="cancel">取消</button>
						</div>
					</div>
				</div>
			</div>
		`;
		root
			.querySelector<HTMLElement>("[data-resize-editor-action='apply']")
			?.addEventListener("click", () => {
				if (!activePayload || hasSentTerminalEvent) {
					return;
				}
				hasSentTerminalEvent = true;
				void emit(PET_RESIZE_EDITOR_APPLY_EVENT, {
					handoffId: activePayload.handoffId,
					petScale: draftScale,
				} satisfies PetResizeEditorApplyPayload).finally(closeEditorWindow);
			});
		root
			.querySelector<HTMLElement>("[data-resize-editor-action='cancel']")
			?.addEventListener("click", cancelEditor);
		root
			.querySelector<HTMLInputElement>("[data-resize-editor-slider]")
			?.addEventListener("input", (event) => {
				const target = event.currentTarget;
				if (!activePayload || !(target instanceof HTMLInputElement)) {
					return;
				}
				draftScale = resolveScaleFromPercentage(Number(target.value), activePayload.maxPetScale);
				syncScaleUi();
			});
		syncScaleUi();
		requestAnimationFrame(() => {
			emitReady("preview", payload.handoffId);
		});
	}

	window.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			cancelEditor();
		}
	});
	window.addEventListener("beforeunload", () => {
		if (hasSentTerminalEvent) {
			return;
		}
		hasSentTerminalEvent = true;
		void emit(PET_RESIZE_EDITOR_CLOSED_EVENT, {
			handoffId: activePayload?.handoffId,
		});
	});

	await listen<PetResizeEditorInitPayload>(PET_RESIZE_EDITOR_INIT_EVENT, (event) => {
		render(event.payload);
	});
	root.innerHTML = '<div class="pet-resize-editor-root"></div>';
	emitReady("boot");
}
