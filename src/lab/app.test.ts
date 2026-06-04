// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	HatchGenerationTaskCreateRequest,
	HatchGenerationTaskRunner,
	HatchGenerationTaskRunnerResult,
	HatchGenerationTaskSnapshot,
} from "../hatch/hatch-generation-task";
import { mountPetLabApp } from "./app";

const { openMock } = vi.hoisted(() => ({
	openMock: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
	open: openMock,
}));

function createTaskSnapshot(
	overrides: Partial<HatchGenerationTaskSnapshot> = {},
): HatchGenerationTaskSnapshot {
	return {
		taskId: "hatch-abc123",
		status: "queued",
		request: {
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
			description: "会提醒我休息",
			style: "Q版动漫",
		},
		progress: {
			stage: "prepare",
			completedSlots: 0,
			totalSlots: 17,
		},
		retryActions: [],
		cleanup: {
			status: "not-started",
			retention: "delete-transient-artifacts",
		},
		...overrides,
	};
}

function createTaskRunner(
	snapshot: HatchGenerationTaskSnapshot = createTaskSnapshot(),
): HatchGenerationTaskRunner {
	const loadedResult: HatchGenerationTaskRunnerResult = {
		status: "loaded",
		snapshot,
	};

	return {
		createTask: vi.fn(async () => snapshot),
		executeTask: vi.fn(async () => loadedResult),
		getTaskStatus: vi.fn(async () => loadedResult),
		cancelTask: vi.fn(async () => snapshot),
		retryTask: vi.fn(async () => snapshot),
		cleanupTask: vi.fn(async () => loadedResult),
	};
}

describe("pet lab app", () => {
	beforeEach(() => {
		openMock.mockReset();
	});

	it("renders the desktop pet lab creation shell", () => {
		const root = document.createElement("div");

		mountPetLabApp(root);

		expect(root.querySelector(".pet-lab-shell")).not.toBeNull();
		expect(
			root.querySelector(".pet-lab-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root.querySelector(".pet-lab-sidebar__intro")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(root.textContent).toContain("桌宠实验室");
		expect(root.textContent).toContain("生成新的桌宠草稿");
		expect(root.textContent).toContain("安装为套组");
		expect(root.querySelector('[data-lab-step="concept"]')).not.toBeNull();
		expect(root.querySelectorAll(".pet-lab-slot")).toHaveLength(17);
		expect(root.querySelector("[data-lab-create-task]")).not.toBeNull();
	});

	it("creates a local hatch task from the lab request", async () => {
		const root = document.createElement("div");
		const runner = createTaskRunner();
		openMock.mockResolvedValue("/Users/qzq/Pictures/ref.png");

		mountPetLabApp(root, { taskRunner: runner });
		const petName = root.querySelector<HTMLInputElement>("[data-lab-pet-name]");
		const description = root.querySelector<HTMLTextAreaElement>(
			"[data-lab-description]",
		);
		const style = root.querySelector<HTMLInputElement>("[data-lab-style]");
		if (!petName || !description || !style) {
			throw new Error("Expected lab request fields to mount");
		}
		petName.value = "  Hatch 小Z  ";
		description.value = "  会提醒我休息\n也会吐槽 bug  ";
		style.value = " Q版动漫 ";

		root.querySelector<HTMLButtonElement>("[data-lab-reference-select]")?.click();
		await Promise.resolve();
		await Promise.resolve();
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(runner.createTask).toHaveBeenCalledWith({
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
			description: "会提醒我休息 也会吐槽 bug",
			style: "Q版动漫",
			reference: {
				kind: "image",
				displayName: "ref.png",
				mime: "image/png",
				sourcePath: "/Users/qzq/Pictures/ref.png",
			},
		} satisfies HatchGenerationTaskCreateRequest);
		expect(root.textContent).toContain("等待生成");
		expect(root.textContent).toContain("hatch-abc123");
		expect(root.textContent).not.toContain("/Users/qzq/Pictures");
	});

	it("keeps the user on the request field when the pet name is missing", () => {
		const root = document.createElement("div");
		const runner = createTaskRunner();

		mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();

		expect(runner.createTask).not.toHaveBeenCalled();
		expect(root.textContent).toContain("请先填写桌宠名字");
	});

	it("refreshes, retries and cleans a mounted task without exposing a run path", async () => {
		const root = document.createElement("div");
		const failedSnapshot = createTaskSnapshot({
			status: "failed",
			progress: {
				stage: "qa",
				completedSlots: 1,
				totalSlots: 17,
			},
			failure: {
				stage: "qa",
				reason: "qa-blocked",
				message: "必需素材槽位 working 缺失。",
				retryable: true,
				retryScope: {
					kind: "slot",
					slotId: "working",
				},
			},
			retryActions: [{ id: "retry-slot:working", kind: "retry-slot", slotId: "working" }],
		});
		const runner = createTaskRunner(failedSnapshot);

		mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		root.querySelector<HTMLButtonElement>("[data-lab-refresh-task]")?.click();
		await Promise.resolve();
		await Promise.resolve();
		expect(runner.getTaskStatus).toHaveBeenCalledWith({ taskId: "hatch-abc123" });

		root.querySelector<HTMLButtonElement>("[data-lab-retry-task]")?.click();
		await Promise.resolve();
		await Promise.resolve();
		expect(runner.retryTask).toHaveBeenCalledWith("hatch-abc123", {
			slotId: "working",
		});

		root.querySelector<HTMLButtonElement>("[data-lab-cleanup-task]")?.click();
		await Promise.resolve();
		await Promise.resolve();
		expect(runner.cleanupTask).toHaveBeenCalledWith({ taskId: "hatch-abc123" });
	});
});
