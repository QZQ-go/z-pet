import { formatSafeAiModelDiscoveryEndpointPath, type AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";
import { getAiConnectionModelMetadata } from "./ai-settings-render-utils";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type AiDefaultModelOptionSource = "enabled" | "remote" | "recommended" | "manual";

export type AiDefaultModelOption = {
	id: string;
	displayName?: string;
	source: AiDefaultModelOptionSource;
};

export type AiDefaultModelOptionGroup = {
	label: string;
	options: readonly AiDefaultModelOption[];
};

function renderAiModelFieldFeedback(message: string | undefined): string {
	return `<small class="pet-ai-config-field-feedback" data-ai-field-feedback="modelId" ${message ? "" : "hidden"}>${escapeHtml(message ?? "")}</small>`;
}

function addDefaultModelOption(
	options: AiDefaultModelOption[],
	seenModelIds: Set<string>,
	option: AiDefaultModelOption,
): void {
	const modelId = option.id.trim();

	if (!modelId || seenModelIds.has(modelId)) {
		return;
	}

	seenModelIds.add(modelId);
	options.push({ ...option, id: modelId });
}

function collectDefaultModelOptions({
	aiSettings,
	aiModelOptions,
	aiModelDiscoveryResult,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
}): Record<AiDefaultModelOptionSource, AiDefaultModelOption[]> {
	const seenModelIds = new Set<string>();
	const options: Record<AiDefaultModelOptionSource, AiDefaultModelOption[]> = {
		enabled: [],
		remote: [],
		recommended: [],
		manual: [],
	};
	const enabledModelIds = aiSettings.modelIds.length > 0
		? aiSettings.modelIds
		: [aiSettings.modelId];

	enabledModelIds.forEach((modelId) => {
		const model = getAiConnectionModelMetadata(aiSettings.models, modelId);
		addDefaultModelOption(options.enabled, seenModelIds, {
			id: modelId,
			displayName: model?.displayName,
			source: "enabled",
		});
	});

	if (aiModelDiscoveryResult?.ok) {
		aiModelDiscoveryResult.models.forEach((model) => {
			addDefaultModelOption(options.remote, seenModelIds, {
				id: model.id,
				displayName: model.displayName,
				source: "remote",
			});
		});
	}

	aiModelOptions.forEach((modelId) => {
		addDefaultModelOption(options.recommended, seenModelIds, {
			id: modelId,
			source: "recommended",
		});
	});

	aiSettings.models
		.filter((model) => model.source === "manual")
		.forEach((model) => {
			addDefaultModelOption(options.manual, seenModelIds, {
				id: model.id,
				displayName: model.displayName,
				source: "manual",
			});
		});

	if (!seenModelIds.has(aiSettings.modelId)) {
		addDefaultModelOption(options.enabled, seenModelIds, {
			id: aiSettings.modelId,
			source: "enabled",
		});
	}

	return options;
}

export function renderDefaultModelOptGroup(
	label: string,
	options: readonly AiDefaultModelOption[],
	currentModelId: string,
): string {
	if (!options.length) {
		return "";
	}

	return `
		<optgroup label="${escapeHtml(label)}">
			${options.map((option) => {
				const escapedModelId = escapeHtml(option.id);
				const displayName = option.displayName
					? `${option.displayName} (${option.id})`
					: option.id;
				return `
					<option value="${escapedModelId}" data-ai-model-source="${escapeHtml(option.source)}" ${option.id === currentModelId ? "selected" : ""}>${escapeHtml(displayName)}</option>
				`;
			}).join("")}
		</optgroup>
	`;
}

function formatDefaultModelOptionLabel(option: AiDefaultModelOption): string {
	return option.displayName
		? `${option.displayName} (${option.id})`
		: option.id;
}

function getCurrentDefaultModelLabel(
	groups: readonly AiDefaultModelOptionGroup[],
	currentModelId: string,
): string {
	for (const group of groups) {
		const option = group.options.find((candidate) => candidate.id === currentModelId);

		if (option) {
			return formatDefaultModelOptionLabel(option);
		}
	}

	return currentModelId;
}

export function renderDefaultModelSelectMenu({
	groups,
	currentModelId,
	ariaLabel,
	menuAttribute,
	optionAttribute,
	prefixLabel,
}: {
	groups: readonly AiDefaultModelOptionGroup[];
	currentModelId: string;
	ariaLabel: string;
	menuAttribute: string;
	optionAttribute: string;
	prefixLabel?: string;
}): string {
	const selectedLabel = getCurrentDefaultModelLabel(groups, currentModelId);
	const triggerLabel = prefixLabel
		? `${prefixLabel} · ${selectedLabel}`
		: selectedLabel;
	const optionMarkup = groups
		.filter((group) => group.options.length > 0)
		.map((group) => `
			<div class="pet-ui-select-menu__group-label" aria-hidden="true">${escapeHtml(group.label)}</div>
			${group.options.map((option) => {
				const escapedModelId = escapeHtml(option.id);
				return `
					<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="${option.id === currentModelId ? "true" : "false"}" data-ai-select-menu-option data-ai-select-menu-value="${escapedModelId}" data-ai-model-source="${escapeHtml(option.source)}" ${optionAttribute}="${escapedModelId}">
						<span>${escapeHtml(formatDefaultModelOptionLabel(option))}</span>
					</button>
				`;
			}).join("")}
		`)
		.join("");

	return `
		<div class="pet-ui-select-menu pet-ui-select-menu--compact pet-ai-config-model-select-menu" ${menuAttribute}>
			<button class="pet-ui-select-menu__trigger" type="button" aria-haspopup="listbox" aria-expanded="false" data-ai-select-menu-trigger>
				<span>${escapeHtml(triggerLabel)}</span>
			</button>
			<div class="pet-ui-select-menu__list" role="listbox" aria-label="${escapeHtml(ariaLabel)}" hidden>
				${optionMarkup}
			</div>
		</div>
	`;
}

export function renderAiDefaultModelSelector({
	aiSettings,
	modelDiscovery,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	modelHintCopy,
	fieldFeedback,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	modelHintCopy: string;
	fieldFeedback?: string;
}): string {
	const escapedCurrentModelId = escapeHtml(aiSettings.modelId);
	const modelOptions = collectDefaultModelOptions({
		aiSettings,
		aiModelOptions,
		aiModelDiscoveryResult,
	});
	const discoveredModels = aiModelDiscoveryResult?.ok
		? aiModelDiscoveryResult.models
		: [];
	const discoveryUnsupported = modelDiscovery?.type === "none";
	const discoveryEndpointPath = aiModelDiscoveryResult
		? aiModelDiscoveryResult.endpointPath
		: formatSafeAiModelDiscoveryEndpointPath(modelDiscovery);
	const discoverySummary = aiModelDiscoveryResult
		? aiModelDiscoveryResult.ok
			? `已发现 ${discoveredModels.length} 个远端模型。`
			: "模型刷新失败，仍可选择推荐模型或手动输入。"
		: discoveryUnsupported
			? (modelDiscovery.reason ?? "当前服务暂不支持自动刷新模型。")
			: "打开选择器时会尝试刷新远端模型，也可以手动刷新。";
	const optionMarkup = [
		renderDefaultModelOptGroup("当前连接模型", modelOptions.enabled, aiSettings.modelId),
		renderDefaultModelOptGroup("远端发现", modelOptions.remote, aiSettings.modelId),
		renderDefaultModelOptGroup("推荐模型", modelOptions.recommended, aiSettings.modelId),
		renderDefaultModelOptGroup("手动模型", modelOptions.manual, aiSettings.modelId),
	].join("");
	const modelOptionGroups: AiDefaultModelOptionGroup[] = [
		{ label: "当前连接模型", options: modelOptions.enabled },
		{ label: "远端发现", options: modelOptions.remote },
		{ label: "推荐模型", options: modelOptions.recommended },
		{ label: "手动模型", options: modelOptions.manual },
	];

	return `
		<div class="pet-ai-config-form-row pet-ai-config-form-row--default-model">
			<span class="pet-ai-config-form-row__label">默认模型 *</span>
			<div class="pet-ai-config-form-row__control pet-ai-config-default-model">
				<input id="console-ai-model" data-ai-setting="modelId" data-ai-credential-ref="${escapeHtml(aiSettings.credentialRef ?? "")}" type="hidden" value="${escapedCurrentModelId}" />
				<div class="pet-ai-config-default-model__selector">
					<select id="console-ai-default-model" class="${PET_CONSOLE_UI_CLASSES.select} pet-ai-config-native-select" data-ai-default-model-select aria-label="默认模型" aria-hidden="true" tabindex="-1">
						${optionMarkup}
					</select>
					${renderDefaultModelSelectMenu({
						groups: modelOptionGroups,
						currentModelId: aiSettings.modelId,
						ariaLabel: "默认模型",
						menuAttribute: "data-ai-default-model-menu",
						optionAttribute: "data-ai-default-model-option",
					})}
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-discovery-refresh ${isDiscoveringAiModels || discoveryUnsupported ? "disabled" : ""}>${isDiscoveringAiModels ? "刷新中…" : discoveryUnsupported ? "手动输入" : "刷新模型"}</button>
				</div>
				<small>${escapeHtml(discoverySummary)}</small>
				${
					discoveryEndpointPath || aiModelDiscoveryResult?.errorKind
						? `
							<details class="pet-ai-config-discovery__diagnostic">
								<summary>刷新诊断</summary>
								${discoveryEndpointPath ? `<small>Endpoint：${escapeHtml(discoveryEndpointPath)}</small>` : ""}
								${aiModelDiscoveryResult?.errorKind ? `<small>Error kind：${escapeHtml(aiModelDiscoveryResult.errorKind)}</small>` : ""}
							</details>
						`
						: ""
				}
				<small>${escapeHtml(modelHintCopy)}</small>
				${renderAiModelFieldFeedback(fieldFeedback)}
				<details class="pet-ai-config-manual-models" data-ai-default-model-manual>
					<summary>手动输入模型 ID</summary>
					<div class="pet-ai-config-model-entry">
						<input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-default-model-manual-input type="text" placeholder="例如：gpt-4o-mini" />
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-default-model-manual-add>使用</button>
					</div>
				</details>
			</div>
		</div>
	`.trim();
}
