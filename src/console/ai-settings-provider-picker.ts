import { listAiServicePresets } from "../ai/ai-service-preset-catalog";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

const LOCAL_PRESET_IDS = new Set(["ollama", "lm-studio", "llama-cpp", "vllm"]);

export function renderAiServicePresetChooser(): string {
	const presets = listAiServicePresets();
	const groups = [
		{ label: "云端服务", presets: presets.filter((preset) => !LOCAL_PRESET_IDS.has(preset.id) && preset.id !== "custom-openai-compatible") },
		{ label: "本地模型", presets: presets.filter((preset) => LOCAL_PRESET_IDS.has(preset.id)) },
		{ label: "自定义服务", presets: presets.filter((preset) => preset.id === "custom-openai-compatible") },
	];
	return `
		<section class="pet-ai-provider-picker" data-ai-service-preset-chooser>
			<input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="search" data-ai-service-preset-search aria-label="搜索服务商" placeholder="搜索服务商…" autocomplete="off" />
			${groups.map((group) => `
				<section class="pet-ai-provider-picker__group" data-ai-service-preset-group aria-label="${group.label}">
					<h4>${group.label}</h4>
					<div class="pet-ai-service-preset-grid">
						${group.presets.map((preset) => `
							<button class="pet-ai-service-preset-card" type="button" data-ai-service-preset-choose="${escapeHtml(preset.id)}" data-ai-service-preset-search-text="${escapeHtml(`${preset.id} ${preset.displayName} ${group.label}`.toLowerCase())}">
								<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(preset.displayName.slice(0, 1).toUpperCase())}</span>
								<span>${escapeHtml(preset.displayName)}</span>
								<span class="pet-ai-service-preset-card__arrow" aria-hidden="true">›</span>
							</button>
						`).join("")}
					</div>
				</section>
			`).join("")}
			<p class="pet-ui-empty" data-ai-service-preset-no-results role="status" hidden>没有匹配的服务商，试试其他名称。</p>
		</section>
	`;
}

export function mountAiServicePresetSearch(root: HTMLElement): void {
	const search = root.querySelector<HTMLInputElement>("[data-ai-service-preset-search]");
	const groups = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-service-preset-group]"));
	const empty = root.querySelector<HTMLElement>("[data-ai-service-preset-no-results]");
	search?.addEventListener("input", () => {
		const query = search.value.trim().toLowerCase();
		let total = 0;
		for (const group of groups) {
			let matches = 0;
			for (const option of group.querySelectorAll<HTMLElement>("[data-ai-service-preset-search-text]")) {
				option.hidden = !option.dataset.aiServicePresetSearchText?.includes(query);
				if (!option.hidden) matches += 1;
			}
			group.hidden = matches === 0;
			total += matches;
		}
		if (empty) empty.hidden = total > 0;
	});
}
