import type { AiConnectionModel } from "../ai/ai-settings-store";
import type { AiDiscoveredModel } from "../ai/ai-model-discovery";
import {
	isAiApiFormat,
	parseAiModelListInput,
} from "./ai-settings-form-draft";

export interface AiSettingsModelManagerController {
	mergeDiscoveredModels: (models: readonly AiDiscoveredModel[], lastSeenAt?: string) => void;
	ensureModelMetadata: (
		modelId: string,
		metadata?: Partial<AiConnectionModel>,
	) => void;
	disableModelMetadata: (modelId: string) => void;
	updateModelApiFormat: (modelId: string, apiFormat: string) => void;
	addDraftModels: (rawValue: string) => boolean;
	syncSelectedModel: (
		modelId: string,
		checked: boolean,
		source: AiConnectionModel["source"],
	) => boolean;
	selectDefaultModel: (
		modelId: string,
		source: AiConnectionModel["source"],
	) => boolean;
	getSelectedDefaultModelSource: () => AiConnectionModel["source"];
}

export function createAiSettingsModelManagerController({
	getModelInput,
	getDefaultModelSelect,
	getModelItems,
	setModelItems,
	getModelMetadata,
	setModelMetadata,
	updateFormDraft,
}: {
	getModelInput: () => HTMLInputElement | null;
	getDefaultModelSelect: () => HTMLSelectElement | null;
	getModelItems: () => string[];
	setModelItems: (modelItems: string[]) => void;
	getModelMetadata: () => AiConnectionModel[];
	setModelMetadata: (modelMetadata: AiConnectionModel[]) => void;
	updateFormDraft: () => void;
}): AiSettingsModelManagerController {
	const ensureModelMetadata = (
		modelId: string,
		metadata: Partial<AiConnectionModel> = {},
	): void => {
		const trimmedModelId = modelId.trim();

		if (!trimmedModelId) {
			return;
		}

		const modelMetadata = getModelMetadata();
		const existingIndex = modelMetadata.findIndex(
			(model) => model.id === trimmedModelId,
		);
		const nextModel: AiConnectionModel = {
			id: trimmedModelId,
			enabled: true,
			added: metadata.added ?? metadata.enabled !== false,
			source: metadata.source ?? "manual",
			...metadata,
		};

		if (existingIndex >= 0) {
			const existingModel = modelMetadata[existingIndex];
			setModelMetadata(
				modelMetadata.map((model, index) =>
					index === existingIndex
						? {
								...existingModel,
								...nextModel,
								added: metadata.added ?? existingModel.added ?? nextModel.enabled,
								source:
									nextModel.source === "legacy" &&
									existingModel.source !== "legacy"
										? existingModel.source
										: nextModel.source,
							}
						: model,
				),
			);
			return;
		}

		setModelMetadata([...modelMetadata, nextModel]);
	};

	const disableModelMetadata = (modelId: string): void => {
		setModelMetadata(
			getModelMetadata().map((model) =>
				model.id === modelId ? { ...model, enabled: false, added: false } : model,
			),
		);
	};

	const mergeDiscoveredModels = (models: readonly AiDiscoveredModel[], lastSeenAt?: string): void => {
		const byId = new Map(getModelMetadata().map((model) => [model.id, model]));
		for (const model of models) {
			if (!model.id) continue;
			const existing = byId.get(model.id);
			const member = existing?.added ?? existing?.enabled ?? false;
			// Members may have user edits, including explicit false capabilities. Discovery
			// fills their unknown fields; candidates track the latest reported values.
			const primary = member ? existing : model;
			const fallback = member ? model : existing;
			byId.set(model.id, {
				...existing,
				id: model.id,
				source: "remote",
				enabled: existing?.enabled ?? false,
				added: member,
				displayName: primary?.displayName ?? fallback?.displayName,
				supportsToolCalls: primary?.supportsToolCalls ?? fallback?.supportsToolCalls,
				supportsVision: primary?.supportsVision ?? fallback?.supportsVision,
				contextWindowTokens: primary?.contextWindowTokens ?? fallback?.contextWindowTokens,
				maxOutputTokens: primary?.maxOutputTokens ?? fallback?.maxOutputTokens,
				lastSeenAt: lastSeenAt ?? existing?.lastSeenAt,
			});
		}
		setModelMetadata([...byId.values()]);
	};

	const updateModelApiFormat = (modelId: string, apiFormat: string): void => {
		const trimmedModelId = modelId.trim();

		if (!trimmedModelId) {
			return;
		}

		const format = isAiApiFormat(apiFormat) ? apiFormat : undefined;
		if (getModelMetadata().some((model) => model.id === trimmedModelId)) {
			setModelMetadata(getModelMetadata().map((model) => model.id === trimmedModelId ? { ...model, apiFormat: format } : model));
		} else ensureModelMetadata(trimmedModelId, { apiFormat: format });
	};

	const addDraftModels = (rawValue: string): boolean => {
		const incomingModelIds = parseAiModelListInput(rawValue).filter((id) => !getModelMetadata().some((model) => model.id === id && (model.added ?? model.enabled)));
		const modelInput = getModelInput();

		if (!incomingModelIds.length || !modelInput) {
			return false;
		}

		const previousModelCount = getModelItems().length;
		let nextModelItems = [...getModelItems()];
		incomingModelIds.forEach((modelId) => {
			if (!nextModelItems.includes(modelId)) {
				nextModelItems.push(modelId);
			}
			ensureModelMetadata(modelId, { source: "manual", enabled: true, added: true });
		});

		if (!modelInput.value.trim()) {
			modelInput.value = nextModelItems[0] ?? incomingModelIds[0] ?? "";
		}

		setModelItems(nextModelItems);
		updateFormDraft();
		return nextModelItems.length !== previousModelCount;
	};

	const syncSelectedModel = (
		modelId: string,
		checked: boolean,
		source: AiConnectionModel["source"],
	): boolean => {
		const modelInput = getModelInput();

		if (!modelInput || !modelId) {
			return false;
		}

		if (checked) {
			const nextModelItems = getModelItems().includes(modelId)
				? getModelItems()
				: [...getModelItems(), modelId];
			setModelItems(nextModelItems);
			ensureModelMetadata(modelId, { source, enabled: true, added: true });

			if (!modelInput.value.trim()) {
				modelInput.value = modelId;
			}

			updateFormDraft();
			return true;
		}

		if (!getModelItems().includes(modelId)) {
			return false;
		}

		const nextModelItems = getModelItems().filter(
			(candidate) => candidate !== modelId,
		);
		setModelItems(nextModelItems);
		disableModelMetadata(modelId);

		if (modelInput.value === modelId) {
			modelInput.value = nextModelItems[0] ?? "";
		}

		updateFormDraft();
		return true;
	};

	const selectDefaultModel = (
		modelId: string,
		source: AiConnectionModel["source"],
	): boolean => {
		const modelInput = getModelInput();

		if (!modelInput) {
			return false;
		}

		const trimmedModelId = modelId.trim();
		if (!trimmedModelId) {
			return false;
		}

		if (!getModelItems().includes(trimmedModelId)) {
			setModelItems([...getModelItems(), trimmedModelId]);
		}
		ensureModelMetadata(trimmedModelId, { source, enabled: true, added: true });
		modelInput.value = trimmedModelId;
		updateFormDraft();
		return true;
	};

	const getSelectedDefaultModelSource = (): AiConnectionModel["source"] => {
		const selectedOption = getDefaultModelSelect()?.selectedOptions[0];
		const source = selectedOption?.dataset.aiModelSource;

		return source === "remote" ||
			source === "recommended" ||
			source === "manual"
			? source
			: "manual";
	};

	return {
		ensureModelMetadata,
		mergeDiscoveredModels,
		disableModelMetadata,
		updateModelApiFormat,
		addDraftModels,
		syncSelectedModel,
		selectDefaultModel,
		getSelectedDefaultModelSource,
	};
}
