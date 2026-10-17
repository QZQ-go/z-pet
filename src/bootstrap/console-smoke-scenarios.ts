// Metadata only: the reference page must not import the console or its fixtures.
export const CONSOLE_SMOKE_SCENARIOS = [
	{ id: "suite-list", section: "suite", label: "套组长列表", description: "多卡片、长名称、无预览与底部菜单" },
	{ id: "gallery-assets", section: "gallery", label: "图库资产", description: "用户 / 系统 / 锁定卡片、搜索与来源筛选、批量选择" },
	{ id: "gallery-pages", section: "gallery", label: "图库分页", description: "三页用户资产，检查分页控件状态与页码跳转" },
	{ id: "action-templates", section: "action-templates", label: "动作模板素材浏览", description: "跨插槽聚合、长名称、多素材与停用素材预览" },
	{ id: "ai-empty", section: "ai", label: "AI 空列表", description: "未添加连接，从空状态新建" },
	{ id: "ai-list", section: "ai", label: "AI 多连接", description: "长名称、已配置与缺少密钥" },
	{ id: "ai-overview", section: "ai", label: "AI 模型总览", description: "跨连接搜索、供应商筛选与逐模型操作" },
	{ id: "ai-edit", section: "ai", label: "AI 编辑窗口", description: "直接打开连接表单，检查滚动与关闭焦点" },
	{ id: "ai-models", section: "ai", label: "AI 模型管理", description: "长模型名、列表滚动、手动添加与刷新模型" },
] as const;

export type ConsoleSmokeScenarioId = typeof CONSOLE_SMOKE_SCENARIOS[number]["id"];

export function getConsoleSmokeScenario(id: string | null) {
	return CONSOLE_SMOKE_SCENARIOS.find((scenario) => scenario.id === id);
}

export function consoleSmokeScenarioHref(id: ConsoleSmokeScenarioId): string {
	return `?view=console-smoke&scenario=${id}`;
}
