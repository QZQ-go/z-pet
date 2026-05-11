import {
	type PetAiPersona,
	sanitizePetAiPersona,
} from "../ai/pet-ai-persona";
import { escapeHtml } from "./rendering";

export type PetTraitDimension = "gentle" | "sharp" | "humor" | "talkative";

export interface PetTraitsDraft {
	name: string;
	species: string;
	role: string;
	shortDescription: string;
	personality: Record<PetTraitDimension, number>;
	relationshipToUser: string;
	boundaries: string;
	speechTone: string;
	catchphrases: string;
	exampleLines: string;
	memorySummary: string;
	preferredEmotions: string;
	actionBiases: string;
	responseLength: "" | "short" | "medium" | "long";
}

export const PET_TRAIT_DIMENSIONS: ReadonlyArray<{
	id: PetTraitDimension;
	title: string;
	hint: string;
}> = [
	{
		id: "gentle",
		title: "温柔",
		hint: "语气更柔和，更偏向安抚与照顾。",
	},
	{
		id: "sharp",
		title: "毒舌",
		hint: "吐槽更直接，但仍保留角色感而不是攻击感。",
	},
	{
		id: "humor",
		title: "幽默",
		hint: "更爱接梗、开玩笑和做轻松回应。",
	},
	{
		id: "talkative",
		title: "话痨",
		hint: "更主动展开话题，回应也更长。",
	},
];

function joinPersonaList(values: string[] | undefined): string {
	return values?.join("\n") ?? "";
}

function parsePersonaList(value: string): string[] {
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
		species: aiPersona.identity.species ?? "",
		role: aiPersona.identity.role ?? "",
		shortDescription: aiPersona.identity.shortDescription ?? "",
		personality: PET_TRAIT_DIMENSIONS.reduce<Record<PetTraitDimension, number>>(
			(personality, trait) => {
				const traitPattern = new RegExp(`^${trait.title}\\s+(\\d+)$`, "u");
				const traitSummary = aiPersona.soul.coreTraits.find((coreTrait) =>
					traitPattern.test(coreTrait),
				);
				const score = traitSummary?.match(traitPattern)?.[1];

				personality[trait.id] = score ? clampPetTraitScore(Number(score)) : 50;
				return personality;
			},
			{
				gentle: 50,
				sharp: 50,
				humor: 50,
				talkative: 50,
			},
		),
		relationshipToUser: aiPersona.soul.relationshipToUser ?? "",
		boundaries: joinPersonaList(aiPersona.soul.boundaries),
		speechTone: aiPersona.speechStyle.tone,
		catchphrases: joinPersonaList(aiPersona.speechStyle.catchphrases),
		exampleLines: joinPersonaList(aiPersona.speechStyle.exampleLines),
		memorySummary: aiPersona.memorySummary ?? "",
		preferredEmotions: joinPersonaList(
			aiPersona.behaviorHints?.preferredEmotions,
		),
		actionBiases: joinPersonaList(aiPersona.behaviorHints?.actionBiases),
		responseLength: aiPersona.behaviorHints?.responseLength ?? "",
	};
}

export function createPetAiPersonaFromTraitsDraft(
	traitsDraft: PetTraitsDraft,
	previousPersona: PetAiPersona,
): PetAiPersona {
	const scoredTraits = PET_TRAIT_DIMENSIONS.map((trait) => ({
		...trait,
		score: traitsDraft.personality[trait.id],
	}));
	const dominantTraits = [...scoredTraits]
		.sort((left, right) => right.score - left.score)
		.slice(0, 2)
		.map((trait) => `${trait.title} ${trait.score}`);

	return sanitizePetAiPersona({
		...previousPersona,
		identity: {
			...previousPersona.identity,
			name: traitsDraft.name,
			species: traitsDraft.species,
			role: traitsDraft.role,
			shortDescription: traitsDraft.shortDescription,
		},
		soul: {
			...previousPersona.soul,
			coreTraits: scoredTraits.map((trait) => `${trait.title} ${trait.score}`),
			boundaries: parsePersonaList(traitsDraft.boundaries),
			relationshipToUser: traitsDraft.relationshipToUser,
		},
		speechStyle: {
			...previousPersona.speechStyle,
			tone: traitsDraft.speechTone.trim() || dominantTraits.join(" · "),
			catchphrases: parsePersonaList(traitsDraft.catchphrases),
			exampleLines: parsePersonaList(traitsDraft.exampleLines),
		},
		behaviorHints: {
			...previousPersona.behaviorHints,
			preferredEmotions: parsePersonaList(traitsDraft.preferredEmotions),
			actionBiases: parsePersonaList(traitsDraft.actionBiases),
			responseLength: traitsDraft.responseLength || undefined,
		},
		memorySummary: traitsDraft.memorySummary,
	});
}

export function clampPetTraitScore(value: number): number {
	if (!Number.isFinite(value)) {
		return 50;
	}

	return Math.max(0, Math.min(100, Math.round(value)));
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
	const normalizedPreference = traitsDraft.memorySummary.trim();
	return normalizedPreference.length > 0
		? normalizedPreference
		: "还没有填写个人偏好；你可以记录喜欢的话题、互动方式或希望避开的语气。";
}

export function resolvePetTraitsDominantSummary(
	traitsDraft: PetTraitsDraft,
): string {
	const rankedTraits = PET_TRAIT_DIMENSIONS.map((trait) => ({
		...trait,
		score: traitsDraft.personality[trait.id],
	})).sort((left, right) => right.score - left.score);

	return rankedTraits
		.slice(0, 2)
		.map((trait) => `${trait.title} ${trait.score}`)
		.join(" · ");
}

export function renderPetTraitsPanel({
	traitsDraft,
}: {
	traitsDraft: PetTraitsDraft;
}): string {
	const escapedName = escapeHtml(traitsDraft.name);
	const escapedSpecies = escapeHtml(traitsDraft.species);
	const escapedRole = escapeHtml(traitsDraft.role);
	const escapedShortDescription = escapeHtml(traitsDraft.shortDescription);
	const escapedRelationshipToUser = escapeHtml(traitsDraft.relationshipToUser);
	const escapedBoundaries = escapeHtml(traitsDraft.boundaries);
	const escapedSpeechTone = escapeHtml(traitsDraft.speechTone);
	const escapedCatchphrases = escapeHtml(traitsDraft.catchphrases);
	const escapedExampleLines = escapeHtml(traitsDraft.exampleLines);
	const escapedMemorySummary = escapeHtml(traitsDraft.memorySummary);
	const escapedPreferredEmotions = escapeHtml(traitsDraft.preferredEmotions);
	const escapedActionBiases = escapeHtml(traitsDraft.actionBiases);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const preferencePreview = escapeHtml(
		resolvePetTraitsPreferencePreview(traitsDraft),
	);
	const dominantSummary = escapeHtml(
		resolvePetTraitsDominantSummary(traitsDraft),
	);

	return `
		<section class="pet-console-panel" data-console-panel="traits">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Traits</p>
					<h2>桌宠属性</h2>
					<p class="pet-console-section__caption">定义这只桌宠的身份与交流倾向，不包含动作编排。</p>
				</div>
			</div>
			<div class="pet-console-traits-summary" data-traits-summary>
				<div class="pet-console-traits-summary__headline">
					<p class="pet-console-section__eyebrow">Identity</p>
					<h3 data-traits-display="name">${displayName}</h3>
					<p data-traits-display="tone">${dominantSummary}</p>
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
			<div class="pet-console-section__summary" data-traits-persona-section="identity">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Identity</p>
						<h3>身份设定</h3>
						<p>描述这只桌宠是谁，而不是配置 provider 或模型。</p>
					</div>
				</div>
				<label class="pet-console-field" for="console-pet-traits-species">
					<span class="pet-console-field__title">物种 / 类型</span>
					<input id="console-pet-traits-species" class="pet-console-text-input" data-traits-setting="species" type="text" maxlength="40" placeholder="例如：猫、狐狸、机器人" value="${escapedSpecies}" />
				</label>
				<label class="pet-console-field" for="console-pet-traits-role">
					<span class="pet-console-field__title">角色</span>
					<input id="console-pet-traits-role" class="pet-console-text-input" data-traits-setting="role" type="text" maxlength="60" placeholder="例如：夜间巡逻员、代码陪伴者" value="${escapedRole}" />
				</label>
				<label class="pet-console-field" for="console-pet-traits-short-description">
					<span class="pet-console-field__title">简短介绍</span>
					<textarea id="console-pet-traits-short-description" class="pet-console-textarea" data-traits-setting="shortDescription" rows="3" placeholder="用一句话描述这只桌宠的身份。">${escapedShortDescription}</textarea>
				</label>
			</div>
			<div class="pet-console-section__summary" data-traits-persona-section="soul">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Soul</p>
						<h3>灵魂 / 性格</h3>
						<p>滑杆是快捷性格，文本用于补充关系和边界。</p>
					</div>
				</div>
			<div class="pet-console-slider-grid" data-traits-personality-grid>
				${PET_TRAIT_DIMENSIONS.map((trait) => {
					const score = traitsDraft.personality[trait.id];
					return `
						<label class="pet-console-field" for="console-pet-traits-${trait.id}">
							<div class="pet-console-field__header">
								<span class="pet-console-field__title">${trait.title}</span>
								<output data-traits-output="${trait.id}">${score}</output>
							</div>
							<input
								id="console-pet-traits-${trait.id}"
								data-traits-setting="${trait.id}"
								type="range"
								min="0"
								max="100"
								step="1"
								value="${score}"
							/>
							<span class="pet-console-field__hint">${trait.hint}</span>
						</label>
					`;
				}).join("")}
			</div>
				<label class="pet-console-field" for="console-pet-traits-relationship">
					<span class="pet-console-field__title">与用户关系</span>
					<textarea id="console-pet-traits-relationship" class="pet-console-textarea" data-traits-setting="relationshipToUser" rows="3" placeholder="例如：把用户当作一起巡逻的搭档。">${escapedRelationshipToUser}</textarea>
				</label>
				<label class="pet-console-field" for="console-pet-traits-boundaries">
					<span class="pet-console-field__title">边界</span>
					<textarea id="console-pet-traits-boundaries" class="pet-console-textarea" data-traits-setting="boundaries" rows="3" placeholder="每行一条，例如：不假装能读取本机文件。">${escapedBoundaries}</textarea>
				</label>
			</div>
			<div class="pet-console-section__summary" data-traits-persona-section="speech">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Speech</p>
						<h3>说话风格</h3>
						<p>控制语气、口癖和示例台词，帮助模型稳定扮演这只桌宠。</p>
					</div>
				</div>
				<label class="pet-console-field" for="console-pet-traits-speech-tone">
					<span class="pet-console-field__title">语气</span>
					<input id="console-pet-traits-speech-tone" class="pet-console-text-input" data-traits-setting="speechTone" type="text" maxlength="80" placeholder="例如：轻快、警觉、偶尔吐槽" value="${escapedSpeechTone}" />
				</label>
				<label class="pet-console-field" for="console-pet-traits-catchphrases">
					<span class="pet-console-field__title">口癖</span>
					<textarea id="console-pet-traits-catchphrases" class="pet-console-textarea" data-traits-setting="catchphrases" rows="3" placeholder="每行一句常用口癖。">${escapedCatchphrases}</textarea>
				</label>
				<label class="pet-console-field" for="console-pet-traits-example-lines">
					<span class="pet-console-field__title">示例台词</span>
					<textarea id="console-pet-traits-example-lines" class="pet-console-textarea" data-traits-setting="exampleLines" rows="3" placeholder="每行一句，希望它学习的说话样例。">${escapedExampleLines}</textarea>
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
					<span class="pet-console-field__title">记忆摘要</span>
				</div>
				<textarea
					id="console-pet-traits-memory"
					class="pet-console-textarea"
					data-traits-setting="memorySummary"
					rows="5"
					placeholder="记录用户称呼、长期约定或非敏感偏好摘要。"
				>${escapedMemorySummary}</textarea>
				<span class="pet-console-field__hint">这些记忆会保存到当前套组的非敏感 AI 个性配置中。</span>
			</label>
			</div>
			<div class="pet-console-section__summary" data-traits-persona-section="behavior">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Behavior</p>
						<h3>行为倾向</h3>
						<p>描述情绪和动作偏好；最终动作仍由应用规则控制。</p>
					</div>
				</div>
				<label class="pet-console-field" for="console-pet-traits-emotions">
					<span class="pet-console-field__title">偏好情绪</span>
					<textarea id="console-pet-traits-emotions" class="pet-console-textarea" data-traits-setting="preferredEmotions" rows="3" placeholder="每行一个，例如：happy、curious。">${escapedPreferredEmotions}</textarea>
				</label>
				<label class="pet-console-field" for="console-pet-traits-actions">
					<span class="pet-console-field__title">动作倾向</span>
					<textarea id="console-pet-traits-actions" class="pet-console-textarea" data-traits-setting="actionBiases" rows="3" placeholder="每行一条，例如：开心时摇尾巴。">${escapedActionBiases}</textarea>
				</label>
				<label class="pet-console-field" for="console-pet-traits-response-length">
					<span class="pet-console-field__title">回复长短</span>
					<select id="console-pet-traits-response-length" data-traits-setting="responseLength">
						<option value=""${traitsDraft.responseLength === "" ? " selected" : ""}>跟随默认</option>
						<option value="short"${traitsDraft.responseLength === "short" ? " selected" : ""}>短回复</option>
						<option value="medium"${traitsDraft.responseLength === "medium" ? " selected" : ""}>中等</option>
						<option value="long"${traitsDraft.responseLength === "long" ? " selected" : ""}>更详细</option>
					</select>
				</label>
			</div>
		</section>
	`.trim();
}
