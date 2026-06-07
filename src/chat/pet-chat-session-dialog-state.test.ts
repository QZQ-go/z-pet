import { describe, expect, it } from "vitest";
import { createPetChatSessionDialogStateController } from "./pet-chat-session-dialog-state";

describe("pet-chat-session-dialog-state", () => {
	it("opens session context menus and clears dialogs", () => {
		const controller = createPetChatSessionDialogStateController();

		controller.openRenameDialog("session-1", "旧标题");
		controller.openMenu("session-2", { x: 10.2, y: 20.8 });

		expect(controller.getSnapshot()).toEqual({
			openMenuSessionId: "session-2",
			openMenuPosition: { x: 10.2, y: 20.8 },
			renameSessionId: undefined,
			renameDraft: "",
			deleteSessionId: undefined,
		});
		expect(controller.hasOpenMenu).toBe(true);
	});

	it("opens rename and delete dialogs exclusively", () => {
		const controller = createPetChatSessionDialogStateController();

		controller.openMenu("session-1", { x: 1, y: 2 });
		controller.openRenameDialog("session-1", "标题");

		expect(controller.openMenuSessionId).toBeUndefined();
		expect(controller.openMenuPosition).toBeUndefined();
		expect(controller.renameSessionId).toBe("session-1");
		expect(controller.renameDraft).toBe("标题");
		expect(controller.deleteSessionId).toBeUndefined();

		controller.openDeleteDialog("session-2");

		expect(controller.renameSessionId).toBeUndefined();
		expect(controller.renameDraft).toBe("");
		expect(controller.deleteSessionId).toBe("session-2");
	});

	it("closes menus without clearing dialogs and can close all management state", () => {
		const controller = createPetChatSessionDialogStateController();

		controller.openRenameDialog("session-1", "标题");
		controller.openMenu("session-2", { x: 1, y: 2 });
		controller.openRenameDialog("session-1", "标题");
		controller.closeMenu();

		expect(controller.openMenuSessionId).toBeUndefined();
		expect(controller.renameSessionId).toBe("session-1");

		controller.closeAll();

		expect(controller.getSnapshot()).toEqual({
			openMenuSessionId: undefined,
			openMenuPosition: undefined,
			renameSessionId: undefined,
			renameDraft: "",
			deleteSessionId: undefined,
		});
	});
});
