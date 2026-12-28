import type { AiSettingsConfiguration, AiSettingsStore } from "../ai/ai-settings-store";
import { showAiSettingsChoice } from "./ai-settings-dialog-interactions";
import { readConfigurationById } from "./ai-settings-form-draft";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsFormStage,
} from "./ai-settings-state";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

type DraftEditor = {
	draft: ConsoleAiSettingsFormDraft;
	mode: ConsoleAiSettingsFormMode;
	stage: ConsoleAiSettingsFormStage;
	configurationId: string | null;
	modelId: string | null;
};

type RetainedDraft = DraftEditor & {
	apiKey: string;
	configurationBaseline?: string;
	formBaseline?: string;
};

type DraftLifecycle = {
	session?: symbol;
	formBaseline?: string;
	configurationBaseline?: string;
	retained?: RetainedDraft;
};

// Panel markup remounts under the same root. A retained draft is renderer-local
// and cannot outlive that root or become a serialized settings snapshot.
const draftLifecycles = new WeakMap<HTMLElement, DraftLifecycle>();

export function createAiSettingsDraftLifecycle(root: HTMLElement, aiSettingsStore: AiSettingsStore) {
	const state: DraftLifecycle = draftLifecycles.get(root) ?? {};
	draftLifecycles.set(root, state);
	const findDialog = () => root.querySelector<HTMLElement>("[data-ai-settings-dialog]");
	const findApiKeyInput = () => root.querySelector<HTMLInputElement>("[data-ai-credential-input]");

	const startForm = (): void => {
		delete state.formBaseline;
		state.session = Symbol("ai-settings-form");
	};

	const observeForm = (dialog: HTMLElement | null): (() => boolean) => {
		if (dialog && !state.session) state.session = Symbol("ai-settings-form");
		const session = state.session;
		return () => {
			const current = findDialog();
			return Boolean(session && state.session === session && current && dialog
				&& current.dataset.aiSettingsFormMode === dialog.dataset.aiSettingsFormMode
				&& current.dataset.aiEditingConfiguration === dialog.dataset.aiEditingConfiguration
				&& current.dataset.aiEditingModel === dialog.dataset.aiEditingModel);
		};
	};

	const recordInitialDraft = (dialog: HTMLElement | null, readDraft: () => ConsoleAiSettingsFormDraft): void => {
		if (dialog && state.formBaseline === undefined) state.formBaseline = JSON.stringify(readDraft());
	};

	const recordConfiguration = (configuration: AiSettingsConfiguration): void => {
		state.configurationBaseline = JSON.stringify(configuration);
	};

	const assertCurrentConfiguration = (configurationId: string): void => {
		const current = readConfigurationById({ aiSettingsStore, configurationId });
		if (!current || (state.configurationBaseline !== undefined && JSON.stringify(current) !== state.configurationBaseline)) {
			throw new Error("配置冲突：服务或模型已被其他窗口修改或删除，请刷新后重新编辑。草稿仍保留。");
		}
	};

	const requestClose = ({ refreshDraft, readDraft, readStage, close }: {
		refreshDraft: () => void;
		readDraft: () => ConsoleAiSettingsFormDraft;
		readStage: () => ConsoleAiSettingsFormStage;
		close: () => void;
	}): void => {
		if (root.querySelector("[data-ai-settings-choice-dialog]")) return;
		refreshDraft();
		const apiKey = findApiKeyInput()?.value ?? "";
		const dirty = Boolean(apiKey) || (state.formBaseline !== undefined && state.formBaseline !== JSON.stringify(readDraft()));
		if (!dirty) {
			close();
			return;
		}
		void showAiSettingsChoice(root, "保留未保存的修改？", "草稿只保留在当前控制台窗口，关闭窗口后会清除。", [
			{ id: "preserve", label: "保留并关闭", primary: true },
			{ id: "discard", label: "放弃修改" },
			{ id: "continue", label: "继续编辑" },
		]).then((choice) => {
			if (choice === "continue") return;
			if (choice === "preserve") {
				const dialog = findDialog();
				state.retained = {
					draft: structuredClone(readDraft()),
					mode: (dialog?.dataset.aiSettingsFormMode ?? "create") as ConsoleAiSettingsFormMode,
					stage: readStage(),
					configurationId: dialog?.dataset.aiEditingConfiguration ?? null,
					modelId: dialog?.dataset.aiEditingModel ?? null,
					apiKey,
					configurationBaseline: state.configurationBaseline,
					formBaseline: state.formBaseline,
				};
			} else {
				delete state.retained;
			}
			close();
		});
	};

	const resume = ({
		applyDraft,
		setHasDraftApiKey,
		syncMarkup,
		focusFormEntry,
	}: {
		applyDraft: (editor: DraftEditor) => void;
		setHasDraftApiKey: (hasDraftApiKey: boolean) => void;
		syncMarkup: () => void;
		focusFormEntry: () => void;
	}): void => {
		const retained = state.retained;
		if (!retained) return;
		if (retained.configurationId) {
			const current = readConfigurationById({ aiSettingsStore, configurationId: retained.configurationId });
			if (!current || (retained.configurationBaseline && JSON.stringify(current) !== retained.configurationBaseline)) {
				void showAiSettingsChoice(root, "草稿与已保存配置冲突", "服务或模型已在其他窗口修改或删除。请放弃旧草稿后重新打开，避免覆盖新配置。", [
					{ id: "continue", label: "保留草稿" }, { id: "discard", label: "放弃草稿", primary: true },
				]).then((choice) => {
					if (choice === "discard") {
						delete state.retained;
						syncMarkup();
					}
				});
				return;
			}
		}
		state.session = Symbol("ai-settings-resume");
		const { draft, mode, stage, configurationId, modelId } = retained;
		applyDraft({ draft: structuredClone(draft), mode, stage, configurationId, modelId });
		if (retained.configurationBaseline) state.configurationBaseline = retained.configurationBaseline;
		if (retained.formBaseline) state.formBaseline = retained.formBaseline;
		setHasDraftApiKey(Boolean(retained.apiKey));
		delete state.retained;
		syncMarkup();
		const key = findApiKeyInput();
		if (key) {
			key.value = retained.apiKey;
			key.dispatchEvent(new Event("input", { bubbles: true }));
		}
		focusFormEntry();
	};

	const confirmSwitch = (destination: "add" | "edit", openForm: () => void, resumeDraft: () => void): boolean => {
		if (!state.retained) return false;
		const hint = destination === "add"
			? "继续原来的编辑，或放弃草稿后添加模型。"
			: "继续原来的编辑，或放弃草稿后编辑所选模型或服务。";
		void showAiSettingsChoice(root, "已有未保存的草稿", hint, [
			{ id: "resume", label: "继续编辑", primary: true },
			{ id: "discard", label: destination === "add" ? "放弃草稿并添加" : "放弃草稿并切换" },
			{ id: "continue", label: "取消" },
		]).then((choice) => {
			if (choice === "resume") resumeDraft();
			else if (choice === "discard") {
				delete state.retained;
				openForm();
			}
		});
		return true;
	};

	const mountRetainedNotice = (
		dialog: HTMLElement | null,
		resumeDraft: () => void,
		syncMarkup: () => void,
	): void => {
		if (!state.retained || dialog) return;
		const banner = document.createElement("div");
		banner.className = "pet-ai-draft-notice";
		banner.dataset.aiRetainedDraft = "";
		const label = document.createElement("span");
		label.textContent = "有未保存的模型草稿";
		const resume = document.createElement("button");
		resume.type = "button";
		resume.className = PET_CONSOLE_UI_CLASSES.buttonGhost;
		resume.dataset.aiSettingsDraftResume = "";
		resume.textContent = "继续编辑";
		resume.addEventListener("click", resumeDraft);
		const discard = document.createElement("button");
		discard.type = "button";
		discard.className = PET_CONSOLE_UI_CLASSES.buttonGhost;
		discard.dataset.aiSettingsDraftDiscard = "";
		discard.textContent = "放弃草稿";
		discard.addEventListener("click", () => {
			delete state.retained;
			syncMarkup();
		});
		banner.append(label, resume, discard);
		root.querySelector("[data-ai-model-overview]")?.prepend(banner);
	};

	return {
		startForm,
		observeForm,
		recordInitialDraft,
		recordConfiguration,
		assertCurrentConfiguration,
		requestClose,
		resume,
		confirmSwitch,
		mountRetainedNotice,
		clearFormBaseline: () => { delete state.formBaseline; },
		endForm: () => { delete state.session; },
		completeForm: () => {
			delete state.session;
			delete state.retained;
			delete state.formBaseline;
		},
	};
}
