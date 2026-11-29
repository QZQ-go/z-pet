// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	AssistantSpaceAdminClient,
	AssistantSpaceList,
	AssistantSpaceSnapshot,
	AssistantSpaceSummary,
} from "../assistant/assistant-space-client";
import {
	createConsoleSpaceManagementState,
	mountSpaceManagementInteractions,
	renderSpaceManagementWindow,
	spaceActivityLabel,
	spaceRowName,
} from "./space-management";
import type { PetConsoleToastController, PetConsoleToastOptions } from "./pet-console-toast";

const SPACE_A = "a".repeat(12);
const SPACE_B = "b".repeat(12);
const SPACE_C = "c".repeat(12);

afterEach(() => {
	document.body.innerHTML = "";
	vi.restoreAllMocks();
});

function summary(overrides: Partial<AssistantSpaceSummary>): AssistantSpaceSummary {
	return {
		spaceId: SPACE_A,
		binding: "dedicated",
		shortId: SPACE_A.slice(0, 8),
		suiteId: "suite-a",
		name: "阿鲸",
		suites: [],
		ownership: "attached",
		reason: null,
		workspacePath: `/spaces/${SPACE_A}/workspace`,
		lastActivityAt: Date.UTC(2026, 9, 31, 12, 30),
		activityCoverage: "exact",
		registeredAt: null,
		viewable: true,
		...overrides,
	};
}

function list(overrides: Partial<AssistantSpaceList> = {}): AssistantSpaceList {
	return {
		canonical: "ready",
		revision: 3,
		spaces: [summary({})],
		truncated: false,
		unreadableCount: 0,
		...overrides,
	};
}

function toastController(): PetConsoleToastController & { shown: PetConsoleToastOptions[] } {
	const shown: PetConsoleToastOptions[] = [];
	return {
		shown,
		show: (options: PetConsoleToastOptions) => {
			shown.push(options);
			return `toast-${shown.length}`;
		},
		dismiss: () => undefined,
		clear: () => undefined,
		destroy: () => undefined,
	};
}

function spaceSnapshot(): AssistantSpaceSnapshot {
	return {
		spaceId: SPACE_A,
		binding: "dedicated",
		suiteId: "suite-a",
		name: "阿鲸",
		suites: [],
		ownership: "attached",
		reason: null,
		workspacePath: `/spaces/${SPACE_A}/workspace`,
		files: [],
		filesTruncated: false,
		tasks: [],
		taskState: "missing",
	};
}

function harness({ client, initialList }: { client?: AssistantSpaceAdminClient; initialList?: AssistantSpaceList } = {}) {
	const root = document.createElement("div");
	document.body.append(root);
	const controller = createConsoleSpaceManagementState();
	const toasts = toastController();
	const openSpace = vi.fn(async () => undefined);
	const copyText = vi.fn(async () => undefined);
	const adminClient: AssistantSpaceAdminClient | undefined = client ?? {
		listSpaces: vi.fn(async () => initialList ?? list()),
		probeSuiteSpace: vi.fn(async () => ({ status: "exists" as const, binding: "dedicated" as const, spaceId: SPACE_A, location: "/spaces/a/workspace" })),
		spaceSnapshot: vi.fn(async () => spaceSnapshot()),
		openSpaceFolder: vi.fn(async () => undefined),
		openSpaceResult: vi.fn(async () => undefined),
		revealSpaceResult: vi.fn(async () => undefined),
	};
	let binding = new AbortController();
	const syncMarkup = (): void => {
		binding.abort();
		binding = new AbortController();
		root.innerHTML = `
			<div class="pet-console-shell">
				<button type="button" data-space-management-open>空间管理</button>
				${renderSpaceManagementWindow({
					snapshot: controller.getSnapshot(),
					available: Boolean(adminClient),
					fileManagerName: "Finder",
				})}
			</div>
		`.trim();
		mountSpaceManagementInteractions({
			root,
			signal: binding.signal,
			controller,
			client: adminClient,
			syncMarkup,
			toastController: toasts,
			openSpace,
			copyText,
		});
	};
	syncMarkup();
	const open = async (): Promise<void> => {
		root.querySelector<HTMLButtonElement>("[data-space-management-open]")!.click();
		await vi.waitFor(() => {
			if (controller.getSnapshot().status === "loading") throw new Error("still loading");
		});
	};
	const body = (): HTMLElement | null => root.querySelector("[data-space-management-body]");
	return { root, controller, toasts, openSpace, copyText, client: adminClient, open, body, render: syncMarkup };
}

describe("space management rendering", () => {
	it("groups attached, preserved and unconfirmed spaces with honest metadata", () => {
		const markup = renderSpaceManagementWindow({
			snapshot: {
				open: true,
				status: "ready",
				list: list({
					spaces: [
						summary({}),
						summary({
							spaceId: SPACE_B,
							shortId: SPACE_B.slice(0, 8),
							suiteId: "suite-gone",
							name: "旧桌宠",
							ownership: "preserved",
							registeredAt: Date.UTC(2026, 9, 30, 9),
						}),
						summary({
							spaceId: SPACE_C,
							shortId: SPACE_C.slice(0, 8),
							suiteId: null,
							name: null,
							ownership: "unconfirmed",
							reason: "owner-unverified",
							lastActivityAt: null,
							activityCoverage: "unknown",
						}),
					],
				}),
				errorCode: null,
				busySpaceId: null,
				openMenuSpaceId: null,
			},
			available: true,
			fileManagerName: "Finder",
		});
		const container = document.createElement("div");
		container.innerHTML = markup;
		expect(container.querySelector('[data-space-management-group="attached"]')?.textContent).toContain("阿鲸");
		expect(container.querySelector('[data-space-management-group="preserved"]')?.textContent).toContain("旧桌宠");
		expect(container.querySelector('[data-space-management-group="unconfirmed"]')?.textContent).toContain("未确认归属的空间");
		expect(container.textContent).toContain("#cccccccc");
		expect(container.textContent).toContain("没有可验证的原桌宠信息");
		expect(container.querySelector('[data-space-management-view="' + SPACE_C + '"]')?.hasAttribute("disabled")).toBe(false);
	});

	it("keeps empty, loading, error and desktop-only states distinguishable", () => {
		const render = (snapshot: Parameters<typeof renderSpaceManagementWindow>[0]["snapshot"], available = true) =>
			renderSpaceManagementWindow({ snapshot, available });
		const base = { open: true, errorCode: null, busySpaceId: null, openMenuSpaceId: null };
		expect(render({ ...base, status: "ready", list: list({ spaces: [] }) })).toContain("还没有空间资料");
		expect(render({ ...base, status: "loading", list: null })).toContain("正在读取空间");
		expect(render({ ...base, status: "error", list: null, errorCode: "space-root-unavailable" })).toContain("空间目录暂时不可用");
		expect(render({ ...base, status: "idle", list: null }, false)).toContain("空间管理需要桌面应用");
	});

	it("reports canonical, truncation and unreadable coverage without pretending completeness", () => {
		const markup = renderSpaceManagementWindow({
			snapshot: {
				open: true,
				status: "ready",
				list: list({
					canonical: "unavailable",
					truncated: true,
					unreadableCount: 2,
					spaces: [summary({ ownership: "unconfirmed", reason: "canonical-unavailable", name: "旧桌宠" })],
				}),
				errorCode: null,
				busySpaceId: null,
				openMenuSpaceId: null,
			},
			available: true,
		});
		expect(markup).toContain("偏好设置暂时不可读");
		expect(markup).toContain("其余空间未显示");
		expect(markup).toContain("有 2 个空间目录无法安全读取");
	});

	it("escapes native-provided names and locations", () => {
		const markup = renderSpaceManagementWindow({
			snapshot: {
				open: true,
				status: "ready",
				list: list({ spaces: [summary({ name: '<img src=x onerror=alert(1)>' })] }),
				errorCode: null,
				busySpaceId: null,
				openMenuSpaceId: null,
			},
			available: true,
		});
		const container = document.createElement("div");
		container.innerHTML = markup;
		expect(container.querySelector("img")).toBeNull();
		expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
	});

	it("formats labels without inventing names or activity", () => {
		expect(spaceRowName(summary({ name: "  " }))).toBe("未命名空间");
		expect(spaceRowName(summary({ name: null, ownership: "unconfirmed" }))).toBe("未确认归属的空间");
		expect(spaceActivityLabel(summary({ lastActivityAt: null }))).toBe("暂无文件活动");
		expect(spaceActivityLabel(summary({ activityCoverage: "unknown", lastActivityAt: null }))).toBe("活动时间未知");
		expect(spaceActivityLabel(summary({ activityCoverage: "partial" }))).toContain("部分读取");
	});
});

describe("space management interactions", () => {
	it("loads from the header entry and groups rows with visible counts", async () => {
		const h = harness({
			initialList: list({
				spaces: [
					summary({}),
					summary({ spaceId: SPACE_B, shortId: SPACE_B.slice(0, 8), suiteId: "gone", name: "旧桌宠", ownership: "preserved" }),
					summary({ spaceId: SPACE_C, shortId: SPACE_C.slice(0, 8), suiteId: null, name: null, ownership: "unconfirmed", reason: "owner-unverified" }),
				],
			}),
		});
		await h.open();
		const listSpaces = h.client!.listSpaces as ReturnType<typeof vi.fn>;
		expect(listSpaces).toHaveBeenCalledOnce();
		expect(h.root.querySelectorAll("[data-space-management-row]").length).toBe(3);
		expect(h.root.querySelector('[data-space-management-group="preserved"]')?.textContent).toContain("旧桌宠");
		expect(h.root.querySelector('[data-space-management-group="unconfirmed"]')?.textContent).toContain("未确认归属的空间");
		// 打开管理面只读取摘要，不会创建或查看空间。
		expect(h.client!.spaceSnapshot).not.toHaveBeenCalled();
		expect(h.client!.openSpaceFolder).not.toHaveBeenCalled();
	});

	it("opens the selected space with its verified identity without switching suites", async () => {
		const h = harness();
		await h.open();
		h.root.querySelector<HTMLButtonElement>('[data-space-management-view="' + SPACE_A + '"]')!.click();
		await vi.waitFor(() => expect(h.openSpace).toHaveBeenCalledWith({
			spaceId: SPACE_A,
			companionName: "阿鲸",
			ownership: "attached",
			binding: "dedicated",
		}));
		await vi.waitFor(() => expect(h.controller.getSnapshot().busySpaceId).toBeNull());
		expect(h.root.querySelector("[data-space-management-modal]")).not.toBeNull();
	});

	it("keeps the management context and reports a native folder failure", async () => {
		const client = harness().client!;
		(client.openSpaceFolder as ReturnType<typeof vi.fn>).mockRejectedValueOnce({ code: "open-failed" });
		const h = harness({ client });
		await h.open();
		h.root.querySelector<HTMLButtonElement>('[data-space-management-menu-trigger="' + SPACE_A + '"]')!.click();
		h.root.querySelector<HTMLButtonElement>("[data-space-management-open-folder]")!.click();
		await vi.waitFor(() => expect(h.toasts.shown[h.toasts.shown.length - 1]?.title).toBe("文件夹未打开"));
		expect(h.toasts.shown[h.toasts.shown.length - 1]?.message).toContain("open-failed");
		expect(h.root.querySelector("[data-space-management-modal]")).not.toBeNull();
		expect(h.root.querySelectorAll("[data-space-management-row]").length).toBe(1);
	});

	it("copies the returned location verbatim and reports clipboard failures", async () => {
		const h = harness();
		await h.open();
		h.root.querySelector<HTMLButtonElement>('[data-space-management-menu-trigger="' + SPACE_A + '"]')!.click();
		h.root.querySelector<HTMLButtonElement>("[data-space-management-copy]")!.click();
		await vi.waitFor(() => expect(h.copyText).toHaveBeenCalledWith(`/spaces/${SPACE_A}/workspace`));
		await vi.waitFor(() => expect(h.toasts.shown[h.toasts.shown.length - 1]?.title).toBe("位置已复制"));
		h.root.querySelector<HTMLButtonElement>('[data-space-management-menu-trigger="' + SPACE_A + '"]')!.click();
		h.copyText.mockRejectedValueOnce(new Error("blocked"));
		h.root.querySelector<HTMLButtonElement>("[data-space-management-copy]")!.click();
		await vi.waitFor(() => expect(h.toasts.shown[h.toasts.shown.length - 1]?.title).toBe("无法复制位置"));
	});

	it("positions the row menu inside the viewport and closes it on Escape before the window", async () => {
		const h = harness();
		await h.open();
		vi.spyOn(window, "innerWidth", "get").mockReturnValue(520);
		vi.spyOn(window, "innerHeight", "get").mockReturnValue(420);
		const trigger = h.root.querySelector<HTMLButtonElement>('[data-space-management-menu-trigger="' + SPACE_A + '"]')!;
		const menu = h.root.querySelector<HTMLElement>('[data-space-management-menu="' + SPACE_A + '"]')!;
		vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({ x: 440, y: 120, width: 30, height: 26, top: 120, right: 470, bottom: 146, left: 440, toJSON: () => ({}) });
		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 160, height: 72, top: 0, right: 160, bottom: 72, left: 0, toJSON: () => ({}) });
		trigger.click();
		const opened = h.root.querySelector<HTMLElement>('[data-space-management-menu="' + SPACE_A + '"]')!;
		expect(opened.hidden).toBe(false);
		expect(opened.style.getPropertyValue("left")).toBe("310px");
		expect(opened.style.getPropertyValue("top")).toBe("152px");
		expect(document.activeElement).toBe(opened.querySelector('[role="menuitem"]'));
		h.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(h.root.querySelector("[data-space-management-modal]")).not.toBeNull();
		expect(h.root.querySelector<HTMLElement>('[data-space-management-menu="' + SPACE_A + '"]')!.hidden).toBe(true);
		h.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(h.root.querySelector("[data-space-management-modal]")).toBeNull();
		expect(document.activeElement).toBe(h.root.querySelector("[data-space-management-open]"));
	});

	it("preserves the list scroll position across a refresh", async () => {
		const h = harness({
			initialList: list({ spaces: [summary({}), summary({ spaceId: SPACE_B, suiteId: "b", name: "B" })] }),
		});
		await h.open();
		h.body()!.scrollTop = 120;
		h.root.querySelector<HTMLButtonElement>("[data-space-management-refresh]")!.click();
		await vi.waitFor(() => expect(h.root.querySelectorAll("[data-space-management-row]").length).toBe(2));
		expect(h.body()!.scrollTop).toBe(120);
	});

	it("shows a retry path when the list cannot be read", async () => {
		const client = harness().client!;
		(client.listSpaces as ReturnType<typeof vi.fn>).mockRejectedValueOnce({ code: "space-root-unavailable" });
		const h = harness({ client });
		h.root.querySelector<HTMLButtonElement>("[data-space-management-open]")!.click();
		await vi.waitFor(() => expect(h.root.querySelector("[data-space-management-error]")).not.toBeNull());
		expect(h.root.textContent).toContain("space-root-unavailable");
		(client.listSpaces as ReturnType<typeof vi.fn>).mockResolvedValueOnce(list());
		h.root.querySelector<HTMLButtonElement>("[data-space-management-retry]")!.click();
		await vi.waitFor(() => expect(h.root.querySelectorAll("[data-space-management-row]").length).toBe(1));
	});
});

describe("shared workspace row", () => {
	const shared = (): AssistantSpaceSummary => ({
		spaceId: "shared",
		binding: "shared",
		shortId: "shared",
		suiteId: null,
		name: null,
		suites: [
			{ suiteId: "suite-a", name: "阿鲸" },
			{ suiteId: "suite-b", name: "B 娜" },
		],
		ownership: "shared",
		reason: null,
		workspacePath: "/users/example/.zpet/workspace",
		lastActivityAt: Date.UTC(2026, 9, 31, 12, 30),
		activityCoverage: "exact",
		registeredAt: null,
		viewable: true,
	});

	it("lists the shared workspace once, ahead of dedicated spaces, with the pets that use it", () => {
		const container = document.createElement("div");
		container.innerHTML = renderSpaceManagementWindow({
			snapshot: {
				open: true,
				status: "ready",
				list: list({ spaces: [summary({}), shared(), summary({ spaceId: SPACE_B, shortId: SPACE_B.slice(0, 8), name: null, ownership: "unconfirmed", reason: "owner-unverified" })] }),
				errorCode: null,
				busySpaceId: null,
				openMenuSpaceId: null,
			},
			available: true,
		});
		const groups = [...container.querySelectorAll("[data-space-management-group]")].map((group) => group.getAttribute("data-space-management-group"));
		// 没有保留项时该分组不渲染；共享工作区排在最前，其后依次是关联、保留、待确认。
		expect(groups).toEqual(["shared", "attached", "unconfirmed"]);
		expect(container.querySelectorAll('[data-space-management-row="shared"]')).toHaveLength(1);
		const sharedRow = container.querySelector<HTMLElement>('[data-space-management-row="shared"]')!;
		expect(sharedRow.textContent).toContain("共享工作区");
		expect(sharedRow.textContent).toContain("所有桌宠共用 · 2 只桌宠：阿鲸、B 娜");
		expect(sharedRow.textContent).toContain("最近活动");
		expect(spaceRowName(shared())).toBe("共享工作区");
	});

	it("does not claim which pets use the shared workspace while preferences are unreadable", () => {
		const container = document.createElement("div");
		container.innerHTML = renderSpaceManagementWindow({
			snapshot: {
				open: true,
				status: "ready",
				list: { ...list({ spaces: [{ ...shared(), reason: "canonical-unavailable", suites: [] }] }), canonical: "unavailable", revision: null },
				errorCode: null,
				busySpaceId: null,
				openMenuSpaceId: null,
			},
			available: true,
		});
		const sharedRow = container.querySelector<HTMLElement>('[data-space-management-row="shared"]')!;
		expect(sharedRow.textContent).toContain("偏好设置暂不可用，无法确认归属");
		expect(sharedRow.textContent).not.toContain("只桌宠");
	});

	it("opens the shared workspace with the shared identity instead of a pet's", async () => {
		const h = harness({ initialList: list({ spaces: [shared()] }) });
		await h.open();
		h.root.querySelector<HTMLButtonElement>('[data-space-management-view="shared"]')!.click();
		await vi.waitFor(() => expect(h.openSpace).toHaveBeenCalledWith({
			spaceId: "shared",
			companionName: "共享工作区",
			ownership: "shared",
			binding: "shared",
		}));
	});
});
