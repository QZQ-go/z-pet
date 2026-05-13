import {
	type PetAiPersona,
	sanitizePetAiPersona,
} from "../ai/pet-ai-persona";
import { escapeHtml } from "./rendering";

export interface PetTraitsDraft {
	name: string;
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

export function resolvePetTraitsPreferencePreview(
	traitsDraft: PetTraitsDraft,
): string {
	const normalizedPreference = traitsDraft.soulPrompt.trim();
	return normalizedPreference.length > 0
		? normalizedPreference
		: "还没有填写灵魂设定；用几句话写下它的性格、语气、关系和边界就够了。";
}

export function resolvePetTraitsIdentitySummary(
	traitsDraft: PetTraitsDraft,
): string {
	const normalizedIdentity = traitsDraft.identityBrief.trim();
	return normalizedIdentity.length > 0
		? normalizedIdentity
		: "还没有身份简介";
}

export function renderPetTraitsPanel({
	traitsDraft,
}: {
	traitsDraft: PetTraitsDraft;
}): string {
	const escapedName = escapeHtml(traitsDraft.name);
	const escapedIdentityBrief = escapeHtml(traitsDraft.identityBrief);
	const escapedSoulPrompt = escapeHtml(traitsDraft.soulPrompt);
	const escapedMemorySummary = escapeHtml(traitsDraft.memorySummary);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const preferencePreview = escapeHtml(
		resolvePetTraitsPreferencePreview(traitsDraft),
	);
	const identitySummary = escapeHtml(
		resolvePetTraitsIdentitySummary(traitsDraft),
	);

	return `
		<section class="pet-console-panel" data-console-panel="traits">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Traits</p>
					<h2>桌宠属性</h2>
					<p class="pet-console-section__caption">像写角色卡一样定义这只桌宠是谁，不需要拆成很多参数。</p>
				</div>
			</div>
			<div class="pet-console-traits-summary" data-traits-summary>
				<div class="pet-console-traits-summary__headline">
					<p class="pet-console-section__eyebrow">Identity</p>
					<h3 data-traits-display="name">${displayName}</h3>
					<p data-traits-display="identity">${identitySummary}</p>
				</div>
				<p class="pet-console-traits-summary__preference" data-traits-display="preference">${preferencePreview}</p>
			</div>
			<label class="pet-console-field" for="console-pet-traits-name">
				<div class="pet-console-field__header">
					<span class="pet-console-field__title">名称</span>
				</div>
				<input
					id="console-pet-traits-name"
					class="pet-console-text-input"
					data-traits-setting="name"
					type="text"
					maxlength="24"
					placeholder="给这只桌宠起个名字"
					value="${escapedName}"
				/>
				<span class="pet-console-field__hint">这个名字会保存到当前套组的 AI 个性里，用于聊天时识别这只桌宠。</span>
			</label>
			<div class="pet-console-section__summary" data-traits-persona-section="persona">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Persona</p>
						<h3>身份与灵魂</h3>
						<p>借鉴 OpenClaw 的思路：少量可读文本比一堆碎字段更能稳定人设。</p>
					</div>
				</div>
				<label class="pet-console-field" for="console-pet-traits-identity">
					<span class="pet-console-field__title">身份简介</span>
					<textarea id="console-pet-traits-identity" class="pet-console-textarea" data-traits-setting="identityBrief" rows="3" placeholder="例如：一只夜间巡逻的小狐狸，喜欢守着桌面陪用户写代码。">${escapedIdentityBrief}</textarea>
				</label>
				<label class="pet-console-field" for="console-pet-traits-soul">
					<span class="pet-console-field__title">灵魂设定</span>
					<textarea id="console-pet-traits-soul" class="pet-console-textarea pet-console-textarea--large" data-traits-setting="soulPrompt" rows="8" placeholder="写下它的性格、说话方式、和用户的关系、必须遵守的边界。可以分行写，也可以像一段角色提示词。">${escapedSoulPrompt}</textarea>
					<span class="pet-console-field__hint">建议短一点、具体一点；这些文字会作为当前桌宠的人格资料进入聊天上下文。</span>
				</label>
			</div>
			<div class="pet-console-section__summary" data-traits-persona-section="memory">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Memory</p>
						<h3>非敏感记忆</h3>
						<p>只记录用户明确允许分享的轻量摘要，不保存完整聊天记录。</p>
					</div>
				</div>
			<label class="pet-console-field" for="console-pet-traits-memory">
				<div class="pet-console-field__header">
					<span class="pet-console-field__title">记忆 / 偏好</span>
				</div>
				<textarea
					id="console-pet-traits-memory"
					class="pet-console-textarea"
					data-traits-setting="memorySummary"
					rows="5"
					placeholder="记录用户称呼、长期约定、喜欢的话题或希望避开的互动方式。"
				>${escapedMemorySummary}</textarea>
				<span class="pet-console-field__hint">这些记忆会保存到当前套组的非敏感 AI 个性配置中。</span>
			</label>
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
