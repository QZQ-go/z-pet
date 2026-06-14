import type { AiConnectionModel } from "../ai/ai-settings-store";
import {
	isAiApiFormat,
	parseAiModelListInput,
} from "./ai-settings-form-draft";

export interface AiSettingsModelManagerController {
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
								enabled: existingModel.enabled || nextModel.enabled,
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
				model.id === modelId ? { ...model, enabled: false } : model,
			),
		);
	};

	const updateModelApiFormat = (modelId: string, apiFormat: string): void => {
		const trimmedModelId = modelId.trim();

		if (!trimmedModelId) {
			return;
		}

		ensureModelMetadata(trimmedModelId, {
			enabled: true,
			source: "manual",
			apiFormat: isAiApiFormat(apiFormat) ? apiFormat : undefined,
		});
	};

	const addDraftModels = (rawValue: string): boolean => {
		const incomingModelIds = parseAiModelListInput(rawValue);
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
			ensureModelMetadata(modelId, { source: "manual", enabled: true });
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
			ensureModelMetadata(modelId, { source, enabled: true });

			if (!modelInput.value.trim()) {
				modelInput.value = modelId;
			}

			updateFormDraft();
			return true;
		}

		if (!getModelItems().includes(modelId) || getModelItems().length <= 1) {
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
		ensureModelMetadata(trimmedModelId, { source, enabled: true });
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
		disableModelMetadata,
		updateModelApiFormat,
		addDraftModels,
		syncSelectedModel,
		selectDefaultModel,
		getSelectedDefaultModelSource,
	};
}
