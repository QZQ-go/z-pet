import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { createPetRuntimeProjection } from "../pet-app/runtime-projection";
import {
	createActionPreviewSession,
	type ActionPreviewSession,
	type ActionPreviewPhase,
} from "../runtime/action-preview-session";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { CustomActionGroupDraft } from "./action-editor-custom-group-form";

const PREVIEW_GROUP_ID = "authoring-action-group-preview";
const PHASE_LABELS: Record<ActionPreviewPhase, string> = {
	idle: "待命", trigger: "翻牌入场", action: "动作执行", hold: "姿态保持",
	fallback: "回到基础状态", error: "试演失败",
};

/** The draft exists only in this isolated runtime; preview never saves it. */
export function mountActionEditorCreateGroupPreview({
	form,
	signal,
	appearance,
	performanceProfile,
	getDraft,
	getActionTemplates,
}: {
	form: HTMLFormElement;
	signal: AbortSignal;
	appearance: PetAppearanceConfig;
	performanceProfile?: PetPerformanceProfile;
	getDraft: () => CustomActionGroupDraft;
	getActionTemplates: () => readonly PetActionTemplateDefinitionV1[];
}): { restart(): void } {
	const host = form.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host]")!;
	const status = form.querySelector<HTMLElement>("[data-action-editor-create-group-preview-status]")!;
	const play = form.querySelector<HTMLButtonElement>("[data-action-editor-create-group-preview-play]")!;
	const stop = form.querySelector<HTMLButtonElement>("[data-action-editor-create-group-preview-stop]")!;
	let session: ActionPreviewSession | null = null;
	const restart = (): void => {
		if (signal.aborted) return;
		session?.destroy();
		const draft = getDraft();
		const projection = createPetRuntimeProjection({
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			actionTemplates: getActionTemplates(),
			createdActionGroups: [{ ...draft, id: PREVIEW_GROUP_ID }],
		});
		const group = projection.actionGroups.find((candidate) => candidate.id === PREVIEW_GROUP_ID);
		session = createActionPreviewSession({
			host,
			appearance,
			performanceProfile,
			projection,
			label: `${draft.name}预览`,
			isRequestPlayable: () => Boolean(group?.summary.hasRuntimeAction),
			onStateChange(next) {
				form.dataset.actionEditorCreateGroupPreviewPhase = next.phase;
				status.textContent = next.message ?? PHASE_LABELS[next.phase];
				stop.disabled = next.request === null;
				play.textContent = next.lastRequest ? "重播" : "播放";
			},
		});
		session.play({
			id: draft.selectedAppliedActionId ?? PREVIEW_GROUP_ID,
			actionGroupId: PREVIEW_GROUP_ID,
			playbackMode: group?.summary.previewRuntimePlaybackType ?? "once",
		});
	};
	play.addEventListener("click", restart, { signal });
	stop.addEventListener("click", () => session?.stop(), { signal });
	signal.addEventListener("abort", () => {
		session?.destroy();
		session = null;
	}, { once: true });
	restart();
	return { restart };
}
