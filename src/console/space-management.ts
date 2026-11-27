import {
	type AssistantSpaceAdminClient,
	type AssistantSpaceList,
	type AssistantSpaceOwnership,
	type AssistantSpaceSummary,
	SHARED_SPACE_ID,
	sharedSpacePetsLabel,
} from "../assistant/assistant-space-client";
import type { PetAssistantSpaceIdentity } from "../shell/pet-assistant-space-window";
import { escapeHtml } from "../chat/chat-html";
import { clearFloatingMenuPosition, positionFloatingMenu } from "./floating-menu";
import type { PetConsoleToastController } from "./pet-console-toast";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type ConsoleSpaceListStatus = "idle" | "loading" | "ready" | "error";

export interface ConsoleSpaceManagementSnapshot {
	open: boolean;
	status: ConsoleSpaceListStatus;
	list: AssistantSpaceList | null;
	errorCode: string | null;
	busySpaceId: string | null;
	openMenuSpaceId: string | null;
}

export interface ConsoleSpaceManagementController {
	getSnapshot(): ConsoleSpaceManagementSnapshot;
	open(): void;
	close(): void;
	beginRequest(): number;
	isCurrentRequest(request: number): boolean;
	setLoading(): void;
	setList(list: AssistantSpaceList): void;
	setError(code: string): void;
	setBusySpaceId(spaceId: string | null): void;
	setOpenMenuSpaceId(spaceId: string | null): void;
}

export function createConsoleSpaceManagementState(): ConsoleSpaceManagementController {
	let snapshot: ConsoleSpaceManagementSnapshot = {
		open: false,
		status: "idle",
		list: null,
		errorCode: null,
		busySpaceId: null,
		openMenuSpaceId: null,
	};
	let requests = 0;
	const update = (patch: Partial<ConsoleSpaceManagementSnapshot>): void => {
		snapshot = { ...snapshot, ...patch };
	};
	return {
		getSnapshot: () => ({ ...snapshot }),
		open() {
			update({
				open: true,
				status: snapshot.list ? "ready" : "loading",
				errorCode: null,
				openMenuSpaceId: null,
			});
		},
		close() {
			// 关闭会作废进行中的请求结果，避免旧回包重新打开或替换列表。
			requests += 1;
			update({ open: false, busySpaceId: null, openMenuSpaceId: null });
		},
		beginRequest() {
			requests += 1;
			return requests;
		},
		isCurrentRequest: (request) => request === requests,
		setLoading: () => update({ status: "loading", errorCode: null }),
		setList: (list) => update({ status: "ready", list, errorCode: null }),
		setError: (code) => update({ status: "error", errorCode: code }),
		setBusySpaceId: (spaceId) => update({ busySpaceId: spaceId }),
		setOpenMenuSpaceId: (spaceId) => update({ openMenuSpaceId: spaceId }),
	};
}

/**
 * 一个空间就是一个工作区（ZP-2026-0181）：共享工作区所有桌宠共用、只占一条；
 * 其余是各桌宠的专属工作区，按归属分组。
 */
const OWNERSHIP_GROUPS: ReadonlyArray<{
	ownership: AssistantSpaceOwnership;
	title: string;
	emptyLabel: string;
}> = [
	{ ownership: "shared", title: "共享工作区", emptyLabel: "还没有共享工作区" },
	{ ownership: "attached", title: "关联桌宠的专属工作区", emptyLabel: "没有桌宠使用专属工作区" },
	{ ownership: "preserved", title: "已保留", emptyLabel: "没有已保留的空间" },
	{ ownership: "unconfirmed", title: "归属待确认", emptyLabel: "没有待确认的空间" },
];

const SPACE_REASON_LABELS: Record<string, string> = {
	"canonical-unavailable": "偏好设置暂不可用，无法确认归属",
	"metadata-corrupt": "空间管理记录损坏，原始文件保留",
	"metadata-unsupported": "空间管理记录版本不受支持",
	"metadata-mismatch": "空间管理记录与目录不一致",
	"metadata-unreadable": "空间管理记录暂时无法读取",
	"metadata-too-large": "空间管理记录超出读取限制",
	"metadata-not-a-file": "空间管理记录不是文件",
	"owner-unverified": "没有可验证的原桌宠信息",
	"space-unreadable": "空间目录暂时无法读取",
	"unsafe-space": "空间目录不安全或来自链接",
	"workspace-unavailable": "空间文件目录不可用",
};

const LIST_ERROR_LABELS: Record<string, string> = {
	"desktop-required": "空间管理需要桌面应用。浏览器预览不连接本机空间。",
	"space-root-unavailable": "空间目录暂时不可用，请重试。",
	"preferences-unavailable": "偏好设置目录暂不可用，请重试。",
};

export function spaceReasonLabel(reason: string | null): string {
	if (!reason) return "";
	return SPACE_REASON_LABELS[reason] ?? "暂时无法确认归属";
}

export function spaceRowName(space: AssistantSpaceSummary): string {
	if (space.binding === "shared") return "共享工作区";
	if (space.name?.trim()) return space.name.trim();
	return space.ownership === "unconfirmed" ? "未确认归属的空间" : "未命名空间";
}

function formatSpaceTime(at: number): string {
	return new Intl.DateTimeFormat("zh-CN", {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	}).format(at);
}

export function spaceActivityLabel(space: AssistantSpaceSummary): string {
	if (space.activityCoverage === "unknown") return "活动时间未知";
	if (space.lastActivityAt === null) return "暂无文件活动";
	const suffix = space.activityCoverage === "partial" ? "（部分读取）" : "";
	return `最近活动 ${formatSpaceTime(space.lastActivityAt)}${suffix}`;
}

function spaceMetaLabel(space: AssistantSpaceSummary): string {
	if (space.ownership === "unconfirmed") {
		const reason = spaceReasonLabel(space.reason);
		return [reason, space.binding === "shared" ? "" : `#${space.shortId}`].filter(Boolean).join(" · ");
	}
	if (space.binding === "shared") {
		// 偏好不可读时不能声称哪些桌宠在用共享工作区，只说明原因与活动时间。
		if (space.reason) return [spaceReasonLabel(space.reason), spaceActivityLabel(space)].join(" · ");
		return [sharedSpacePetsLabel(space.suites), spaceActivityLabel(space)].join(" · ");
	}
	if (space.name?.trim()) return spaceActivityLabel(space);
	return [`无名称记录`, `#${space.shortId}`, spaceActivityLabel(space)].join(" · ");
}

function renderRowActions(
	space: AssistantSpaceSummary,
	snapshot: ConsoleSpaceManagementSnapshot,
	fileManagerName: string,
): string {
	const busy = snapshot.busySpaceId === space.spaceId;
	const canLocate = space.viewable && Boolean(space.workspacePath);
	const menuOpen = snapshot.openMenuSpaceId === space.spaceId;
	return `
		<div class="pet-console-space-row__actions">
			<button
				class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}"
				type="button"
				data-space-management-view="${escapeHtml(space.spaceId)}"
				data-space-management-focus="view-${escapeHtml(space.spaceId)}"
				${space.viewable && !busy ? "" : "disabled"}
			>查看文件</button>
			<button
				class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-console-space-row__menu-trigger"
				type="button"
				data-space-management-menu-trigger="${escapeHtml(space.spaceId)}"
				data-space-management-focus="menu-${escapeHtml(space.spaceId)}"
				aria-haspopup="menu"
				aria-controls="space-management-menu-${escapeHtml(space.spaceId)}"
				aria-expanded="${menuOpen ? "true" : "false"}"
				aria-label="${escapeHtml(spaceRowName(space))}的空间操作"
				${canLocate || space.workspacePath ? "" : "disabled"}
			>⋯</button>
			<div
				class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-space-row__menu"
				id="space-management-menu-${escapeHtml(space.spaceId)}"
				data-space-management-menu="${escapeHtml(space.spaceId)}"
				role="menu"
				${menuOpen ? "" : "hidden"}
			>
				<button
					class="${PET_CONSOLE_UI_CLASSES.menuItem}"
					type="button"
					role="menuitem"
					data-space-management-open-folder="${escapeHtml(space.spaceId)}"
					data-space-management-focus="folder-${escapeHtml(space.spaceId)}"
					${canLocate ? "" : "disabled"}
				>在${escapeHtml(fileManagerName)}中打开</button>
				<button
					class="${PET_CONSOLE_UI_CLASSES.menuItem}"
					type="button"
					role="menuitem"
					data-space-management-copy="${escapeHtml(space.spaceId)}"
					data-space-management-focus="copy-${escapeHtml(space.spaceId)}"
					${canLocate ? "" : "disabled"}
				>复制位置</button>
			</div>
		</div>
	`.trim();
}

function renderGroup(
	ownership: AssistantSpaceOwnership,
	titleText: string,
	emptyLabel: string,
	spaces: AssistantSpaceSummary[],
	snapshot: ConsoleSpaceManagementSnapshot,
	fileManagerName: string,
): string {
	if (spaces.length === 0 && ownership !== "attached") return "";
	return `
		<section class="pet-console-space-group" data-space-management-group="${ownership}">
			<header class="pet-console-space-group__header">
				<h3 class="pet-console-space-group__title">${escapeHtml(titleText)}</h3>
				<span class="pet-console-space-group__count">${spaces.length}</span>
			</header>
			${
				spaces.length === 0
					? `<p class="pet-console-space-group__empty">${escapeHtml(emptyLabel)}</p>`
					: `<ul class="pet-console-space-list">
						${spaces
							.map(
								(space) => `
									<li class="pet-console-space-row" data-space-management-row="${escapeHtml(space.spaceId)}" data-space-ownership="${space.ownership}">
										<div class="pet-console-space-row__identity">
											<span class="pet-console-space-row__name">${escapeHtml(spaceRowName(space))}</span>
											<span class="pet-console-space-row__meta">${escapeHtml(spaceMetaLabel(space))}</span>
										</div>
										${renderRowActions(space, snapshot, fileManagerName)}
									</li>
								`.trim(),
							)
							.join("")}
					</ul>`
			}
		</section>
	`.trim();
}

function renderNotes(list: AssistantSpaceList): string {
	const notes: string[] = [];
	if (list.canonical === "unavailable") {
		notes.push("偏好设置暂时不可读，关联状态无法确认；文件仍可查看和取回。");
	}
	if (list.truncated) {
		notes.push(`只列出了前 ${list.spaces.length} 个空间，其余空间未显示。`);
	}
	if (list.unreadableCount > 0) {
		notes.push(`有 ${list.unreadableCount} 个空间目录无法安全读取或定位。`);
	}
	if (notes.length === 0) return "";
	return `<div class="pet-console-space-notes" data-space-management-notes role="status">${notes
		.map((note) => `<p>${escapeHtml(note)}</p>`)
		.join("")}</div>`;
}

function renderBody(
	snapshot: ConsoleSpaceManagementSnapshot,
	available: boolean,
	fileManagerName: string,
): string {
	if (!available) {
		return `<p class="pet-console-space-empty" data-space-management-unavailable>空间管理需要桌面应用。浏览器预览不连接本机空间。</p>`;
	}
	if (snapshot.status === "error") {
		return `
			<div class="pet-console-space-error" data-space-management-error role="status">
				<p>${escapeHtml(LIST_ERROR_LABELS[snapshot.errorCode ?? ""] ?? "暂时无法读取空间。")}</p>
				${snapshot.errorCode ? `<p class="pet-console-space-error__code">错误码：${escapeHtml(snapshot.errorCode)}</p>` : ""}
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-space-management-retry data-space-management-focus="retry">重试</button>
			</div>
		`.trim();
	}
	if (!snapshot.list || snapshot.status === "loading") {
		return `<p class="pet-console-space-empty" data-space-management-loading aria-busy="true">正在读取空间…</p>`;
	}
	const { list } = snapshot;
	const groups = OWNERSHIP_GROUPS.map((group) =>
		renderGroup(
			group.ownership,
			group.title,
			group.emptyLabel,
			list.spaces.filter((space) => space.ownership === group.ownership),
			snapshot,
			fileManagerName,
		),
	).join("");
	if (list.spaces.length === 0) {
		return `<div class="pet-console-space-empty" data-space-management-empty><p>还没有空间资料</p><span>桌宠第一次实际工作后，会在这里出现共享工作区。</span></div>`;
	}
	return `${renderNotes(list)}${groups}`;
}

export function renderSpaceManagementWindow({
	snapshot,
	available,
	fileManagerName = "文件管理器",
}: {
	snapshot: ConsoleSpaceManagementSnapshot;
	available: boolean;
	fileManagerName?: string;
}): string {
	if (!snapshot.open) return "";
	return `
		<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-console-space-modal" data-space-management-modal>
			<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim}" data-space-management-close></div>
			<section
				class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCompact} pet-console-space-window"
				role="dialog"
				aria-modal="true"
				aria-labelledby="space-management-title"
				tabindex="-1"
				data-space-management-dialog
			>
				<header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}">
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
						<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow}">助理空间</p>
						<h2 class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}" id="space-management-title">空间管理</h2>
					</div>
					<div class="pet-console-space-window__actions">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-space-management-refresh data-space-management-focus="refresh" ${available ? "" : "disabled"}>刷新</button>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-space-management-close data-space-management-focus="close">关闭</button>
					</div>
				</header>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-console-space-window__body" data-space-management-body>
					${renderBody(snapshot, available, fileManagerName)}
				</div>
			</section>
		</div>
	`.trim();
}

export interface MountSpaceManagementOptions {
	root: HTMLElement;
	signal: AbortSignal;
	controller: ConsoleSpaceManagementController;
	client?: AssistantSpaceAdminClient;
	syncMarkup(): void;
	toastController: PetConsoleToastController;
	openSpace(identity: PetAssistantSpaceIdentity): Promise<void>;
	copyText(text: string): Promise<void>;
}

export function mountSpaceManagementInteractions({
	root,
	signal,
	controller,
	client,
	syncMarkup,
	toastController,
	openSpace,
	copyText,
}: MountSpaceManagementOptions): () => void {
	const body = (): HTMLElement | null =>
		root.querySelector<HTMLElement>("[data-space-management-body]");

	/** 整页重绘会替换模态窗口；保存滚动与焦点，避免刷新/忙碌态把列表打回顶部。 */
	function rerender(): void {
		const scrollTop = body()?.scrollTop ?? 0;
		const active = document.activeElement as HTMLElement | null;
		const focusKey = active?.dataset.spaceManagementFocus;
		syncMarkup();
		const nextBody = body();
		if (nextBody) nextBody.scrollTop = scrollTop;
		const openMenuSpaceId = controller.getSnapshot().openMenuSpaceId;
		if (openMenuSpaceId) positionMenu(openMenuSpaceId);
		if (focusKey) {
			Array.from(root.querySelectorAll<HTMLElement>("[data-space-management-focus]"))
				.find((element) => element.dataset.spaceManagementFocus === focusKey)
				?.focus({ preventScroll: true });
		}
	}

	function menuFor(spaceId: string): HTMLElement | undefined {
		return Array.from(root.querySelectorAll<HTMLElement>("[data-space-management-menu]"))
			.find((element) => element.dataset.spaceManagementMenu === spaceId);
	}

	function triggerFor(spaceId: string): HTMLButtonElement | undefined {
		return Array.from(root.querySelectorAll<HTMLButtonElement>("[data-space-management-menu-trigger]"))
			.find((element) => element.dataset.spaceManagementMenuTrigger === spaceId);
	}

	function positionMenu(spaceId: string): void {
		const trigger = triggerFor(spaceId);
		const menu = menuFor(spaceId);
		if (!trigger || !menu || menu.hidden) return;
		clearFloatingMenuPosition(menu);
		positionFloatingMenu(trigger, menu);
	}

	/** 菜单开关直接改 DOM：重绘会丢掉滚动位置与刚算好的视口坐标。 */
	function applyMenuState(spaceId: string | null, restoreFocus = false): void {
		const previous = controller.getSnapshot().openMenuSpaceId;
		controller.setOpenMenuSpaceId(spaceId);
		for (const menu of root.querySelectorAll<HTMLElement>("[data-space-management-menu]")) {
			const id = menu.dataset.spaceManagementMenu;
			const open = id === spaceId;
			menu.hidden = !open;
			if (!open) clearFloatingMenuPosition(menu);
		}
		for (const trigger of root.querySelectorAll<HTMLButtonElement>("[data-space-management-menu-trigger]")) {
			trigger.setAttribute(
				"aria-expanded",
				String(trigger.dataset.spaceManagementMenuTrigger === spaceId),
			);
		}
		if (spaceId) {
			positionMenu(spaceId);
			menuFor(spaceId)?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
			return;
		}
		if (restoreFocus && previous) triggerFor(previous)?.focus({ preventScroll: true });
	}

	function focusHeaderAction(): void {
		root.querySelector<HTMLButtonElement>("[data-space-management-open]")?.focus();
	}

	function closeMenu(restoreFocus = false): void {
		applyMenuState(null, restoreFocus);
	}

	function toggleMenu(spaceId: string): void {
		const next = controller.getSnapshot().openMenuSpaceId === spaceId ? null : spaceId;
		applyMenuState(next);
	}

	function describeFailure(error: unknown): string {
		const code = typeof error === "string" ? error : (error as { code?: string } | null)?.code;
		return code?.trim() ? code : "space-action-failed";
	}

	function showFailure(title: string, error?: unknown): void {
		toastController.show({
			title,
			message: `空间操作未完成（${describeFailure(error)}），可重试。`,
		});
	}

	async function load(): Promise<void> {
		if (!client) {
			controller.setError("desktop-required");
			rerender();
			return;
		}
		const request = controller.beginRequest();
		if (!controller.getSnapshot().list) {
			controller.setLoading();
			rerender();
		}
		try {
			const list = await client.listSpaces();
			if (!controller.isCurrentRequest(request)) return;
			controller.setList(list);
		} catch (error) {
			if (!controller.isCurrentRequest(request)) return;
			controller.setError(describeFailure(error));
		}
		if (controller.isCurrentRequest(request)) rerender();
	}

	function openManagement(): void {
		controller.open();
		rerender();
		root.querySelector<HTMLElement>("[data-space-management-dialog]")?.focus();
		void load();
	}

	function closeManagement(): void {
		if (!controller.getSnapshot().open) return;
		controller.close();
		syncMarkup();
		focusHeaderAction();
	}

	function findSpace(spaceId: string): AssistantSpaceSummary | undefined {
		return controller.getSnapshot().list?.spaces.find((space) => space.spaceId === spaceId);
	}

	async function viewSpace(spaceId: string): Promise<void> {
		const snapshot = controller.getSnapshot();
		if (!snapshot.open || snapshot.busySpaceId) return;
		const space = findSpace(spaceId);
		if (!space || !space.viewable) return;
		controller.setOpenMenuSpaceId(null);
		controller.setBusySpaceId(spaceId);
		rerender();
		try {
			await openSpace({
				spaceId: space.spaceId,
				companionName: spaceRowName(space),
				ownership: space.ownership,
				...(space.spaceId === SHARED_SPACE_ID ? { binding: "shared" as const } : { binding: "dedicated" as const }),
			});
		} catch (error) {
			showFailure("空间未打开", error);
		} finally {
			// 忙碌态属于控制器而不是某次渲染；重绘换掉按钮后仍要清掉。
			controller.setBusySpaceId(null);
			rerender();
		}
	}

	async function openFolder(spaceId: string): Promise<void> {
		if (!client || controller.getSnapshot().busySpaceId) return;
		controller.setOpenMenuSpaceId(null);
		controller.setBusySpaceId(spaceId);
		rerender();
		try {
			await client.openSpaceFolder(spaceId);
		} catch (error) {
			showFailure("文件夹未打开", error);
		} finally {
			controller.setBusySpaceId(null);
			rerender();
		}
	}

	async function copyLocation(spaceId: string): Promise<void> {
		if (controller.getSnapshot().busySpaceId) return;
		const space = findSpace(spaceId);
		if (!space?.workspacePath) return;
		applyMenuState(null);
		try {
			await copyText(space.workspacePath);
			toastController.show({ title: "位置已复制", message: spaceRowName(space), tone: "success" });
		} catch {
			toastController.show({
				title: "无法复制位置",
				message: "当前环境不可用剪贴板写入。",
			});
		}
	}

	root.querySelector<HTMLButtonElement>("[data-space-management-open]")?.addEventListener(
		"click",
		() => openManagement(),
		{ signal },
	);

	root.querySelectorAll<HTMLElement>("[data-space-management-close]").forEach((element) => {
		element.addEventListener("click", () => closeManagement(), { signal });
	});
	root.querySelector<HTMLButtonElement>("[data-space-management-refresh]")?.addEventListener(
		"click",
		() => void load(),
		{ signal },
	);
	root.querySelector<HTMLButtonElement>("[data-space-management-retry]")?.addEventListener(
		"click",
		() => void load(),
		{ signal },
	);

	root.querySelectorAll<HTMLButtonElement>("[data-space-management-view]").forEach((button) => {
		button.addEventListener(
			"click",
			() => {
				const spaceId = button.dataset.spaceManagementView;
				if (spaceId) void viewSpace(spaceId);
			},
			{ signal },
		);
	});
	root.querySelectorAll<HTMLButtonElement>("[data-space-management-menu-trigger]").forEach((button) => {
		button.addEventListener(
			"click",
			() => {
				const spaceId = button.dataset.spaceManagementMenuTrigger;
				if (spaceId) toggleMenu(spaceId);
			},
			{ signal },
		);
	});
	root.querySelectorAll<HTMLButtonElement>("[data-space-management-open-folder]").forEach((button) => {
		button.addEventListener(
			"click",
			() => {
				const spaceId = button.dataset.spaceManagementOpenFolder;
				if (spaceId) void openFolder(spaceId);
			},
			{ signal },
		);
	});
	root.querySelectorAll<HTMLButtonElement>("[data-space-management-copy]").forEach((button) => {
		button.addEventListener(
			"click",
			() => {
				const spaceId = button.dataset.spaceManagementCopy;
				if (spaceId) void copyLocation(spaceId);
			},
			{ signal },
		);
	});

	const dialogKeydown = (event: KeyboardEvent): void => {
		if (!controller.getSnapshot().open) return;
		const dialog = root.querySelector<HTMLElement>("[data-space-management-dialog]");
		if (!dialog) return;
		const openMenuSpaceId = controller.getSnapshot().openMenuSpaceId;
		if (event.key === "Escape") {
			event.preventDefault();
			if (openMenuSpaceId) closeMenu(true);
			else closeManagement();
			return;
		}
		if (openMenuSpaceId && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
			const menu = Array.from(root.querySelectorAll<HTMLElement>("[data-space-management-menu]"))
				.find((element) => element.dataset.spaceManagementMenu === openMenuSpaceId);
			const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
			if (items.length === 0) return;
			event.preventDefault();
			const current = items.indexOf(document.activeElement as HTMLButtonElement);
			const next =
				event.key === "Home"
					? 0
					: event.key === "End"
						? items.length - 1
						: (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
			items[next].focus();
			return;
		}
		if (event.key !== "Tab") return;
		const focusable = Array.from(
			dialog.querySelectorAll<HTMLElement>(
				'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
			),
		);
		if (focusable.length === 0) return;
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	};
	root.addEventListener("keydown", dialogKeydown, { signal });

	const onOutsidePointer = (event: PointerEvent): void => {
		if (!controller.getSnapshot().openMenuSpaceId) return;
		const target = event.target as Element | null;
		if (target?.closest("[data-space-management-menu], [data-space-management-menu-trigger]")) return;
		applyMenuState(null);
	};
	root.ownerDocument.addEventListener("pointerdown", onOutsidePointer);
	signal.addEventListener(
		"abort",
		() => root.ownerDocument.removeEventListener("pointerdown", onOutsidePointer),
		{ once: true },
	);

	return (): void => {
		if (!controller.getSnapshot().open) return;
		void load();
	};
}
