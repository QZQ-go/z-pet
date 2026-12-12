export const PET_CONSOLE_SECTIONS = [
	{
		id: "general",
		group: "regular",
		visibleInNavigation: true,
		title: "通用",
		eyebrow: "General",
		summary: "调整快捷键、自由活动与桌面外观。",
	},
	{
		id: "traits",
		group: "regular",
		visibleInNavigation: true,
		title: "桌宠属性",
		eyebrow: "Traits",
		summary: "定义名字、性格与个人偏好。",
	},
	{
		id: "suite",
		group: "regular",
		visibleInNavigation: true,
		title: "桌宠套组",
		eyebrow: "Suite",
		summary: "查看本机套组，并切换当前正在使用的桌宠。",
	},
	{
		id: "ai",
		group: "regular",
		visibleInNavigation: true,
		title: "AI 设置",
		eyebrow: "AI",
		summary: "管理聊天使用的服务与模型。",
	},
	{
		id: "assistant-skills",
		group: "regular",
		visibleInNavigation: true,
		title: "助理 Skill",
		eyebrow: "Skills",
		summary: "管理助理可用的 Agent Skill 来源、导入与启停。",
	},
	{
		id: "action-templates",
		group: "action-editor",
		visibleInNavigation: true,
		title: "动作模板",
		eyebrow: "Action Templates",
		summary: "浏览动作模板目录，试演模板并对照当前套组的使用情况。",
	},
	{
		id: "blueprint",
		group: "action-editor",
		visibleInNavigation: true,
		title: "交互蓝图",
		eyebrow: "Blueprint",
		summary: "查看并试演当前桌宠的触发入口、动作组与回落线路。",
	},
	{
		id: "assets",
		group: "action-editor",
		visibleInNavigation: false,
		title: "动作素材",
		eyebrow: "Assets",
		summary: "给现有动作组添加和管理多张动作素材。",
	},
	{
		id: "action-editor",
		group: "action-editor",
		visibleInNavigation: false,
		title: "动作编辑",
		eyebrow: "Actions",
		summary: "调整动作组行为参数。",
	},
	{
		id: "action-create",
		group: "action-editor",
		visibleInNavigation: false,
		title: "新增动作",
		eyebrow: "Actions / New",
		summary: "为当前桌宠创建一个新的非静息动作组。",
	},
	{
		id: "gallery",
		group: "regular",
		visibleInNavigation: true,
		title: "图片库",
		eyebrow: "Gallery",
		summary: "浏览系统图片，并管理上传图库。",
	},
	{
		id: "advanced",
		group: "maintenance",
		visibleInNavigation: true,
		title: "高级",
		eyebrow: "Advanced",
		summary: "管理性能、备份、诊断、许可与应用更新。",
	},
] as const;

export type PetConsoleSection = (typeof PET_CONSOLE_SECTIONS)[number]["id"];
type PetConsoleSectionGroup = (typeof PET_CONSOLE_SECTIONS)[number]["group"];

export const PET_CONSOLE_NAV_SECTIONS = PET_CONSOLE_SECTIONS.filter(
	(section) => section.visibleInNavigation,
);

export const PET_CONSOLE_NAV_GROUPS: readonly {
	id: PetConsoleSectionGroup;
	title: string;
}[] = [
	{ id: "regular", title: "常规" },
	{ id: "action-editor", title: "动作创作" },
	{ id: "maintenance", title: "维护" },
];

const PET_CONSOLE_ACTION_AUTHORING_SECTIONS: readonly PetConsoleSection[] = [
	"blueprint",
	"assets",
	"action-editor",
	"action-create",
];

export function isConsoleNavigationSectionActive(
	activeSection: PetConsoleSection,
	navigationSection: PetConsoleSection,
): boolean {
	return (
		activeSection === navigationSection ||
		(navigationSection === "blueprint" &&
			PET_CONSOLE_ACTION_AUTHORING_SECTIONS.includes(activeSection))
	);
}

export function isPetConsoleSection(
	value: string | undefined,
): value is PetConsoleSection {
	return PET_CONSOLE_SECTIONS.some((section) => section.id === value);
}

export function getPetConsoleSectionMeta(sectionId: PetConsoleSection): (typeof PET_CONSOLE_SECTIONS)[number] {
	return (
		PET_CONSOLE_SECTIONS.find((section) => section.id === sectionId) ??
		PET_CONSOLE_SECTIONS[0]
	);
}
