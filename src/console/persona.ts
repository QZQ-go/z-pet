import {
	PET_AI_PERSONA_LIMITS,
	sanitizePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import {
	resolveAssetForSlot,
	type PetAppearanceConfig,
} from "../asset-store/pet-appearance";
import { renderDividerEditor } from "./divider-panel";
import {
	renderConsolePetPreviewStage,
	renderConsolePetStageFrame,
} from "./pet-preview-stage";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type PetTraitsDraftField =
	| "shortDescription"
	| "coreTraits"
	| "relationshipToUser"
	| "tone"
	| "catchphrases"
	| "memorySummary";

export interface PetTraitsDraft {
	name: string;
	avatarSrc: string;
	shortDescription: string;
	/** 一行一条；保存时按 `parsePersonaList` 的切分规则还原为 `soul.coreTraits`。 */
	coreTraits: string;
	relationshipToUser: string;
	tone: string;
	/** 一行一条；保存时按 `parsePersonaList` 的切分规则还原为 `speechStyle.catchphrases`。 */
	catchphrases: string;
	memorySummary: string;
	/** 作者产出、默认编辑面不写入；仅用于只读展示。 */
	exampleLines: string[];
}

export interface PetTraitsDraftFieldError {
	field: PetTraitsDraftField;
	message: string;
}

export function joinPersonaList(values: string[] | undefined): string {
	return values?.join("\n") ?? "";
}

export function parsePersonaList(value: string): string[] {
	return value
		.split(/\n|；|;/u)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
}

export function createPetTraitsDraftFromPersona(
	aiPersona: PetAiPersona,
): PetTraitsDraft {
	return {
		name: aiPersona.identity.name,
		avatarSrc: aiPersona.identity.avatarSrc ?? "",
		shortDescription: aiPersona.identity.shortDescription ?? "",
		coreTraits: joinPersonaList(aiPersona.soul.coreTraits),
		relationshipToUser: aiPersona.soul.relationshipToUser ?? "",
		tone: aiPersona.speechStyle.tone,
		catchphrases: joinPersonaList(aiPersona.speechStyle.catchphrases),
		memorySummary: aiPersona.memorySummary ?? "",
		exampleLines: aiPersona.speechStyle.exampleLines ?? [],
	};
}

// 保存只写默认编辑面拥有的字段。作者产出（exampleLines）与调用方未编辑的字段
// 一律来自 previousPersona，不再重建整个 speechStyle，也不再清空无关字段。
export function createPetAiPersonaFromTraitsDraft(
	traitsDraft: PetTraitsDraft,
	previousPersona: PetAiPersona,
): PetAiPersona {
	return sanitizePetAiPersona({
		...previousPersona,
		identity: {
			...previousPersona.identity,
			name: traitsDraft.name,
			avatarSrc: traitsDraft.avatarSrc,
			shortDescription: traitsDraft.shortDescription,
		},
		soul: {
			...previousPersona.soul,
			coreTraits: parsePersonaList(traitsDraft.coreTraits),
			relationshipToUser: traitsDraft.relationshipToUser,
		},
		speechStyle: {
			...previousPersona.speechStyle,
			tone: traitsDraft.tone,
			catchphrases: parsePersonaList(traitsDraft.catchphrases),
		},
		memorySummary: traitsDraft.memorySummary,
	});
}

// 上限与 sanitize 同源（`PET_AI_PERSONA_LIMITS`）。名称只由输入框的 maxlength 约束：
// 它的产品上限（24）低于存储上限（120），更长的历史值不应把整份草稿判为非法。
export function validatePetTraitsDraft(
	traitsDraft: PetTraitsDraft,
): PetTraitsDraftFieldError[] {
	const errors: PetTraitsDraftFieldError[] = [];

	const pushTextError = (
		field: PetTraitsDraftField,
		label: string,
		value: string,
		limit: number,
	): void => {
		const length = Array.from(value.trim()).length;
		if (length > limit) {
			errors.push({
				field,
				message: `${label}最多 ${limit} 字，当前 ${length} 字。`,
			});
		}
	};

	const pushListErrors = (
		field: PetTraitsDraftField,
		label: string,
		value: string,
	): void => {
		const items = parsePersonaList(value);
		if (items.length > PET_AI_PERSONA_LIMITS.listItems) {
			errors.push({
				field,
				message: `${label}最多 ${PET_AI_PERSONA_LIMITS.listItems} 条，当前 ${items.length} 条。`,
			});
		}

		const longest = items.reduce((max, item) => Math.max(max, Array.from(item).length), 0);
		if (longest > PET_AI_PERSONA_LIMITS.listItem) {
			errors.push({
				field,
				message: `${label}每条最多 ${PET_AI_PERSONA_LIMITS.listItem} 字，当前最长 ${longest} 字。`,
			});
		}
	};

	pushTextError(
		"shortDescription",
		"身份简介",
		traitsDraft.shortDescription,
		PET_AI_PERSONA_LIMITS.shortDescription,
	);
	pushListErrors("coreTraits", "性格", traitsDraft.coreTraits);
	pushTextError(
		"relationshipToUser",
		"与用户的关系",
		traitsDraft.relationshipToUser,
		PET_AI_PERSONA_LIMITS.relationshipToUser,
	);
	pushTextError("tone", "语气", traitsDraft.tone, PET_AI_PERSONA_LIMITS.tone);
	pushListErrors("catchphrases", "口癖", traitsDraft.catchphrases);
	pushTextError(
		"memorySummary",
		"记忆 / 偏好",
		traitsDraft.memorySummary,
		PET_AI_PERSONA_LIMITS.memorySummary,
	);

	return errors;
}

export function resolvePetTraitsDisplayName(
	traitsDraft: PetTraitsDraft,
): string {
	const normalizedName = traitsDraft.name.trim();
	return normalizedName.length > 0 ? normalizedName : "未命名桌宠";
}

export function resolvePetTraitsAvatarSrc(traitsDraft: PetTraitsDraft): string {
	return traitsDraft.avatarSrc.trim();
}

export function resolvePetTraitsDisplayAvatarSrc(
	traitsDraft: PetTraitsDraft,
): string {
	return resolvePetTraitsAvatarSrc(traitsDraft);
}

function resolvePetTraitsDetailValue(value: string): string {
	const normalizedValue = value.trim();
	return normalizedValue.length > 0 ? normalizedValue : "未填写";
}

export function formatPetTraitsReadValue(value: string): string {
	return resolvePetTraitsDetailValue(value);
}

export function formatPetTraitsCopyText(traitsDraft: PetTraitsDraft): string {
	const displayName = resolvePetTraitsDisplayName(traitsDraft);
	const exampleLines = traitsDraft.exampleLines
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	return [
		`名称：${displayName}`,
		`身份简介：${resolvePetTraitsDetailValue(traitsDraft.shortDescription)}`,
		"性格：",
		resolvePetTraitsDetailValue(traitsDraft.coreTraits),
		`与用户的关系：${resolvePetTraitsDetailValue(traitsDraft.relationshipToUser)}`,
		`语气：${resolvePetTraitsDetailValue(traitsDraft.tone)}`,
		`口癖：${resolvePetTraitsDetailValue(traitsDraft.catchphrases)}`,
		...(exampleLines.length > 0 ? ["示例台词：", exampleLines.join("\n")] : []),
		`记忆 / 偏好：${resolvePetTraitsDetailValue(traitsDraft.memorySummary)}`,
	].join("\n");
}

export function renderPetTraitsHeaderActions(): string {
	return `
		<div class="pet-console-workspace-actions pet-console-traits-actions" data-traits-actions data-console-workspace-actions>
			<div class="pet-console-traits-actions__controls">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-traits-copy-persona>复制人设</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-traits-mode-action="edit">编辑</button>
			</div>
		</div>
	`.trim();
}

export function renderPetTraitsPanel({
	appearance,
	dividerPercent,
	traitsDraft,
}: {
	appearance: PetAppearanceConfig;
	dividerPercent: number;
	traitsDraft: PetTraitsDraft;
}): string {
	const escapedName = escapeHtml(traitsDraft.name);
	const displayAvatarSrc = resolvePetTraitsDisplayAvatarSrc(traitsDraft);
	const hasDisplayAvatarSrc = displayAvatarSrc.length > 0;
	const escapedDisplayAvatarSrc = escapeHtml(displayAvatarSrc);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const avatarAlt = `${displayName}头像`;
	const idlePreviewAsset = resolveAssetForSlot(appearance, "idle");
	const idlePreviewMarkup = renderConsolePetPreviewStage({
		slot: "idle",
		name: `${displayName}静息状态预览`,
		previewSrc: idlePreviewAsset.src,
		stageClassName: "pet-console-traits-preview__pet",
		stageVariant: "object-detail",
		stageAttributes: {
			"data-traits-preview-stage": "idle",
		},
		imageClassName: "pet-console-traits-preview__image",
	});
	const traitsPreviewActionsMarkup = `
		<button
			class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-console-image-preview__menu-trigger pet-console-traits-preview__menu-trigger"
			type="button"
			data-traits-preview-menu-trigger
			aria-label="更多操作"
			aria-haspopup="menu"
			aria-expanded="false"
		>
			⋯
		</button>
		<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-traits-preview__menu" data-traits-preview-menu role="menu" hidden>
			<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-traits-divider-open>调整分割线</button>
		</div>
	`.trim();
	const traitsPreviewStageMarkup = renderConsolePetStageFrame({
		content: `
			${idlePreviewMarkup}
			${renderDividerEditor({ dividerPercent })}
		`.trim(),
		className: "pet-console-image-preview pet-console-traits-preview__stage",
		variant: "object-detail",
		actionMarkup: traitsPreviewActionsMarkup,
	});

	return `
		<section class="pet-console-panel pet-console-traits-panel" data-console-panel="traits">
			<div class="pet-console-traits-detail">
				<aside class="pet-console-traits-preview pet-console-traits-group" data-traits-summary>
					<div class="pet-console-traits-group__header pet-console-traits-preview__header">
						<p class="pet-console-traits-group__eyebrow">Preview</p>
						<h2>预览</h2>
					</div>
					${traitsPreviewStageMarkup}
				</aside>
				<div class="pet-console-traits-inspector" data-traits-inspector data-traits-mode="read">
					<div class="pet-console-traits-fields" data-traits-fields>
						<div class="pet-console-traits-read" data-traits-read>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Identity</p>
									<h2>基本资料</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--avatar">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">头像</span>
										</div>
										<div class="pet-console-traits-read__value pet-console-traits-avatar-value">
											<div class="pet-console-traits-inspector__avatar">
												<img data-traits-read-avatar${hasDisplayAvatarSrc ? ` src="${escapedDisplayAvatarSrc}"` : ""} alt="${avatarAlt}" draggable="false"${hasDisplayAvatarSrc ? "" : " hidden"} />
												<span class="pet-console-traits-inspector__avatar-blank" data-traits-read-avatar-blank${hasDisplayAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
											</div>
										</div>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--name">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">名称</span>
										</div>
										<p class="pet-console-traits-read__value pet-console-traits-read__value--strong" data-traits-read-value="name">${displayName}</p>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--identity">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">身份简介</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="shortDescription">${escapeHtml(formatPetTraitsReadValue(traitsDraft.shortDescription))}</p>
									</div>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Persona</p>
									<h2>性格与相处</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--soul">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">性格</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="coreTraits">${escapeHtml(formatPetTraitsReadValue(traitsDraft.coreTraits))}</p>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--relationship">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">与用户的关系</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="relationshipToUser">${escapeHtml(formatPetTraitsReadValue(traitsDraft.relationshipToUser))}</p>
									</div>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Speech</p>
									<h2>说话方式</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--tone">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">语气</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="tone">${escapeHtml(formatPetTraitsReadValue(traitsDraft.tone))}</p>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--catchphrases">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">口癖</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="catchphrases">${escapeHtml(formatPetTraitsReadValue(traitsDraft.catchphrases))}</p>
									</div>
									${renderTraitsExampleLinesDisclosure(traitsDraft)}
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Memory</p>
									<h2>记忆 / 偏好</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--memory">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">记忆 / 偏好</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="memorySummary">${escapeHtml(formatPetTraitsReadValue(traitsDraft.memorySummary))}</p>
									</div>
								</div>
							</section>
						</div>
						<div class="pet-console-traits-form" data-traits-form aria-label="桌宠属性表单">
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Identity</p>
									<h2>基本资料</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-avatar-field">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">头像</span>
										</div>
										<div class="pet-console-traits-avatar-editor">
											<div class="pet-console-traits-avatar-editor__preview-frame">
												<img
													class="pet-console-traits-avatar-editor__preview"
													data-traits-avatar-preview
													${hasDisplayAvatarSrc ? `src="${escapedDisplayAvatarSrc}"` : ""}
													alt="${avatarAlt}"
													draggable="false"
													${hasDisplayAvatarSrc ? "" : "hidden"}
												/>
												<span class="pet-console-traits-avatar-editor__blank" data-traits-avatar-preview-blank${hasDisplayAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
											</div>
											<div class="pet-console-traits-avatar-editor__controls" data-traits-avatar-controls>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-avatar-reset>清除头像</button>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-avatar-edit>编辑头像</button>
												<p class="pet-console-traits-avatar-editor__status" data-traits-avatar-status aria-live="polite"></p>
											</div>
										</div>
									</div>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-name-field" for="console-pet-traits-name">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">名称</span>
										</div>
										<input
											id="console-pet-traits-name"
											class="${PET_CONSOLE_UI_CLASSES.textInput} pet-console-traits-name-input"
											data-traits-setting="name"
											type="text"
											maxlength="${PET_AI_PERSONA_LIMITS.nameInput}"
											placeholder="给这只桌宠起个名字"
											value="${escapedName}"
										/>
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--identity" for="console-pet-traits-identity">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">身份简介</span>
										</div>
										<textarea id="console-pet-traits-identity" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="shortDescription" rows="2" placeholder="一句话说明它是谁。">${escapeHtml(traitsDraft.shortDescription)}</textarea>
										${renderTraitsFieldError("shortDescription")}
									</label>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Persona</p>
									<h2>性格与相处</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--soul" for="console-pet-traits-soul">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">性格</span>
											<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">一行一条，最多 ${PET_AI_PERSONA_LIMITS.listItems} 条、每条 ${PET_AI_PERSONA_LIMITS.listItem} 字。</span>
										</div>
										<textarea id="console-pet-traits-soul" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--large" data-traits-setting="coreTraits" rows="4" placeholder="每行写一条稳定、看得见的性格或默认行为。">${escapeHtml(traitsDraft.coreTraits)}</textarea>
										${renderTraitsFieldError("coreTraits")}
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--relationship" for="console-pet-traits-relationship">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">与用户的关系</span>
										</div>
										<textarea id="console-pet-traits-relationship" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="relationshipToUser" rows="2" placeholder="它把这台电脑的主人当成谁。">${escapeHtml(traitsDraft.relationshipToUser)}</textarea>
										${renderTraitsFieldError("relationshipToUser")}
									</label>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Speech</p>
									<h2>说话方式</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--tone" for="console-pet-traits-tone">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">语气</span>
										</div>
										<textarea id="console-pet-traits-tone" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="tone" rows="2" placeholder="例如：轻快、简短、偶尔吐槽。">${escapeHtml(traitsDraft.tone)}</textarea>
										${renderTraitsFieldError("tone")}
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--catchphrases" for="console-pet-traits-catchphrases">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">口癖</span>
											<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">一行一条，最多 ${PET_AI_PERSONA_LIMITS.listItems} 条。</span>
										</div>
										<textarea id="console-pet-traits-catchphrases" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="catchphrases" rows="2" placeholder="它常挂在嘴边的话。">${escapeHtml(traitsDraft.catchphrases)}</textarea>
										${renderTraitsFieldError("catchphrases")}
									</label>
									${renderTraitsExampleLinesDisclosure(traitsDraft)}
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Memory</p>
									<h2>记忆 / 偏好</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--memory" for="console-pet-traits-memory">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">记忆 / 偏好</span>
										</div>
										<textarea
											id="console-pet-traits-memory"
											class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact"
											data-traits-setting="memorySummary"
											rows="3"
											placeholder="记录称呼、长期约定或偏好的互动方式。"
										>${escapeHtml(traitsDraft.memorySummary)}</textarea>
										${renderTraitsFieldError("memorySummary")}
									</label>
								</div>
							</section>
						</div>
					</div>
				</div>
			</div>
		</section>
	`.trim();
}

// 只读展示，不参与草稿与保存路径：作者产出的 exampleLines 只在这里出现。
function renderTraitsExampleLinesDisclosure(traitsDraft: PetTraitsDraft): string {
	const exampleLines = traitsDraft.exampleLines
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	return `
		<details class="pet-ui-disclosure pet-console-traits-examples">
			<summary class="pet-ui-disclosure__summary">
				<span class="pet-console-traits-examples__title">示例台词</span>
				<span class="pet-console-traits-examples__meta" data-traits-example-lines-meta>${exampleLines.length > 0 ? `${exampleLines.length} 条` : "无"} · 作者产出，只读</span>
			</summary>
			<div class="pet-ui-disclosure__body pet-console-traits-examples__body" data-traits-example-lines>
				${renderTraitsExampleLinesBody(traitsDraft)}
			</div>
		</details>
	`.trim();
}

export function renderTraitsExampleLinesBody(traitsDraft: PetTraitsDraft): string {
	const exampleLines = traitsDraft.exampleLines
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	if (exampleLines.length === 0) {
		return '<p class="pet-console-traits-examples__empty">当前套组没有作者示例台词。</p>';
	}

	return `<ul class="pet-console-traits-examples__list">${exampleLines
		.map((line) => `<li>${escapeHtml(line)}</li>`)
		.join("")}</ul>`;
}

function renderTraitsFieldError(field: PetTraitsDraftField): string {
	return `<span class="${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-console-traits-field-error" data-traits-field-error="${field}" role="status" hidden></span>`;
}
