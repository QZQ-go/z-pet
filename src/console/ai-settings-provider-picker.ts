import {
	listAiServicePresets,
	type AiCredentialPolicy,
	type AiServicePresetDescriptor,
	type AiServicePresetId,
} from "../ai/ai-service-preset-catalog";
import { escapeHtml } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";

const RECOMMENDED_PRESET_IDS: readonly AiServicePresetId[] = [
	"deepseek",
	"qwen-dashscope",
	"moonshot-kimi",
	"volcengine-doubao",
	"minimax",
];
const ZHIPU_GLM_PRESET_IDS: readonly AiServicePresetId[] = [
	"zhipu-glm",
	"zhipu-glm-coding",
	"zai-glm",
	"zai-glm-coding",
];
const DOMESTIC_PRESET_IDS = new Set<AiServicePresetId>([
	...RECOMMENDED_PRESET_IDS,
	"siliconflow",
	"zhipu-glm-coding",
	"baidu-qianfan",
	"tencent-hunyuan",
]);
const LOCAL_PRESET_IDS = new Set<AiServicePresetId>(["ollama", "lm-studio", "llama-cpp", "vllm"]);
const PRESET_GROUP_LABELS = ["国内服务", "海外服务", "本地模型", "自定义服务"] as const;

function getAiServicePresetGroupLabel(presetId: AiServicePresetId): (typeof PRESET_GROUP_LABELS)[number] {
	if (presetId === "custom-openai-compatible") {
		return "自定义服务";
	}
	if (LOCAL_PRESET_IDS.has(presetId)) {
		return "本地模型";
	}
	return DOMESTIC_PRESET_IDS.has(presetId) ? "国内服务" : "海外服务";
}

function formatAiCredentialPolicySearchLabel(policy: AiCredentialPolicy): string {
	if (policy === "none") {
		return "无需 api key";
	}
	if (policy === "optional") {
		return "api key 可选";
	}
	return "api key 必填";
}

/**
 * ZP-2026-0091：搜索索引覆盖用户可理解的事实——服务名、服务说明、推荐 /
 * 默认模型、认证方式和本地 / 云端 / 自定义标签。
 * 不包含 provider id、preset id、endpoint 地址或任何敏感字段。
 */
export function buildAiServicePresetSearchText(
	preset: AiServicePresetDescriptor,
): string {
	const group = getAiServicePresetGroupLabel(preset.id);
	return [
		preset.displayName,
		group,
		group === "国内服务" || group === "海外服务" ? "云端服务" : "",
		formatAiCredentialPolicySearchLabel(preset.credentialPolicy),
		preset.defaultModelId,
		...preset.recommendedModelIds,
		preset.note ?? "",
	]
		.join(" ")
		.toLowerCase();
}

function renderAiServicePresetCard(preset: AiServicePresetDescriptor): string {
	const searchText = buildAiServicePresetSearchText(preset);
	const recommendation = preset.id === "deepseek"
		? `<span class="${PET_CONSOLE_UI_CLASSES.tag} pet-ai-service-preset-card__recommendation" title="推荐">荐</span>`
		: "";
	return `
		<button class="pet-ai-service-preset-card" type="button" data-ai-service-preset-choose="${escapeHtml(preset.id)}" data-ai-service-preset-search-text="${escapeHtml(searchText)}">
			<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(preset.displayName.slice(0, 1).toUpperCase())}</span>
			<span>${escapeHtml(preset.displayName)}${recommendation}</span>
			<span class="pet-ai-service-preset-card__arrow" aria-hidden="true">›</span>
		</button>
	`;
}

export function renderAiServicePresetChooser(configurations: readonly AiSettingsConfiguration[] = []): string {
	const presets = listAiServicePresets();
	const primaryPresetIds = new Set([...RECOMMENDED_PRESET_IDS, ...ZHIPU_GLM_PRESET_IDS]);
	// 展开列表只包含推荐以外的服务，保证“更多服务（N）”的 N 与实际新增项数一致；
	// 搜索跨推荐组 + 展开列表过滤，任一服务只会出现一次。
	const remainingPresets = presets.filter((preset) => !primaryPresetIds.has(preset.id));
	const groups = PRESET_GROUP_LABELS.map((label) => ({
		label,
		presets: remainingPresets.filter((preset) => getAiServicePresetGroupLabel(preset.id) === label),
	})).filter((group) => group.presets.length > 0);
	const recommendedPresets = RECOMMENDED_PRESET_IDS
		.map((presetId) => presets.find((preset) => preset.id === presetId))
		.filter((preset): preset is AiServicePresetDescriptor => Boolean(preset));
	const zhipuGlmPresets = ZHIPU_GLM_PRESET_IDS
		.map((presetId) => presets.find((preset) => preset.id === presetId))
		.filter((preset): preset is AiServicePresetDescriptor => Boolean(preset));
	const remainingCount = remainingPresets.length;
	return `
		<section class="pet-ai-provider-picker" data-ai-service-preset-chooser>
			<label class="${PET_CONSOLE_UI_CLASSES.searchField}">${renderPetUiSearchFieldIcon()}<input class="${PET_CONSOLE_UI_CLASSES.searchInput}" type="search" data-ai-service-preset-search aria-label="搜索服务商" placeholder="搜索服务、模型或认证方式…" autocomplete="off" /></label>
			${configurations.length ? `<section class="pet-ai-provider-picker__group" data-ai-service-preset-group data-ai-saved-service-group aria-label="已保存服务"><h4>使用已保存的服务</h4><div class="pet-ai-service-preset-grid">${configurations.map((configuration) => {
				const baseName = configuration.serviceName || configuration.providerId;
				const duplicateServices = configurations.filter((candidate) => (candidate.serviceName || candidate.providerId) === baseName);
				const name = duplicateServices.length > 1 ? `${baseName} · 账号 ${duplicateServices.findIndex((candidate) => candidate.id === configuration.id) + 1}` : baseName;
				const modelCount = configuration.models.filter((model) => model.added ?? model.enabled).length;
				// 已保存服务只靠名称与模型数辨认，不展示 API 地址：地址属于选定服务后的表单，
				// 摆在这里只会把卡片挤成多行；搜索索引同样只覆盖名称与模型 ID。
				return `<button class="pet-ai-service-preset-card" type="button" data-ai-saved-service-choose="${escapeHtml(configuration.id)}" data-ai-service-preset-search-text="${escapeHtml(`${name} ${configuration.modelIds.join(" ")}`.toLowerCase())}"><span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(name.slice(0, 1))}</span><span>${escapeHtml(name)}<small class="pet-ai-service-preset-card__count"> · ${modelCount} 个模型</small></span><span class="pet-ai-service-preset-card__arrow" aria-hidden="true">›</span></button>`;
			}).join("")}</div></section>` : ""}
			<section class="pet-ai-provider-picker__group pet-ai-provider-picker__group--recommended" data-ai-service-preset-group data-ai-service-preset-recommended-group aria-label="推荐服务">
				<h4>推荐服务</h4>
				<div class="pet-ai-service-preset-grid">
					${recommendedPresets.map(renderAiServicePresetCard).join("")}
				</div>
			</section>
			<section class="pet-ai-provider-picker__group pet-ai-provider-picker__group--family" data-ai-service-preset-group data-ai-service-preset-family-group aria-label="智谱 GLM 服务">
				<h4>智谱 GLM · 通用 API 与 Coding Plan</h4>
				<div class="pet-ai-service-preset-grid">
					${zhipuGlmPresets.map(renderAiServicePresetCard).join("")}
				</div>
			</section>
			<button class="pet-ui-link-action pet-ai-provider-picker__more" type="button" data-ai-service-preset-more aria-expanded="false">
				<span data-ai-service-preset-more-label>更多服务（${remainingCount}）</span>
			</button>
			<div class="pet-ai-provider-picker__full" data-ai-service-preset-full-list hidden>
				${groups.map((group) => `
					<section class="pet-ai-provider-picker__group" data-ai-service-preset-group aria-label="${group.label}">
						<h4>${group.label}</h4>
						<div class="pet-ai-service-preset-grid">
							${group.presets.map(renderAiServicePresetCard).join("")}
						</div>
					</section>
				`).join("")}
			</div>
			<p class="pet-ui-empty" data-ai-service-preset-no-results role="status" hidden>没有匹配的服务商，试试服务名、模型名或“本地”。</p>
		</section>
	`;
}

/**
 * ZP-2026-0091：选择器的三个视图状态——
 * 收起（默认，仅推荐）、展开（推荐 + 其余服务的分组目录，“更多服务（N）”的 N
 * 即展开新增项数）、搜索（跨推荐组与展开列表过滤完整目录，每个服务只出现一次）。
 * 全部就地更新 hidden 属性，不触发控制台整段重渲染；重渲染后回到收起态。
 */
export function mountAiServicePresetSearch(root: HTMLElement): void {
	const section = root.querySelector<HTMLElement>("[data-ai-service-preset-chooser]");
	const search = root.querySelector<HTMLInputElement>("[data-ai-service-preset-search]");
	if (!section || !search) {
		return;
	}

	const recommendedGroup = section.querySelector<HTMLElement>("[data-ai-service-preset-recommended-group]");
	const familyGroup = section.querySelector<HTMLElement>("[data-ai-service-preset-family-group]");
	const fullList = section.querySelector<HTMLElement>("[data-ai-service-preset-full-list]");
	const moreToggle = section.querySelector<HTMLButtonElement>("[data-ai-service-preset-more]");
	const moreLabel = moreToggle?.querySelector<HTMLElement>("[data-ai-service-preset-more-label]");
	const empty = section.querySelector<HTMLElement>("[data-ai-service-preset-no-results]");
	const fullGroups = Array.from(section.querySelectorAll<HTMLElement>("[data-ai-service-preset-full-list] [data-ai-service-preset-group]"));
	let expanded = false;

	const fullMoreLabel = moreLabel?.textContent ?? "更多服务";

	const apply = (): void => {
		const query = search.value.trim().toLowerCase();
		// ZP-2026-0091 审核收口：搜索覆盖完整目录（推荐组 + 展开列表），
		// 推荐服务被推荐组承载，不会因完整列表只含剩余服务而搜不到。
		const matchesQuery = (option: HTMLElement): boolean =>
			!query || (option.dataset.aiServicePresetSearchText?.includes(query) ?? false);
		const showFull = expanded || query.length > 0;
		let total = 0;
		const savedGroup = section.querySelector<HTMLElement>("[data-ai-saved-service-group]");
		let savedMatches = 0;
		savedGroup?.querySelectorAll<HTMLElement>("[data-ai-service-preset-search-text]").forEach((option) => {
			option.hidden = !matchesQuery(option);
			if (!option.hidden) savedMatches += 1;
		});
		if (savedGroup) savedGroup.hidden = savedMatches === 0;
		total += savedMatches;

		for (const group of [recommendedGroup, familyGroup]) {
			let matches = 0;
			group?.querySelectorAll<HTMLElement>("[data-ai-service-preset-search-text]").forEach((option) => {
				const visible = matchesQuery(option);
				option.hidden = !visible;
				if (visible) matches += 1;
			});
			if (group) group.hidden = matches === 0;
			total += matches;
		}

		for (const group of fullGroups) {
			let matches = 0;
			for (const option of group.querySelectorAll<HTMLElement>("[data-ai-service-preset-search-text]")) {
				const visible = showFull && matchesQuery(option);
				option.hidden = !visible;
				if (visible) matches += 1;
			}
			group.hidden = !showFull || matches === 0;
			total += matches;
		}

		if (fullList) {
			fullList.hidden = !showFull;
		}
		if (moreToggle) {
			moreToggle.hidden = Boolean(query);
			moreToggle.setAttribute("aria-expanded", String(expanded));
		}
		if (moreLabel) {
			moreLabel.textContent = expanded ? "收起推荐以外的服务" : fullMoreLabel;
		}
		if (empty) {
			// 只有搜索没有命中才提示空结果；收起 / 展开态不显示。
			empty.hidden = !(query.length > 0 && total === 0);
		}
	};

	moreToggle?.addEventListener("click", () => {
		expanded = !expanded;
		apply();
	});
	search.addEventListener("input", apply);
	apply();
}
