import {
	sanitizePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import {
	resolveAssetForSlot,
	type PetAppearanceConfig,
} from "../asset-store/pet-appearance";
import { renderDividerEditor } from "./divider-panel";
import { renderConsolePetPreviewStage } from "./pet-preview-stage";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface PetTraitsDraft {
	name: string;
	avatarSrc: string;
	identityBrief: string;
	soulPrompt: string;
	memorySummary: string;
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
		identityBrief: createIdentityBrief(aiPersona),
		soulPrompt: createSoulPrompt(aiPersona),
		memorySummary: aiPersona.memorySummary ?? "",
	};
}

export function createPetAiPersonaFromTraitsDraft(
	traitsDraft: PetTraitsDraft,
	previousPersona: PetAiPersona,
): PetAiPersona {
	return sanitizePetAiPersona({
		...previousPersona,
		identity: {
			name: traitsDraft.name,
			avatarSrc: traitsDraft.avatarSrc,
			shortDescription: traitsDraft.identityBrief,
		},
		soul: {
			coreTraits: parsePersonaList(traitsDraft.soulPrompt),
		},
		speechStyle: {
			tone: "",
		},
		behaviorHints: undefined,
		memorySummary: traitsDraft.memorySummary,
	});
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

function resolvePetTraitsDetailValue(value: string): string {
	const normalizedValue = value.trim();
	return normalizedValue.length > 0 ? normalizedValue : "未填写";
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
	const avatarSrc = resolvePetTraitsAvatarSrc(traitsDraft);
	const hasAvatarSrc = avatarSrc.length > 0;
	const escapedAvatarSrc = escapeHtml(avatarSrc);
	const escapedIdentityBrief = escapeHtml(traitsDraft.identityBrief);
	const escapedSoulPrompt = escapeHtml(traitsDraft.soulPrompt);
	const escapedMemorySummary = escapeHtml(traitsDraft.memorySummary);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const avatarAlt = `${displayName}头像`;
	const identityDetail = escapeHtml(
		resolvePetTraitsDetailValue(traitsDraft.identityBrief),
	);
	const soulDetail = escapeHtml(resolvePetTraitsDetailValue(traitsDraft.soulPrompt));
	const memoryDetail = escapeHtml(
		resolvePetTraitsDetailValue(traitsDraft.memorySummary),
	);
	const idlePreviewAsset = resolveAssetForSlot(appearance, "idle");
	const idlePreviewMarkup = renderConsolePetPreviewStage({
		slot: "idle",
		name: `${displayName}静息状态预览`,
		previewSrc: idlePreviewAsset.src,
		stageClassName: "pet-console-traits-preview__pet",
		stageAttributes: {
			"data-traits-preview-stage": "idle",
		},
		imageClassName: "pet-console-traits-preview__image",
	});

	return `
		<section class="pet-console-panel" data-console-panel="traits">
			<div class="pet-console-traits-detail">
				<aside class="pet-console-traits-preview" data-traits-summary>
					<div class="pet-console-traits-preview__stage">
						<button
							class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-console-traits-preview__menu-trigger"
							type="button"
							data-traits-preview-menu-trigger
							aria-label="更多操作"
							aria-haspopup="menu"
							aria-expanded="false"
						>
							⋯
						</button>
						<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-traits-preview__menu" data-traits-preview-menu role="menu" hidden>
							<button class="pet-context-menu__action" type="button" role="menuitem" data-traits-divider-open>调整分割线</button>
						</div>
						${idlePreviewMarkup}
						${renderDividerEditor({ dividerPercent })}
					</div>
					<div class="pet-console-traits-summary">
						<div class="pet-console-traits-summary__headline">
							<h3 data-traits-preview-name>${displayName}</h3>
							<p>${identityDetail}</p>
						</div>
						<div class="pet-console-traits-status" data-traits-object-summary>
							<span class="pet-console-traits-status__label">当前桌宠</span>
							<span class="pet-console-traits-status__meta">${hasAvatarSrc ? "头像已设置" : "使用套组默认头像"} · 静息预览</span>
						</div>
					</div>
				</aside>
				<div class="pet-console-traits-inspector" data-traits-inspector data-traits-mode="read">
					<div class="pet-console-traits-inspector__header">
						<div class="pet-console-traits-inspector__copy">
							<p class="pet-console-section__eyebrow">Profile</p>
							<h3>身份与人设</h3>
							<p>这些内容会保存到当前套组，供聊天和后续 AI 动作建议理解这只桌宠。</p>
						</div>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-mode-action="edit">编辑</button>
					</div>
					<div class="pet-console-traits-read" data-traits-read>
						<div class="pet-console-traits-read__row pet-console-traits-read__row--avatar">
							<div class="pet-console-traits-read__copy">
								<span class="pet-console-traits-read__label">头像</span>
								<span class="pet-console-traits-read__meta">用于聊天窗口和桌宠身份摘要</span>
							</div>
							<div class="pet-console-traits-read__avatar">
								<img data-traits-read-avatar${hasAvatarSrc ? ` src="${escapedAvatarSrc}"` : ""} alt="${avatarAlt}" draggable="false"${hasAvatarSrc ? "" : " hidden"} />
								<span class="pet-console-traits-read__avatar-blank" data-traits-read-avatar-blank${hasAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
							</div>
						</div>
						<div class="pet-console-traits-read__row">
							<div class="pet-console-traits-read__copy">
								<span class="pet-console-traits-read__label">名称</span>
								<span class="pet-console-traits-read__meta">用户看到的当前桌宠名字</span>
							</div>
							<p class="pet-console-traits-read__value" data-traits-read-value="name">${displayName}</p>
						</div>
						<div class="pet-console-traits-read__row pet-console-traits-read__row--block">
							<div class="pet-console-traits-read__copy">
								<span class="pet-console-traits-read__label">身份简介</span>
								<span class="pet-console-traits-read__meta">一句话定义它是谁</span>
							</div>
							<p class="pet-console-traits-read__value" data-traits-read-value="identityBrief">${identityDetail}</p>
						</div>
						<div class="pet-console-traits-read__row pet-console-traits-read__row--block">
							<div class="pet-console-traits-read__copy">
								<span class="pet-console-traits-read__label">灵魂设定</span>
								<span class="pet-console-traits-read__meta">性格、语气、关系和边界</span>
							</div>
							<p class="pet-console-traits-read__value" data-traits-read-value="soulPrompt">${soulDetail}</p>
						</div>
						<div class="pet-console-traits-read__row pet-console-traits-read__row--block">
							<div class="pet-console-traits-read__copy">
								<span class="pet-console-traits-read__label">记忆 / 偏好</span>
								<span class="pet-console-traits-read__meta">非敏感、长期有效的相处摘要</span>
							</div>
							<p class="pet-console-traits-read__value" data-traits-read-value="memorySummary">${memoryDetail}</p>
						</div>
					</div>
					<div class="pet-console-traits-form" data-traits-form aria-label="桌宠属性表单" hidden>
						<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-avatar-field">
							<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">头像</span>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">保存到当前套组，图片必须是方形。</span>
							</div>
							<div class="pet-console-traits-avatar-editor">
								<img
									class="pet-console-traits-avatar-editor__preview"
									data-traits-avatar-preview
									${hasAvatarSrc ? `src="${escapedAvatarSrc}"` : ""}
									alt="${avatarAlt}"
									draggable="false"
									${hasAvatarSrc ? "" : "hidden"}
								/>
								<span class="pet-console-traits-avatar-editor__blank" data-traits-avatar-preview-blank${hasAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
								<div class="pet-console-traits-avatar-editor__controls">
									<label class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" for="console-pet-traits-avatar">
										上传头像
										<input
											id="console-pet-traits-avatar"
											data-traits-setting="avatarSrc"
											type="file"
											accept="image/png,image/webp,image/jpeg"
										/>
									</label>
									<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-avatar-reset>清除头像</button>
									<p class="pet-console-traits-avatar-editor__status" data-traits-avatar-status aria-live="polite"></p>
								</div>
							</div>
						</div>
						<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline" for="console-pet-traits-name">
							<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">名称</span>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">保存到当前套组的 AI 个性里。</span>
							</div>
							<input
								id="console-pet-traits-name"
								class="${PET_CONSOLE_UI_CLASSES.textInput}"
								data-traits-setting="name"
								type="text"
								maxlength="24"
								placeholder="给这只桌宠起个名字"
								value="${escapedName}"
							/>
						</label>
						<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea" for="console-pet-traits-identity">
							<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">身份简介</span>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">一句话说明它是谁。</span>
							</div>
							<textarea id="console-pet-traits-identity" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-console-textarea--compact" data-traits-setting="identityBrief" rows="3" placeholder="例如：一只夜间巡逻的小狐狸，喜欢守着桌面陪用户写代码。">${escapedIdentityBrief}</textarea>
						</label>
						<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea" for="console-pet-traits-soul">
							<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">灵魂设定</span>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">性格、语气、关系和边界，短一点更稳。</span>
							</div>
							<textarea id="console-pet-traits-soul" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-console-textarea--large" data-traits-setting="soulPrompt" rows="8" placeholder="写下它的性格、说话方式、和用户的关系、必须遵守的边界。可以分行写，也可以像一段角色提示词。">${escapedSoulPrompt}</textarea>
						</label>
						<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea" for="console-pet-traits-memory">
							<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">记忆 / 偏好</span>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">只写非敏感、用户明确允许分享的摘要。</span>
							</div>
							<textarea
								id="console-pet-traits-memory"
								class="${PET_CONSOLE_UI_CLASSES.textarea} pet-console-textarea--compact"
								data-traits-setting="memorySummary"
								rows="5"
								placeholder="记录用户称呼、长期约定、喜欢的话题或希望避开的互动方式。"
							>${escapedMemorySummary}</textarea>
						</label>
					</div>
				</div>
			</div>
		</section>
	`.trim();
}

function createIdentityBrief(aiPersona: PetAiPersona): string {
	return [
		aiPersona.identity.species,
		aiPersona.identity.role,
		aiPersona.identity.shortDescription,
	]
		.map((part) => part?.trim())
		.filter((part): part is string => Boolean(part))
		.join("；");
}

function createSoulPrompt(aiPersona: PetAiPersona): string {
	const lines = [
		...aiPersona.soul.coreTraits,
		aiPersona.soul.relationshipToUser
			? `与用户关系：${aiPersona.soul.relationshipToUser}`
			: "",
		...((aiPersona.soul.boundaries ?? []).map((boundary) => `边界：${boundary}`)),
		aiPersona.speechStyle.tone ? `说话风格：${aiPersona.speechStyle.tone}` : "",
		...((aiPersona.speechStyle.catchphrases ?? []).map(
			(catchphrase) => `口癖：${catchphrase}`,
		)),
		...((aiPersona.speechStyle.exampleLines ?? []).map(
			(exampleLine) => `示例：${exampleLine}`,
		)),
		...((aiPersona.behaviorHints?.preferredEmotions ?? []).map(
			(emotion) => `偏好情绪：${emotion}`,
		)),
		...((aiPersona.behaviorHints?.actionBiases ?? []).map(
			(actionBias) => `动作倾向：${actionBias}`,
		)),
		aiPersona.behaviorHints?.responseLength
			? `回复长短：${aiPersona.behaviorHints.responseLength}`
			: "",
	];

	return lines
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.join("\n");
}
