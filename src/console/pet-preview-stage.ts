import { renderPetMotionLayerStack } from "../runtime/pet-stage";
import { escapeHtml } from "./rendering";

type PreviewStageAttributeValue = string | boolean | null | undefined;
export type ConsolePetStageVariant =
	| "object-detail"
	| "authoring-main"
	| "authoring-compact";

export interface RenderConsolePetPreviewStageOptions {
	slot: string;
	name: string;
	previewSrc: string;
	stageClassName?: string;
	stageVariant?: ConsolePetStageVariant;
	stageAttributes?: Record<string, PreviewStageAttributeValue>;
	imageClassName: string;
	imageAttributes?: Record<string, PreviewStageAttributeValue>;
	appliedActionId?: string | null;
	playbackMode?: "once" | "loop" | null;
	effectPresets?: string;
}

export interface RenderConsolePetStageFrameOptions {
	content: string;
	className?: string;
	variant?: ConsolePetStageVariant;
	attributes?: Record<string, PreviewStageAttributeValue>;
	actionMarkup?: string;
	tagName?: "div" | "span";
}

function renderAttribute(
	name: string,
	value: PreviewStageAttributeValue,
): string {
	if (value === null || value === undefined || value === false) {
		return "";
	}

	if (value === true) {
		return ` ${name}`;
	}

	return ` ${name}="${escapeHtml(value)}"`;
}

function renderAttributes(
	attributes: Record<string, PreviewStageAttributeValue> | undefined,
): string {
	if (!attributes) {
		return "";
	}

	return Object.entries(attributes)
		.map(([name, value]) => renderAttribute(name, value))
		.join("");
}

export function renderConsolePetPreviewStage({
	slot,
	name,
	previewSrc,
	stageClassName = "",
	stageVariant,
	stageAttributes,
	imageClassName,
	imageAttributes,
	appliedActionId = null,
	playbackMode = null,
	effectPresets = "",
}: RenderConsolePetPreviewStageOptions): string {
	const normalizedEffectPresets = effectPresets.trim();
	const escapedPreviewSrc = escapeHtml(previewSrc);
	const escapedName = escapeHtml(name);
	const petRuntimeAttributes = {
		"data-pet-applied-action-id": appliedActionId,
		"data-pet-playback-mode": playbackMode,
		"data-pet-effect-presets":
			normalizedEffectPresets.length > 0 ? normalizedEffectPresets : null,
	};
	const mergedStageAttributes = {
		"data-console-pet-stage-variant": stageVariant,
		...stageAttributes,
		...petRuntimeAttributes,
	};
	const mergedImageAttributes = {
		"data-settings-preview": slot,
		...imageAttributes,
	};

	const normalizedClassName = stageClassName.trim();
	const stageClasses = [
		"pet-stage",
		"pet-console-pet-preview-stage",
		normalizedClassName,
	]
		.filter((value) => value.length > 0)
		.join(" ");

	return `
		<span
			class="${stageClasses}"
			${renderAttributes(mergedStageAttributes)}
		>
			<span class="pet-card pet-card--idle pet-card--front-visible">
				<span class="pet-card__flip-layer">
					<span
						class="pet-card__face pet-card__face--front pet-card__face--idle"
						data-pet-face-visibility="visible"
					>
						${renderPetMotionLayerStack(
							`
							<img
								class="pet-image ${imageClassName} pet-card__image pet-card__image--front"
								${renderAttributes(mergedImageAttributes)}
								src="${escapedPreviewSrc}"
								alt="${escapedName}"
								draggable="false"
							/>
						`.trim(),
						)}
					</span>
				</span>
			</span>
		</span>
	`.trim();
}

export function renderConsolePetStageFrame({
	content,
	className = "",
	variant = "authoring-main",
	attributes,
	actionMarkup = "",
	tagName = "div",
}: RenderConsolePetStageFrameOptions): string {
	const normalizedClassName = className.trim();
	const frameClassName = [
		"pet-console-pet-stage-frame",
		normalizedClassName,
	]
		.filter((value) => value.length > 0)
		.join(" ");

	return `
		<${tagName} class="${frameClassName}" data-console-pet-stage-frame="${variant}"${renderAttributes(attributes)}>
			${actionMarkup}
			${content}
		</${tagName}>
	`.trim();
}
