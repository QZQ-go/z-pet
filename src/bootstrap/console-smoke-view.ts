import type { CompanionMemoryClient, CompanionMemorySnapshot } from "../assistant/companion-memory";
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
	// Explicit isolated fixture for visual QA of the real editor; never a browser fallback.
  let memory: CompanionMemorySnapshot | undefined;
  let previous = '';
  const memoryClient: CompanionMemoryClient | undefined = url.searchParams.get('memory') === 'fixture' ? {
    async read({ suiteId }) { return memory ??= { suiteId, content: '# 长期约定\n\n- 周末一起读书。', revision: 1, lastChangeId: 'fixture-1', used: 18, limit: 4000, canUndo: false, initialized: true }; },
    async write({ suiteId, content, expectedRevision }) {
      const current = await this.read({ suiteId });
      if (current.revision !== expectedRevision) throw Error('memory-revision-conflict');
      if (current.content === content) return current;
      previous = current.content;
      return memory = { ...current, content, revision: current.revision + 1, lastChangeId: `fixture-${current.revision + 1}`, used: Array.from(content).length, canUndo: true };
    },
    async undo({ suiteId, expectedRevision, lastChangeId }) {
      const current = await this.read({ suiteId });
      if (current.revision !== expectedRevision || current.lastChangeId !== lastChangeId || !current.canUndo) throw Error('memory-revision-conflict');
      return memory = { ...current, content: previous, revision: current.revision + 1, used: Array.from(previous).length, canUndo: false };
    },
  } : undefined;
  const cleanup = await mountPetConsoleApp(root, { ...fixtures, memoryClient });
	// Enter through production controls so initial focus and close behavior match.
	if (url.searchParams.get("section") === "ai") {
		// 「AI 模型管理」经管理窗口标题栏的「添加模型」进入连续添加流程，再复用已保存服务。
		if (scenario?.id === "ai-models") {
			root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="connections"]')?.click();
			root.querySelector<HTMLButtonElement>("[data-ai-services-add-model]")?.click();
		}
		const selectedId = fixtures.aiSettingsStore.getLastUsedModel()?.configurationId;
		if (scenario?.id === "ai-models" && selectedId) {
			Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-saved-service-choose]"))
				.find((button) => button.dataset.aiSavedServiceChoose === selectedId)?.click();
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
