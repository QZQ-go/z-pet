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

type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const resizeCorners: ResizeCorner[] = [
	"top-left",
	"top-right",
	"bottom-left",
	"bottom-right",
];

function formatScaleLabel(scale: number, maxScale: number): string {
	const effectiveMaxScale = Math.min(
		MAX_PET_SCALE,
		Math.max(MIN_PET_SCALE, maxScale),
	);
	const labelRange = effectiveMaxScale - MIN_PET_SCALE;

	if (labelRange <= 0) {
		return "100%";
	}

	const normalizedScale = (scale - MIN_PET_SCALE) / labelRange;
	const clampedPercentage = Math.max(0, Math.min(1, normalizedScale));
	return `${Math.round(5 + clampedPercentage * 95)}%`;
}

function parseScaleLabel(text: string): number | null {
	const normalized = text.replace("%", "").trim();

	if (!/^\d{1,3}$/.test(normalized)) {
		return null;
	}

	const percentage = Number(normalized);
	return Number.isFinite(percentage) ? percentage : null;
}

function resolveScaleFromPercentage(percentage: number, maxScale: number): number {
	const effectiveMaxScale = Math.min(
		MAX_PET_SCALE,
		Math.max(MIN_PET_SCALE, maxScale),
	);
	const clampedPercentage = Math.max(5, Math.min(100, percentage));
	const normalizedScale = (clampedPercentage - 5) / 95;

	return clampPetScale(
		MIN_PET_SCALE + normalizedScale * (effectiveMaxScale - MIN_PET_SCALE),
		{ max: effectiveMaxScale },
	);
}

function resolvePercentageFromScale(scale: number, maxScale: number): number {
	const effectiveMaxScale = Math.min(
		MAX_PET_SCALE,
		Math.max(MIN_PET_SCALE, maxScale),
	);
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

function resolveManualResizeScaleFromScreenDelta(
	corner: ResizeCorner,
	dragStart: { startScreenX: number; startScreenY: number; startScale: number },
	pointerPosition: { x: number; y: number },
	maxScale: number,
): number {
	const widthDelta = corner.endsWith("left")
		? dragStart.startScreenX - pointerPosition.x
		: pointerPosition.x - dragStart.startScreenX;
	const heightDelta = corner.startsWith("top")
		? dragStart.startScreenY - pointerPosition.y
		: pointerPosition.y - dragStart.startScreenY;
	const scaleDeltaFromWidth = widthDelta / 360;
	const scaleDeltaFromHeight = heightDelta / 480;
	const combinedScaleDelta =
		Math.abs(scaleDeltaFromWidth) >= Math.abs(scaleDeltaFromHeight)
			? scaleDeltaFromWidth
			: scaleDeltaFromHeight;

	return clampPetScale(dragStart.startScale + combinedScaleDelta, {
		max: Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScale)),
	});
}

export async function mountPetResizeEditorApp(root: HTMLElement): Promise<void> {
	let activePayload: PetResizeEditorInitPayload | null = null;
	let draftScale = 1;
	let hasSentTerminalEvent = false;
	let isScaleInputEditing = false;
	let activeResizeSession: {
		corner: ResizeCorner;
		startScreenX: number;
		startScreenY: number;
		startScale: number;
	} | null = null;

	function syncSubjectPosition(
		subject: HTMLElement,
		payload: PetResizeEditorInitPayload,
	): void {
		const initialMainLeft =
			(payload.mainWindow.outerPositionPhysicalPx.x -
				payload.overlay.originPhysicalPx.x) /
			payload.overlay.scaleFactor;
		const initialMainTop =
			(payload.mainWindow.outerPositionPhysicalPx.y -
				payload.overlay.originPhysicalPx.y) /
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

		subject.style.left = `${Math.round(
			initialAnchor.x - draftLayout.subjectFrameSize.width / 2,
		)}px`;
		subject.style.top = `${Math.round(
			initialAnchor.y - draftLayout.subjectFrameSize.height,
		)}px`;
	}

	function syncScaleUi(): void {
		if (!activePayload) {
			return;
		}

		const subject = root.querySelector<HTMLElement>(
			"[data-resize-editor-subject]",
		);
		const stage = root.querySelector<HTMLElement>("[data-embedded-pet-stage]");
		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label-value]",
		);

		if (!subject || !stage || !scaleLabel) {
			return;
		}

		const layout = resolvePetLayoutContract(draftScale, false);
		stage.style.setProperty("--pet-scale", String(draftScale));
		stage.style.setProperty(
			"--pet-subject-frame-width",
			`${layout.subjectFrameSize.width}px`,
		);
		stage.style.setProperty(
			"--pet-subject-frame-height",
			`${layout.subjectFrameSize.height}px`,
		);
		subject.style.setProperty("--pet-scale", String(draftScale));
		subject.style.setProperty(
			"--pet-subject-frame-width",
			`${layout.subjectFrameSize.width}px`,
		);
		subject.style.setProperty(
			"--pet-subject-frame-height",
			`${layout.subjectFrameSize.height}px`,
		);
		if (!isScaleInputEditing) {
			scaleLabel.textContent = formatScaleLabel(
				draftScale,
				activePayload.maxPetScale,
			);
		}
		syncSubjectPosition(subject, activePayload);
	}

	function emitReady(
		phase: PetResizeEditorReadyPayload["phase"],
		handoffId?: string,
	): void {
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

	function setScaleInputEditing(isEditing: boolean): void {
		isScaleInputEditing = isEditing;
		const scaleLabel = root.querySelector<HTMLElement>("[data-resize-scale-label]");
		const scaleLabelValue = root.querySelector<HTMLElement>(
			"[data-resize-scale-label-value]",
		);

		if (!scaleLabel || !scaleLabelValue) {
			return;
		}

		if (isEditing) {
			scaleLabel.setAttribute("data-editing", "true");
			scaleLabelValue.setAttribute("contenteditable", "true");
			return;
		}

		scaleLabel.removeAttribute("data-editing");
		scaleLabelValue.setAttribute("contenteditable", "false");
	}

	function startScaleInputEditing(event: MouseEvent): void {
		if (!activePayload) {
			return;
		}

		const scaleLabelValue = root.querySelector<HTMLElement>(
			"[data-resize-scale-label-value]",
		);

		if (!scaleLabelValue) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		scaleLabelValue.textContent = String(
			resolvePercentageFromScale(draftScale, activePayload.maxPetScale),
		);
		setScaleInputEditing(true);
		scaleLabelValue.focus();

		const selection = scaleLabelValue.ownerDocument.getSelection();
		const range = scaleLabelValue.ownerDocument.createRange();
		range.selectNodeContents(scaleLabelValue);
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	function finishScaleInputEditing(options: { commit: boolean }): void {
		if (!isScaleInputEditing || !activePayload) {
			return;
		}

		const scaleLabelValue = root.querySelector<HTMLElement>(
			"[data-resize-scale-label-value]",
		);
		if (options.commit && scaleLabelValue) {
			const percentage = parseScaleLabel(scaleLabelValue.textContent ?? "");
			if (percentage !== null) {
				draftScale = resolveScaleFromPercentage(
					percentage,
					activePayload.maxPetScale,
				);
			}
		}

		setScaleInputEditing(false);
		syncScaleUi();
	}

	function handleScaleInputKeyDown(event: KeyboardEvent): void {
		if (event.key === "Enter") {
			event.preventDefault();
			finishScaleInputEditing({ commit: true });
			return;
		}

		if (event.key === "Escape") {
			event.preventDefault();
			finishScaleInputEditing({ commit: false });
		}
	}

	function handleWindowMouseMove(event: MouseEvent): void {
		if (!activePayload || !activeResizeSession) {
			return;
		}

		draftScale = resolveManualResizeScaleFromScreenDelta(
			activeResizeSession.corner,
			activeResizeSession,
			{ x: event.screenX, y: event.screenY },
			activePayload.maxPetScale,
		);
		syncScaleUi();
	}

	function handleWindowMouseUp(): void {
		if (!activeResizeSession) {
			return;
		}

		activeResizeSession = null;
		window.removeEventListener("mousemove", handleWindowMouseMove);
		window.removeEventListener("mouseup", handleWindowMouseUp);
	}

	function startResizeDrag(corner: ResizeCorner, event: MouseEvent): void {
		if (!activePayload || event.button !== 0) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		finishScaleInputEditing({ commit: true });
		activeResizeSession = {
			corner,
			startScreenX: event.screenX,
			startScreenY: event.screenY,
			startScale: draftScale,
		};
		window.addEventListener("mousemove", handleWindowMouseMove);
		window.addEventListener("mouseup", handleWindowMouseUp);
	}

	function render(payload: PetResizeEditorInitPayload): void {
		activePayload = payload;
		draftScale = clampPetScale(payload.petScale, { max: payload.maxPetScale });
		activeResizeSession = null;
		isScaleInputEditing = false;
		root.innerHTML = `
			<div class="pet-resize-editor-root">
				<div class="pet-resize-editor-subject" data-resize-editor-subject>
					${renderPetSubjectStage({
						visualSnapshot: payload.visualSnapshot,
						petScale: draftScale,
						label: "Desktop pet resize preview",
					})}
					<div class="pet-resize-overlay">
						<div class="pet-visual-frame" aria-hidden="true">
							${resizeCorners
								.map(
									(corner) =>
										`<button class="pet-resize-handle" type="button" aria-label="调整桌宠大小" data-resize-corner="${corner}"></button>`,
								)
								.join("")}
						</div>
						<div class="pet-resize-actions">
							<div class="pet-resize-scale-label" data-resize-scale-label title="双击输入目标大小"><span class="pet-resize-scale-label__value" data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false"></span></div>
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
			.querySelector<HTMLElement>("[data-resize-scale-label]")
			?.addEventListener("dblclick", startScaleInputEditing);
		root
			.querySelector<HTMLElement>("[data-resize-scale-label-value]")
			?.addEventListener("keydown", handleScaleInputKeyDown);
		root
			.querySelector<HTMLElement>("[data-resize-scale-label-value]")
			?.addEventListener("blur", () => {
				finishScaleInputEditing({ commit: true });
			});
		root.querySelectorAll<HTMLElement>("[data-resize-corner]").forEach((handle) => {
			handle.addEventListener("mousedown", (event) => {
				const corner = handle.dataset.resizeCorner as ResizeCorner | undefined;
				if (corner) {
					startResizeDrag(corner, event);
				}
			});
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
