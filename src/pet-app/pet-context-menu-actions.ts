import { PET_STORY_FEATURE_ENABLED } from "../story/pet-story-feature";

export type PetContextMenuSurface = "desktop" | "chatDocked";

export type PetContextMenuActionId =
	| "open-chat"
	| "open-story"
	| "close-chat"
	| "open-settings"
	| "resize"
	| "adjust-chat-stage"
	| "hide-pet"
	| "show-pet"
	| "close-window";

export interface PetContextMenuAction {
	id: PetContextMenuActionId;
	label: string;
	destructive?: boolean;
	checked?: boolean;
}

export interface PetContextMenuGroup {
	label: string;
	kind?: "danger";
	actions: PetContextMenuAction[];
}

interface BasePetContextMenuAction {
	id: PetContextMenuActionId;
	desktopLabel?: string;
	chatDockedLabel?: string;
	surfaces: readonly PetContextMenuSurface[];
	destructive?: boolean;
}

interface BasePetContextMenuGroup {
	label: string;
	kind?: "danger";
	actions: readonly BasePetContextMenuAction[];
}

const baseGroups: readonly BasePetContextMenuGroup[] = [
	{
		label: "Chat",
		actions: [
			{
				id: "open-chat",
				desktopLabel: "打开聊天窗口",
				surfaces: ["desktop"],
			},
			{
				id: "open-story",
				desktopLabel: "异闻簿",
				chatDockedLabel: "异闻簿",
				surfaces: ["desktop", "chatDocked"],
			},
			{
				id: "close-chat",
				chatDockedLabel: "关闭聊天",
				surfaces: ["chatDocked"],
			},
		],
	},
	{
		label: "Pet settings",
		actions: [
			{
				id: "adjust-chat-stage",
				chatDockedLabel: "调整聊天舞台",
				surfaces: ["chatDocked"],
			},
			{
				id: "open-settings",
				desktopLabel: "打开控制台",
				chatDockedLabel: "打开控制台",
				surfaces: ["desktop", "chatDocked"],
			},
			{
				id: "resize",
				desktopLabel: "调整大小",
				surfaces: ["desktop"],
			},
		],
	},
	{
		label: "Session exit",
		kind: "danger",
		actions: [
			{
				id: "hide-pet",
				desktopLabel: "隐藏桌宠",
				chatDockedLabel: "折叠桌宠",
				surfaces: ["desktop", "chatDocked"],
			},
			{
				id: "show-pet",
				chatDockedLabel: "展开桌宠",
				surfaces: ["chatDocked"],
			},
			{
				id: "close-window",
				desktopLabel: "关闭桌宠",
				chatDockedLabel: "关闭桌宠",
				surfaces: ["desktop", "chatDocked"],
				destructive: true,
			},
		],
	},
];

export function getPetContextMenuGroups(
	surface: PetContextMenuSurface,
	options: {
		chatPresenceFolded?: boolean;
		canAdjustStage?: boolean;
	} = {},
): PetContextMenuGroup[] {
	return baseGroups
		.map((group) => ({
			label: group.label,
			kind: group.kind,
			actions: group.actions.flatMap((action) => {
				if (!action.surfaces.includes(surface)) {
					return [];
				}
				// ZP-2026-0099：异闻簿产品线冻结，菜单入口整体下线。
				if (action.id === "open-story" && !PET_STORY_FEATURE_ENABLED) {
					return [];
				}
				if (surface === "chatDocked") {
					if (action.id === "adjust-chat-stage" && options.canAdjustStage === false) return [];
					if (action.id === "hide-pet" && options.chatPresenceFolded) {
						return [];
					}
					if (action.id === "show-pet" && !options.chatPresenceFolded) {
						return [];
					}
				}

				const label = surface === "chatDocked"
					? action.chatDockedLabel
					: action.desktopLabel;
				if (!label) {
					return [];
				}

				return [{
					id: action.id,
					label,
					destructive: action.destructive,
				}];
			}),
		}))
		.filter((group) => group.actions.length > 0);
}
