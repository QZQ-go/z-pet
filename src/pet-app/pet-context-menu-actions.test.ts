import { describe, expect, it } from "vitest";

import { getPetContextMenuGroups } from "./pet-context-menu-actions";

function flattenLabels(
	surface: Parameters<typeof getPetContextMenuGroups>[0],
	options?: Parameters<typeof getPetContextMenuGroups>[1],
) {
	return getPetContextMenuGroups(surface, options)
		.flatMap((group) => group.actions.map((action) => action.label));
}

function flattenIds(
	surface: Parameters<typeof getPetContextMenuGroups>[0],
	options?: Parameters<typeof getPetContextMenuGroups>[1],
) {
	return getPetContextMenuGroups(surface, options)
		.flatMap((group) => group.actions.map((action) => action.id));
}

describe("pet context menu action model", () => {
	it("keeps the desktop pet context menu action set stable", () => {
		expect(flattenIds("desktop")).toEqual([
			"open-chat",
			"open-story",
			"open-settings",
			"resize",
			"hide-pet",
			"close-window",
		]);
		expect(flattenLabels("desktop")).toEqual([
			"打开聊天窗口",
			"异闻簿",
			"打开控制台",
			"调整大小",
			"隐藏桌宠",
			"关闭桌宠",
		]);
	});

	it("adapts chat docked actions without offering a second open-chat or resize command", () => {
		expect(flattenIds("chatDocked")).toEqual([
			"open-story",
			"close-chat",
			"adjust-chat-stage",
			"open-settings",
			"hide-pet",
			"close-window",
		]);
		expect(flattenLabels("chatDocked")).toEqual([
			"异闻簿",
			"关闭聊天",
			"调整聊天舞台",
			"打开控制台",
			"折叠桌宠",
			"关闭桌宠",
		]);
	});

	it("maps hidden chat presence to an expand action", () => {
		expect(flattenIds("chatDocked", { chatPresenceFolded: true })).toEqual([
			"open-story",
			"close-chat",
			"adjust-chat-stage",
			"open-settings",
			"show-pet",
			"close-window",
		]);
		expect(flattenLabels("chatDocked", { chatPresenceFolded: true })).toContain("展开桌宠");
	});
});
