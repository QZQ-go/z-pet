// Metadata only: the reference page must not import the console or its fixtures.
export const CONSOLE_SMOKE_SCENARIOS = [
	{ id: "suite-list", section: "suite", label: "套组长列表", description: "多卡片、长名称、无预览与底部菜单" },
	{ id: "space-management", section: "suite", label: "空间管理", description: "关联 / 已保留 / 待确认行列表、行菜单与错误恢复" },
	{ id: "gallery-assets", section: "gallery", label: "媒体库图片", description: "用户图片与锁定卡片、搜索筛选、图片批量选择" },
	{ id: "gallery-clips", section: "gallery", label: "媒体库短片", description: "共用短片、停用绑定、关联代表图与蓝图选片保存" },
	{ id: "gallery-pages", section: "gallery", label: "媒体库分页", description: "三页用户图片，检查分页控件状态与页码跳转" },
	{ id: "action-templates", section: "action-templates", label: "动作模板素材浏览", description: "跨插槽聚合、长名称、多素材与停用素材预览" },
	{ id: "blueprint-notices", section: "blueprint", label: "蓝图待处理事项", description: "未绑定触发、动作提醒与右下角详情弹层" },
	{ id: "blueprint-pool-large", section: "blueprint", label: "蓝图大型自由活动池", description: "19 个单图动作，其中一项也可点击触发" },
	{ id: "blueprint-pool-materials", section: "blueprint", label: "蓝图自由活动多素材", description: "单个动作组内含 19 张素材" },
	{ id: "blueprint-pool-small", section: "blueprint", label: "蓝图小型自由活动池", description: "两条独立的随机活动分支" },
	{ id: "blueprint-pool-empty", section: "blueprint", label: "蓝图空自由活动池", description: "切换到自由活动查看空画布" },
	{ id: "assistant-skills", section: "assistant-skills", label: "助理 Skill", description: "标题右侧计数、来源开关、导入操作与 39 行长列表" },
	{ id: "ai-empty", section: "ai", label: "AI 空模型池", description: "零模型，从常驻添加入口新建" },
	{ id: "ai-single", section: "ai", label: "AI 单模型", description: "唯一 DeepSeek，可停用、删除和重新添加" },
	{ id: "ai-accounts", section: "ai", label: "AI 同名多账号", description: "相同模型在不同服务账号下独立维护" },
	{ id: "ai-disabled", section: "ai", label: "AI 停用与失败", description: "已添加停用模型、失败记录与未添加候选" },
	{ id: "ai-zero-service", section: "ai", label: "AI 零模型服务", description: "保留服务和凭据的正常空池" },
	{ id: "ai-list", section: "ai", label: "AI 多来源模型池", description: "长名称、已配置与缺少 API Key" },
	{ id: "ai-overview", section: "ai", label: "AI 模型总览", description: "跨服务商搜索、服务商筛选与逐模型操作" },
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
