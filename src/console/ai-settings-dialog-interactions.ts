import type { AiCredentialStore } from "../ai/ai-credential-store";
import { getCredentialPolicyForSnapshot } from "./ai-settings-form-draft";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

type AiSettingsDialogOrigin = {
	attributes: [string, string][];
	scrollTop: number;
};
const aiSettingsDialogOrigins = new WeakMap<HTMLElement, AiSettingsDialogOrigin>();

export function createAiSettingsDialogFocus(root: HTMLElement) {
	const remember = (trigger: HTMLElement): void => {
		const actualTrigger = trigger.hidden
			? root.querySelector<HTMLElement>("[data-ai-add-model], [data-ai-settings-form-open]") ?? trigger
			: trigger;
		aiSettingsDialogOrigins.set(root, {
			attributes: Array.from(actualTrigger.attributes)
				.filter((attribute) => attribute.name.startsWith("data-"))
				.map((attribute) => [attribute.name, attribute.value]),
			scrollTop: root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop ?? 0,
		});
	};

	const restore = (): boolean => {
		const origin = aiSettingsDialogOrigins.get(root);
		if (!origin) return false;
		const trigger = Array.from(root.querySelectorAll<HTMLElement>("button, [role=button]"))
			.find((element) => !element.matches(":disabled, [hidden]")
				&& origin.attributes.every(([name, value]) => element.getAttribute(name) === value))
			?? root.querySelector<HTMLElement>("[data-ai-model-action]:not(:disabled), [data-ai-add-model], [data-ai-settings-form-open]");
		const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
		if (main) main.scrollTop = origin.scrollTop;
		trigger?.focus({ preventScroll: true });
		aiSettingsDialogOrigins.delete(root);
		return true;
	};
	return { remember, restore, hasOrigin: () => aiSettingsDialogOrigins.has(root) };
}

export function remountAiSettingsDialogView(
	root: HTMLElement,
	syncMarkup: () => void,
	credentialStorageNoticeText?: string,
): void {
	const mainScrollTop = root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop;
	const activeElement = document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
		? document.activeElement : null;
	const activeAttributes = Array.from(activeElement?.attributes ?? []).filter((attribute) => attribute.name.startsWith("data-"));
	const dialogBody = root.querySelector<HTMLElement>(
		"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
	);
	const scrollTop = dialogBody?.scrollTop;
	const scrollLeft = dialogBody?.scrollLeft;
	const advancedOpen = root.querySelector<HTMLDetailsElement>("[data-ai-settings-advanced-section]")?.open;
	const modelManagementOpen = root.querySelector<HTMLDetailsElement>("details[data-ai-model-management-section]")?.open;
	const focusedTrigger = root.querySelector<HTMLElement>("[data-select-menu-trigger]:focus, [data-ai-select-menu-trigger]:focus");
	const focusedTriggerId = focusedTrigger?.id;
	// Keep an unsaved key only in the input across model/discovery redraws.
	// It must never become part of the serializable settings draft or markup.
	const draftApiKey = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")?.value;

	syncMarkup();
	const nextMain = root.querySelector<HTMLElement>("[data-console-main-scroll]");
	if (nextMain && mainScrollTop !== undefined) nextMain.scrollTop = mainScrollTop;
	const nextAdvanced = root.querySelector<HTMLDetailsElement>("[data-ai-settings-advanced-section]");
	if (nextAdvanced && advancedOpen !== undefined) {
		nextAdvanced.open = advancedOpen;
	}
	const nextModelManagement = root.querySelector<HTMLDetailsElement>("details[data-ai-model-management-section]");
	if (nextModelManagement && modelManagementOpen !== undefined) {
		nextModelManagement.open = modelManagementOpen;
	}
	const nextCredentialStorageNotice = root.querySelector<HTMLElement>("[data-ai-credential-storage-notice-text]");
	if (nextCredentialStorageNotice && credentialStorageNoticeText !== undefined) {
		nextCredentialStorageNotice.textContent = credentialStorageNoticeText;
	}
	if (activeAttributes.length > 0) {
		Array.from(root.querySelectorAll<HTMLElement>("button, input, textarea, select"))
			.find((element) => activeAttributes.every((attribute) => element.getAttribute(attribute.name) === attribute.value))
			?.focus({ preventScroll: true });
	}

	const nextApiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
	if (nextApiKeyInput && draftApiKey !== undefined) {
		nextApiKeyInput.value = draftApiKey;
	}
	if (focusedTriggerId) {
		// 触发器 id 可能包含模型 ID 带来的任意字符（如 `openai/gpt-5.5`），
		// 不能拼进 CSS 选择器；按 id 属性逐个比对。
		Array.from(root.querySelectorAll<HTMLElement>("[data-select-menu-trigger][id], [data-ai-select-menu-trigger][id]"))
			.find((element) => element.id === focusedTriggerId)
			?.focus({ preventScroll: true });
	}

	if (scrollTop === undefined || scrollLeft === undefined) {
		return;
	}

	const nextDialogBody = root.querySelector<HTMLElement>(
		"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
	);
	if (!nextDialogBody) {
		return;
	}

	nextDialogBody.scrollTop = scrollTop;
	nextDialogBody.scrollLeft = scrollLeft;
}

export function focusAiSettingsFormEntry(
	root: HTMLElement,
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft,
	aiCredentialStore: AiCredentialStore,
): void {
	// 折叠分组里的控件拿不到焦点：跳过后继续找下一个落点，避免焦点留在 body 上。
	const revealed = <T extends HTMLElement>(element: T | null): T | null =>
		element?.closest("details:not([open])") ? null : element;
	const credentialInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
	const missingRequiredCredential = getCredentialPolicyForSnapshot(aiSettingsFormDraft) === "required"
		&& aiCredentialStore.getCredentialStatus(aiSettingsFormDraft.credentialRef ?? aiSettingsFormDraft.providerId, aiSettingsFormDraft.providerId).status === "missing";
	const target = revealed(root.querySelector<HTMLElement>("[data-ai-service-preset-search]"))
		?? revealed(root.querySelector<HTMLElement>('[data-ai-settings-form-mode="edit-model"] [data-ai-model-display-name]'))
		?? (missingRequiredCredential ? revealed(credentialInput) : null)
		?? revealed(root.querySelector<HTMLElement>('[data-ai-setting="serviceName"]:not([type="hidden"])'))
		?? revealed(root.querySelector<HTMLElement>("[data-ai-model-sources] input, [data-ai-model-list-input]"))
		?? revealed(root.querySelector<HTMLElement>('[data-ai-settings-dialog] [role="dialog"] button'));
	target?.focus();
}

export function mountAiSettingsFormKeyboard(
	root: HTMLElement,
	closeSettingsForm: (source?: Element | null) => void,
	signal?: AbortSignal,
): void {
	window.addEventListener("keydown", (event) => {
		if (event.key !== "Tab") return;
		const dialog = root.querySelector<HTMLElement>('[data-ai-settings-dialog] [role="dialog"]');
		if (!dialog) return;
		const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
			'button, input, select, textarea, summary, a[href], [tabindex="0"]',
		)).filter((element) => element.tabIndex >= 0 && !element.matches(":disabled, [aria-hidden=true]") && element.getClientRects().length > 0);
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (!first || !last) return;
		if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
			event.preventDefault();
			first.focus();
		}
	}, { signal });

	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || !root.querySelector("[data-ai-settings-dialog]")) {
				return;
			}

			event.preventDefault();
			closeSettingsForm(event.target instanceof Element ? event.target : null);
		},
		{ signal },
	);
}

export function showAiSettingsChoice(root: HTMLElement, title: string, message: string, choices: readonly { id: string; label: string; primary?: boolean }[]): Promise<string> {
	return new Promise((resolve) => {
		const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const modal = document.createElement("div");
		modal.className = "pet-ui-modal pet-ai-choice-modal";
		modal.dataset.aiSettingsChoiceDialog = "";
		const scrim = document.createElement("div");
		scrim.className = "pet-ui-modal__scrim pet-ai-choice-modal__scrim";
		const panel = document.createElement("section");
		panel.className = "pet-ui-dialog pet-ai-choice-dialog";
		panel.setAttribute("role", "alertdialog");
		panel.setAttribute("aria-modal", "true");
		panel.setAttribute("aria-label", title);
		panel.tabIndex = -1;
		const copy = document.createElement("div");
		copy.className = "pet-ui-dialog__copy";
		const heading = document.createElement("h3");
		heading.className = "pet-ui-dialog__title";
		heading.textContent = title;
		copy.append(heading);
		const body = document.createElement("p");
		body.className = "pet-ui-dialog__body";
		body.textContent = message;
		const actions = document.createElement("div");
		actions.className = "pet-ui-dialog__actions";
		const cancelChoice = choices.some((choice) => choice.id === "continue") ? "continue" : null;
		const finish = (id: string): void => { modal.remove(); origin?.focus(); resolve(id); };
		choices.forEach((choice) => {
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = choice.label;
			button.dataset.aiSettingsChoice = choice.id;
			if (choice.id === "delete") button.dataset.aiModelDeleteConfirm = "";
			button.className = choice.primary ? PET_CONSOLE_UI_CLASSES.buttonPrimary : PET_CONSOLE_UI_CLASSES.buttonGhost;
			button.addEventListener("click", () => finish(choice.id));
			actions.append(button);
		});
		if (cancelChoice) scrim.addEventListener("click", () => finish(cancelChoice));
		panel.append(copy, body, actions);
		modal.append(scrim, panel);
		modal.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && cancelChoice) { event.preventDefault(); event.stopPropagation(); finish(cancelChoice); }
			if (event.key !== "Tab") return;
			const buttons = Array.from(actions.querySelectorAll("button"));
			const first = buttons[0];
			const last = buttons[buttons.length - 1];
			if (!first || !last) return;
			if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); }
			else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) { event.preventDefault(); first.focus(); }
		});
		root.append(modal);
		panel.focus();
	});
}
