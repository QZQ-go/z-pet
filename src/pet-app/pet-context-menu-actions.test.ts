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
			"toggle-working",
			"toggle-low-power",
			"resize",
			"hide-pet",
			"close-window",
		]);
		expect(flattenLabels("desktop")).toEqual([
			"打开聊天窗口",
			"异闻簿",
			"打开控制台",
			"工作模式",
			"省电模式",
			"调整大小",
			"隐藏桌宠",
			"关闭桌宠",
		]);
	});

	it("switches the working action copy to the target mode", () => {
		const idleAction = getPetContextMenuGroups("desktop", { mode: "idle" })
			.flatMap((group) => group.actions)
			.find((action) => action.id === "toggle-working");
		const workingAction = getPetContextMenuGroups("desktop", { mode: "working" })
			.flatMap((group) => group.actions)
			.find((action) => action.id === "toggle-working");

		expect(idleAction).toMatchObject({ label: "工作模式", checked: false });
		expect(workingAction).toMatchObject({ label: "闲置模式", checked: true });
	});

	it("adapts chat docked actions without offering a second open-chat or resize command", () => {
		expect(flattenIds("chatDocked")).toEqual([
			"open-story",
			"close-chat",
			"open-settings",
			"hide-pet",
			"close-window",
		]);
		expect(flattenLabels("chatDocked")).toEqual([
			"异闻簿",
			"关闭聊天",
			"打开控制台",
			"折叠桌宠",
			"关闭桌宠",
		]);
	});

	it("marks the desktop low power action checked when the preference is active", () => {
		const action = getPetContextMenuGroups("desktop", {
			performancePowerMode: "low-power",
		})
			.flatMap((group) => group.actions)
			.find((candidate) => candidate.id === "toggle-low-power");

		expect(action).toMatchObject({
			id: "toggle-low-power",
			label: "省电模式",
			checked: true,
		});
	});

	it("maps hidden chat presence to an expand action", () => {
		expect(flattenIds("chatDocked", { chatPresenceFolded: true })).toEqual([
			"open-story",
			"close-chat",
			"open-settings",
			"show-pet",
			"close-window",
		]);
		expect(flattenLabels("chatDocked", { chatPresenceFolded: true })).toContain("展开桌宠");
	});
});
