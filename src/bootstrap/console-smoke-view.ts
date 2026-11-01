import { mountPetConsoleApp } from "../console/app";
import { createConsoleSmokeFixtures } from "./console-smoke-fixtures";
import { getConsoleSmokeScenario } from "./console-smoke-scenarios";

export async function mountConsoleSmokeView(root: HTMLElement): Promise<() => void> {
	const url = new URL(window.location.href);
	const scenario = getConsoleSmokeScenario(url.searchParams.get("scenario"));
	if (scenario && !url.searchParams.has("section")) {
		url.searchParams.set("section", scenario.section);
		window.history.replaceState(window.history.state, "", url);
	}
	const fixtures = await createConsoleSmokeFixtures(scenario?.id, url.searchParams.get("theme") === "dark");
	const cleanup = await mountPetConsoleApp(root, fixtures);
	// Enter through production controls so initial focus and close behavior match.
	if (url.searchParams.get("section") === "ai") {
		if (scenario?.id === "ai-models") {
			root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="connections"]')?.click();
		}
		const selectedId = fixtures.aiSettingsStore.getLastUsedModel()?.configurationId;
		const action = scenario?.id === "ai-models" ? "data-ai-configuration-add-model" : null;
		if (action && selectedId) {
			Array.from(root.querySelectorAll<HTMLButtonElement>(`[${action}]`))
				.find((button) => button.getAttribute(action) === selectedId)?.click();
		}
		if (scenario?.id === "ai-edit") Array.from(root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="edit"]')).find((button) => button.dataset.configurationId === selectedId)?.click();
	}
	if (scenario?.id === "space-management") {
		root.querySelector<HTMLButtonElement>("[data-space-management-open]")?.click();
	}
	const sidebar = url.searchParams.get("sidebar");
	const toggle = root.querySelector<HTMLButtonElement>("[data-console-sidebar-toggle]");
	if (!root.querySelector('[role="dialog"]') && (sidebar === "expanded" || sidebar === "collapsed") && toggle
		&& (toggle.getAttribute("aria-expanded") === "true") !== (sidebar === "expanded")) {
		toggle.click();
	}
	return cleanup;
}
