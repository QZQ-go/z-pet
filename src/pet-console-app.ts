import {
	type AiConnectionDiagnostic,
	getAiConnectionEndpointKind,
	redactAiConnectionBaseURL,
} from "./ai/ai-connection-diagnostic";
import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "./ai/ai-credential-store";
import { createAiGatewayService } from "./ai/ai-gateway-service";
import {
	type AiTextStreamProviderId,
	listAiProviders,
} from "./ai/ai-provider-registry";
import {
	type AiSettingsConfiguration,
	type AiSettingsSnapshot,
	type AiSettingsStore,
	createStorageAiSettingsStore,
	sanitizeAiSettingsSnapshot,
} from "./ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "./ai/ai-tauri-text-chat-runner";
import {
	createDefaultPetActionEditorSuiteActionGroups,
	createDesktopPetActionEditorModel,
	isProtectedActionEditorActionGroupId,
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorStateGroupId,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "./pet-action-editor-model";
import {
	createDefaultPetAiPersona,
	type PetAiPersona,
	sanitizePetAiPersona,
} from "./pet-ai-persona";
import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	resolveAssetForSlot,
} from "./pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "./pet-appearance-preferences";
import { getFreeActivityActionTemplateCatalog } from "./pet-applied-actions";
import {
	DEFAULT_SYSTEM_ASSET_IDS,
	type InstalledAssetRegistry,
} from "./pet-asset-registry";
import type { BundledSystemGalleryItem } from "./pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import {
	type OpenPetGalleryPreviewWindowOptions,
	openPetGalleryPreviewWindow,
} from "./pet-gallery-preview-window";
import {
	collectGalleryAssetUsage,
	type GalleryAssetUsageMap,
	resolveGalleryItemUsage,
} from "./pet-gallery-usage";
import {
	getRequiredMotionDurationMsForPresets,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	type PetActionEffectPreset,
} from "./pet-motion-contract";
import {
	clampDividerPercent,
	clampIdleRestDelayMs,
	clampRestDurationMs,
	DEFAULT_PET_SUITE_ID,
	loadPetPreferences,
	type PetGalleryItem,
	type PetPreferences,
	type PetSuite,
	type PetSuiteLibrary,
	PREFERENCES_KEY,
	savePetPreferences,
	type SuiteAssetRef,
} from "./pet-preferences";
import { createPetPreferencesService } from "./pet-preferences-service";
import { renderPetMotionLayerStack } from "./pet-stage";
import { exportActivePetSuitePackageArchive } from "./pet-suite-package-export";
import { importPetSuitePackageArchive } from "./pet-suite-package-import";
import { openPetSuitePackageArchive } from "./pet-suite-package-open";
import { savePetSuitePackageArchive } from "./pet-suite-package-save";
import { createTauriAppDataAssetStoreDriver } from "./pet-tauri-app-data-asset-store";

type PetGalleryOrigin = "system" | "user";
type PetActionEditorAssetsPage =
	| "list"
	| "picker"
	| "create-group"
	| "create-group-picker";
type PetActionEditorActionGroupFilter = "all" | PetActionEditorStateGroupId;
type PetTraitDimension = "gentle" | "sharp" | "humor" | "talkative";

interface CustomActionGroupDraft {
	name: string;
	visualSlot: PetVisualSlot;
	imageItemId: string | null;
	assetRef?: SuiteAssetRef;
	imageSrc: string;
	durationMs: number;
	selectedAppliedActionId: string | null;
}

interface PetTraitsDraft {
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

const ACTION_EDITOR_ACTION_GROUPS_PER_PAGE = 5;
const ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS = 4000;

const PET_CONSOLE_SECTIONS = [
	{
		id: "overview",
		title: "概览",
		eyebrow: "Overview",
		summary: "当前状态、覆盖情况与关键入口。",
	},
	{
		id: "suite",
		title: "桌宠套组",
		eyebrow: "Suite",
		summary: "查看本机套组，并切换当前正在使用的桌宠。",
	},
	{
		id: "traits",
		title: "桌宠属性",
		eyebrow: "Traits",
		summary: "定义名字、性格与个人偏好。",
	},
	{
		id: "ai",
		title: "AI 设置",
		eyebrow: "AI",
		summary: "连接 provider、选择模型并保存本机凭据。",
	},
	{
		id: "assets",
		title: "动作编辑",
		eyebrow: "Assets",
		summary: "平铺查看并编辑动作组。",
	},
	{
		id: "gallery",
		title: "图片库",
		eyebrow: "Gallery",
		summary: "浏览系统图片，并管理上传图库。",
	},
	{
		id: "parameters",
		title: "节奏控制",
		eyebrow: "Rhythm",
		summary: "调整待机与摸鱼节奏。",
	},
	{
		id: "divider",
		title: "高级设置",
		eyebrow: "Advanced",
		summary: "低频技术项与分割线调整。",
	},
] as const;

const PET_TRAIT_DIMENSIONS: ReadonlyArray<{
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

const PET_GALLERY_SYSTEM_COPY: Record<
	PetVisualSlot,
	{ title: string; description: string }
> = {
	idle: {
		title: "待机默认",
		description: "系统默认的静息姿态。",
	},
	working: {
		title: "工作状态",
		description: "系统工作中的展示素材。",
	},
	"rest-phone": {
		title: "自由活动 · 手机",
		description: "系统自由活动中的拿手机动作。",
	},
	"rest-tiptoe": {
		title: "自由活动 · 踮脚",
		description: "系统自由活动中的踮脚动作。",
	},
	"rest-popsicle": {
		title: "自由活动 · 冰棍",
		description: "系统自由活动中的吃冰棍动作。",
	},
	"rest-looking": {
		title: "自由活动 · 张望",
		description: "系统自由活动中的张望动作。",
	},
	"feedback-head-pat": {
		title: "交互反馈 · 摸头",
		description: "系统保留的摸头反馈素材。",
	},
	"feedback-shy": {
		title: "交互反馈 · 害羞",
		description: "系统保留的害羞反馈素材。",
	},
	"feedback-phone-call": {
		title: "交互反馈 · 电话",
		description: "系统保留的电话反馈素材。",
	},
	expression: {
		title: "表情 · 星星眼",
		description: "LLM 受控触发的基础表情素材。",
	},
	"expression-singing": {
		title: "表情 · 唱歌",
		description: "LLM 受控触发的唱歌表情素材。",
	},
	"expression-crying": {
		title: "表情 · 大哭",
		description: "LLM 受控触发的大哭表情素材。",
	},
	"expression-angry": {
		title: "表情 · 生气",
		description: "LLM 受控触发的生气表情素材。",
	},
	"expression-happy": {
		title: "表情 · 开心",
		description: "LLM 受控触发的开心表情素材。",
	},
	"expression-sleepy": {
		title: "表情 · 困倦",
		description: "LLM 受控触发的困倦表情素材。",
	},
	"expression-smug": {
		title: "表情 · 得意",
		description: "LLM 受控触发的得意表情素材。",
	},
	"expression-confused": {
		title: "表情 · 疑惑",
		description: "LLM 受控触发的疑惑表情素材。",
	},
};

type PetConsoleSection = (typeof PET_CONSOLE_SECTIONS)[number]["id"];

interface PetSystemGalleryItem {
	id: string;
	assetId?: string;
	title: string;
	description: string;
	src: string;
}

interface MountPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	bundledGalleryItems?: readonly BundledSystemGalleryItem[];
	suitePackageExporter?: PetSuitePackageExporter;
	suitePackageImporter?: PetSuitePackageImporter;
	installedAssetRegistry?: InstalledAssetRegistry;
}

type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

type PetSuitePackageExportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed" };

interface PetSuitePackageExporter {
	exportActiveSuite(
		preferences: PetPreferences,
	): Promise<PetSuitePackageExportResult>;
}

type PetSuitePackageImportResult =
	| { status: "imported"; preferences: PetPreferences }
	| { status: "cancelled" }
	| { status: "failed" };

interface PetSuitePackageImporter {
	importSuitePackage(
		preferences: PetPreferences,
	): Promise<PetSuitePackageImportResult>;
}

function createFallbackStorage(): Pick<Storage, "getItem" | "setItem"> {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

function resolveStorage(
	candidate: Storage | undefined,
): Pick<Storage, "getItem" | "setItem"> {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	if (
		window.localStorage &&
		typeof window.localStorage.getItem === "function"
	) {
		return window.localStorage;
	}

	return createFallbackStorage();
}
function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();

		reader.addEventListener(
			"load",
			() => {
				if (typeof reader.result === "string") {
					resolve(reader.result);
					return;
				}

				reject(new Error("Unsupported file reader result"));
			},
			{ once: true },
		);
		reader.addEventListener(
			"error",
			() => reject(reader.error ?? new Error("Failed to read image file")),
			{ once: true },
		);
		reader.readAsDataURL(file);
	});
}

function formatDuration(milliseconds: number): string {
	const seconds = milliseconds / 1000;
	return Number.isInteger(seconds)
		? `${seconds.toFixed(0)}s`
		: `${seconds.toFixed(1)}s`;
}

function formatActionEditorActionSummaryMeta({
	durationMs,
	runtimeActionSummary,
	statusLabel,
}: {
	durationMs: number;
	runtimeActionSummary: string;
	statusLabel: string;
}): string {
	return `${formatDuration(durationMs)} · ${runtimeActionSummary} · ${statusLabel}`;
}

function resolveActionEditorActionGroupStatusLabel(
	actionGroup: PetActionEditorActionGroup,
): "Custom" | "Default" {
	return actionGroup.editable.isCustomized ? "Custom" : "Default";
}

function resolveActionEditorActionGroupPanelState({
	actionGroupId,
	appearance,
	appearanceSources,
	actionGroupSettings,
	actionGroups,
	createdActionGroups,
	removedActionEditorActionGroupIds,
}: {
	actionGroupId: string;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds: string[];
}): {
	durationMs: number;
	statusLabel: string;
	runtimeActionSummary: string;
	selectedAppliedActionId: string | null;
	selectedTemplatePlaybackLabel: string | null;
	previewMediaMarkup: string;
} | null {
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings,
		actionGroups,
		createdActionGroups,
		removedActionEditorActionGroupIds,
	});
	const actionGroup = actionEditorModel.actionGroups.find(
		(entry) => entry.id === actionGroupId,
	);

	if (!actionGroup) {
		return null;
	}
	const slot = actionGroup.slot;
	const previewSrc =
		actionGroup.source === "user" && actionGroup.resolvedVisual?.src
			? actionGroup.resolvedVisual.src
			: resolveAssetForSlot(appearance, slot).src;

	return {
		durationMs: actionGroup.editable.durationMs,
		statusLabel: resolveActionEditorActionGroupStatusLabel(actionGroup),
		runtimeActionSummary: actionGroup.summary.runtimeActionSummary,
		selectedAppliedActionId: actionGroup.summary.selectedAppliedActionId,
		selectedTemplatePlaybackLabel:
			actionGroup.summary.selectedTemplatePlaybackLabel,
		previewMediaMarkup: renderActionEditorActionGroupPreviewMedia({
			slot,
			name: actionGroup.definition.name,
			previewSrc,
			usesSystemDefault: actionGroup.summary.usesSystemDefault,
			previewAppliedActionId: actionGroup.summary.previewAppliedActionId,
			previewRuntimePlaybackType:
				actionGroup.summary.previewRuntimePlaybackType ??
				actionGroup.summary.previewTemplatePlaybackType,
			previewAppliedActionEffectPresets:
				actionGroup.summary.previewAppliedActionEffectPresets,
		}),
	};
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function joinPersonaList(values: string[] | undefined): string {
	return values?.join("\n") ?? "";
}

function parsePersonaList(value: string): string[] {
	return value
		.split(/\n|；|;/u)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
}

function createPetTraitsDraftFromPersona(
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

function createPetAiPersonaFromTraitsDraft(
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

function clampPetTraitScore(value: number): number {
	if (!Number.isFinite(value)) {
		return 50;
	}

	return Math.max(0, Math.min(100, Math.round(value)));
}

function resolvePetTraitsDisplayName(traitsDraft: PetTraitsDraft): string {
	const normalizedName = traitsDraft.name.trim();
	return normalizedName.length > 0 ? normalizedName : "未命名桌宠";
}

function resolvePetTraitsPreferencePreview(
	traitsDraft: PetTraitsDraft,
): string {
	const normalizedPreference = traitsDraft.memorySummary.trim();
	return normalizedPreference.length > 0
		? normalizedPreference
		: "还没有填写个人偏好；你可以记录喜欢的话题、互动方式或希望避开的语气。";
}

function resolvePetTraitsDominantSummary(traitsDraft: PetTraitsDraft): string {
	const rankedTraits = PET_TRAIT_DIMENSIONS.map((trait) => ({
		...trait,
		score: traitsDraft.personality[trait.id],
	})).sort((left, right) => right.score - left.score);

	return rankedTraits
		.slice(0, 2)
		.map((trait) => `${trait.title} ${trait.score}`)
		.join(" · ");
}

function renderPetTraitsPanel({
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

function formatAiConnectionDiagnosticTitle(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return "尚未测试连接";
	}

	return diagnostic.ok
		? "连接正常"
		: `连接失败：${diagnostic.errorKind ?? "unknown"}`;
}

function renderAiConnectionDiagnostic(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return `
			<div class="pet-console-section__summary" data-ai-connection-diagnostic>
				<p>测试结果会显示 provider、模型、endpoint、凭据来源和错误类别；不会显示 API key、Authorization header 或 provider 原始响应。</p>
			</div>
		`.trim();
	}

	const redactedBaseURL = redactAiConnectionBaseURL(diagnostic.baseURL);
	const rows = [
		["Provider", diagnostic.providerId],
		["Model", diagnostic.modelId],
		["Endpoint", diagnostic.endpointKind],
		["Credential", diagnostic.credentialSource],
		...(redactedBaseURL ? [["Base URL", redactedBaseURL]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
	];

	return `
		<div class="pet-console-section__summary" data-ai-connection-diagnostic>
			<p><strong>${escapeHtml(formatAiConnectionDiagnosticTitle(diagnostic))}</strong></p>
			<div class="pet-console-summary-grid">
				${rows
					.map(
						([label, value]) => `
					<div class="pet-console-summary-row" data-console-summary-row>
						<span>${escapeHtml(label)}</span>
						<strong>${escapeHtml(value)}</strong>
					</div>
				`,
					)
					.join("")}
			</div>
		</div>
	`.trim();
}

function renderAiConfigurationCard({
	configuration,
	activeConfigurationId,
	aiCredentialStore,
	isTestingAiConnection,
}: {
	configuration: AiSettingsConfiguration;
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	isTestingAiConnection: boolean;
}): string {
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const providerName = provider?.displayName ?? configuration.providerId;
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
	const isActive = configuration.id === activeConfigurationId;
	const baseURLCopy = configuration.baseURL ?? "默认 provider endpoint";
	const escapedConfigurationId = escapeHtml(configuration.id);

	return `
		<div class="pet-console-section__summary" data-ai-configuration-card="${escapedConfigurationId}">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">${escapeHtml(configuration.providerId)}</p>
					<h3>${escapeHtml(providerName)}</h3>
					<p>${escapeHtml(configuration.modelId)}</p>
				</div>
				<span class="pet-console-suite-hero__status">${isActive ? "使用中" : credentialLabel}</span>
			</div>
			<div class="pet-console-summary-grid">
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Model</span>
					<strong>${escapeHtml(configuration.modelId)}</strong>
				</div>
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Base URL</span>
					<strong>${escapeHtml(baseURLCopy)}</strong>
				</div>
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Credential</span>
					<strong>${escapeHtml(credentialLabel)}</strong>
				</div>
			</div>
			<div class="pet-console-toolbar">
				<button class="pet-console-button ${isActive ? "pet-console-button--ghost" : "pet-console-button--primary"}" type="button" data-ai-configuration-activate="${escapedConfigurationId}" ${isActive ? "disabled" : ""}>激活使用</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-delete="${escapedConfigurationId}">删除配置</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-test="${escapedConfigurationId}" ${isTestingAiConnection ? "disabled" : ""}>${isTestingAiConnection ? "测试中…" : "测试链接"}</button>
			</div>
		</div>
	`.trim();
}

function renderAiSettingsPanel({
	aiSettings,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	isTestingAiConnection,
}: {
	aiSettings: AiSettingsSnapshot;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}): string {
	const provider = listAiProviders().find(
		(candidate) => candidate.id === aiSettings.providerId,
	);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		aiSettings.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
	const escapedModelId = escapeHtml(aiSettings.modelId);
	const escapedBaseURL = escapeHtml(aiSettings.baseURL ?? "");
	const modelOptionsListId = `console-ai-model-options-${provider?.id ?? aiSettings.providerId}`;
	const providerOptions = listAiProviders()
		.map(
			(candidate) => `
			<option value="${candidate.id}" ${candidate.id === aiSettings.providerId ? "selected" : ""}>${escapeHtml(candidate.displayName)}</option>
		`,
		)
		.join("");
	const modelOptions = aiModelOptions
		.map((modelId) => `<option value="${escapeHtml(modelId)}"></option>`)
		.join("");
	const modelHintCopy =
		provider?.id === "opencode-go"
			? "推荐从 kimi-k2.6、deepseek-v4-pro、deepseek-v4-flash、qwen3.6-plus 或 minimax-m2.7 开始；协议会按模型自动分流。"
			: provider?.recommendedModelIds.length
				? `推荐模型：${provider.recommendedModelIds.join(" / ")}`
				: "模型默认值跟随 provider。";
	const providerRequiresBaseUrl = provider?.requiresBaseUrl ?? false;
	const envVarCopy = provider?.credentialEnvVars.length
		? provider.credentialEnvVars.join(" / ")
		: "OpenAI-compatible 可以只保存本机 key，或由 endpoint 自行处理认证。";
	const configurationCards =
		aiConfigurations.length > 0
			? aiConfigurations
					.map((configuration) =>
						renderAiConfigurationCard({
							configuration,
							activeConfigurationId,
							aiCredentialStore,
							isTestingAiConnection,
						}),
					)
					.join("")
			: `
			<div class="pet-console-section__summary" data-ai-configuration-empty>
				<p><strong>还没有保存的 AI 配置</strong></p>
				<p>填写上方 4 个项目并点击“保存配置”后，这里会出现可激活、删除和测试链接的配置卡片。</p>
			</div>
		`.trim();

	return `
		<section class="pet-console-panel" data-console-panel="ai">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">AI</p>
					<h2>AI 设置</h2>
					<p class="pet-console-section__caption">默认配置仍是 WeCode / OpenAI-compatible；现在也支持 OpenCode Go，并会按模型自动分发到合适的协议适配层。</p>
				</div>
				<span class="pet-console-suite-hero__status" data-ai-credential-status>${credentialLabel}</span>
			</div>
			<div class="pet-console-slider-grid" data-ai-settings-form>
				<label class="pet-console-field" for="console-ai-provider">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">Provider</span>
					</div>
					<select id="console-ai-provider" class="pet-console-select" data-ai-setting="providerId">
						${providerOptions}
					</select>
					<span class="pet-console-field__hint">默认选择 WeCode / OpenAI-compatible endpoint；如需直连其他厂商可切换 provider。</span>
				</label>
				<label class="pet-console-field" for="console-ai-model">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">Model</span>
					</div>
					<input id="console-ai-model" class="pet-console-text-input" data-ai-setting="modelId" list="${escapeHtml(modelOptionsListId)}" type="text" value="${escapedModelId}" placeholder="provider/model 或 model id" />
					<datalist id="${escapeHtml(modelOptionsListId)}">${modelOptions}</datalist>
					<span class="pet-console-field__hint">${escapeHtml(modelHintCopy)}</span>
				</label>
				${
					providerRequiresBaseUrl
						? `
						<label class="pet-console-field" for="console-ai-base-url" data-ai-base-url-field>
							<div class="pet-console-field__header">
								<span class="pet-console-field__title">Base URL</span>
							</div>
							<input id="console-ai-base-url" class="pet-console-text-input" data-ai-setting="baseURL" type="url" value="${escapedBaseURL}" placeholder="https://api.wecodemaster.com/v1" />
							<span class="pet-console-field__hint">默认 endpoint 为 https://api.wecodemaster.com/v1；仅 OpenAI-compatible provider 会使用。</span>
						</label>
					`.trim()
						: ""
				}
				<label class="pet-console-field" for="console-ai-api-key">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">API key</span>
					</div>
					<input id="console-ai-api-key" class="pet-console-text-input" data-ai-credential-input type="password" autocomplete="off" placeholder="粘贴本机 API key" />
					<span class="pet-console-field__hint">Env: ${escapeHtml(envVarCopy)}</span>
				</label>
			</div>
			<div class="pet-console-section__summary" data-ai-settings-summary>
				<p>API key 默认保存在本机 ~/.zpet/credentials.json，不会触发系统钥匙串授权；该文件仍包含敏感明文，请勿分享。</p>
				<div class="pet-console-toolbar">
					<button class="pet-console-button pet-console-button--primary" type="button" data-ai-configuration-save>保存配置</button>
				</div>
			</div>
			<div data-ai-configuration-list>
				${configurationCards}
			</div>
			${renderAiConnectionDiagnostic(aiConnectionDiagnostic)}
		</section>
	`.trim();
}

function resolveActivePetSuite(suiteLibrary: PetSuiteLibrary): PetSuite {
	return (
		suiteLibrary.suites.find(
			(suite) => suite.id === suiteLibrary.activeSuiteId,
		) ?? suiteLibrary.suites[0]
	);
}

function formatSuiteCardMeta(suite: PetSuite): string {
	const overrideCount = Object.keys(suite.appearanceSources).length;
	const createdActionGroupCount = suite.createdActionGroups.length;

	return `${overrideCount} 个图片覆盖 · ${createdActionGroupCount} 个新增动作组`;
}

function canShowSuiteDeleteAction(
	suite: PetSuite,
	suiteLibrary: PetSuiteLibrary,
): boolean {
	return suite.id !== DEFAULT_PET_SUITE_ID && suiteLibrary.suites.length > 1;
}

function renderSuiteDeleteConfirmation({
	suiteLibrary,
	pendingDeleteSuiteId,
}: {
	suiteLibrary: PetSuiteLibrary;
	pendingDeleteSuiteId: string | null;
}): string {
	const pendingSuite = suiteLibrary.suites.find(
		(suite) => suite.id === pendingDeleteSuiteId,
	);

	if (!pendingSuite || !canShowSuiteDeleteAction(pendingSuite, suiteLibrary)) {
		return "";
	}

	const suiteName = escapeHtml(pendingSuite.name);
	const isDeletingActiveSuite = pendingSuite.id === suiteLibrary.activeSuiteId;

	return `
		<div class="pet-console-suite-delete-modal" data-suite-delete-modal>
			<div class="pet-console-suite-delete-scrim" data-suite-delete-cancel></div>
			<div class="pet-console-suite-delete-dialog" data-suite-delete-dialog role="dialog" aria-modal="true" aria-labelledby="suite-delete-title" tabindex="-1">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Delete Suite</p>
					<h3 id="suite-delete-title">删除「${suiteName}」？</h3>
					<p>此操作会从本机套组列表移除「${suiteName}」。</p>
					${isDeletingActiveSuite ? "<p>删除后会自动切换到其他套组。</p>" : ""}
				</div>
				<div class="pet-console-suite-hero__actions">
					<button class="pet-console-button pet-console-button--ghost" type="button" data-suite-delete-cancel>取消</button>
					<button class="pet-console-button pet-console-button--primary" type="button" data-suite-delete-confirm="${escapeHtml(pendingSuite.id)}">确认删除</button>
				</div>
			</div>
		</div>
	`.trim();
}

function renderPetSuitePanel({
	suiteLibrary,
	openMenuId,
}: {
	suiteLibrary: PetSuiteLibrary;
	openMenuId: string | null;
}): string {
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const suiteCountLabel = `${suiteLibrary.suites.length} 个本机套组`;

	return `
		<section class="pet-console-panel" data-console-panel="suite">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Suite Library</p>
					<h2>桌宠套组</h2>
					<p class="pet-console-section__caption">切换当前正在使用的完整桌宠；窗口状态、图库浏览习惯和本机凭据不会跟随套组切换。</p>
				</div>
			</div>
			<div class="pet-console-suite-hero" data-suite-library>
				<div>
					<p class="pet-console-section__eyebrow">Active Suite</p>
					<h3 data-suite-active-name>${escapeHtml(activeSuite.name)}</h3>
					<p>${suiteCountLabel} · ${escapeHtml(formatSuiteCardMeta(activeSuite))}</p>
				</div>
				<div class="pet-console-suite-hero__actions">
					<span class="pet-console-suite-hero__status">当前使用</span>
					<button class="pet-console-button pet-console-button--ghost" type="button" data-suite-import>导入套组</button>
					<button class="pet-console-button pet-console-button--primary" type="button" data-suite-export>导出套组</button>
				</div>
			</div>
			<div class="pet-console-suite-grid" aria-label="桌宠套组列表">
				${suiteLibrary.suites
					.map((suite) => {
						const isActiveSuite = suite.id === activeSuite.id;
						const suiteId = escapeHtml(suite.id);
						const suiteName = escapeHtml(suite.name);
						const suiteMeta = escapeHtml(formatSuiteCardMeta(suite));
						const switchCopy = isActiveSuite ? "当前使用" : "切换到此套组";
						const canDeleteSuite = canShowSuiteDeleteAction(
							suite,
							suiteLibrary,
						);
						const isMenuOpen = openMenuId === suite.id;

						return `
							<article class="pet-console-suite-card" data-suite-card="${suiteId}" data-suite-active="${isActiveSuite ? "true" : "false"}">
								<div class="pet-console-suite-card__copy">
									<p class="pet-console-section__eyebrow">Pet Suite</p>
									<h3>${suiteName}</h3>
									<p>${suiteMeta}</p>
								</div>
								<div class="pet-console-suite-hero__actions">
									<button
										class="pet-console-button ${isActiveSuite ? "pet-console-button--ghost" : "pet-console-button--primary"}"
										type="button"
										data-suite-switch="${suiteId}"
										${isActiveSuite ? "disabled" : ""}
									>
										${switchCopy}
									</button>
									${
										canDeleteSuite
											? `
												<span class="pet-console-suite-menu-wrap">
													<button
														class="pet-console-button pet-console-suite-menu-trigger"
														type="button"
														data-suite-menu-trigger="${suiteId}"
														aria-haspopup="menu"
														aria-controls="suite-menu-${suiteId}"
														aria-expanded="${isMenuOpen ? "true" : "false"}"
														aria-label="更多操作"
													>
														⋯
													</button>
													<div
														class="pet-console-suite-menu"
														id="suite-menu-${suiteId}"
														data-suite-menu="${suiteId}"
														role="menu"
														${isMenuOpen ? "" : "hidden"}
													>
														<button
															class="pet-context-menu__action"
															type="button"
															data-suite-action="delete"
															data-suite-id="${suiteId}"
															role="menuitem"
														>
															删除套组
														</button>
													</div>
												</span>
											`.trim()
											: ""
									}
								</div>
							</article>
						`;
					})
					.join("")}
			</div>
		</section>
	`.trim();
}

function resolveFirstNonEmptyGalleryLabel(...values: unknown[]): string | null {
	for (const value of values) {
		if (typeof value !== "string") {
			continue;
		}

		const normalizedValue = value.trim();

		if (normalizedValue.length > 0) {
			return normalizedValue;
		}
	}

	return null;
}

function renderActionEditorActionGroupPreviewMedia({
	slot,
	name,
	previewSrc,
	usesSystemDefault,
	previewAppliedActionId,
	previewRuntimePlaybackType,
	previewAppliedActionEffectPresets,
	imageMarkerAttribute,
}: {
	slot: PetVisualSlot;
	name: string;
	previewSrc: string;
	usesSystemDefault: boolean;
	previewAppliedActionId: string | null;
	previewRuntimePlaybackType: "once" | "loop" | null;
	previewAppliedActionEffectPresets: string;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
}): string {
	const escapedSlot = escapeHtml(slot);
	const escapedName = escapeHtml(name);
	const escapedPreviewSrc = escapeHtml(previewSrc);
	const hasPreviewSource = previewSrc.trim().length > 0;
	const imageMarkerAttributeMarkup = imageMarkerAttribute
		? ` ${imageMarkerAttribute}`
		: "";

	if (!hasPreviewSource) {
		return renderActionEditorPreviewStage(
			"runtime-idle",
			renderActionEditorEmptyPreview({ slot, label: name }),
		);
	}

	if (
		slot === "idle" &&
		(usesSystemDefault || previewAppliedActionId === "soft-breath")
	) {
		return renderActionEditorPreviewStage(
			"runtime-idle",
			renderActionEditorRuntimePreview({
				slot,
				name,
				previewSrc,
				appliedActionId: null,
				playbackMode: null,
				effectPresets: "",
			}),
		);
	}

	if (previewAppliedActionId === null || previewRuntimePlaybackType === null) {
		return `<img class="pet-console-asset-card__preview pet-action-editor-action-card__preview" data-settings-preview="${escapedSlot}"${imageMarkerAttributeMarkup} src="${escapedPreviewSrc}" alt="${escapedName}" />`;
	}

	return renderActionEditorPreviewStage(
		"runtime-action",
		renderActionEditorRuntimePreview({
			slot,
			name,
			previewSrc,
			appliedActionId: previewAppliedActionId,
			playbackMode: previewRuntimePlaybackType,
			effectPresets: previewAppliedActionEffectPresets,
			imageMarkerAttribute,
		}),
	);
}

function renderActionEditorEmptyPreview({
	slot,
	label,
}: {
	slot: string;
	label: string;
}): string {
	return `
		<span
			class="pet-action-editor-empty-preview"
			data-action-editor-empty-preview="${escapeHtml(slot)}"
			role="img"
			aria-label="${escapeHtml(label)} 未配置素材"
		>
			<span class="pet-action-editor-empty-preview__text">未配置素材</span>
		</span>
	`.trim();
}

function renderActionEditorPreviewStage(
	previewStageType: "runtime-action" | "runtime-idle",
	previewContent: string,
): string {
	return `
		<span
			class="pet-action-editor-action-card__preview-stage"
			data-action-editor-preview-stage="${previewStageType}"
		>
			${previewContent}
		</span>
	`.trim();
}

function renderActionEditorRuntimePreview({
	slot,
	name,
	previewSrc,
	appliedActionId,
	playbackMode,
	effectPresets,
	imageMarkerAttribute,
}: {
	slot: string;
	name: string;
	previewSrc: string;
	appliedActionId: string | null;
	playbackMode: "once" | "loop" | null;
	effectPresets: string;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
}): string {
	const runtimePreviewType = appliedActionId !== null ? "action" : "idle";
	const escapedSlot = escapeHtml(slot);
	const escapedName = escapeHtml(name);
	const escapedPreviewSrc = escapeHtml(previewSrc);

	if (previewSrc.trim().length === 0) {
		return renderActionEditorEmptyPreview({ slot, label: name });
	}

	const appliedActionAttribute =
		appliedActionId === null
			? ""
			: `data-pet-applied-action-id="${escapeHtml(appliedActionId)}"`;
	const playbackModeAttribute =
		playbackMode === null
			? ""
			: `data-pet-playback-mode="${escapeHtml(playbackMode)}"`;
	const effectPresetsAttribute =
		effectPresets.length === 0
			? ""
			: `data-pet-effect-presets="${escapeHtml(effectPresets)}"`;
	const previewActionAttribute =
		appliedActionId === null || playbackMode !== "once"
			? ""
			: `data-action-editor-preview-action-id="${escapeHtml(appliedActionId)}"`;
	const previewEffectPresetsAttribute =
		appliedActionId === null ||
		playbackMode !== "once" ||
		effectPresets.length === 0
			? ""
			: `data-action-editor-preview-effect-presets="${escapeHtml(effectPresets)}"`;
	const imageMarkerAttributeMarkup = imageMarkerAttribute
		? ` ${imageMarkerAttribute}`
		: "";

	return `
		<span
			class="pet-stage pet-action-editor-action-card__runtime-preview-stage"
			data-action-editor-runtime-preview="${runtimePreviewType}"
			${appliedActionAttribute}
			${playbackModeAttribute}
			${effectPresetsAttribute}
			${previewActionAttribute}
			${previewEffectPresetsAttribute}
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
								class="pet-image pet-console-asset-card__preview pet-action-editor-action-card__preview pet-card__image pet-card__image--front"
								data-settings-preview="${escapedSlot}"
								${imageMarkerAttributeMarkup}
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

function resolveUserGalleryItemLabel(item: PetGalleryItem): string {
	const candidate = item as PetGalleryItem & {
		imageName?: unknown;
		userImageName?: unknown;
		originalImageName?: unknown;
	};

	return (
		resolveFirstNonEmptyGalleryLabel(
			candidate.userImageName,
			candidate.imageName,
			candidate.name,
			candidate.originalImageName,
		) ?? "Uploaded image"
	);
}

function resolveSystemGalleryItemLabel(
	item: PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
	return (
		resolveFirstNonEmptyGalleryLabel(
			preferencesSnapshot.gallerySystemItemNames[item.id],
			item.title,
		) ?? item.title
	);
}

function resolveGalleryItemLabel(
	item: PetGalleryItem | PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
	return "title" in item
		? resolveSystemGalleryItemLabel(item, preferencesSnapshot)
		: resolveUserGalleryItemLabel(item);
}

function resolveGalleryFallbackTitle(
	item: PetGalleryItem | PetSystemGalleryItem,
): string {
	if ("title" in item) {
		return item.title;
	}

	return (
		resolveFirstNonEmptyGalleryLabel(item.name, item.originalImageName) ??
		"Uploaded image"
	);
}

function resolveGalleryOriginalImageName(
	item: PetGalleryItem | PetSystemGalleryItem,
): string {
	if ("title" in item) {
		const path = item.src.split(/[?#]/u, 1)[0] ?? item.src;
		const fileName = path.split("/").pop()?.trim() ?? "";

		return fileName.length > 0 ? fileName : item.title;
	}

	return item.originalImageName.trim().length > 0
		? item.originalImageName
		: resolveGalleryFallbackTitle(item);
}

function createGalleryDetailWindowOptions(
	item: PetGalleryItem | PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): OpenPetGalleryPreviewWindowOptions {
	return {
		itemId: item.id,
		src: item.src,
		title: resolveGalleryItemLabel(item, preferencesSnapshot),
		fallbackTitle: resolveGalleryFallbackTitle(item),
		originalImageName: resolveGalleryOriginalImageName(item),
		editable: true,
	};
}

function createGalleryItemId(): string {
	return `gallery-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function formatGalleryItemName(fileName: string): string {
	const normalizedName = fileName.replace(/\.[^.]+$/, "").trim();

	return normalizedName.length > 0 ? normalizedName : "Uploaded image";
}

function createSystemGalleryItems(
	appearance: PetAppearanceConfig,
	bundledGalleryItems: readonly BundledSystemGalleryItem[] = [],
): PetSystemGalleryItem[] {
	const slotBindings = getPetSlotBindings(appearance);

	const slotItems = Object.keys(slotBindings).map((slot) => {
		const visualSlot = slot as PetVisualSlot;
		const copy = PET_GALLERY_SYSTEM_COPY[visualSlot];

			return {
				id: visualSlot,
				assetId: `system:${DEFAULT_SYSTEM_ASSET_IDS[visualSlot]}`,
				title: copy.title,
				description: copy.description,
				src: resolveAssetForSlot(appearance, visualSlot).src,
		};
	});

	return [...slotItems, ...bundledGalleryItems.map((item) => ({ ...item }))];
}

function isDefaultPetSuite(suite: PetSuite): boolean {
	return suite.id === DEFAULT_PET_SUITE_ID;
}

function shouldHideUserGalleryDuplicateSystemItem({
	item,
	galleryItems,
}: {
	item: PetSystemGalleryItem;
	galleryItems: readonly PetGalleryItem[];
}): boolean {
	const systemItemSource = item.src.trim();

	return galleryItems.some(
		(galleryItem) => galleryItem.src.trim() === systemItemSource,
	);
}

function createSuiteScopedGalleryItems(
	activeSuite: PetSuite,
): PetGalleryItem[] {
	return activeSuite.galleryItems.map((item) => ({
		...item,
		suiteId: activeSuite.id,
	}));
}

function createSuiteScopedBundledGalleryItems(
	bundledGalleryItems: readonly BundledSystemGalleryItem[],
	activeSuite: PetSuite,
): readonly BundledSystemGalleryItem[] {
	return isDefaultPetSuite(activeSuite) ? bundledGalleryItems : [];
}

function isPetConsoleSection(
	value: string | undefined,
): value is PetConsoleSection {
	return PET_CONSOLE_SECTIONS.some((section) => section.id === value);
}

function renderConsoleNav({
	activeSection,
}: {
	activeSection: PetConsoleSection;
}): string {
	return `
		<nav class="pet-console-nav" aria-label="Control panel sections">
			${PET_CONSOLE_SECTIONS.map(
				(section) => `
					<button
						class="pet-console-nav__action"
						type="button"
						data-console-nav="${section.id}"
						data-console-target="${section.id}"
						aria-current="${activeSection === section.id ? "page" : "false"}"
					>
						<span data-console-nav-label>${section.title}</span>
					</button>
				`,
			).join("")}
		</nav>
	`.trim();
}

function renderConsoleSidebar({
	activeSection,
}: {
	activeSection: PetConsoleSection;
}): string {
	return `
		<aside class="pet-console-sidebar">
			<div class="pet-console-sidebar__intro">
				<p class="pet-console-sidebar__eyebrow">z-pet</p>
				<h1 class="pet-console-sidebar__title">Control Panel</h1>
				<p class="pet-console-sidebar__lead">轻量导航，只负责在各设置区之间跳转。</p>
			</div>
			${renderConsoleNav({ activeSection })}
		</aside>
	`.trim();
}

function renderGalleryCards({
	items,
	origin,
	usage,
	openMenuId,
	preferencesSnapshot,
}: {
	items: readonly (PetGalleryItem | PetSystemGalleryItem)[];
	origin: PetGalleryOrigin;
	usage?: GalleryAssetUsageMap;
	openMenuId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	return items
		.map((item) => {
			const itemId = escapeHtml(item.id);
			const title = escapeHtml(
				resolveGalleryItemLabel(item, preferencesSnapshot),
			);
			const itemUsage =
				origin === "user" && usage
					? resolveGalleryItemUsage(item as PetGalleryItem, usage)
					: null;
			const lockedReason =
				origin === "system"
					? "系统内置图片，不能删除"
					: itemUsage?.locked
						? "当前有动作组正在使用，解除引用后可删除"
						: "";
			const isDeleteLocked = itemUsage?.locked ?? false;
			const deleteTitle = isDeleteLocked ? lockedReason : "";
			const isMenuOpen = openMenuId === item.id;
			const src = escapeHtml(item.src);
			const lockHintId = lockedReason ? `gallery-lock-hint-${itemId}` : "";
			const lockHint = escapeHtml(lockedReason);

			return `
				<article
					class="pet-gallery-card"
					data-gallery-card
					data-gallery-origin="${origin}"
					data-gallery-item-id="${itemId}"
				>
					<div class="pet-gallery-card__preview">
						${
							lockedReason
								? `
									<span
										class="pet-gallery-card__lock-badge"
										data-gallery-lock-badge
										tabindex="0"
										aria-describedby="${lockHintId}"
									>locked</span>
									<span
										class="pet-gallery-card__lock-hint"
										id="${lockHintId}"
										data-gallery-lock-hint
									>${lockHint}</span>
								`.trim()
								: ""
						}
						<button
							class="pet-gallery-card__preview-button"
							type="button"
							data-gallery-preview-open="${itemId}"
							data-gallery-item-src="${src}"
							data-gallery-item-title="${title}"
							aria-label="预览 ${title}"
						>
							<img class="pet-gallery-card__image" src="${src}" alt="${title}" />
						</button>
						<button
							class="pet-console-button pet-gallery-card__menu-trigger"
							type="button"
							data-gallery-menu-trigger="${itemId}"
							aria-haspopup="menu"
							aria-controls="gallery-menu-${itemId}"
							aria-expanded="${isMenuOpen ? "true" : "false"}"
							aria-label="更多操作"
						>
							⋯
						</button>
						<div
							class="pet-gallery-card__menu"
							id="gallery-menu-${itemId}"
							data-gallery-menu="${itemId}"
							role="menu"
							${isMenuOpen ? "" : "hidden"}
						>
							<button
								class="pet-context-menu__action"
								type="button"
								data-gallery-action="details"
								data-gallery-item-id="${itemId}"
								role="menuitem"
							>
								查看详情
							</button>
							${
								origin === "user"
									? `
									<button
										class="pet-context-menu__action"
										type="button"
										data-gallery-action="delete"
										data-gallery-item-id="${itemId}"
										role="menuitem"
										${isDeleteLocked ? "disabled" : ""}
										${deleteTitle ? `title="${escapeHtml(deleteTitle)}"` : ""}
									>
										删除
									</button>
								`.trim()
									: ""
							}
						</div>
					</div>
					<p class="pet-gallery-card__caption" data-gallery-caption title="${title}">${title}</p>
				</article>
			`.trim();
		})
		.join("");
}

function renderGalleryPanel({
	systemItems,
	galleryItems,
	usage,
	openMenuId,
	preferencesSnapshot,
}: {
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	usage: GalleryAssetUsageMap;
	openMenuId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	const combinedItems = [
		...galleryItems.map((item) => ({ item, origin: "user" as const })),
		...systemItems.map((item) => ({ item, origin: "system" as const })),
	];
	const countsLabel = `System ${systemItems.length} · User ${galleryItems.length}`;
	const caption =
		"系统图片和用户图片都支持独立命名；预览与详情统一进入独立详情窗口。";
	const metaSummary = "统一平铺浏览 · 预览与详情共用独立窗口";

	return `
		<section class="pet-console-panel" data-console-panel="gallery">
			<div class="pet-gallery-panel__toolbar" data-gallery-toolbar>
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Gallery</p>
					<h2>图片库</h2>
					<p class="pet-console-section__caption">${caption}</p>
				</div>
				<label class="pet-console-button pet-console-button--primary"><span>上传图片</span><input data-gallery-upload type="file" accept="image/*" multiple /></label>
			</div>
			<div class="pet-gallery-panel__meta" data-gallery-meta>
				<span>${countsLabel}</span>
				<span>${metaSummary}</span>
			</div>
			<div class="pet-gallery-grid" data-gallery-grid>
				${combinedItems
					.map(({ item, origin }) =>
						renderGalleryCards({
							items: [item],
							origin,
							usage,
							openMenuId,
							preferencesSnapshot,
						}),
					)
					.join("")}
			</div>
		</section>
	`.trim();
}

function createActionEditorPickerItems({
	systemItems,
	galleryItems,
	searchQuery,
	preferencesSnapshot,
}: {
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	searchQuery: string;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): (PetGalleryItem | PetSystemGalleryItem)[] {
	const normalizedQuery = searchQuery.trim().toLowerCase();
	const combinedItems = [...galleryItems, ...systemItems];

	if (normalizedQuery.length === 0) {
		return combinedItems;
	}

	return combinedItems.filter((item) =>
		resolveGalleryItemLabel(item, preferencesSnapshot)
			.toLowerCase()
			.includes(normalizedQuery),
	);
}

function findActionEditorPickerItemById(
	items: readonly (PetGalleryItem | PetSystemGalleryItem)[],
	itemId: string | null,
): PetGalleryItem | PetSystemGalleryItem | null {
	if (!itemId) {
		return null;
	}

	return items.find((item) => item.id === itemId) ?? null;
}

function resolveActionEditorPickerItemAssetRef(
	item: PetGalleryItem | PetSystemGalleryItem,
): SuiteAssetRef | undefined {
	if (!item.assetId) {
		return undefined;
	}

	if (item.assetId.startsWith("system:")) {
		return { type: "system", assetId: item.assetId.slice("system:".length) };
	}

	if (item.assetId.startsWith("user:")) {
		return { type: "user", assetId: item.assetId };
	}

	return undefined;
}

function resolveActionEditorPickerGalleryMembership(
	item: PetGalleryItem | PetSystemGalleryItem,
): PetGalleryItem | undefined {
	return "originalImageName" in item && item.assetId?.startsWith("user:")
		? item
		: undefined;
}

function resolveActionEditorPickerAppliedItemId({
	slot,
	appearance,
	systemItems,
	galleryItems,
}: {
	slot: PetVisualSlot;
	appearance: PetAppearanceConfig;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
}): string | null {
	const appliedSrc = resolveAssetForSlot(appearance, slot).src;
	const combinedItems = [...galleryItems, ...systemItems];

	return (
		combinedItems.find((item) => item.src === appliedSrc)?.id ??
		systemItems.find((item) => item.id === slot)?.id ??
		null
	);
}

function resolveActionEditorPickerAppliedItemIdBySrc({
	imageSrc,
	systemItems,
	galleryItems,
}: {
	imageSrc: string;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
}): string | null {
	const normalizedImageSrc = imageSrc.trim();
	const combinedItems = [...galleryItems, ...systemItems];

	if (normalizedImageSrc.length === 0) {
		return combinedItems[0]?.id ?? null;
	}

	return (
		combinedItems.find((item) => item.src.trim() === normalizedImageSrc)?.id ??
		combinedItems[0]?.id ??
		null
	);
}

interface ActionEditorPickerViewModel {
	pickerItems: (PetGalleryItem | PetSystemGalleryItem)[];
	appliedItemId: string | null;
	activeCurrentItemId: string | null;
}

function resolveActionEditorPickerDefaultCurrentItemId({
	pickerItems,
	galleryItems,
	appliedItemId,
}: {
	pickerItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
	galleryItems: readonly PetGalleryItem[];
	appliedItemId: string | null;
}): string | null {
	if (
		appliedItemId &&
		pickerItems.some((item) => item.id === appliedItemId) &&
		galleryItems.some((item) => item.id === appliedItemId)
	) {
		return appliedItemId;
	}

	return pickerItems[0]?.id ?? null;
}

function resolveActionEditorPickerViewModel({
	slot,
	appearance,
	appliedImageSrc,
	systemItems,
	galleryItems,
	searchQuery,
	preferencesSnapshot,
	currentItemId,
}: {
	slot: PetVisualSlot;
	appearance: PetAppearanceConfig;
	appliedImageSrc?: string | null;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	searchQuery: string;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
	currentItemId: string | null;
}): ActionEditorPickerViewModel {
	const pickerItems = createActionEditorPickerItems({
		systemItems,
		galleryItems,
		searchQuery,
		preferencesSnapshot,
	});
	const appliedItemId =
		appliedImageSrc === undefined
			? resolveActionEditorPickerAppliedItemId({
					slot,
					appearance,
					systemItems,
					galleryItems,
				})
			: resolveActionEditorPickerAppliedItemIdBySrc({
					imageSrc: appliedImageSrc ?? "",
					systemItems,
					galleryItems,
				});
	const activeCurrentItemId =
		currentItemId ??
		resolveActionEditorPickerDefaultCurrentItemId({
			pickerItems,
			galleryItems,
			appliedItemId,
		});

	return {
		pickerItems,
		appliedItemId,
		activeCurrentItemId,
	};
}

function renderActionEditorPickerItemsMarkup({
	pickerItems,
	activeCurrentItemId,
	appliedItemId,
	preferencesSnapshot,
}: Pick<
	ActionEditorPickerViewModel,
	"pickerItems" | "activeCurrentItemId" | "appliedItemId"
> & {
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	return pickerItems
		.map((item) => {
			const itemId = escapeHtml(item.id);
			const title = escapeHtml(
				resolveGalleryItemLabel(item, preferencesSnapshot),
			);

			return `
				<button
					class="pet-action-editor-picker__item"
					type="button"
					data-action-editor-picker-item="${itemId}"
					data-action-editor-picker-item-src="${escapeHtml(item.src)}"
					data-action-editor-picker-item-title="${title}"
					data-action-editor-picker-item-current="${item.id === activeCurrentItemId ? "true" : "false"}"
					data-action-editor-picker-item-applied="${item.id === appliedItemId ? "true" : "false"}"
				>
					${
						item.src.trim().length > 0
							? `<img class="pet-gallery-card__image pet-action-editor-picker__item-image" src="${escapeHtml(item.src)}" alt="${title}" />`
							: renderActionEditorEmptyPreview({ slot: item.id, label: title })
					}
					<span>${title}</span>
				</button>
			`.trim();
		})
		.join("");
}

function renderActionEditorPicker({
	slot,
	actionSummary,
	appearance,
	appliedImageSrc,
	systemItems,
	galleryItems,
	searchQuery,
	currentItemId,
	preferencesSnapshot,
}: {
	slot: PetVisualSlot;
	actionSummary: string;
	appearance: PetAppearanceConfig;
	appliedImageSrc?: string | null;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	searchQuery: string;
	currentItemId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	const viewModel = resolveActionEditorPickerViewModel({
		slot,
		appearance,
		appliedImageSrc,
		systemItems,
		galleryItems,
		searchQuery,
		preferencesSnapshot,
		currentItemId,
	});

	return `
		<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(viewModel.appliedItemId ?? "")}">
			<div class="pet-action-editor-picker__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Picker / ${slot}</p>
					<h3>轻量图片选择器</h3>
					<p class="pet-console-section__caption">${actionSummary}</p>
				</div>
				<button
					class="pet-console-button pet-action-editor-picker-page__back"
					type="button"
					data-action-editor-picker-back
				>
					返回动作组列表
				</button>
			</div>
			<label class="pet-console-field" for="action-editor-picker-search-${slot}">
				<svg
					class="pet-action-editor-picker__search-icon"
					data-action-editor-picker-search-icon
					viewBox="0 0 18 18"
					fill="none"
					aria-hidden="true"
				>
					<circle cx="8" cy="8" r="4.75" stroke="currentColor" stroke-width="1.5" />
					<path d="M11.5 11.5L14.25 14.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
				<input
					id="action-editor-picker-search-${slot}"
					data-action-editor-picker-search
					type="search"
					placeholder=""
					aria-label="Search images"
					value="${escapeHtml(searchQuery)}"
				/>
			</label>
			<div class="pet-action-editor-picker__grid">
				${renderActionEditorPickerItemsMarkup({
					...viewModel,
					preferencesSnapshot,
				})}
			</div>
		</section>
	`.trim();
}

function renderActionEditorPickerPage({
	actionGroup,
	slot,
	appearance,
	systemItems,
	galleryItems,
	searchQuery,
	currentItemId,
	preferencesSnapshot,
}: {
	actionGroup: PetActionEditorActionGroup;
	slot: PetVisualSlot;
	appearance: PetAppearanceConfig;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	searchQuery: string;
	currentItemId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	const actionSummary = actionGroup.summary.runtimeActionSummary;
	const groupDefinition = actionGroup.definition;
	const appliedImageSrc =
		actionGroup.source === "user"
			? (actionGroup.resolvedVisual?.src ??
				resolveAssetForSlot(appearance, slot).src)
			: undefined;

	return `
		<div class="pet-action-editor-picker-page" data-action-editor-picker-page="${slot}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Action Editor / ${groupDefinition.behaviorState}</p>
					<h2>${groupDefinition.name}</h2>
					<p class="pet-console-section__caption">为 ${slot} 选择图片。${actionSummary}。搜索、当前项、已应用项与失败反馈继续在这个子页内完成；返回后回到动作组平铺列表。</p>
				</div>
			</div>
			${renderActionEditorPicker({
				slot,
				actionSummary,
				appearance,
				appliedImageSrc,
				systemItems,
				galleryItems,
				searchQuery,
				currentItemId,
				preferencesSnapshot,
			})}
		</div>
	`.trim();
}

function renderCustomActionGroupImagePickerPage({
	draft,
	systemItems,
	galleryItems,
	searchQuery,
	currentItemId,
	preferencesSnapshot,
}: {
	draft: CustomActionGroupDraft;
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	searchQuery: string;
	currentItemId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	const pickerItems = createActionEditorPickerItems({
		systemItems,
		galleryItems,
		searchQuery,
		preferencesSnapshot,
	});
	const appliedItemId = resolveActionEditorPickerAppliedItemIdBySrc({
		imageSrc: draft.imageSrc,
		systemItems,
		galleryItems,
	});
	const activeCurrentItemId =
		currentItemId ??
		resolveActionEditorPickerDefaultCurrentItemId({
			pickerItems,
			galleryItems,
			appliedItemId,
		});

	return `
		<div class="pet-action-editor-picker-page" data-action-editor-create-group-picker-page="${draft.visualSlot}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Action Group / Image</p>
					<h2>选择动作组图片</h2>
					<p class="pet-console-section__caption">点击图片素材即可选中并返回增加动作组表单；所选图片只保存到这个新动作组。</p>
				</div>
			</div>
			<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(appliedItemId ?? "")}">
				<div class="pet-action-editor-picker__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Picker / ${draft.visualSlot}</p>
						<h3>轻量图片选择器</h3>
						<p class="pet-console-section__caption">当前增加动作组：${escapeHtml(draft.name)}</p>
					</div>
					<button class="pet-console-button pet-action-editor-picker-page__back" type="button" data-action-editor-picker-back>返回增加动作组</button>
				</div>
				<label class="pet-console-field" for="action-editor-create-group-picker-search-${draft.visualSlot}">
					<svg class="pet-action-editor-picker__search-icon" data-action-editor-picker-search-icon viewBox="0 0 18 18" fill="none" aria-hidden="true">
						<circle cx="8" cy="8" r="4.75" stroke="currentColor" stroke-width="1.5" />
						<path d="M11.5 11.5L14.25 14.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
					<input id="action-editor-create-group-picker-search-${draft.visualSlot}" data-action-editor-picker-search type="search" placeholder="" aria-label="Search images" value="${escapeHtml(searchQuery)}" />
				</label>
				<div class="pet-action-editor-picker__grid">
					${renderActionEditorPickerItemsMarkup({
						pickerItems,
						appliedItemId,
						activeCurrentItemId,
						preferencesSnapshot,
					})}
				</div>
			</section>
		</div>
	`.trim();
}

function getActionEditorStateGroupFilterOptions(
	actionGroups: readonly PetActionEditorActionGroup[],
): Array<{
	id: PetActionEditorActionGroupFilter;
	label: string;
	count: number;
}> {
	const options: Array<{
		id: PetActionEditorActionGroupFilter;
		label: string;
		count: number;
	}> = [{ id: "all", label: "全部", count: actionGroups.length }];

	for (const actionGroup of actionGroups) {
		const existingOption = options.find(
			(option) => option.id === actionGroup.definition.behaviorState,
		);

		if (existingOption) {
			existingOption.count += 1;
			continue;
		}

		options.push({
			id: actionGroup.definition.behaviorState,
			label: actionGroup.definition.stateGroupTag,
			count: 1,
		});
	}

	return options;
}

function getActionEditorFilteredActionGroupCount({
	actionGroups,
	filter,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	filter: PetActionEditorActionGroupFilter;
}): number {
	if (filter === "all") {
		return actionGroups.length;
	}

	return actionGroups.filter(
		(actionGroup) => actionGroup.definition.behaviorState === filter,
	).length;
}

function getActionEditorActionGroupPageCount(itemCount: number): number {
	return Math.max(
		1,
		Math.ceil(itemCount / ACTION_EDITOR_ACTION_GROUPS_PER_PAGE),
	);
}

function renderActionEditorActionGroupListToolbar({
	actionGroups,
	activeFilter,
	activePage,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	activeFilter: PetActionEditorActionGroupFilter;
	activePage: number;
}): string {
	const filterOptions = getActionEditorStateGroupFilterOptions(actionGroups);
	const activeOption =
		filterOptions.find((option) => option.id === activeFilter) ??
		filterOptions[0];
	const filteredCount = getActionEditorFilteredActionGroupCount({
		actionGroups,
		filter: activeOption.id,
	});
	const pageCount = getActionEditorActionGroupPageCount(filteredCount);
	const clampedPage = Math.min(Math.max(activePage, 1), pageCount);

	return `
		<div class="pet-action-editor-list-controls" data-action-editor-list-toolbar>
			<div class="pet-action-editor-list-controls__filters" role="group" aria-label="按状态组筛选动作组">
				${filterOptions
					.map(
						(option) => `
							<button
								class="pet-console-button pet-action-editor-list-controls__filter"
								type="button"
								data-action-editor-state-filter="${option.id}"
								aria-pressed="${option.id === activeOption.id ? "true" : "false"}"
							>
								${option.label}
							</button>
						`,
					)
					.join("")}
			</div>
			<div class="pet-action-editor-list-controls__meta">
				<span data-action-editor-list-summary>${activeOption.label} · ${filteredCount} 项</span>
				<div class="pet-action-editor-pagination" data-action-editor-pagination-controls>
					<button class="pet-console-button pet-action-editor-pagination__action" type="button" data-action-editor-pagination="previous"${clampedPage <= 1 ? " disabled" : ""}>上一页</button>
					<span class="pet-action-editor-pagination__status" data-action-editor-pagination-status>第 ${clampedPage}/${pageCount} 页</span>
					<button class="pet-console-button pet-action-editor-pagination__action" type="button" data-action-editor-pagination="next"${clampedPage >= pageCount ? " disabled" : ""}>下一页</button>
				</div>
			</div>
		</div>
	`.trim();
}

function renderActionEditorActionCardList({
	actionGroups,
	appearance,
	activeFilter,
	activePage,
	openMenuId,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	appearance: PetAppearanceConfig;
	activeFilter: PetActionEditorActionGroupFilter;
	activePage: number;
	openMenuId: string | null;
}): string {
	const canDeleteActionGroup = (
		actionGroup: PetActionEditorActionGroup,
	): boolean =>
		actionGroup.source === "user" ||
		!isProtectedActionEditorActionGroupId(actionGroup.id);
	const renderActionGroupMenu = ({
		actionGroupId,
		canDelete,
	}: {
		actionGroupId: string;
		canDelete: boolean;
	}): string => {
		const menuOpen = openMenuId === actionGroupId;
		const menuId = `action-editor-action-group-menu-${actionGroupId}`;
		const disabledDeleteAttributes = canDelete
			? ""
			: ' disabled aria-disabled="true" title="默认待机动作组是系统兜底，始终保留。"';

		return `
			<div class="pet-action-editor-action-card__menu-wrap">
				<button class="pet-console-button pet-action-editor-action-card__menu-trigger" type="button" data-action-editor-action-group-menu-trigger="${actionGroupId}" aria-haspopup="menu" aria-controls="${menuId}" aria-expanded="${menuOpen ? "true" : "false"}" aria-label="更多操作">⋯</button>
				<div class="pet-action-editor-action-card__menu" id="${menuId}" data-action-editor-action-group-menu="${actionGroupId}" role="menu"${menuOpen ? "" : " hidden"}>
					<button class="pet-context-menu__action" type="button" role="menuitem" data-destructive="true" data-action-editor-action-group-menu-action="delete" data-action-editor-delete-action-group="${actionGroupId}"${disabledDeleteAttributes}>删除动作组</button>
				</div>
			</div>
		`.trim();
	};

	return `
		${renderActionEditorActionGroupListToolbar({
			actionGroups,
			activeFilter,
			activePage,
		})}
		<div class="pet-action-editor-action-card-list" aria-label="Action Editor action groups">
			${actionGroups
				.map((actionGroup) => {
					const groupDefinition = actionGroup.definition;
					const editable = actionGroup.editable;
					const summary = actionGroup.summary;
					const actionGroupId = escapeHtml(actionGroup.id);
					const actionGroupSlot = escapeHtml(actionGroup.slot);
					const actionGroupSource = actionGroup.source ?? "system";
					const previewSrc = resolveAssetForSlot(
						appearance,
						actionGroup.slot,
					).src;
	const previewMediaSrc = actionGroup.resolvedVisual?.src ?? previewSrc;
					const previewMedia = renderActionEditorActionGroupPreviewMedia({
						slot: actionGroup.slot,
						name: groupDefinition.name,
						previewSrc: previewMediaSrc,
						usesSystemDefault: summary.usesSystemDefault,
						previewAppliedActionId: summary.previewAppliedActionId,
						previewRuntimePlaybackType:
							summary.previewRuntimePlaybackType ??
							summary.previewTemplatePlaybackType,
						previewAppliedActionEffectPresets:
							summary.previewAppliedActionEffectPresets,
					});
					const statusLabel =
						resolveActionEditorActionGroupStatusLabel(actionGroup);
					const actionSummary = summary.runtimeActionSummary;
					const selectDisabled = !summary.canSwitchAction;
					const actionFieldLabel = "动作模板";
					const actionFieldHint =
						summary.availableAppliedActions.length === 0
							? "该动作组尚未注册模板。"
							: "修改后会在下次进入该动作组时生效。";
					const playbackFieldMarkup =
						summary.selectedTemplatePlaybackLabel === null
							? ""
							: `
								<label class="pet-console-field">
									<div class="pet-console-field__header">
										<span class="pet-console-field__title">播放类型</span>
									</div>
									<output data-action-editor-template-playback="${actionGroupId}">${summary.selectedTemplatePlaybackLabel}</output>
									<span class="pet-console-field__hint">播放类型由当前动作模板决定，不在这里单独修改。</span>
								</label>
							`.trim();
					const idleDefaultOption = summary.usesSystemDefault
						? '<option value="" selected>默认待机</option>'
						: "";
					const cardSummaryMeta = `${groupDefinition.stateGroupName} · ${formatDuration(editable.durationMs)} · ${actionSummary}`;
					const explanation = `${groupDefinition.description}${groupDefinition.stateGroupRuleSummary}`;
					const escapedExplanation = escapeHtml(explanation);
					const canDelete = canDeleteActionGroup(actionGroup);
					const resetImageAttributes =
		actionGroup.source === "user"
			? `data-action-editor-reset-action-group-image="${actionGroupId}"${actionGroup.resolvedVisual ? "" : " disabled"}`
			: `data-action-editor-reset-action-group-image="${actionGroupId}" data-action="reset-action-editor-asset" data-slot="${actionGroupSlot}"${editable.isCustomized ? "" : " disabled"}`;

					return `
					<article class="pet-action-editor-action-card" data-action-editor-action-card="${actionGroupSlot}" data-action-editor-action-card-id="${actionGroupId}" data-action-editor-action-card-source="${actionGroupSource}" data-action-editor-state-group="${groupDefinition.behaviorState}" data-action-editor-system-role="${groupDefinition.systemRole ?? ""}" data-action-editor-uses-system-default="${summary.usesSystemDefault ? "true" : "false"}">
								<div class="pet-action-editor-action-card__header">
									<div class="pet-action-editor-action-card__copy">
										<h3>${groupDefinition.name}</h3>
										<p class="pet-action-editor-action-card__description" title="${escapedExplanation}">${escapedExplanation}</p>
									</div>
									<div class="pet-action-editor-action-card__meta-stack">
										<div class="pet-action-editor-action-card__menu-row">
											<div class="pet-action-editor-action-card__tag-row" aria-label="动作组标签">
												<span data-action-editor-state-tag="${groupDefinition.behaviorState}">${groupDefinition.stateGroupTag}</span>
												<strong data-settings-status="${actionGroupId}">${statusLabel}</strong>
											</div>
											${renderActionGroupMenu({ actionGroupId: actionGroup.id, canDelete })}
										</div>
										<p class="pet-action-editor-action-card__summary-meta" data-action-editor-summary-meta="${actionGroupId}" data-action-editor-runtime-action-summary="${actionSummary}">${cardSummaryMeta}</p>
									</div>
								</div>
								<div class="pet-action-editor-action-card__body">
									<div class="pet-action-editor-action-card__preview-column">
										<div class="pet-action-editor-action-card__preview-shell">
											<button
												class="pet-console-asset-card__preview-button pet-action-editor-action-card__preview-trigger"
												type="button"
												data-action-editor-preview-trigger="${actionGroupId}"
												aria-label="预览 ${groupDefinition.name}"
											>
												<span class="pet-console-asset-card__preview-wrap pet-action-editor-action-card__preview-wrap">
													<span class="pet-console-asset-card__preview-label">Preview</span>
													${previewMedia}
												</span>
											</button>
											<div class="pet-action-editor-action-card__preview-actions" data-action-editor-preview-actions>
												<button class="pet-console-button pet-console-button--primary" type="button" data-action-editor-choose-library="${actionGroupId}">更换图片</button>
												<button class="pet-console-button pet-console-button--ghost" type="button" ${resetImageAttributes}>恢复默认</button>
											</div>
										</div>
									</div>
									<div class="pet-action-editor-action-card__controls">
										<div class="pet-action-editor-action-card__field-grid">
											<label class="pet-console-field" for="action-editor-duration-${actionGroupId}">
												<div class="pet-console-field__header">
											<span class="pet-console-field__title">停留时长</span>
											<output data-action-editor-duration-output="${actionGroupId}">${formatDuration(editable.durationMs)}</output>
										</div>
										<input id="action-editor-duration-${actionGroupId}" data-action-editor-duration="${actionGroupId}" type="range" min="2000" max="20000" step="500" value="${editable.durationMs}" />
										<span class="pet-console-field__hint">修改后会同步更新该动作组的停留时长；动作模板会在下次进入该动作组时生效。</span>
									</label>
										<label class="pet-console-field" for="action-editor-action-template-${actionGroupId}">
							<div class="pet-console-field__header">
								<span class="pet-console-field__title">${actionFieldLabel}</span>
							</div>
													<select id="action-editor-action-template-${actionGroupId}" class="pet-action-editor-action-card__select" data-action-editor-action-template="${actionGroupId}"${selectDisabled ? " disabled" : ""}>
								${
									summary.availableAppliedActions.length === 0
										? `<option value="" selected>该动作组尚未注册模板</option>`
										: `${idleDefaultOption}${summary.availableAppliedActions
												.map(
													(action) =>
														`<option value="${action.id}"${action.id === summary.selectedAppliedActionId ? " selected" : ""}>${action.label}</option>`,
												)
												.join("")}`
								}
							</select>
													<span class="pet-console-field__hint">${actionFieldHint}</span>
												</label>
												${playbackFieldMarkup}
										</div>
									</div>
								</div>
							</article>
						`;
				})
				.join("")}
		</div>
	`.trim();
}

function createActionEditorCreatedActionGroupId(): string {
	return `created-free-activity-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function getCustomActionGroupSlotOptions(
	actionGroups: readonly PetActionEditorActionGroup[],
	actionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	> = {},
): PetActionEditorActionGroup[] {
	const slotOptions = actionGroups.filter(
		(actionGroup) =>
			actionGroup.definition.behaviorState === "free-activity" &&
			actionGroup.source !== "user",
	);

	if (slotOptions.length > 0) {
		return slotOptions;
	}

	return createDesktopPetActionEditorModel({
		appearanceSources: {},
		actionGroupSettings,
	}).actionGroups.filter(
		(actionGroup) =>
			actionGroup.definition.behaviorState === "free-activity" &&
			actionGroup.source !== "user",
	);
}

function renderCustomActionGroupTemplateOptions(
	selectedAppliedActionId: string | null,
): string {
	return getFreeActivityActionTemplateCatalog()
		.map((action) => {
			const selected = action.reviewActionId === selectedAppliedActionId;

			return `
				<option value="${escapeHtml(action.reviewActionId)}"${selected ? " selected" : ""}>${escapeHtml(action.label)}</option>
			`.trim();
		})
		.join("");
}

function renderCustomActionGroupForm({
	actionGroups,
	actionGroupSettings,
	imageItems,
	draft,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	imageItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
	draft: CustomActionGroupDraft | null;
}): string {
	const slotOptions = getCustomActionGroupSlotOptions(
		actionGroups,
		actionGroupSettings,
	);
	const initialActionGroup = slotOptions[0];
	const initialSlot =
		draft?.visualSlot ?? initialActionGroup?.slot ?? "rest-phone";
	const initialName =
		draft?.name ??
		(initialActionGroup
			? `${initialActionGroup.definition.name} 副本`
			: "新增动作组");
	const stateGroupOptions = [
		{ value: "free-activity", label: "自由活动", disabled: false },
		{ value: "expression", label: "表情", disabled: true },
		{ value: "user-feedback", label: "用户反馈", disabled: true },
	];
	const initialImageSrc = draft?.imageSrc ?? imageItems[0]?.src ?? "";
	const selectedImageItem = imageItems.find(
		(item) => item.src === initialImageSrc,
	);
	const selectedImageLabel = selectedImageItem
		? "name" in selectedImageItem
			? selectedImageItem.name
			: selectedImageItem.title
		: "默认图片";
	const initialSelectedAppliedActionId =
		draft?.selectedAppliedActionId ??
		initialActionGroup?.editable.selectedAppliedActionId ??
		getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
		null;
	const initialPreviewAction =
		initialSelectedAppliedActionId === null
			? null
			: (getFreeActivityActionTemplateCatalog().find(
					(action) => action.reviewActionId === initialSelectedAppliedActionId,
				) ?? null);
	const initialDurationMs =
		draft?.durationMs ?? initialActionGroup?.editable.durationMs ?? 5_000;

	return `
		<form class="pet-action-editor-picker-page pet-action-editor-create-group-page" data-action-editor-create-group-form>
			<div class="pet-action-editor-picker-page__header">
				<button class="pet-console-button pet-console-button--ghost" type="button" data-action-editor-create-group-cancel>返回动作编辑</button>
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Action Group</p>
					<h3>增加动作组</h3>
					<p class="pet-console-section__caption">为自由活动添加一个全新的动作组；素材、模板和时长会保存到这条用户动作组记录中。</p>
				</div>
			</div>
			<div class="pet-action-editor-create-group-page__body" data-action-editor-create-group-layout>
				<div class="pet-action-editor-create-group-page__preview-column" data-action-editor-create-group-preview-column>
					<button class="pet-console-asset-card__preview-button pet-action-editor-action-card__preview-trigger" type="button" data-action-editor-create-group-image-preview-trigger aria-label="选择新增动作组图片：${escapeHtml(selectedImageLabel)}">
						<span class="pet-console-asset-card__preview-wrap pet-action-editor-action-card__preview-wrap">
							<span class="pet-console-asset-card__preview-label">Preview</span>
							${renderActionEditorActionGroupPreviewMedia({
								slot: initialSlot,
								name: initialName,
								previewSrc: initialImageSrc,
								usesSystemDefault: false,
								previewAppliedActionId:
									initialPreviewAction?.reviewActionId ?? null,
								previewRuntimePlaybackType:
									initialPreviewAction?.playbackMode ?? null,
								previewAppliedActionEffectPresets:
									initialPreviewAction?.effectPresets.join(" ") ?? "",
								imageMarkerAttribute:
									"data-action-editor-create-group-image-preview",
							})}
						</span>
					</button>
					<p class="pet-action-editor-create-group-page__preview-note">点击左侧预览即可从当前套组图库更换图片；它不会覆盖同槽位的系统动作组。</p>
				</div>
				<div class="pet-action-editor-create-group-page__parameters" data-action-editor-create-group-parameters>
					<label class="pet-console-field pet-action-editor-create-group-page__name-field" for="action-editor-create-group-name">
						<div class="pet-console-field__header">
							<span class="pet-console-field__title">动作组名称</span>
						</div>
						<input id="action-editor-create-group-name" data-action-editor-create-group-name type="text" value="${escapeHtml(initialName)}" />
						<span class="pet-console-field__hint">这个名称只属于新建的动作组。</span>
					</label>
					<label class="pet-console-field" for="action-editor-create-group-state-group">
						<div class="pet-console-field__header">
							<span class="pet-console-field__title">归属状态组</span>
						</div>
						<select id="action-editor-create-group-state-group" class="pet-action-editor-action-card__select" data-action-editor-create-group-state-group disabled>
							${stateGroupOptions
								.map((option) =>
									`
										<option value="${escapeHtml(option.value)}"${option.value === "free-activity" ? " selected" : ""}${option.disabled ? " disabled" : ""}>${escapeHtml(option.label)}</option>
									`.trim(),
								)
								.join("")}
						</select>
						<span class="pet-console-field__hint">当前只能添加到自由活动；表情、用户反馈等状态组暂未开放新增动作组。</span>
					</label>
					<label class="pet-console-field" for="action-editor-create-group-template">
						<div class="pet-console-field__header">
							<span class="pet-console-field__title">动作模板</span>
						</div>
						<select id="action-editor-create-group-template" class="pet-action-editor-action-card__select" data-action-editor-create-group-template>
							${renderCustomActionGroupTemplateOptions(initialSelectedAppliedActionId)}
						</select>
						<span class="pet-console-field__hint">可从所有运行时动作模板中选择，提交后会成为这组动作的默认模板。</span>
					</label>
					<label class="pet-console-field" for="action-editor-create-group-duration">
						<div class="pet-console-field__header">
							<span class="pet-console-field__title">动作时长</span>
							<output data-action-editor-create-group-duration-output>${formatDuration(initialDurationMs)}</output>
						</div>
						<input id="action-editor-create-group-duration" data-action-editor-create-group-duration type="range" min="2000" max="20000" step="500" value="${initialDurationMs}" />
						<span class="pet-console-field__hint">沿用动作编辑卡片的时长范围。</span>
					</label>
				</div>
			</div>
			<div class="pet-console-toolbar">
				<button class="pet-console-button pet-console-button--ghost" type="button" data-action-editor-create-group-cancel>取消</button>
				<button class="pet-console-button pet-console-button--primary" type="submit" data-action-editor-create-group-submit>提交动作组</button>
			</div>
		</form>
	`.trim();
}

function renderConsoleMetrics({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	customizedCount,
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	customizedCount: number;
}): string {
	return `
		<dl class="pet-console-metrics">
			<div class="pet-console-metric">
				<dt>Scale</dt>
				<dd data-console-metric="scale">${petScale.toFixed(2)}x</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Idle Loop</dt>
				<dd data-console-metric="idle-rest-delay">${formatDuration(idleRestDelayMs)}</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Break Stay</dt>
				<dd data-console-metric="rest-duration">${formatDuration(restDurationMs)}</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Overrides</dt>
				<dd data-console-metric="override-count">${customizedCount}</dd>
			</div>
		</dl>
	`.trim();
}

function renderConsoleMarkup({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	dividerPercent,
	appearance,
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups,
	removedActionEditorActionGroupIds,
	bundledGalleryItems,
	gallerySystemItemNames,
	suiteLibrary,
	traitsDraft,
	aiSettings,
	aiSettingsFormDraft,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	isTestingAiConnection,
	activeSection,
	openGalleryMenuId,
	openSuiteMenuId,
	openActionGroupMenuId,
	pendingDeleteSuiteId,
	activeActionEditorAssetsPage,
	activeActionEditorPickerActionGroupId,
	activeActionEditorActionGroupFilter,
	activeActionEditorActionGroupPage,
	actionEditorPickerSearchQuery,
	actionEditorPickerCurrentItemId,
	customActionGroupDraft,
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	dividerPercent: number;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds: string[];
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	openSuiteMenuId: string | null;
	openActionGroupMenuId: string | null;
	pendingDeleteSuiteId: string | null;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	activeActionEditorPickerActionGroupId: string | null;
	activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionEditorActionGroupPage: number;
	actionEditorPickerSearchQuery: string;
	actionEditorPickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	gallerySystemItemNames: Record<string, string>;
	suiteLibrary: PetSuiteLibrary;
	traitsDraft: PetTraitsDraft;
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: AiSettingsSnapshot;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}): string {
	const customizedCount = Object.keys(appearanceSources).length;
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const scopedGalleryItems = createSuiteScopedGalleryItems(activeSuite);
	const galleryUsage = collectGalleryAssetUsage(suiteLibrary);
	const systemGalleryItems = createSystemGalleryItems(
		appearance,
		createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
	).filter(
		(item) =>
			!shouldHideUserGalleryDuplicateSystemItem({
				item,
				galleryItems: scopedGalleryItems,
			}),
	);
	const galleryPanelSystemItems = isDefaultPetSuite(activeSuite)
		? systemGalleryItems
		: [];
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings: actionEditorActionGroupSettings,
		actionGroups,
		createdActionGroups,
		removedActionEditorActionGroupIds,
	});
	const actionEditorOverrideSummary = `${actionEditorModel.actionGroups.length} 个动作组 · ${customizedCount} 个图片覆盖`;
	const activeActionEditorPickerActionGroup =
		activeActionEditorPickerActionGroupId === null
			? null
			: (actionEditorModel.actionGroups.find(
					(actionGroup) =>
						actionGroup.id === activeActionEditorPickerActionGroupId,
				) ?? null);
	const overrideSummary =
		customizedCount === 0
			? "Ready with default kit"
			: actionEditorOverrideSummary;
	const metricsMarkup = renderConsoleMetrics({
		petScale,
		idleRestDelayMs,
		restDurationMs,
		customizedCount,
	});
	const idlePreviewSrc = resolveAssetForSlot(appearance, "idle").src;
	const shyAreaPercent = 100 - dividerPercent;
	const overviewSummaryRows = PET_CONSOLE_SECTIONS.map((section) => {
		const summaryMeta =
			section.id === "suite"
				? `${activeSuite.name} · ${suiteLibrary.suites.length} 个套组`
				: section.id === "traits"
					? `${resolvePetTraitsDisplayName(traitsDraft)} · ${resolvePetTraitsDominantSummary(traitsDraft)}`
					: section.id === "ai"
						? `${aiSettings.providerId}/${aiSettings.modelId}`
						: section.id === "assets"
							? overrideSummary
							: section.id === "gallery"
								? `System ${galleryPanelSystemItems.length} · User ${scopedGalleryItems.length}`
								: section.id === "parameters"
									? `Idle ${formatDuration(idleRestDelayMs)} · Break ${formatDuration(restDurationMs)}`
									: section.id === "divider"
										? `Head ${dividerPercent}% · Other ${100 - dividerPercent}%`
										: `Scale ${petScale.toFixed(2)}x`;

		return `
			<button
				class="pet-console-summary-row"
				type="button"
				data-console-target="${section.id}"
				data-console-summary-row
			>
				<span class="pet-console-summary-row__copy">
					<strong>${escapeHtml(section.title)}</strong>
					<small>${escapeHtml(section.summary)}</small>
				</span>
				<span class="pet-console-summary-row__meta">${escapeHtml(summaryMeta)}</span>
			</button>
		`;
	}).join("");
	const panelMarkup =
		activeSection === "overview"
			? `
				<section class="pet-console-panel pet-console-panel--overview" data-console-panel="overview">
					<div class="pet-console-summary-hero" data-console-summary="hero">
						<p class="pet-console-section__eyebrow">Overview</p>
						<h2>Control Panel</h2>
						<p class="pet-console-section__caption">先看当前状态，再进入动作编辑、图库、节奏或高级设置。</p>
					</div>
					<div class="pet-console-summary-list" aria-label="Current configuration summary">
						${overviewSummaryRows}
					</div>
				</section>
			`.trim()
			: activeSection === "suite"
				? renderPetSuitePanel({
						suiteLibrary,
						openMenuId: openSuiteMenuId,
					})
				: activeSection === "traits"
					? renderPetTraitsPanel({ traitsDraft })
					: activeSection === "ai"
						? renderAiSettingsPanel({
								aiSettings: aiSettingsFormDraft,
								aiModelOptions,
								aiConfigurations,
								activeConfigurationId,
								aiCredentialStore,
								aiConnectionDiagnostic,
								isTestingAiConnection,
							})
						: activeSection === "assets"
							? `
					<section class="pet-console-panel" data-console-panel="assets">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Assets</p>
								<h2>动作编辑</h2>
								<p class="pet-console-section__caption">默认直接展示动作组平铺卡片；图片覆盖继续即时写入偏好并同步到当前桌宠外观，选择器返回后回到同一平铺列表。</p>
							</div>
							<button class="pet-console-button pet-console-button--primary" type="button" data-action-editor-create-group-open>增加动作组</button>
						</div>
						${
							activeActionEditorPickerActionGroup &&
							activeActionEditorAssetsPage === "picker"
								? renderActionEditorPickerPage({
										actionGroup: activeActionEditorPickerActionGroup,
										slot: activeActionEditorPickerActionGroup.slot,
										appearance,
										systemItems: systemGalleryItems,
										galleryItems: scopedGalleryItems,
										searchQuery: actionEditorPickerSearchQuery,
										currentItemId: actionEditorPickerCurrentItemId,
										preferencesSnapshot: { gallerySystemItemNames },
									})
								: activeActionEditorAssetsPage === "create-group-picker" &&
										customActionGroupDraft
									? renderCustomActionGroupImagePickerPage({
											draft: customActionGroupDraft,
											systemItems: systemGalleryItems,
											galleryItems: scopedGalleryItems,
											searchQuery: actionEditorPickerSearchQuery,
											currentItemId: actionEditorPickerCurrentItemId,
											preferencesSnapshot: { gallerySystemItemNames },
										})
									: activeActionEditorAssetsPage === "create-group"
										? renderCustomActionGroupForm({
												actionGroups: actionEditorModel.actionGroups,
												actionGroupSettings: actionEditorActionGroupSettings,
												imageItems: [
													...scopedGalleryItems,
													...systemGalleryItems,
												],
												draft: customActionGroupDraft,
											})
										: renderActionEditorActionCardList({
												actionGroups: actionEditorModel.actionGroups,
												appearance,
												activeFilter: activeActionEditorActionGroupFilter,
												activePage: activeActionEditorActionGroupPage,
												openMenuId: openActionGroupMenuId,
											})
						}
					</section>
				`.trim()
							: activeSection === "gallery"
								? renderGalleryPanel({
										systemItems: galleryPanelSystemItems,
										galleryItems: scopedGalleryItems,
										usage: galleryUsage,
										openMenuId: openGalleryMenuId,
										preferencesSnapshot: { gallerySystemItemNames },
									})
								: activeSection === "parameters"
									? `
					<section class="pet-console-panel" data-console-panel="parameters">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Rhythm</p>
								<h2>节奏控制</h2>
								<p class="pet-console-section__caption">微调桌宠何时进入摸鱼状态，以及每次停留多久后回到待机。</p>
							</div>
						</div>
						${metricsMarkup}
						<div class="pet-console-section__summary" data-console-summary="parameters">
							<p>先调整两条核心节奏滑杆；重置全部属于低频操作，收纳在下方高级设置中。</p>
						</div>
						<div class="pet-console-slider-grid" data-console-primary-controls="parameters">
							<label class="pet-console-field" for="console-idle-rest-delay">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">空闲切换频率</span>
									<output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
								</div>
								<input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
								<span class="pet-console-field__hint">控制桌宠从待机切换到休息循环的节奏。</span>
							</label>
							<label class="pet-console-field" for="console-rest-duration">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">摸鱼停留时长</span>
									<output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
								</div>
								<input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
								<span class="pet-console-field__hint">决定每次摸鱼动作维持多久后再回到待机姿态。</span>
							</label>
						</div>
						<details data-console-advanced="parameters">
							<summary>高级操作</summary>
							<p>恢复默认会清空当前运行中的素材覆盖，并将休息节奏恢复为预设值，同时保留当前缩放、分割线与图库内容。</p>
							<button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
						</details>
					</section>
				`.trim()
									: `
						<section class="pet-console-panel" data-console-panel="divider" data-console-panel-tone="advanced">
							<div class="pet-console-section__header">
								<div class="pet-console-section__heading">
									<p class="pet-console-section__eyebrow">Advanced</p>
									<h2>高级设置</h2>
									<p class="pet-console-section__caption">这里收纳低频技术项。现在可以直接拖动待机预览里的分割线，并继续提供实时标签与本地持久化。</p>
								</div>
							</div>
							<div class="pet-console-divider-grid">
								<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
									<span class="pet-console-divider-preview__help" data-divider-help tabindex="0" aria-label="查看分割线拖动说明" aria-describedby="console-divider-help-tooltip"><svg data-divider-help-icon viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 8.7v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="5.9" r="1" fill="currentColor"/></svg></span>
									<span class="pet-console-divider-preview__tooltip" id="console-divider-help-tooltip" data-divider-help-tooltip role="tooltip">把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。</span>
									<p class="pet-console-asset-card__preview-label">Idle preview</p>
									<div class="pet-console-divider-preview__frame" data-divider-preview-frame>
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
										<img
											class="pet-console-divider-preview__image"
											data-divider-preview-image
											src="${idlePreviewSrc}"
											alt="Idle divider preview"
										/>
										<div
											class="pet-console-divider-preview__line"
											data-divider-handle
											role="slider"
											tabindex="0"
											aria-label="调整桌宠分割线"
											aria-orientation="vertical"
											aria-valuemin="0"
											aria-valuemax="100"
											aria-valuenow="${dividerPercent}"
											aria-valuetext="Head area ${dividerPercent}%, Shy area ${shyAreaPercent}%"
											aria-grabbed="false"
										></div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--head" data-divider-preview-head>
											<span>Head pat</span>
											<strong>${dividerPercent}%</strong>
										</div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--body" data-divider-preview-body>
											<span>Shy zone</span>
											<strong>${shyAreaPercent}%</strong>
										</div>
									</div>
								</div>
							</div>
						</section>
					`.trim();

	return `
	    <div class="pet-console-shell">
	      ${renderConsoleSidebar({ activeSection })}
	      <main class="pet-console-main">
	        ${panelMarkup}
	      </main>
	      ${renderSuiteDeleteConfirmation({ suiteLibrary, pendingDeleteSuiteId })}
	    </div>
	  `.trim();
}

function createDefaultSuitePackageExporter(): PetSuitePackageExporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async exportActiveSuite(preferences) {
			const archiveBytes = await exportActivePetSuitePackageArchive(
				preferences,
				driver,
			);
			if (!archiveBytes) {
				return { status: "failed" };
			}

			const activeSuite = resolveActivePetSuite(preferences.suiteLibrary);
			const savedPath = await savePetSuitePackageArchive(
				archiveBytes,
				`${sanitizeSuitePackageFileName(activeSuite.name)}.zpet`,
			);

			return savedPath
				? { status: "saved", path: savedPath }
				: { status: "cancelled" };
		},
	};
}

function createDefaultSuitePackageImporter(): PetSuitePackageImporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async importSuitePackage(preferences) {
			const openedPackage = await openPetSuitePackageArchive();
			if (!openedPackage) {
				return { status: "cancelled" };
			}

			const importedPreferences = await importPetSuitePackageArchive(
				preferences,
				openedPackage.bytes,
				driver,
				{ packageId: openedPackage.packageId },
			);

			return importedPreferences
				? { status: "imported", preferences: importedPreferences }
				: { status: "failed" };
		},
	};
}

function sanitizeSuitePackageFileName(name: string): string {
	const normalizedName = name
		.trim()
		.replace(/[\\/:*?"<>|]+/gu, "-")
		.replace(/\s+/gu, " ")
		.slice(0, 80)
		.trim();

	return normalizedName.length > 0 ? normalizedName : "z-pet-suite";
}

export function downloadSuitePackageArchive(
	bytes: Uint8Array,
	fileName: string,
): void {
	const blob = new Blob([bytes], { type: "application/octet-stream" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = fileName;
	anchor.rel = "noopener";
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 0);
}

export function mountPetConsoleApp(
	root: HTMLElement,
	{
		appearance,
		storage,
		aiSettingsStore: aiSettingsStoreOption,
		aiCredentialStore = createMemoryAiCredentialStore(),
		aiConnectionTester: aiConnectionTesterOption,
		bundledGalleryItems = [],
		suitePackageExporter = createDefaultSuitePackageExporter(),
		suitePackageImporter = createDefaultSuitePackageImporter(),
		installedAssetRegistry,
	}: MountPetConsoleAppOptions,
): () => void {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveStorage(storage);
	const aiSettingsStore =
		aiSettingsStoreOption ?? createStorageAiSettingsStore(preferencesStorage);
	const aiConnectionTester =
		aiConnectionTesterOption ??
		createAiGatewayService({
			env: {},
			credentialStore: aiCredentialStore,
			runTextStream: createTauriAiTextStreamRunner(),
		}).testConnection;
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		storage: preferencesStorage,
	});
	const consoleMarkupHost = document.createElement("div");
	const consoleToastHost = document.createElement("div");
	consoleMarkupHost.dataset.consoleMarkupHost = "true";
	consoleToastHost.dataset.consoleToastHost = "true";
	root.replaceChildren(consoleMarkupHost, consoleToastHost);
	const toastController = createPetConsoleToastController(consoleToastHost);
	const initialSection = url.searchParams.get("section") ?? undefined;
	let preferences = preferencesService.getSnapshot();
	let aiSettings = aiSettingsStore.getSnapshot();
	let aiSettingsFormDraft: AiSettingsSnapshot = { ...aiSettings };
	let aiConnectionDiagnostic: AiConnectionDiagnostic | null = null;
	let isTestingAiConnection = false;
	let appearanceConfig = applySavedAppearanceSources(
		appearance,
		createSuiteScopedAppearanceSources({
			appearanceSources: preferences.appearanceSources,
			suiteLibrary: preferences.suiteLibrary,
		}),
	);
	let activeSection: PetConsoleSection = isPetConsoleSection(initialSection)
		? initialSection
		: "overview";
	let activeActionEditorAssetsPage: PetActionEditorAssetsPage = "list";
	let activeActionEditorPickerActionGroupId: string | null = null;
	let activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter =
		"all";
	let activeActionEditorActionGroupPage = 1;
	let actionEditorPickerSearchQuery = "";
	let actionEditorPickerCurrentItemId: string | null = null;
	let customActionGroupDraft: CustomActionGroupDraft | null = null;
	let openGalleryMenuId: string | null = null;
	let openSuiteMenuId: string | null = null;
	let openActionGroupMenuId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let traitsDraft = createPetTraitsDraftFromPersona(
		preferences.aiPersona ?? createDefaultPetAiPersona(),
	);
	let galleryRootEventsController: AbortController | null = null;
	let suiteRootEventsController: AbortController | null = null;
	let actionGroupMenuRootEventsController: AbortController | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;
	const actionEditorOncePreviewTimers = new Set<
		ReturnType<typeof setTimeout>
	>();
	let isApplyingLocalPreferenceWrite = false;
	let detachDividerDragListeners: (() => void) | null = null;

	function clearActionEditorOncePreviewTimers(): void {
		actionEditorOncePreviewTimers.forEach((timerId) => {
			clearTimeout(timerId);
		});
		actionEditorOncePreviewTimers.clear();
	}

	function clearDividerDragListeners(): void {
		detachDividerDragListeners?.();
		detachDividerDragListeners = null;
	}

	function setActionEditorPreviewActionState(preview: HTMLElement): void {
		const actionId = preview.dataset.actionEditorPreviewActionId;

		if (!actionId) {
			return;
		}

		preview.dataset.actionEditorRuntimePreview = "action";
		preview.dataset.petAppliedActionId = actionId;
		preview.dataset.petPlaybackMode = "once";

		const effectPresets = preview.dataset.actionEditorPreviewEffectPresets;
		if (effectPresets && effectPresets.trim().length > 0) {
			preview.dataset.petEffectPresets = effectPresets;
		} else {
			delete preview.dataset.petEffectPresets;
		}

		preview
			.closest<HTMLElement>("[data-action-editor-preview-stage]")
			?.setAttribute("data-action-editor-preview-stage", "runtime-action");
	}

	function setActionEditorPreviewIdleState(preview: HTMLElement): void {
		preview.dataset.actionEditorRuntimePreview = "idle";
		delete preview.dataset.petAppliedActionId;
		delete preview.dataset.petPlaybackMode;
		delete preview.dataset.petEffectPresets;
		preview
			.closest<HTMLElement>("[data-action-editor-preview-stage]")
			?.setAttribute("data-action-editor-preview-stage", "runtime-idle");
	}

	function parseActionEditorPreviewEffectPresets(
		effectPresets: string | undefined,
	): PetActionEffectPreset[] {
		if (!effectPresets) {
			return [];
		}

		return effectPresets
			.split(/\s+/u)
			.filter(
				(preset): preset is PetActionEffectPreset =>
					preset in PET_ACTION_EFFECT_PRESET_SEMANTICS,
			);
	}

	function getActionEditorPreviewOnceDurationMs(preview: HTMLElement): number {
		return Math.max(
			1,
			getRequiredMotionDurationMsForPresets(
				parseActionEditorPreviewEffectPresets(
					preview.dataset.actionEditorPreviewEffectPresets,
				),
			),
		);
	}

	function scheduleActionEditorOncePreviewCycle(preview: HTMLElement): void {
		if (!root.contains(preview)) {
			return;
		}

		const onceDurationMs = getActionEditorPreviewOnceDurationMs(preview);
		const actionTimerId = setTimeout(() => {
			actionEditorOncePreviewTimers.delete(actionTimerId);

			if (!root.contains(preview)) {
				return;
			}

			setActionEditorPreviewIdleState(preview);

			const idleHoldMs = Math.max(
				0,
				ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS - onceDurationMs,
			);
			const restartTimerId = setTimeout(() => {
				actionEditorOncePreviewTimers.delete(restartTimerId);

				if (!root.contains(preview)) {
					return;
				}

				setActionEditorPreviewActionState(preview);
				scheduleActionEditorOncePreviewCycle(preview);
			}, idleHoldMs);

			actionEditorOncePreviewTimers.add(restartTimerId);
		}, onceDurationMs);

		actionEditorOncePreviewTimers.add(actionTimerId);
	}

	function armActionEditorOncePreviewLifecycles(): void {
		Array.from(
			root.querySelectorAll<HTMLElement>(
				'[data-action-editor-runtime-preview="action"][data-pet-playback-mode="once"][data-action-editor-preview-action-id]',
			),
		).forEach((preview) => {
			scheduleActionEditorOncePreviewCycle(preview);
		});
	}

	function syncPreferencesSnapshot(nextPreferences: typeof preferences): void {
		preferences = nextPreferences;
		traitsDraft = createPetTraitsDraftFromPersona(
			preferences.aiPersona ?? createDefaultPetAiPersona(),
		);
		appearanceConfig = applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		);
	}

	const unsubscribePreferences = preferencesService.subscribe(
		(nextPreferences) => {
			syncPreferencesSnapshot(nextPreferences);

			if (isApplyingLocalPreferenceWrite) {
				return;
			}

			syncMarkup();
		},
	);

	function applyLocalPreferenceUpdate(
		update: () => typeof preferences,
	): typeof preferences {
		isApplyingLocalPreferenceWrite = true;
		try {
			const nextPreferences = update();
			syncPreferencesSnapshot(nextPreferences);
			return nextPreferences;
		} finally {
			isApplyingLocalPreferenceWrite = false;
		}
	}

	function resetActionEditorPickerState(): void {
		activeActionEditorPickerActionGroupId = null;
		actionEditorPickerSearchQuery = "";
		actionEditorPickerCurrentItemId = null;
	}

	function getAiModelOptions(
		providerId: AiTextStreamProviderId,
	): readonly string[] {
		return (
			listAiProviders().find((provider) => provider.id === providerId)
				?.recommendedModelIds ?? []
		);
	}

	function createDefaultCustomActionGroupDraft(): CustomActionGroupDraft {
		const actionEditorModel = createDesktopPetActionEditorModel({
			appearanceSources: preferences.appearanceSources,
			actionGroupSettings: preferences.actionEditorActionGroupSettings,
			actionGroups: preferences.actionGroups,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
		});
		const slotOptions = getCustomActionGroupSlotOptions(
			actionEditorModel.actionGroups,
			preferences.actionEditorActionGroupSettings,
		);
		const initialActionGroup = slotOptions[0];
		const visualSlot = initialActionGroup?.slot ?? "rest-phone";
		const pickerCatalog = createActionEditorPickerCatalog();
		const initialImageItem = pickerCatalog.allItems[0] ?? null;
		const selectedAppliedActionId =
			initialActionGroup?.editable.selectedAppliedActionId ??
			getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
			null;

		return {
			name: initialActionGroup
				? `${initialActionGroup.definition.name} 副本`
				: "新增动作组",
			visualSlot,
			imageItemId: initialImageItem?.id ?? null,
			imageSrc: initialImageItem?.src ?? "",
			durationMs: initialActionGroup?.editable.durationMs ?? 5_000,
			selectedAppliedActionId,
		};
	}

	function openActionEditorPickerForActionGroup(actionGroupId: string): void {
		activeActionEditorAssetsPage = "picker";
		activeActionEditorPickerActionGroupId = actionGroupId;
		actionEditorPickerSearchQuery = "";
		actionEditorPickerCurrentItemId = null;
		openGalleryMenuId = null;
		syncMarkup();
	}

	function createActionEditorPickerCatalog(
		preferencesSnapshot: typeof preferences = preferences,
	): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const activeSuite = resolveActivePetSuite(preferencesSnapshot.suiteLibrary);
		const systemItems = createSystemGalleryItems(
			applySavedAppearanceSources(
				appearance,
				createSuiteScopedAppearanceSources({
					appearanceSources: preferencesSnapshot.appearanceSources,
					suiteLibrary: preferencesSnapshot.suiteLibrary,
				}),
			),
			createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
		);
		const galleryItems = createSuiteScopedGalleryItems(activeSuite);
		const visibleSystemItems = systemItems.filter(
			(item) =>
				!shouldHideUserGalleryDuplicateSystemItem({
					item,
					galleryItems,
				}),
		);

		return {
			systemItems: visibleSystemItems,
			galleryItems,
			allItems: [...galleryItems, ...visibleSystemItems],
		};
	}

	function refreshActionEditorPickerCatalog(): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const latestPreferences = loadPetPreferences(preferencesStorage, {
			installedAssetRegistry,
		});
		syncPreferencesSnapshot(latestPreferences);
		return createActionEditorPickerCatalog(latestPreferences);
	}

	function createGalleryCatalog(
		preferencesSnapshot: typeof preferences = preferences,
	): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const catalog = createActionEditorPickerCatalog(preferencesSnapshot);
		const userItemSources = new Set(
			catalog.galleryItems.map((item) => item.src.trim()),
		);
		const systemItems = catalog.systemItems.filter(
			(item) => !userItemSources.has(item.src.trim()),
		);

		return {
			systemItems,
			galleryItems: catalog.galleryItems,
			allItems: [...catalog.galleryItems, ...systemItems],
		};
	}

	function syncConsoleMetrics(): void {
		const scaleMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="scale"]',
		);
		const idleRestDelayMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="idle-rest-delay"]',
		);
		const restDurationMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="rest-duration"]',
		);
		const overrideCountMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="override-count"]',
		);

		if (scaleMetric) {
			scaleMetric.textContent = `${preferences.petScale.toFixed(2)}x`;
		}

		if (idleRestDelayMetric) {
			idleRestDelayMetric.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationMetric) {
			restDurationMetric.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		if (overrideCountMetric) {
			overrideCountMetric.textContent = String(
				Object.keys(preferences.appearanceSources).length,
			);
		}
	}

	function syncParameterPanel(): void {
		const idleRestDelayOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="idle-rest-delay"]',
		);
		const restDurationOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="rest-duration"]',
		);

		if (idleRestDelayOutput) {
			idleRestDelayOutput.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationOutput) {
			restDurationOutput.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		syncConsoleMetrics();
	}

	function syncActionEditorActionGroupPanel(actionGroupId: string): void {
		const panelState = resolveActionEditorActionGroupPanelState({
			actionGroupId,
			appearance: appearanceConfig,
			appearanceSources: preferences.appearanceSources,
			actionGroupSettings: preferences.actionEditorActionGroupSettings,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
		});

		if (!panelState) {
			return;
		}

		const {
			durationMs,
			statusLabel,
			runtimeActionSummary,
			selectedAppliedActionId,
			selectedTemplatePlaybackLabel,
			previewMediaMarkup,
		} = panelState;
		const summaryMeta = root.querySelector<HTMLElement>(
			`[data-action-editor-summary-meta="${actionGroupId}"]`,
		);
		const statusOutput = root.querySelector<HTMLElement>(
			`[data-settings-status="${actionGroupId}"]`,
		);
		const durationOutput = root.querySelector<HTMLOutputElement>(
			`[data-action-editor-duration-output="${actionGroupId}"]`,
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			`[data-action-editor-duration="${actionGroupId}"]`,
		);
		const actionTemplateSelect = root.querySelector<HTMLSelectElement>(
			`[data-action-editor-action-template="${actionGroupId}"]`,
		);
		const templatePlaybackOutput = root.querySelector<HTMLOutputElement>(
			`[data-action-editor-template-playback="${actionGroupId}"]`,
		);
		const previewWrap = root.querySelector<HTMLElement>(
			`[data-action-editor-preview-trigger="${actionGroupId}"] .pet-console-asset-card__preview-wrap`,
		);

		if (summaryMeta) {
			summaryMeta.setAttribute(
				"data-action-editor-runtime-action-summary",
				runtimeActionSummary,
			);
			summaryMeta.textContent = formatActionEditorActionSummaryMeta({
				durationMs,
				runtimeActionSummary,
				statusLabel,
			});
		}

		if (statusOutput) {
			statusOutput.textContent = statusLabel;
		}

		if (durationOutput) {
			durationOutput.textContent = formatDuration(durationMs);
		}

		if (durationInput) {
			durationInput.value = String(durationMs);
		}

		if (actionTemplateSelect) {
			actionTemplateSelect.value = selectedAppliedActionId ?? "";
		}

		if (templatePlaybackOutput) {
			templatePlaybackOutput.textContent = selectedTemplatePlaybackLabel ?? "";
		}

		if (previewWrap) {
			clearActionEditorOncePreviewTimers();
			previewWrap.innerHTML = `
				<span class="pet-console-asset-card__preview-label">Preview</span>
				${previewMediaMarkup}
				<span
					class="pet-action-editor-action-card__preview-overlay"
					data-action-editor-preview-overlay="${actionGroupId}"
					aria-hidden="true"
				>更换图片</span>
			`.trim();
			armActionEditorOncePreviewLifecycles();
		}
	}

	function syncDividerPanel(): void {
		const dividerPreview = root.querySelector<HTMLElement>(
			"[data-divider-preview]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);
		const dividerHeadLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-head] strong",
		);
		const dividerBodyLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-body] strong",
		);
		const shyAreaPercent = 100 - preferences.dividerPercent;

		dividerPreview?.style.setProperty(
			"--divider-percent",
			String(preferences.dividerPercent),
		);
		dividerHandle?.setAttribute(
			"aria-valuenow",
			String(preferences.dividerPercent),
		);
		dividerHandle?.setAttribute(
			"aria-valuetext",
			`Head area ${preferences.dividerPercent}%, Shy area ${shyAreaPercent}%`,
		);

		if (dividerHeadLabel) {
			dividerHeadLabel.textContent = `${preferences.dividerPercent}%`;
		}

		if (dividerBodyLabel) {
			dividerBodyLabel.textContent = `${shyAreaPercent}%`;
		}
	}

	function syncMarkup(): void {
		galleryRootEventsController?.abort();
		galleryRootEventsController = null;
		suiteRootEventsController?.abort();
		suiteRootEventsController = null;
		actionGroupMenuRootEventsController?.abort();
		actionGroupMenuRootEventsController = null;
		clearDividerDragListeners();
		clearActionEditorOncePreviewTimers();

		consoleMarkupHost.innerHTML = renderConsoleMarkup({
			petScale: preferences.petScale,
			idleRestDelayMs: preferences.restConfig.idleRestDelayMs,
			restDurationMs: preferences.restConfig.restDurationMs,
			dividerPercent: preferences.dividerPercent,
			appearance: appearanceConfig,
			appearanceSources: preferences.appearanceSources,
			gallerySystemItemNames: preferences.gallerySystemItemNames,
			suiteLibrary: preferences.suiteLibrary,
			actionEditorActionGroupSettings:
				preferences.actionEditorActionGroupSettings,
			actionGroups: preferences.actionGroups,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
			traitsDraft,
			aiSettings,
			aiSettingsFormDraft,
			aiModelOptions: getAiModelOptions(aiSettingsFormDraft.providerId),
			aiConfigurations: aiSettingsStore.getConfigurations(),
			activeConfigurationId: aiSettingsStore.getActiveConfigurationId(),
			aiCredentialStore,
			aiConnectionDiagnostic,
			isTestingAiConnection,
			bundledGalleryItems,
			activeSection,
			openGalleryMenuId,
			openSuiteMenuId,
			openActionGroupMenuId,
			pendingDeleteSuiteId,
			activeActionEditorAssetsPage,
			activeActionEditorPickerActionGroupId,
			activeActionEditorActionGroupFilter,
			activeActionEditorActionGroupPage,
			actionEditorPickerSearchQuery,
			actionEditorPickerCurrentItemId,
			customActionGroupDraft,
		});
		armActionEditorOncePreviewLifecycles();

		const sectionActions = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-target]"),
		);

		sectionActions.forEach((action) => {
			action.addEventListener("click", () => {
				const target = action.dataset.consoleTarget;

				if (!isPetConsoleSection(target) || target === activeSection) {
					return;
				}

				activeSection = target;
				openGalleryMenuId = null;
				openSuiteMenuId = null;
				openActionGroupMenuId = null;
				pendingDeleteSuiteId = null;
				resetActionEditorPickerState();
				if (target === "assets") {
					activeActionEditorAssetsPage = "list";
				}
				syncMarkup();
			});
		});

		if (activeSection === "traits") {
			const nameInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="name"]',
			);
			const speciesInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="species"]',
			);
			const roleInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="role"]',
			);
			const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="shortDescription"]',
			);
			const relationshipInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="relationshipToUser"]',
			);
			const boundariesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="boundaries"]',
			);
			const speechToneInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="speechTone"]',
			);
			const catchphrasesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="catchphrases"]',
			);
			const exampleLinesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="exampleLines"]',
			);
			const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="memorySummary"]',
			);
			const preferredEmotionsInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="preferredEmotions"]',
			);
			const actionBiasesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="actionBiases"]',
			);
			const responseLengthSelect = root.querySelector<HTMLSelectElement>(
				'[data-traits-setting="responseLength"]',
			);
			const personalityInputs = Object.fromEntries(
				PET_TRAIT_DIMENSIONS.map((trait) => [
					trait.id,
					root.querySelector<HTMLInputElement>(
						`[data-traits-setting="${trait.id}"]`,
					),
				]),
			) as Record<PetTraitDimension, HTMLInputElement | null>;

			if (
				!nameInput ||
				!speciesInput ||
				!roleInput ||
				!shortDescriptionInput ||
				!relationshipInput ||
				!boundariesInput ||
				!speechToneInput ||
				!catchphrasesInput ||
				!exampleLinesInput ||
				!memorySummaryInput ||
				!preferredEmotionsInput ||
				!actionBiasesInput ||
				!responseLengthSelect ||
				PET_TRAIT_DIMENSIONS.some((trait) => !personalityInputs[trait.id])
			) {
				throw new Error("Console pet traits controls failed to mount");
			}

			const syncTraitsPanel = (): void => {
				traitsDraft = {
					name: nameInput.value,
					species: speciesInput.value,
					role: roleInput.value,
					shortDescription: shortDescriptionInput.value,
					relationshipToUser: relationshipInput.value,
					boundaries: boundariesInput.value,
					speechTone: speechToneInput.value,
					catchphrases: catchphrasesInput.value,
					exampleLines: exampleLinesInput.value,
					memorySummary: memorySummaryInput.value,
					preferredEmotions: preferredEmotionsInput.value,
					actionBiases: actionBiasesInput.value,
					responseLength:
						responseLengthSelect.value === "short" ||
						responseLengthSelect.value === "medium" ||
						responseLengthSelect.value === "long"
							? responseLengthSelect.value
							: "",
					personality: PET_TRAIT_DIMENSIONS.reduce<
						Record<PetTraitDimension, number>
					>(
						(nextPersonality, trait) => {
							nextPersonality[trait.id] = clampPetTraitScore(
								Number(personalityInputs[trait.id]?.value ?? 50),
							);
							return nextPersonality;
						},
						{
							gentle: 50,
							sharp: 50,
							humor: 50,
							talkative: 50,
						},
					),
				};
				applyLocalPreferenceUpdate(() =>
					preferencesService.setActiveSuitePersona(
						createPetAiPersonaFromTraitsDraft(
							traitsDraft,
							preferences.aiPersona ?? createDefaultPetAiPersona(),
						),
					),
				);

				const nameDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="name"]',
				);
				const toneDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="tone"]',
				);
				const preferenceDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="preference"]',
				);

				if (nameDisplay) {
					nameDisplay.textContent = resolvePetTraitsDisplayName(traitsDraft);
				}

				if (toneDisplay) {
					toneDisplay.textContent =
						resolvePetTraitsDominantSummary(traitsDraft);
				}

				if (preferenceDisplay) {
					preferenceDisplay.textContent =
						resolvePetTraitsPreferencePreview(traitsDraft);
				}

				PET_TRAIT_DIMENSIONS.forEach((trait) => {
					const output = root.querySelector<HTMLOutputElement>(
						`[data-traits-output="${trait.id}"]`,
					);

					if (output) {
						output.textContent = String(traitsDraft.personality[trait.id]);
					}
				});
			};

			nameInput.addEventListener("input", syncTraitsPanel);
			speciesInput.addEventListener("input", syncTraitsPanel);
			roleInput.addEventListener("input", syncTraitsPanel);
			shortDescriptionInput.addEventListener("input", syncTraitsPanel);
			relationshipInput.addEventListener("input", syncTraitsPanel);
			boundariesInput.addEventListener("input", syncTraitsPanel);
			speechToneInput.addEventListener("input", syncTraitsPanel);
			catchphrasesInput.addEventListener("input", syncTraitsPanel);
			exampleLinesInput.addEventListener("input", syncTraitsPanel);
			memorySummaryInput.addEventListener("input", syncTraitsPanel);
			preferredEmotionsInput.addEventListener("input", syncTraitsPanel);
			actionBiasesInput.addEventListener("input", syncTraitsPanel);
			responseLengthSelect.addEventListener("input", syncTraitsPanel);
			responseLengthSelect.addEventListener("change", syncTraitsPanel);
			PET_TRAIT_DIMENSIONS.forEach((trait) => {
				personalityInputs[trait.id]?.addEventListener("input", syncTraitsPanel);
			});
		}

		if (activeSection === "ai") {
			const providerSelect = root.querySelector<HTMLSelectElement>(
				'[data-ai-setting="providerId"]',
			);
			const modelInput = root.querySelector<HTMLInputElement>(
				'[data-ai-setting="modelId"]',
			);
			const baseUrlInput = root.querySelector<HTMLInputElement>(
				'[data-ai-setting="baseURL"]',
			);
			const apiKeyInput = root.querySelector<HTMLInputElement>(
				"[data-ai-credential-input]",
			);
			const saveConfigurationAction = root.querySelector<HTMLButtonElement>(
				"[data-ai-configuration-save]",
			);
			const activateConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-activate]",
				),
			);
			const deleteConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-delete]",
				),
			);
			const testConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-test]",
				),
			);

			if (
				!providerSelect ||
				!modelInput ||
				!apiKeyInput ||
				!saveConfigurationAction
			) {
				throw new Error("Console AI settings controls failed to mount");
			}

			const readAiSettingsFormDraft = (): AiSettingsSnapshot =>
				sanitizeAiSettingsSnapshot({
					providerId: providerSelect.value,
					modelId: modelInput.value,
					baseURL: baseUrlInput?.value,
				});

			const syncAiSettingsFormDraft = (): void => {
				aiSettingsFormDraft = readAiSettingsFormDraft();
				aiConnectionDiagnostic = null;
			};

			providerSelect.addEventListener("change", () => {
				const nextProvider = listAiProviders().find(
					(candidate) => candidate.id === providerSelect.value,
				);

				if (
					nextProvider &&
					nextProvider.id !== aiSettingsFormDraft.providerId
				) {
					modelInput.value = nextProvider.defaultModelId;
				}

				syncAiSettingsFormDraft();
				syncMarkup();
			});
			modelInput.addEventListener("input", syncAiSettingsFormDraft);
			baseUrlInput?.addEventListener("input", syncAiSettingsFormDraft);

			saveConfigurationAction.addEventListener("click", () => {
				const showSaveFailureToast = (): void => {
					toastController.show({
						title: "AI 配置保存失败",
						message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
					});
				};

				let savedConfiguration: AiSettingsConfiguration;
				let saveCredential: Promise<void>;

				try {
					savedConfiguration = aiSettingsStore.saveConfiguration(
						readAiSettingsFormDraft(),
					);
					const apiKey = apiKeyInput.value.trim();
					saveCredential =
						apiKey.length > 0
							? Promise.resolve(
									aiCredentialStore.setCredential(
										savedConfiguration.providerId,
										apiKey,
									),
								)
							: Promise.resolve();
				} catch {
					showSaveFailureToast();
					return;
				}

				void saveCredential
					.then(() => {
						aiSettings = aiSettingsStore.getSnapshot();
						aiSettingsFormDraft = { ...aiSettings };
						apiKeyInput.value = "";
						aiConnectionDiagnostic = null;
						syncMarkup();
						toastController.show({
							title: "AI 配置已保存",
							message: "已更新默认 provider、模型和本机 key 状态。",
							tone: "success",
						});
					})
					.catch(showSaveFailureToast);
			});

			activateConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					const configurationId = action.dataset.aiConfigurationActivate;

					if (!configurationId) {
						return;
					}

					aiSettingsStore.activateConfiguration(configurationId);
					aiSettings = aiSettingsStore.getSnapshot();
					aiSettingsFormDraft = { ...aiSettings };
					aiConnectionDiagnostic = null;
					syncMarkup();
				});
			});

			deleteConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					const configurationId = action.dataset.aiConfigurationDelete;

					if (!configurationId) {
						return;
					}

					aiSettingsStore.deleteConfiguration(configurationId);
					aiSettings = aiSettingsStore.getSnapshot();
					aiSettingsFormDraft = { ...aiSettings };
					aiConnectionDiagnostic = null;
					syncMarkup();
				});
			});

			testConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					if (isTestingAiConnection) {
						return;
					}

					const configurationId = action.dataset.aiConfigurationTest;
					const configuration = aiSettingsStore
						.getConfigurations()
						.find((candidate) => candidate.id === configurationId);

					if (!configuration) {
						return;
					}

					isTestingAiConnection = true;
					syncMarkup();
					const connectionTestSnapshot: AiSettingsSnapshot = {
						providerId: configuration.providerId,
						modelId: configuration.modelId,
					};

					if (configuration.baseURL) {
						connectionTestSnapshot.baseURL = configuration.baseURL;
					}

					void aiConnectionTester(connectionTestSnapshot)
						.then((diagnostic) => {
							aiConnectionDiagnostic = diagnostic;
						})
						.catch(() => {
							aiConnectionDiagnostic = {
								ok: false,
								providerId: configuration.providerId,
								modelId: configuration.modelId,
								baseURL: redactAiConnectionBaseURL(configuration.baseURL),
								endpointKind: getAiConnectionEndpointKind(
									configuration.providerId,
									configuration.modelId,
								),
								credentialSource: "missing",
								errorKind: "provider-unavailable",
							};
						})
						.finally(() => {
							isTestingAiConnection = false;
							syncMarkup();
						});
				});
			});
		}

		if (activeSection === "suite") {
			const suitePanel = root.querySelector<HTMLElement>(
				'[data-console-panel="suite"]',
			);
			const importAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-import]",
			);
			const exportAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-export]",
			);
			const switchActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-switch]"),
			);
			const suiteMenuTriggers = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-menu-trigger]"),
			);
			const suiteMenus = Array.from(
				root.querySelectorAll<HTMLElement>("[data-suite-menu]"),
			);
			const suiteMenuActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-action]"),
			);
			const deleteCancelActions = Array.from(
				root.querySelectorAll<HTMLElement>("[data-suite-delete-cancel]"),
			);
			const deleteConfirmAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-delete-confirm]",
			);
			const deleteDialog = root.querySelector<HTMLElement>(
				"[data-suite-delete-dialog]",
			);

			if (!suitePanel || !exportAction || !importAction) {
				throw new Error("Console pet suite controls failed to mount");
			}

			const syncSuiteMenuState = (): void => {
				suiteMenuTriggers.forEach((trigger) => {
					const targetId = trigger.dataset.suiteMenuTrigger;
					trigger.setAttribute(
						"aria-expanded",
						targetId && openSuiteMenuId === targetId ? "true" : "false",
					);
				});

				suiteMenus.forEach((menu) => {
					menu.hidden = menu.dataset.suiteMenu !== openSuiteMenuId;
				});
			};

			suiteRootEventsController = new AbortController();
			const suiteRootSignal = suiteRootEventsController.signal;

			root.addEventListener(
				"click",
				(event) => {
					const target = event.target;

					if (!(target instanceof Element) || openSuiteMenuId === null) {
						return;
					}

					if (
						target.closest("[data-suite-menu]") ||
						target.closest("[data-suite-menu-trigger]")
					) {
						return;
					}

					openSuiteMenuId = null;
					syncSuiteMenuState();
				},
				{ signal: suiteRootSignal },
			);

			root.addEventListener(
				"keydown",
				(event) => {
					if (event.key !== "Escape") {
						return;
					}

					if (pendingDeleteSuiteId !== null) {
						pendingDeleteSuiteId = null;
						syncMarkup();
						return;
					}

					if (openSuiteMenuId === null) {
						return;
					}

					openSuiteMenuId = null;
					syncSuiteMenuState();
				},
				{ signal: suiteRootSignal },
			);

			importAction.addEventListener("click", async () => {
				if (isImportingSuitePackage) {
					return;
				}

				isImportingSuitePackage = true;
				importAction.disabled = true;

				try {
					const importResult =
						await suitePackageImporter.importSuitePackage(preferences);
					if (importResult.status === "cancelled") {
						return;
					}

					if (importResult.status === "failed") {
						toastController.show({
							title: "导入失败",
							message: "导入套组失败，请确认文件完整后重试。",
						});
						return;
					}

					applyLocalPreferenceUpdate(() =>
						preferencesService.replacePreferences(importResult.preferences),
					);
					resetActionEditorPickerState();
					openGalleryMenuId = null;
					openSuiteMenuId = null;
					pendingDeleteSuiteId = null;
					syncMarkup();
					toastController.show({
						title: "套组已导入",
						message: "已导入套组，当前桌宠未切换。",
						tone: "success",
					});
				} catch {
					toastController.show({
						title: "导入失败",
						message: "导入套组失败，请确认文件完整后重试。",
					});
				} finally {
					isImportingSuitePackage = false;
					if (root.contains(importAction)) {
						importAction.disabled = false;
					}
				}
			});

			exportAction.addEventListener("click", async () => {
				if (isExportingSuitePackage) {
					return;
				}

				isExportingSuitePackage = true;
				exportAction.disabled = true;

				try {
					const exportResult =
						await suitePackageExporter.exportActiveSuite(preferences);
					if (exportResult.status === "failed") {
						toastController.show({
							title: "导出失败",
							message: "当前套组素材暂时无法打包，请稍后重试。",
						});
						return;
					}

					if (exportResult.status === "cancelled") {
						toastController.show({
							title: "已取消导出",
							message: "没有写入 .zpet 文件。",
						});
						return;
					}

					toastController.show({
						title: "套组已导出",
						message: exportResult.path,
						tone: "success",
					});
				} catch {
					toastController.show({
						title: "导出失败",
						message: "当前套组素材暂时无法打包，请稍后重试。",
					});
				} finally {
					isExportingSuitePackage = false;
					if (root.contains(exportAction)) {
						exportAction.disabled = false;
					}
				}
			});

			switchActions.forEach((action) => {
				action.addEventListener("click", () => {
					const suiteId = action.dataset.suiteSwitch;

					if (!suiteId || suiteId === preferences.suiteLibrary.activeSuiteId) {
						return;
					}

					const nextPreferences = applyLocalPreferenceUpdate(() =>
						preferencesService.setActiveSuiteId(suiteId),
					);
					const nextSuite = resolveActivePetSuite(nextPreferences.suiteLibrary);

					resetActionEditorPickerState();
					openGalleryMenuId = null;
					openSuiteMenuId = null;
					pendingDeleteSuiteId = null;
					syncMarkup();
					toastController.show({
						title: "桌宠套组已切换",
						message: nextSuite.name,
						tone: "success",
					});
				});
			});

			suiteMenuTriggers.forEach((trigger) => {
				trigger.addEventListener("click", () => {
					const targetId = trigger.dataset.suiteMenuTrigger;

					if (!targetId) {
						return;
					}

					openSuiteMenuId = openSuiteMenuId === targetId ? null : targetId;
					syncSuiteMenuState();
				});
			});

			suiteMenuActions.forEach((action) => {
				action.addEventListener("click", () => {
					const actionType = action.dataset.suiteAction;
					const suiteId = action.dataset.suiteId;

					if (actionType !== "delete" || !suiteId) {
						return;
					}

					const suite = preferences.suiteLibrary.suites.find(
						(candidate) => candidate.id === suiteId,
					);

					if (
						!suite ||
						!canShowSuiteDeleteAction(suite, preferences.suiteLibrary)
					) {
						return;
					}

					openSuiteMenuId = null;
					pendingDeleteSuiteId = suiteId;
					syncMarkup();
				});
			});

			deleteCancelActions.forEach((action) => {
				action.addEventListener("click", () => {
					pendingDeleteSuiteId = null;
					syncMarkup();
				});
			});

			deleteConfirmAction?.addEventListener("click", () => {
				const suiteId = deleteConfirmAction.dataset.suiteDeleteConfirm;
				if (!suiteId) {
					return;
				}

				const suite = preferences.suiteLibrary.suites.find(
					(candidate) => candidate.id === suiteId,
				);

				if (
					!suite ||
					!canShowSuiteDeleteAction(suite, preferences.suiteLibrary)
				) {
					pendingDeleteSuiteId = null;
					syncMarkup();
					return;
				}

				applyLocalPreferenceUpdate(() =>
					preferencesService.deleteSuite(suiteId),
				);
				openSuiteMenuId = null;
				pendingDeleteSuiteId = null;
				resetActionEditorPickerState();
				syncMarkup();
				toastController.show({
					title: "套组已删除",
					message: suite.name,
					tone: "success",
				});
			});

			deleteDialog?.focus();
		}

		if (activeSection === "parameters") {
			const idleRestDelayInput = root.querySelector<HTMLInputElement>(
				'[data-setting="idle-rest-delay"]',
			);
			const restDurationInput = root.querySelector<HTMLInputElement>(
				'[data-setting="rest-duration"]',
			);
			const resetAllAction = root.querySelector<HTMLElement>(
				'[data-action="reset-all"]',
			);

			if (!idleRestDelayInput || !restDurationInput || !resetAllAction) {
				throw new Error("Console parameter controls failed to mount");
			}

			let lastCommittedIdleRestDelayToastMs =
				preferences.restConfig.idleRestDelayMs;
			let lastCommittedRestDurationToastMs =
				preferences.restConfig.restDurationMs;

			const handleRestConfigChange = (): void => {
				applyLocalPreferenceUpdate(() =>
					preferencesService.setRestConfig({
						...preferences.restConfig,
						idleRestDelayMs: clampIdleRestDelayMs(
							Number(idleRestDelayInput.value),
						),
						restDurationMs: clampRestDurationMs(
							Number(restDurationInput.value),
						),
					}),
				);
				syncParameterPanel();
			};

			idleRestDelayInput.addEventListener("input", handleRestConfigChange);
			restDurationInput.addEventListener("input", handleRestConfigChange);
			idleRestDelayInput.addEventListener("change", () => {
				const nextIdleRestDelayMs = clampIdleRestDelayMs(
					Number(idleRestDelayInput.value),
				);

				if (nextIdleRestDelayMs === lastCommittedIdleRestDelayToastMs) {
					return;
				}

				lastCommittedIdleRestDelayToastMs = nextIdleRestDelayMs;
				toastController.show({
					title: "休息前等待已保存",
					message: formatDuration(nextIdleRestDelayMs),
					tone: "success",
				});
			});
			restDurationInput.addEventListener("change", () => {
				const nextRestDurationMs = clampRestDurationMs(
					Number(restDurationInput.value),
				);

				if (nextRestDurationMs === lastCommittedRestDurationToastMs) {
					return;
				}

				lastCommittedRestDurationToastMs = nextRestDurationMs;
				toastController.show({
					title: "休息时长已保存",
					message: formatDuration(nextRestDurationMs),
					tone: "success",
				});
			});

			resetAllAction.addEventListener("click", () => {
				applyLocalPreferenceUpdate(() =>
					preferencesService.resetSurfaceEditablePreferences(),
				);
				syncMarkup();
			});
		}

		if (activeSection === "gallery") {
			const galleryPanel = root.querySelector<HTMLElement>(
				'[data-console-panel="gallery"]',
			);
			const galleryUploadInput = root.querySelector<HTMLInputElement>(
				"[data-gallery-upload]",
			);
			const galleryPreviewActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-preview-open]"),
			);
			const galleryMenuTriggers = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-menu-trigger]"),
			);
			const galleryMenus = Array.from(
				root.querySelectorAll<HTMLElement>("[data-gallery-menu]"),
			);
			const galleryMenuActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-action]"),
			);
			if (!galleryPanel) {
				throw new Error("Console gallery controls failed to mount");
			}

			const syncGalleryMenuState = (): void => {
				galleryMenuTriggers.forEach((trigger) => {
					const targetId = trigger.dataset.galleryMenuTrigger;
					trigger.setAttribute(
						"aria-expanded",
						targetId && openGalleryMenuId === targetId ? "true" : "false",
					);
				});

				galleryMenus.forEach((menu) => {
					menu.hidden = menu.dataset.galleryMenu !== openGalleryMenuId;
				});
			};

			galleryRootEventsController = new AbortController();
			const galleryRootSignal = galleryRootEventsController.signal;
			const openGalleryDetailWindow = async (
				itemId: string | null,
			): Promise<void> => {
				const galleryItem = findActionEditorPickerItemById(
					createGalleryCatalog().allItems,
					itemId,
				);

				if (!galleryItem) {
					return;
				}

				openGalleryMenuId = null;
				syncGalleryMenuState();
				await openPetGalleryPreviewWindow(
					createGalleryDetailWindowOptions(galleryItem, {
						gallerySystemItemNames: preferences.gallerySystemItemNames,
					}),
				);
			};

			root.addEventListener(
				"click",
				(event) => {
					const target = event.target;

					if (!(target instanceof Element) || openGalleryMenuId === null) {
						return;
					}

					if (
						target.closest("[data-gallery-menu]") ||
						target.closest("[data-gallery-menu-trigger]")
					) {
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				},
				{ signal: galleryRootSignal },
			);

			root.addEventListener(
				"keydown",
				(event) => {
					if (event.key !== "Escape" || openGalleryMenuId === null) {
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				},
				{ signal: galleryRootSignal },
			);

			galleryPreviewActions.forEach((action) => {
				action.addEventListener("click", async () => {
					await openGalleryDetailWindow(
						action.dataset.galleryPreviewOpen ?? null,
					);
				});
			});

			galleryUploadInput?.addEventListener("change", async () => {
				const files = Array.from(galleryUploadInput.files ?? []);

				if (files.length === 0) {
					return;
				}

				const nextGalleryItems = await Promise.all(
					files.map(async (file) => ({
						id: createGalleryItemId(),
						name: formatGalleryItemName(file.name),
						originalImageName:
							file.name.trim().length > 0 ? file.name.trim() : "Uploaded image",
						userImageName: "",
						src: await readFileAsDataUrl(file),
					})),
				);

				applyLocalPreferenceUpdate(() =>
					preferencesService.setGalleryItems([
						...preferences.galleryItems,
						...nextGalleryItems,
					]),
				);
				openGalleryMenuId = null;
				galleryUploadInput.value = "";
				syncMarkup();
			});

			galleryMenuTriggers.forEach((trigger) => {
				trigger.addEventListener("click", () => {
					const targetId = trigger.dataset.galleryMenuTrigger;

					if (!targetId) {
						return;
					}

					openGalleryMenuId = openGalleryMenuId === targetId ? null : targetId;
					syncGalleryMenuState();
				});
			});

			galleryMenuActions.forEach((action) => {
				action.addEventListener("click", async () => {
					const actionType = action.dataset.galleryAction;
					if (actionType === "details") {
						await openGalleryDetailWindow(action.dataset.galleryItemId ?? null);
						return;
					}

					if (actionType === "delete") {
						applyLocalPreferenceUpdate(() =>
							preferencesService.deleteGalleryItem(
								action.dataset.galleryItemId ?? "",
							),
						);
						openGalleryMenuId = null;
						syncMarkup();
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				});
			});
		}

		if (activeSection === "divider") {
			const dividerPreviewFrame = root.querySelector<HTMLElement>(
				"[data-divider-preview-frame]",
			);
			const dividerHandle = root.querySelector<HTMLElement>(
				"[data-divider-handle]",
			);

			if (!dividerPreviewFrame || !dividerHandle) {
				throw new Error("Console divider controls failed to mount");
			}

			let lastCommittedDividerPercentToast = preferences.dividerPercent;
			let isDraggingDivider = false;

			const getDividerPercentFromClientY = (clientY: number): number => {
				const rect = dividerPreviewFrame.getBoundingClientRect();

				if (rect.height <= 0) {
					return preferences.dividerPercent;
				}

				return clampDividerPercent(
					Math.round(((clientY - rect.top) / rect.height) * 100),
				);
			};

			const applyDividerPercent = (nextDividerPercent: number): void => {
				const clampedDividerPercent = clampDividerPercent(nextDividerPercent);

				if (clampedDividerPercent === preferences.dividerPercent) {
					return;
				}

				applyLocalPreferenceUpdate(() =>
					preferencesService.setDividerPercent(clampedDividerPercent),
				);
				syncDividerPanel();
			};

			const commitDividerPercentToast = (): void => {
				const nextDividerPercent = preferences.dividerPercent;

				if (nextDividerPercent === lastCommittedDividerPercentToast) {
					return;
				}

				lastCommittedDividerPercentToast = nextDividerPercent;
				toastController.show({
					title: "分区比例已保存",
					message: `Head area ${nextDividerPercent}%`,
					tone: "success",
				});
			};

			const stopDividerDrag = (): void => {
				if (!isDraggingDivider) {
					return;
				}

				isDraggingDivider = false;
				delete dividerPreviewFrame.dataset.dividerDragging;
				dividerHandle.setAttribute("aria-grabbed", "false");
				clearDividerDragListeners();
				commitDividerPercentToast();
			};

			const handleDividerMouseMove = (event: MouseEvent): void => {
				if (!isDraggingDivider) {
					return;
				}

				event.preventDefault();
				applyDividerPercent(getDividerPercentFromClientY(event.clientY));
			};

			const handleDividerMouseUp = (event: MouseEvent): void => {
				if (!isDraggingDivider) {
					return;
				}

				event.preventDefault();
				stopDividerDrag();
			};

			const startDividerDrag = (event: MouseEvent): void => {
				if (event.button !== 0) {
					return;
				}

				event.preventDefault();
				event.stopPropagation();
				clearDividerDragListeners();
				isDraggingDivider = true;
				dividerPreviewFrame.dataset.dividerDragging = "true";
				dividerHandle.setAttribute("aria-grabbed", "true");
				applyDividerPercent(getDividerPercentFromClientY(event.clientY));
				window.addEventListener("mousemove", handleDividerMouseMove);
				window.addEventListener("mouseup", handleDividerMouseUp);
				detachDividerDragListeners = () => {
					window.removeEventListener("mousemove", handleDividerMouseMove);
					window.removeEventListener("mouseup", handleDividerMouseUp);
				};
			};

			const handleDividerKeydown = (event: KeyboardEvent): void => {
				const step = event.shiftKey ? 10 : 1;
				let nextDividerPercent: number | null = null;

				if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
					nextDividerPercent = preferences.dividerPercent - step;
				} else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
					nextDividerPercent = preferences.dividerPercent + step;
				} else if (event.key === "PageUp") {
					nextDividerPercent = preferences.dividerPercent - 10;
				} else if (event.key === "PageDown") {
					nextDividerPercent = preferences.dividerPercent + 10;
				} else if (event.key === "Home") {
					nextDividerPercent = 0;
				} else if (event.key === "End") {
					nextDividerPercent = 100;
				}

				if (nextDividerPercent === null) {
					return;
				}

				event.preventDefault();
				applyDividerPercent(nextDividerPercent);
				commitDividerPercentToast();
			};

			dividerHandle.addEventListener("mousedown", startDividerDrag);
			dividerHandle.addEventListener("keydown", handleDividerKeydown);
		}

		if (activeSection === "assets") {
			const actionEditorModel = createDesktopPetActionEditorModel({
				appearanceSources: preferences.appearanceSources,
				actionGroupSettings: preferences.actionEditorActionGroupSettings,
				actionGroups: preferences.actionGroups,
				createdActionGroups: preferences.createdActionGroups,
				removedActionEditorActionGroupIds:
					preferences.removedActionEditorActionGroupIds ?? [],
			});
			const persistCreatedActionGroups = (
				nextCreatedActionGroups: PetActionEditorCreatedActionGroupInput[],
			): void => {
				applyLocalPreferenceUpdate(() => {
					const nextActionGroups =
						createDefaultPetActionEditorSuiteActionGroups({
							actionGroupSettings: preferences.actionEditorActionGroupSettings,
							createdActionGroups: nextCreatedActionGroups,
							removedActionEditorActionGroupIds:
								preferences.removedActionEditorActionGroupIds ?? [],
						});
					const nextPreferences = {
						...preferences,
						actionGroups: nextActionGroups,
						createdActionGroups: nextCreatedActionGroups,
					};

					savePetPreferences(preferencesStorage, nextPreferences);
					return nextPreferences;
				});
			};
			const persistCreatedActionGroup = (
				actionGroupId: string,
				updateCreatedActionGroup: (
					createdActionGroup: PetActionEditorCreatedActionGroupInput,
				) => PetActionEditorCreatedActionGroupInput,
			): void => {
				const nextCreatedActionGroups = preferences.createdActionGroups.map(
					(createdActionGroup) =>
						createdActionGroup.id === actionGroupId
							? updateCreatedActionGroup(createdActionGroup)
							: createdActionGroup,
				);

				if (nextCreatedActionGroups === preferences.createdActionGroups) {
					return;
				}

				persistCreatedActionGroups(nextCreatedActionGroups);
			};
			const createGroupOpenButton = root.querySelector<HTMLButtonElement>(
				"[data-action-editor-create-group-open]",
			);

			if (!createGroupOpenButton) {
				throw new Error(
					"Console actionEditor create group entry failed to mount",
				);
			}

			createGroupOpenButton.addEventListener("click", () => {
				customActionGroupDraft = createDefaultCustomActionGroupDraft();
				activeActionEditorAssetsPage = "create-group";
				activeActionEditorPickerActionGroupId = null;
				actionEditorPickerSearchQuery = "";
				actionEditorPickerCurrentItemId = null;
				syncMarkup();
			});

			if (activeActionEditorAssetsPage === "create-group") {
				const createGroupForm = root.querySelector<HTMLFormElement>(
					"[data-action-editor-create-group-form]",
				);
				const nameInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-create-group-name]",
				);
				const imagePreviewTrigger = root.querySelector<HTMLButtonElement>(
					"[data-action-editor-create-group-image-preview-trigger]",
				);
				const stateGroupSelect = root.querySelector<HTMLSelectElement>(
					"[data-action-editor-create-group-state-group]",
				);
				const templateSelect = root.querySelector<HTMLSelectElement>(
					"[data-action-editor-create-group-template]",
				);
				const durationInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-create-group-duration]",
				);
				const durationOutput = root.querySelector<HTMLOutputElement>(
					"[data-action-editor-create-group-duration-output]",
				);
				const submitButton = root.querySelector<HTMLButtonElement>(
					"[data-action-editor-create-group-submit]",
				);
				const cancelButtons = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-create-group-cancel]",
					),
				);
				const slotOptions = getCustomActionGroupSlotOptions(
					actionEditorModel.actionGroups,
					preferences.actionEditorActionGroupSettings,
				);

				if (
					!createGroupForm ||
					!nameInput ||
					!imagePreviewTrigger ||
					!stateGroupSelect ||
					!templateSelect ||
					!durationInput ||
					!durationOutput ||
					!submitButton ||
					cancelButtons.length === 0
				) {
					throw new Error(
						"Console actionEditor create group form failed to mount",
					);
				}

				const resolveSelectedActionGroup =
					(): PetActionEditorActionGroup | null => {
						const selectedSlot =
							customActionGroupDraft?.visualSlot ?? slotOptions[0]?.slot;

						return (
							slotOptions.find(
								(actionGroup) => actionGroup.slot === selectedSlot,
							) ?? null
						);
					};

				const returnToActionEditorList = (): void => {
					customActionGroupDraft = null;
					activeActionEditorAssetsPage = "list";
					syncMarkup();
				};
				const syncCustomActionGroupDraftFromControls =
					(): CustomActionGroupDraft | null => {
						const selectedActionGroup = resolveSelectedActionGroup();

						if (!selectedActionGroup) {
							return null;
						}

						const selectedTemplateId = templateSelect.value.trim();
						const availableTemplates = getFreeActivityActionTemplateCatalog();
						const selectedAppliedActionId = availableTemplates.some(
							(action) => action.reviewActionId === selectedTemplateId,
						)
							? selectedTemplateId
							: (availableTemplates[0]?.reviewActionId ?? null);
						const existingDraft =
							customActionGroupDraft ?? createDefaultCustomActionGroupDraft();

						customActionGroupDraft = {
							...existingDraft,
							name:
								nameInput.value.trim() ||
								`${selectedActionGroup.definition.name} 副本`,
							visualSlot: selectedActionGroup.slot,
							durationMs: clampRestDurationMs(Number(durationInput.value)),
							selectedAppliedActionId,
						};

						return customActionGroupDraft;
					};

				nameInput.addEventListener("input", () => {
					syncCustomActionGroupDraftFromControls();
				});
				templateSelect.addEventListener("change", () => {
					syncCustomActionGroupDraftFromControls();
					syncMarkup();
				});
				imagePreviewTrigger.addEventListener("click", () => {
					if (!syncCustomActionGroupDraftFromControls()) {
						return;
					}

					activeActionEditorAssetsPage = "create-group-picker";
					activeActionEditorPickerActionGroupId = null;
					actionEditorPickerSearchQuery = "";
					actionEditorPickerCurrentItemId = null;
					syncMarkup();
				});
				durationInput.addEventListener("input", () => {
					durationOutput.textContent = formatDuration(
						clampRestDurationMs(Number(durationInput.value)),
					);
					syncCustomActionGroupDraftFromControls();
				});
				cancelButtons.forEach((cancelButton) => {
					cancelButton.addEventListener("click", returnToActionEditorList);
				});
				const submitCustomActionGroup = (): void => {
					const selectedActionGroup = resolveSelectedActionGroup();

					if (!selectedActionGroup) {
						return;
					}

					const draft = syncCustomActionGroupDraftFromControls();

					if (!draft) {
						return;
					}

					persistCreatedActionGroups([
						...preferences.createdActionGroups,
						{
							id: createActionEditorCreatedActionGroupId(),
							name: draft.name,
							stateGroupId: "free-activity",
							visualSlot: draft.visualSlot,
							...(draft.assetRef ? { assetRef: draft.assetRef } : {}),
							imageSrc: draft.imageSrc,
							durationMs: draft.durationMs,
							selectedAppliedActionId: draft.selectedAppliedActionId,
						},
					]);
					customActionGroupDraft = null;
					activeActionEditorActionGroupFilter = "free-activity";
					activeActionEditorActionGroupPage = 1;
					returnToActionEditorList();
				};

				createGroupForm.addEventListener("submit", (event) => {
					event.preventDefault();
					submitCustomActionGroup();
				});
				submitButton.addEventListener("click", (event) => {
					event.preventDefault();
					submitCustomActionGroup();
				});
			} else if (activeActionEditorAssetsPage === "create-group-picker") {
				const pickerRoot = root.querySelector<HTMLElement>(
					"[data-action-editor-picker]",
				);
				const backAction = root.querySelector<HTMLElement>(
					"[data-action-editor-picker-back]",
				);
				const pickerSearchInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-picker-search]",
				);

				if (
					!pickerRoot ||
					!backAction ||
					!pickerSearchInput ||
					!customActionGroupDraft
				) {
					throw new Error(
						"Console custom action-group image picker failed to mount",
					);
				}

				const resolveCreateGroupPickerState =
					(): ActionEditorPickerViewModel => {
						const pickerCatalog = createActionEditorPickerCatalog();
						const pickerItems = createActionEditorPickerItems({
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
							searchQuery: actionEditorPickerSearchQuery,
							preferencesSnapshot: preferences,
						});
						const appliedItemId = resolveActionEditorPickerAppliedItemIdBySrc({
							imageSrc: customActionGroupDraft?.imageSrc ?? "",
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
						});

						return {
							pickerItems,
							appliedItemId,
							activeCurrentItemId:
								actionEditorPickerCurrentItemId ??
								resolveActionEditorPickerDefaultCurrentItemId({
									pickerItems,
									galleryItems: pickerCatalog.galleryItems,
									appliedItemId,
								}),
						};
					};

				const syncCreateGroupPickerSubtree = ({
					replaceGrid,
				}: {
					replaceGrid: boolean;
				}): void => {
					const pickerGrid = pickerRoot.querySelector<HTMLElement>(
						".pet-action-editor-picker__grid",
					);
					const pickerState = resolveCreateGroupPickerState();

					pickerRoot.dataset.actionEditorPickerAppliedItem =
						pickerState.appliedItemId ?? "";

					if (pickerSearchInput.value !== actionEditorPickerSearchQuery) {
						pickerSearchInput.value = actionEditorPickerSearchQuery;
					}

					if (!pickerGrid) {
						return;
					}

					if (replaceGrid) {
						pickerGrid.innerHTML = renderActionEditorPickerItemsMarkup({
							...pickerState,
							preferencesSnapshot: preferences,
						});
						attachCreateGroupPickerItemListeners();
						return;
					}

					Array.from(
						pickerGrid.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						item.dataset.actionEditorPickerItemCurrent =
							itemId === pickerState.activeCurrentItemId ? "true" : "false";
						item.dataset.actionEditorPickerItemApplied =
							itemId === pickerState.appliedItemId ? "true" : "false";
					});
				};

				const setCreateGroupPickerCurrentItem = (
					itemId: string | null,
				): void => {
					if (actionEditorPickerCurrentItemId === itemId) {
						return;
					}

					actionEditorPickerCurrentItemId = itemId;
					syncCreateGroupPickerSubtree({ replaceGrid: false });
				};

				const attachCreateGroupPickerItemListeners = (): void => {
					Array.from(
						pickerRoot.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						if (!itemId) {
							return;
						}

						item.addEventListener("mouseenter", () => {
							setCreateGroupPickerCurrentItem(itemId);
						});
						item.addEventListener("mouseleave", () => {
							setCreateGroupPickerCurrentItem(null);
						});
						item.addEventListener("focus", () => {
							setCreateGroupPickerCurrentItem(itemId);
						});
						item.addEventListener("blur", () => {
							setCreateGroupPickerCurrentItem(null);
						});
						item.addEventListener("click", () => {
							const pickerCatalog = refreshActionEditorPickerCatalog();
							const resolvedItem = findActionEditorPickerItemById(
								pickerCatalog.allItems,
								itemId,
							);

							if (!resolvedItem || !customActionGroupDraft) {
								actionEditorPickerCurrentItemId = null;
								syncMarkup();
								toastController.show({
									title: "选择失败",
									message: "所选图片已无法解析，请重新选择。",
								});
								return;
							}

							customActionGroupDraft = {
								...customActionGroupDraft,
								imageItemId: resolvedItem.id,
								assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
								imageSrc: resolvedItem.src,
							};
							activeActionEditorAssetsPage = "create-group";
							resetActionEditorPickerState();
							syncMarkup();
						});
					});
				};

				backAction.addEventListener("click", () => {
					activeActionEditorAssetsPage = "create-group";
					resetActionEditorPickerState();
					syncMarkup();
				});
				pickerSearchInput.addEventListener("input", () => {
					actionEditorPickerSearchQuery = pickerSearchInput.value;
					actionEditorPickerCurrentItemId = null;
					syncCreateGroupPickerSubtree({ replaceGrid: true });
				});

				attachCreateGroupPickerItemListeners();
			} else if (activeActionEditorAssetsPage === "list") {
				const actionCards = Array.from(
					root.querySelectorAll<HTMLElement>(
						"[data-action-editor-action-card]",
					),
				);
				const filterActions = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-state-filter]",
					),
				);
				const previousPageAction = root.querySelector<HTMLButtonElement>(
					'[data-action-editor-pagination="previous"]',
				);
				const nextPageAction = root.querySelector<HTMLButtonElement>(
					'[data-action-editor-pagination="next"]',
				);
				const resultSummary = root.querySelector<HTMLElement>(
					"[data-action-editor-list-summary]",
				);
				const paginationStatus = root.querySelector<HTMLElement>(
					"[data-action-editor-pagination-status]",
				);
				const actionGroupMenuTriggers = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-action-group-menu-trigger]",
					),
				);
				const actionGroupMenus = Array.from(
					root.querySelectorAll<HTMLElement>(
						"[data-action-editor-action-group-menu]",
					),
				);
				const actionGroupMenuActions = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-action-group-menu-action]",
					),
				);

				const syncActionGroupMenuState = (): void => {
					actionGroupMenuTriggers.forEach((trigger) => {
						const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;
						trigger.setAttribute(
							"aria-expanded",
							targetId && openActionGroupMenuId === targetId ? "true" : "false",
						);
					});

					actionGroupMenus.forEach((menu) => {
						menu.hidden =
							menu.dataset.actionEditorActionGroupMenu !==
							openActionGroupMenuId;
					});
				};

				const getActiveFilterLabel = (): string => {
					const activeAction = filterActions.find(
						(action) =>
							action.dataset.actionEditorStateFilter ===
							activeActionEditorActionGroupFilter,
					);

					return activeAction?.textContent?.trim() ?? "全部";
				};

				const getVisibleCardCandidates = (): HTMLElement[] =>
					actionCards.filter(
						(card) =>
							activeActionEditorActionGroupFilter === "all" ||
							card.dataset.actionEditorStateGroup ===
								activeActionEditorActionGroupFilter,
					);

				const syncActionEditorActionGroupListView = (): void => {
					const candidates = getVisibleCardCandidates();
					const pageCount = getActionEditorActionGroupPageCount(
						candidates.length,
					);
					activeActionEditorActionGroupPage = Math.min(
						Math.max(activeActionEditorActionGroupPage, 1),
						pageCount,
					);
					const startIndex =
						(activeActionEditorActionGroupPage - 1) *
						ACTION_EDITOR_ACTION_GROUPS_PER_PAGE;
					const visibleCards = new Set(
						candidates.slice(
							startIndex,
							startIndex + ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
						),
					);

					actionCards.forEach((card) => {
						card.hidden = !visibleCards.has(card);
					});

					filterActions.forEach((action) => {
						action.setAttribute(
							"aria-pressed",
							action.dataset.actionEditorStateFilter ===
								activeActionEditorActionGroupFilter
								? "true"
								: "false",
						);
					});

					if (resultSummary) {
						resultSummary.textContent = `${getActiveFilterLabel()} · ${candidates.length} 项`;
					}

					if (paginationStatus) {
						paginationStatus.textContent = `第 ${activeActionEditorActionGroupPage}/${pageCount} 页`;
					}

					if (previousPageAction) {
						previousPageAction.disabled =
							activeActionEditorActionGroupPage <= 1;
					}

					if (nextPageAction) {
						nextPageAction.disabled =
							activeActionEditorActionGroupPage >= pageCount;
					}

					if (openActionGroupMenuId !== null) {
						const openMenuCard = actionCards.find((card) =>
							card.querySelector(
								`[data-action-editor-action-group-menu="${openActionGroupMenuId}"]`,
							),
						);

						if (openMenuCard?.hidden !== false) {
							openActionGroupMenuId = null;
						}
					}

					syncActionGroupMenuState();
				};

				actionGroupMenuRootEventsController = new AbortController();
				const actionGroupMenuRootSignal =
					actionGroupMenuRootEventsController.signal;

				root.addEventListener(
					"click",
					(event) => {
						const target = event.target;

						if (
							!(target instanceof Element) ||
							openActionGroupMenuId === null
						) {
							return;
						}

						if (
							target.closest("[data-action-editor-action-group-menu]") ||
							target.closest("[data-action-editor-action-group-menu-trigger]")
						) {
							return;
						}

						openActionGroupMenuId = null;
						syncActionGroupMenuState();
					},
					{ signal: actionGroupMenuRootSignal },
				);

				root.addEventListener(
					"keydown",
					(event) => {
						if (event.key !== "Escape" || openActionGroupMenuId === null) {
							return;
						}

						openActionGroupMenuId = null;
						syncActionGroupMenuState();
					},
					{ signal: actionGroupMenuRootSignal },
				);

				actionGroupMenuTriggers.forEach((trigger) => {
					trigger.addEventListener("click", () => {
						const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;

						if (!targetId) {
							return;
						}

						openActionGroupMenuId =
							openActionGroupMenuId === targetId ? null : targetId;
						syncActionGroupMenuState();
					});
				});

				actionGroupMenuActions.forEach((action) => {
					action.addEventListener("click", () => {
						if (action.dataset.actionEditorActionGroupMenuAction !== "delete") {
							openActionGroupMenuId = null;
							syncActionGroupMenuState();
							return;
						}

						const actionGroupId = action.dataset.actionEditorDeleteActionGroup;

						if (!actionGroupId) {
							return;
						}

						applyLocalPreferenceUpdate(() =>
							preferencesService.deleteActionEditorActionGroup(actionGroupId),
						);
						openActionGroupMenuId = null;
						syncMarkup();
					});
				});

				filterActions.forEach((action) => {
					action.addEventListener("click", () => {
						const nextFilter = action.dataset.actionEditorStateFilter;

						if (!nextFilter) {
							return;
						}

						activeActionEditorActionGroupFilter =
							nextFilter as PetActionEditorActionGroupFilter;
						activeActionEditorActionGroupPage = 1;
						syncActionEditorActionGroupListView();
					});
				});

				previousPageAction?.addEventListener("click", () => {
					activeActionEditorActionGroupPage -= 1;
					syncActionEditorActionGroupListView();
				});

				nextPageAction?.addEventListener("click", () => {
					activeActionEditorActionGroupPage += 1;
					syncActionEditorActionGroupListView();
				});

				syncActionEditorActionGroupListView();

				actionCards.forEach((actionCard) => {
					const actionGroupId = actionCard.dataset.actionEditorActionCardId;
					const actionGroup = actionEditorModel.actionGroups.find(
						(candidate) => candidate.id === actionGroupId,
					);

					if (!actionGroupId || !actionGroup) {
						return;
					}
					const slot = actionGroup.slot;

					const chooseLibraryAction =
						actionCard.querySelector<HTMLButtonElement>(
							`[data-action-editor-choose-library="${actionGroupId}"]`,
						);
					const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
						`[data-action-editor-preview-trigger="${actionGroupId}"]`,
					);
					const resetAction = actionCard.querySelector<HTMLButtonElement>(
						`[data-action-editor-reset-action-group-image="${actionGroupId}"]`,
					);
					const durationInput = actionCard.querySelector<HTMLInputElement>(
						`[data-action-editor-duration="${actionGroupId}"]`,
					);
					const actionTemplateSelect =
						actionCard.querySelector<HTMLSelectElement>(
							`[data-action-editor-action-template="${actionGroupId}"]`,
						);

					if (
						!chooseLibraryAction ||
						!previewTrigger ||
						!resetAction ||
						!durationInput ||
						!actionTemplateSelect
					) {
						throw new Error(
							`Console actionEditor controls for ${slot} failed to mount`,
						);
					}

					const persistActionGroupSettings = (): void => {
						if (actionGroup.source === "user") {
							persistCreatedActionGroup(
								actionGroup.id,
								(createdActionGroup) => ({
									...createdActionGroup,
									durationMs: clampRestDurationMs(Number(durationInput.value)),
									selectedAppliedActionId: actionTemplateSelect.value || null,
								}),
							);
							return;
						}

						applyLocalPreferenceUpdate(() =>
							preferencesService.setActionEditorActionGroupSetting(slot, {
								durationMs: clampRestDurationMs(Number(durationInput.value)),
								selectedAppliedActionId: actionTemplateSelect.value || null,
							}),
						);
					};

					const persistDurationSettings = (): void => {
						persistActionGroupSettings();
						syncActionEditorActionGroupPanel(actionGroup.id);
					};

					const persistSelectedAction = (): void => {
						persistActionGroupSettings();
						syncActionEditorActionGroupPanel(actionGroup.id);
					};
					const actionGroupTitle =
						actionCard.querySelector<HTMLElement>("h3")?.textContent?.trim() ??
						slot;
					let lastCommittedDurationToastMs = clampRestDurationMs(
						Number(durationInput.value),
					);

					chooseLibraryAction.addEventListener("click", () => {
						openActionEditorPickerForActionGroup(actionGroup.id);
					});

					previewTrigger.addEventListener("click", () => {
						openActionEditorPickerForActionGroup(actionGroup.id);
					});

					resetAction.addEventListener("click", () => {
						if (actionGroup.source === "user") {
								persistCreatedActionGroup(
									actionGroup.id,
									(createdActionGroup) => {
										const {
											assetRef: _removedAssetRef,
											imageSrc: _removedImageSrc,
											...nextCreatedActionGroup
										} =
											createdActionGroup;
										return nextCreatedActionGroup;
									},
								);
						} else {
							applyLocalPreferenceUpdate(() =>
								preferencesService.resetAppearanceSource(slot),
							);
						}
						actionEditorPickerCurrentItemId = null;
						syncMarkup();
						toastController.show({
							title: "已恢复默认图片",
							message: actionGroupTitle,
							tone: "success",
						});
					});

					durationInput.addEventListener("input", persistDurationSettings);
					durationInput.addEventListener("change", () => {
						const nextDurationMs = clampRestDurationMs(
							Number(durationInput.value),
						);

						if (nextDurationMs === lastCommittedDurationToastMs) {
							return;
						}

						lastCommittedDurationToastMs = nextDurationMs;
						toastController.show({
							title: "停留时长已保存",
							message: `${actionGroupTitle} · ${formatDuration(nextDurationMs)}`,
							tone: "success",
						});
					});
					actionTemplateSelect.addEventListener("change", () => {
						persistSelectedAction();
						toastController.show({
							title: "动作模板已保存",
							message:
								actionTemplateSelect.selectedOptions[0]?.textContent?.trim() ??
								actionGroupTitle,
							tone: "success",
						});
					});
				});
			} else if (
				activeActionEditorAssetsPage === "picker" &&
				activeActionEditorPickerActionGroupId
			) {
				const actionGroup = actionEditorModel.actionGroups.find(
					(candidate) => candidate.id === activeActionEditorPickerActionGroupId,
				);

				if (!actionGroup) {
					activeActionEditorAssetsPage = "list";
					resetActionEditorPickerState();
					syncMarkup();
					return;
				}

				const slot = actionGroup.slot;
	const appliedImageSrc =
		actionGroup.source === "user"
			? (actionGroup.resolvedVisual?.src ??
				resolveAssetForSlot(appearanceConfig, slot).src)
			: undefined;
				const backAction = root.querySelector<HTMLElement>(
					"[data-action-editor-picker-back]",
				);
				const pickerSearchInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-picker-search]",
				);
				const pickerRoot = root.querySelector<HTMLElement>(
					"[data-action-editor-picker]",
				);

				if (!backAction || !pickerSearchInput || !pickerRoot) {
					throw new Error(
						`Console actionEditor picker page for ${slot} failed to mount`,
					);
				}

				const resolveActionEditorPickerState =
					(): ActionEditorPickerViewModel => {
						const pickerCatalog = createActionEditorPickerCatalog();

						return resolveActionEditorPickerViewModel({
							slot,
							appearance: appearanceConfig,
							appliedImageSrc,
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
							searchQuery: actionEditorPickerSearchQuery,
							preferencesSnapshot: preferences,
							currentItemId: actionEditorPickerCurrentItemId,
						});
					};

				const syncActionEditorPickerSubtree = ({
					replaceGrid,
				}: {
					replaceGrid: boolean;
				}): void => {
					const pickerGrid = pickerRoot.querySelector<HTMLElement>(
						".pet-action-editor-picker__grid",
					);
					const pickerState = resolveActionEditorPickerState();

					pickerRoot.dataset.actionEditorPickerAppliedItem =
						pickerState.appliedItemId ?? "";

					if (pickerSearchInput.value !== actionEditorPickerSearchQuery) {
						pickerSearchInput.value = actionEditorPickerSearchQuery;
					}

					if (!pickerGrid) {
						return;
					}

					if (replaceGrid) {
						pickerGrid.innerHTML = renderActionEditorPickerItemsMarkup({
							...pickerState,
							preferencesSnapshot: preferences,
						});
						attachActionEditorPickerItemListeners();
						return;
					}

					Array.from(
						pickerGrid.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						item.dataset.actionEditorPickerItemCurrent =
							itemId === pickerState.activeCurrentItemId ? "true" : "false";
						item.dataset.actionEditorPickerItemApplied =
							itemId === pickerState.appliedItemId ? "true" : "false";
					});
				};

				const setActionEditorPickerCurrentItem = (
					itemId: string | null,
				): void => {
					if (actionEditorPickerCurrentItemId === itemId) {
						return;
					}

					actionEditorPickerCurrentItemId = itemId;
					syncActionEditorPickerSubtree({ replaceGrid: false });
				};

				const attachActionEditorPickerItemListeners = (): void => {
					Array.from(
						pickerRoot.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						if (!itemId) {
							return;
						}

						item.addEventListener("mouseenter", () => {
							setActionEditorPickerCurrentItem(itemId);
						});

						item.addEventListener("mouseleave", () => {
							setActionEditorPickerCurrentItem(null);
						});

						item.addEventListener("focus", () => {
							setActionEditorPickerCurrentItem(itemId);
						});

						item.addEventListener("blur", () => {
							setActionEditorPickerCurrentItem(null);
						});

						item.addEventListener("click", () => {
							const pickerCatalog = refreshActionEditorPickerCatalog();
							const resolvedItem = findActionEditorPickerItemById(
								pickerCatalog.allItems,
								itemId,
							);

							if (!resolvedItem) {
								actionEditorPickerCurrentItemId = null;
								syncMarkup();
								toastController.show({
									title: "应用失败",
									message: "所选图片已无法解析，请重新选择。",
								});
								return;
							}

							const resolvedItemTitle = resolveGalleryItemLabel(resolvedItem, {
								gallerySystemItemNames: preferences.gallerySystemItemNames,
								});
								if (actionGroup.source === "user") {
									applyLocalPreferenceUpdate(() =>
										preferencesService.setCreatedActionGroupAsset(
											actionGroup.id,
											{
												assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
												imageSrc: resolvedItem.src,
												galleryItem:
													resolveActionEditorPickerGalleryMembership(resolvedItem),
											},
										),
									);
								} else {
								applyLocalPreferenceUpdate(() =>
									preferencesService.setAppearanceSource(
										slot,
										resolvedItem.src,
									),
								);
							}
							activeActionEditorAssetsPage = "list";
							resetActionEditorPickerState();
							syncMarkup();
							toastController.show({
								title: "图片已应用",
								message: resolvedItemTitle,
								tone: "success",
							});
						});
					});
				};

				backAction.addEventListener("click", () => {
					activeActionEditorAssetsPage = "list";
					resetActionEditorPickerState();
					syncMarkup();
				});

				pickerSearchInput.addEventListener("input", () => {
					actionEditorPickerSearchQuery = pickerSearchInput.value;
					actionEditorPickerCurrentItemId = null;
					syncActionEditorPickerSubtree({ replaceGrid: true });
				});

				attachActionEditorPickerItemListeners();
			}
		}
	}

	syncMarkup();

	const handleStorage = (event: StorageEvent): void => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		preferencesService.reloadFromStorage();
	};

	window.addEventListener("storage", handleStorage);

	return () => {
		galleryRootEventsController?.abort();
		suiteRootEventsController?.abort();
		actionGroupMenuRootEventsController?.abort();
		suiteRootEventsController = null;
		actionGroupMenuRootEventsController = null;
		clearDividerDragListeners();
		clearActionEditorOncePreviewTimers();
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}
