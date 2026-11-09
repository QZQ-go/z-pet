// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type {
	OpenedPetSuitePackageReview,
	PetSuitePackageImporter,
} from "../console/suite-package-actions";
import type {
	HatchGenerationTaskCreateRequest,
	HatchGenerationTaskExecutionStage,
	HatchGenerationTaskRunner,
	HatchGenerationTaskRunnerResult,
	HatchGenerationTaskSnapshot,
} from "../hatch/hatch-generation-task";
import { loadPetPreferences } from "../state/pet-preferences";
import { seedSandboxPreferences } from "../pet-app/test-helpers";
import { mountPetLabApp } from "./app";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";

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

function createStorageStub(): Storage {
	const data = new Map<string, string>();
	return {
		get length() {
			return data.size;
		},
		clear: vi.fn(() => data.clear()),
		getItem: vi.fn((key: string) => data.get(key) ?? null),
		key: vi.fn((index: number) => Array.from(data.keys())[index] ?? null),
		removeItem: vi.fn((key: string) => {
			data.delete(key);
		}),
		setItem: vi.fn((key: string, value: string) => {
			data.set(key, value);
		}),
	};
}

function createOpenedPackageReview(
	overrides: Partial<OpenedPetSuitePackageReview> = {},
): OpenedPetSuitePackageReview {
	return {
		packageId: "hatch-package-abc123",
		bytes: new Uint8Array([1, 2, 3]),
		summary: {
			suiteName: "Hatch 小Z",
			assetCount: 17,
			galleryItemCount: 17,
			hasPreview: true,
		},
		...overrides,
	};
}

async function flushLabPromises(times = 8): Promise<void> {
	for (let index = 0; index < times; index += 1) {
		await Promise.resolve();
	}
}

describe("pet lab app", () => {
	beforeEach(() => {
		openMock.mockReset();
		Object.defineProperty(window, "localStorage", {
			value: createStorageStub(),
			configurable: true,
		});
	});

	it("renders the desktop pet lab creation shell", async () => {
		const root = document.createElement("div");

		await mountPetLabApp(root);

		expect(root.querySelector(".pet-lab-shell")).not.toBeNull();
		expect(
			root.querySelector(".pet-lab-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root.querySelector(".pet-lab-sidebar__intro")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(root.textContent).toContain("桌宠实验室");
		expect(root.textContent).toContain("生成桌宠人设图");
		expect(root.textContent).toContain("生成动作槽位素材");
		expect(root.textContent).toContain("配置");
		expect(root.textContent).toContain("安装为套组");
		expect(root.querySelector("[data-lab-task-summary-toolbar]")).not.toBeNull();
		expect(root.querySelector("[data-lab-canvas-preview]")).not.toBeNull();
		expect(root.querySelector("[data-lab-inspector]")).not.toBeNull();
		expect(root.querySelector("[data-lab-status-strip]")).not.toBeNull();
		expect(root.querySelector("[data-lab-action-row]")).not.toBeNull();
		expect(root.querySelector(".pet-lab-hero")).toBeNull();
		expect(root.querySelector(".pet-lab-grid")).toBeNull();
		expect(root.querySelector(".pet-lab-panel")).toBeNull();
		expect(root.querySelector('[data-lab-step="concept"]')).not.toBeNull();
		expect(root.querySelectorAll(".pet-ui-list-row.pet-lab-slot-row")).toHaveLength(14);
		expect(root.querySelector("[data-lab-create-task]")).not.toBeNull();
		expect(root.querySelector<HTMLElement>('[data-lab-page="persona"]')?.hidden).toBe(false);
		expect(root.querySelector<HTMLElement>('[data-lab-page="assets"]')?.hidden).toBe(true);
	});

	it("switches between hatch lab pages without leaving the workspace", async () => {
		const root = document.createElement("div");

		await mountPetLabApp(root);
		root.querySelector<HTMLAnchorElement>('[data-lab-page-link="settings"]')?.click();

		expect(root.querySelector<HTMLElement>('[data-lab-page="persona"]')?.hidden).toBe(true);
		expect(root.querySelector<HTMLElement>('[data-lab-page="settings"]')?.hidden).toBe(false);
		expect(
			root.querySelector<HTMLAnchorElement>('[data-lab-page-link="settings"]')?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector("[data-lab-credential-section]")).not.toBeNull();
		expect(root.querySelector(".pet-lab-object-header")).not.toBeNull();
	});

	it("applies the window theme from the lab preferences bootstrap and cleans up with the app", async () => {
		const root = document.createElement("div");
		await seedSandboxPreferences(window.localStorage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			themePreference: "dark",
		});

		const cleanup = await mountPetLabApp(root, { taskRunner: createTaskRunner() });

		expect(document.documentElement.dataset.petTheme).toBe("dark");

		cleanup();
		delete document.documentElement.dataset.petTheme;
	});

	it("creates a local hatch task from the lab request", async () => {
		const root = document.createElement("div");
		const runner = createTaskRunner();
		openMock.mockResolvedValue("/Users/example/Pictures/ref.png");

		await mountPetLabApp(root, { taskRunner: runner });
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
			profileId: "neutral-minimal",
			petName: "Hatch 小Z",
			description: "会提醒我休息 也会吐槽 bug",
			style: "Q版动漫",
			actionPlan: undefined,
			interaction: undefined,
			reference: {
				kind: "image",
				displayName: "ref.png",
				mime: "image/png",
				sourcePath: "/Users/example/Pictures/ref.png",
			},
		} satisfies HatchGenerationTaskCreateRequest);
		expect(root.textContent).toContain("等待生成");
		expect(root.textContent).toContain("hatch-abc123");
		expect(root.textContent).not.toContain("/Users/example/Pictures");
		expect(root.querySelector<HTMLElement>('[data-lab-page="assets"]')?.hidden).toBe(false);
	});

	it("saves and clears hatch provider credentials without rendering the secret", async () => {
		const root = document.createElement("div");
		const credentialStore = createMemoryAiCredentialStore();

		await mountPetLabApp(root, {
			taskRunner: createTaskRunner(),
			credentialStore,
		});
		await flushLabPromises();

		const email = root.querySelector<HTMLInputElement>("[data-lab-provider-email]");
		const password = root.querySelector<HTMLInputElement>("[data-lab-provider-password]");
		const save = root.querySelector<HTMLButtonElement>("[data-lab-credential-save]");
		const clear = root.querySelector<HTMLButtonElement>("[data-lab-credential-clear]");
		if (!email || !password || !save || !clear) {
			throw new Error("Expected Hatch credential controls to mount");
		}

		email.value = " account@example.test ";
		password.value = " super-secret-password ";
		save.click();
		await flushLabPromises();

		expect(credentialStore.getCredential("hatch-provider:email")).toBe("account@example.test");
		expect(credentialStore.getCredential("hatch-provider:password")).toBe("super-secret-password");
		expect(root.textContent).toContain("已配置");
		expect(root.textContent).not.toContain("super-secret-password");
		expect(password.value).toBe("");

		clear.click();
		await flushLabPromises();

		expect(credentialStore.getCredentialStatus("hatch-provider:email").status).toBe("missing");
		expect(credentialStore.getCredentialStatus("hatch-provider:password").status).toBe("missing");
		expect(root.textContent).toContain("未完整配置");
	});

	it("keeps the user on the request field when the pet name is missing", async () => {
		const root = document.createElement("div");
		const runner = createTaskRunner();

		await mountPetLabApp(root, { taskRunner: runner });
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

		await mountPetLabApp(root, { taskRunner: runner });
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

	it("does not expose the polling-only recovery action through the Lab fallback", async () => {
		const root = document.createElement("div");
		const cancelled = createTaskSnapshot({
			status: "cancelled",
			retryActions: [{ id: "resume-submission:rest:main", kind: "resume-submission", slotId: "rest:main" }],
		});
		const runner = createTaskRunner(cancelled);
		await mountPetLabApp(root, { taskRunner: runner });
		expect(root.querySelector("[data-lab-retry-task]")).toBeNull();
		expect(root.textContent).not.toContain("继续已提交图片");
	});

	it("cancels a running hatch task by opaque task id", async () => {
		const root = document.createElement("div");
		const runningSnapshot = createTaskSnapshot({
			status: "running",
			progress: {
				stage: "generate",
				completedSlots: 4,
				totalSlots: 17,
			},
		});
		const cancelledSnapshot = createTaskSnapshot({
			status: "cancelled",
			progress: {
				stage: "cleanup",
				completedSlots: 4,
				totalSlots: 17,
			},
		});
		const runner = createTaskRunner(runningSnapshot);
		vi.mocked(runner.cancelTask).mockResolvedValue(cancelledSnapshot);

		await mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await flushLabPromises();

		expect(root.textContent).toContain("取消生成");
		root.querySelector<HTMLButtonElement>("[data-lab-cancel-task]")?.click();
		await flushLabPromises();

		expect(runner.cancelTask).toHaveBeenCalledWith("hatch-abc123");
		expect(root.textContent).toContain("已取消");
		expect(root.textContent).not.toContain("/Users/example");
	});

	it("keeps the cancel action available while a hatch pipeline stage is pending", async () => {
		const root = document.createElement("div");
		const runningSnapshot = createTaskSnapshot({
			status: "running",
			progress: {
				stage: "generate",
				completedSlots: 4,
				totalSlots: 17,
			},
		});
		const cancelledSnapshot = createTaskSnapshot({
			status: "cancelled",
			progress: {
				stage: "cleanup",
				completedSlots: 4,
				totalSlots: 17,
			},
		});
		let resolveExecute: (result: HatchGenerationTaskRunnerResult) => void = () => {};
		const runner = createTaskRunner(runningSnapshot);
		vi.mocked(runner.executeTask).mockImplementation(
			() =>
				new Promise<HatchGenerationTaskRunnerResult>((resolve) => {
					resolveExecute = resolve;
				}),
		);
		vi.mocked(runner.cancelTask).mockResolvedValue(cancelledSnapshot);

		await mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await flushLabPromises();

		root.querySelector<HTMLButtonElement>("[data-lab-run-task]")?.click();
		await flushLabPromises();
		const cancelAction = root.querySelector<HTMLButtonElement>("[data-lab-cancel-task]");
		expect(cancelAction?.disabled).toBe(false);

		cancelAction?.click();
		await flushLabPromises();

		expect(runner.cancelTask).toHaveBeenCalledWith("hatch-abc123");
		expect(root.textContent).toContain("已取消");
		resolveExecute({ status: "loaded", snapshot: cancelledSnapshot });
		await flushLabPromises();
	});

	it("starts a background hatch pipeline and polls status until review", async () => {
		vi.useFakeTimers();
		try {
			const root = document.createElement("div");
			const queuedSnapshot = createTaskSnapshot();
			const runningSnapshot = createTaskSnapshot({
				status: "running",
				progress: {
					stage: "generate",
					completedSlots: 4,
					totalSlots: 17,
				},
			});
			const reviewSnapshot = createTaskSnapshot({
				status: "needs-review",
				progress: {
					stage: "package",
					completedSlots: 17,
					totalSlots: 17,
				},
				packageResult: {
					kind: "zpet-package",
					packageId: "hatch-package-abc123",
					hasPreview: true,
				},
			});
			const runner = createTaskRunner(queuedSnapshot);
			runner.startPipeline = vi.fn(async () => ({
				status: "loaded" as const,
				snapshot: runningSnapshot,
			}));
			vi.mocked(runner.getTaskStatus).mockResolvedValue({
				status: "loaded" as const,
				snapshot: reviewSnapshot,
			});

			await mountPetLabApp(root, { taskRunner: runner });
			root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
			root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
			await flushLabPromises();

			root.querySelector<HTMLButtonElement>("[data-lab-run-task]")?.click();
			await flushLabPromises();
			expect(runner.startPipeline).toHaveBeenCalledWith("hatch-abc123");
			expect(runner.executeTask).not.toHaveBeenCalled();

			await vi.advanceTimersByTimeAsync(1500);
			await flushLabPromises();

			expect(runner.getTaskStatus).toHaveBeenCalledWith({ taskId: "hatch-abc123" });
			expect(root.textContent).toContain("等待审阅");
		} finally {
			vi.useRealTimers();
		}
	});

	it("runs the hatch task through generate, background removal, QA and package stages", async () => {
		const root = document.createElement("div");
		const queuedSnapshot = createTaskSnapshot();
		const stageSnapshots: Record<
			HatchGenerationTaskExecutionStage,
			HatchGenerationTaskSnapshot
		> = {
			generate: createTaskSnapshot({
				status: "running",
				progress: {
					stage: "background-removal",
					completedSlots: 17,
					totalSlots: 17,
				},
			}),
			bgremove: createTaskSnapshot({
				status: "running",
				progress: {
					stage: "qa",
					completedSlots: 17,
					totalSlots: 17,
				},
			}),
			qa: createTaskSnapshot({
				status: "running",
				progress: {
					stage: "package",
					completedSlots: 17,
					totalSlots: 17,
				},
			}),
			package: createTaskSnapshot({
				status: "needs-review",
				progress: {
					stage: "package",
					completedSlots: 17,
					totalSlots: 17,
				},
				packageResult: {
					kind: "zpet-package",
					packageId: "hatch-package-abc123",
					hasPreview: true,
					summary: {
						suiteName: "Hatch 小Z",
						assetCount: 17,
						galleryItemCount: 1,
						hasPreview: true,
					},
				},
			}),
		};
		const runner: HatchGenerationTaskRunner = {
			createTask: vi.fn(async () => queuedSnapshot),
			executeTask: vi.fn(
				async (
					_taskId: string,
					options: { stage: HatchGenerationTaskExecutionStage },
				): Promise<HatchGenerationTaskRunnerResult> => ({
					status: "loaded",
					snapshot: stageSnapshots[options.stage],
				}),
			),
			getTaskStatus: vi.fn(),
			cancelTask: vi.fn(),
			retryTask: vi.fn(),
			cleanupTask: vi.fn(),
		};

		await mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await flushLabPromises();

		root.querySelector<HTMLButtonElement>("[data-lab-run-task]")?.click();
		await flushLabPromises();

		expect(runner.executeTask).toHaveBeenNthCalledWith(1, "hatch-abc123", {
			stage: "generate",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(2, "hatch-abc123", {
			stage: "bgremove",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(3, "hatch-abc123", {
			stage: "qa",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(4, "hatch-abc123", {
			stage: "package",
		});
		expect(root.textContent).toContain("等待审阅");
		expect(root.textContent).toContain("Hatch 小Z");
		expect(root.textContent).not.toContain("/Users/example");
	});

	it("reviews and installs a hatch task package without exposing private paths", async () => {
		const root = document.createElement("div");
		const packageSnapshot = createTaskSnapshot({
			status: "needs-review",
			progress: {
				stage: "package",
				completedSlots: 17,
				totalSlots: 17,
			},
			packageResult: {
				kind: "zpet-package",
				packageId: "hatch-package-abc123",
				hasPreview: true,
				summary: {
					suiteName: "Hatch 小Z",
					assetCount: 17,
					galleryItemCount: 17,
					hasPreview: true,
				},
			},
		});
		const preferences = loadPetPreferences(createStorageStub());
		const importedPreferences = {
			...preferences,
			petScale: 1.4,
			localAppState: {
				...preferences.localAppState,
				petScale: 1.4,
			},
		};
		const preferencesStorage = createStorageStub();
		vi.stubGlobal("localStorage", preferencesStorage);
		const bootstrap = await bootstrapPetPreferences({
			repository: createBrowserSandboxPreferencesRepository({
				storage: preferencesStorage,
			}),
		});
		if (bootstrap.status !== "ready") {
			throw new Error(`lab preferences bootstrap failed: ${bootstrap.status}`);
		}
		const preferencesContext = {
			repositoryService: bootstrap.service,
			operations: bootstrap.operations,
		};
		const openedPackage = createOpenedPackageReview();
		const importer: PetSuitePackageImporter = {
			importSuitePackage: vi.fn(),
			installHatchTask: vi.fn(async () => {
				const base = preferencesContext.repositoryService.readSnapshot()!;
				await preferencesContext.operations.replacePreferences(importedPreferences, { expectedRevision: base.revision });
				return {
					status: "imported" as const,
					preferences: importedPreferences,
					summary: openedPackage.summary,
				};
			}),
		};

		await mountPetLabApp(root, {
			taskRunner: createTaskRunner(packageSnapshot),
			preferences: preferencesContext,
			suitePackageImporter: importer,
			taskPackageReviewer: vi.fn(async () => ({
				status: "opened" as const,
				package: openedPackage,
			})),
		});
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await flushLabPromises();

		root.querySelector<HTMLButtonElement>("[data-lab-open-package-review]")?.click();
		await flushLabPromises();

		expect(root.textContent).toContain("Package Review");
		expect(root.textContent).toContain("Hatch 小Z");
		expect(root.textContent).toContain("17 个素材");
		expect(root.textContent).not.toContain("/Users/example/private");
		expect(root.querySelector("[data-lab-package-review]")).not.toBeNull();
		expect(root.querySelector(".pet-lab-package-review.pet-ui-surface-card")).not.toBeNull();

		root.querySelector<HTMLButtonElement>("[data-lab-install-package]")?.click();
		await flushLabPromises();

		expect(importer.installHatchTask).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: preferences.suiteLibrary.activeSuiteId,
				}),
			}),
			"hatch-abc123",
			{
				refreshPreferences: expect.any(Function),
				requiredAppearanceSlots: ["idle"],
			},
		);
		expect(preferencesContext.repositoryService.getSnapshot()?.petScale).toBe(1.4);
		expect(root.textContent).toContain("已安装 Hatch 小Z");
		expect(root.textContent).not.toContain("/Users/example/private");
	});

	it("resumes the hatch task from the background removal stage", async () => {
		const root = document.createElement("div");
		const backgroundRemovalSnapshot = createTaskSnapshot({
			status: "running",
			progress: {
				stage: "background-removal",
				completedSlots: 17,
				totalSlots: 17,
			},
		});
		const qaSnapshot = createTaskSnapshot({
			status: "running",
			progress: {
				stage: "qa",
				completedSlots: 17,
				totalSlots: 17,
			},
		});
		const packagingSnapshot = createTaskSnapshot({
			status: "running",
			progress: {
				stage: "package",
				completedSlots: 17,
				totalSlots: 17,
			},
		});
		const packageSnapshot = createTaskSnapshot({
			status: "needs-review",
			progress: {
				stage: "package",
				completedSlots: 17,
				totalSlots: 17,
			},
		});
		const runner: HatchGenerationTaskRunner = {
			createTask: vi.fn(async () => backgroundRemovalSnapshot),
			executeTask: vi.fn(
				async (
					_taskId: string,
					options: { stage: HatchGenerationTaskExecutionStage },
				): Promise<HatchGenerationTaskRunnerResult> => ({
					status: "loaded",
					snapshot:
						options.stage === "bgremove"
							? qaSnapshot
							: options.stage === "qa"
								? packagingSnapshot
								: packageSnapshot,
				}),
			),
			getTaskStatus: vi.fn(),
			cancelTask: vi.fn(),
			retryTask: vi.fn(),
			cleanupTask: vi.fn(),
		};

		await mountPetLabApp(root, { taskRunner: runner });
		root.querySelector<HTMLInputElement>("[data-lab-pet-name]")!.value = "Hatch 小Z";
		root.querySelector<HTMLButtonElement>("[data-lab-create-task]")?.click();
		await flushLabPromises();

		root.querySelector<HTMLButtonElement>("[data-lab-run-task]")?.click();
		await flushLabPromises();

		expect(runner.executeTask).not.toHaveBeenCalledWith("hatch-abc123", {
			stage: "generate",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(1, "hatch-abc123", {
			stage: "bgremove",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(2, "hatch-abc123", {
			stage: "qa",
		});
		expect(runner.executeTask).toHaveBeenNthCalledWith(3, "hatch-abc123", {
			stage: "package",
		});
	});
});
