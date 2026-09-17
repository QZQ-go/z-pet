import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import type { PetMode } from "../runtime/pet-state";

export type PetContextMenuSurface = "desktop" | "chatDocked";

export type PetContextMenuActionId =
	| "open-chat"
	| "open-story"
	| "close-chat"
	| "open-settings"
	| "toggle-working"
	| "toggle-low-power"
	| "resize"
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
	checkable?: boolean;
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
				id: "open-settings",
				desktopLabel: "打开控制台",
				chatDockedLabel: "打开控制台",
				surfaces: ["desktop", "chatDocked"],
			},
			{
				id: "toggle-working",
				desktopLabel: "工作模式",
				surfaces: ["desktop"],
				checkable: true,
			},
			{
				id: "toggle-low-power",
				desktopLabel: "省电模式",
				surfaces: ["desktop"],
				checkable: true,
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
		mode?: PetMode;
		performancePowerMode?: PetPerformancePowerMode;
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
				if (surface === "chatDocked") {
					if (action.id === "hide-pet" && options.chatPresenceFolded) {
						return [];
					}
					if (action.id === "show-pet" && !options.chatPresenceFolded) {
						return [];
					}
				}

				const label = surface === "desktop"
					&& action.id === "toggle-working"
					&& options.mode === "working"
					? "闲置模式"
					: surface === "chatDocked"
						? action.chatDockedLabel
						: action.desktopLabel;
				if (!label) {
					return [];
				}

				return [{
					id: action.id,
					label,
					destructive: action.destructive,
					checked: action.checkable
						? action.id === "toggle-working"
							? options.mode === "working"
							: options.performancePowerMode === "low-power"
						: undefined,
				}];
			}),
		}))
		.filter((group) => group.actions.length > 0);
}
