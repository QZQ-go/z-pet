/**
 * “高级 → 关于 → 应用更新”两行的视图模型与就地刷新。
 *
 * 更新快照来自后台 Rust manager：检查结果、每块下载进度和安装状态都会主动推送。
 * 控制台曾用整页 `syncMarkup()` 消费这些通知，每次通知都替换主滚动域
 * （`.pet-console-main`），于是用户滚到“关于”点检查更新会被打回顶部，
 * 下载期间每次进度推送又把滚动位置清零（ZP-2026-0112 验收缺陷）。
 *
 * 这里集中这两行的文案来源，并提供不替换滚动容器的原地刷新。
 */
import type { AppUpdateSnapshot } from "../update/app-update-service";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type AppUpdateActionKind = "check" | "download" | "install";

/** 动作按钮的数据属性，渲染与原地刷新共用，避免两处漂移。 */
export const APP_UPDATE_ACTION_ATTRIBUTES: Record<AppUpdateActionKind, string> = {
	check: "data-app-update-check",
	download: "data-app-update-download",
	install: "data-app-update-install",
};

export interface AppUpdateSettingsModel {
	/** 未转义的纯文本；渲染时转义，原地刷新直接写 textContent。 */
	statusLabel: string;
	details: string;
	actionKind?: AppUpdateActionKind;
	actionLabel: string;
	autoCheckEnabled: boolean;
	autoCheckDisabled: boolean;
	autoCheckLabel: string;
	autoCheckHint: string;
}

export function describeAppUpdateSettings(
	snapshot?: AppUpdateSnapshot,
): AppUpdateSettingsModel {
	const status = snapshot?.status ?? "unsupported";
	const updateProgress = snapshot?.progress;
	const available = snapshot?.available;
	const versionLabel = available?.version || "新版本";
	const autoCheckEnabled = snapshot?.autoCheckEnabled ?? true;

	let statusLabel: string;
	switch (status) {
		case "idle":
			statusLabel = "尚未检查更新";
			break;
		case "available":
			statusLabel = snapshot?.error?.message ?? `可更新至 ${versionLabel}`;
			break;
		case "downloading":
			statusLabel = `正在下载${updateProgress?.total ? ` ${Math.round((updateProgress.downloaded / updateProgress.total) * 100)}%` : ""}`;
			break;
		case "ready":
			statusLabel = snapshot?.error?.code === "update-busy"
				? "有任务正在运行，安装已暂缓"
				: snapshot?.error?.message ?? `已下载 ${versionLabel}`;
			break;
		case "checking":
			statusLabel = "正在检查更新";
			break;
		case "up-to-date":
			statusLabel = "已是最新版本";
			break;
		case "error":
			statusLabel = snapshot?.error?.message ?? "检查更新失败";
			break;
		case "installing":
			statusLabel = "正在安装，应用即将重启";
			break;
		default:
			statusLabel = "浏览器预览不提供应用内更新";
	}

	const details = available
		? [available.date?.trim(), available.notes?.trim()]
				.filter((value): value is string => Boolean(value))
				.join(" · ")
		: "";

	let actionKind: AppUpdateActionKind | undefined;
	let actionLabel = "";
	if (status === "available") {
		actionKind = "download";
		actionLabel = "下载更新";
	} else if (status === "ready") {
		actionKind = "install";
		actionLabel = snapshot?.error ? "重试安装" : "重启更新";
	} else if (status === "error") {
		actionKind = "check";
		actionLabel = "重试";
	} else if (status === "idle" || status === "up-to-date") {
		actionKind = "check";
		actionLabel = "检查更新";
	}

	return {
		statusLabel,
		details,
		actionKind,
		actionLabel,
		autoCheckEnabled,
		autoCheckDisabled: status === "unsupported",
		autoCheckLabel: autoCheckEnabled ? "已开启" : "已关闭",
		autoCheckHint: snapshot?.autoCheckError ?? (
			status === "unsupported"
				? "仅已安装发行版支持后台检查"
				: "开启后每 12 小时检查一次，桌宠会在空闲时提醒你。每个新版本只提醒一次。"
		),
	};
}

export function readAppUpdateActionKind(
	button: HTMLElement,
): AppUpdateActionKind | undefined {
	return (Object.keys(APP_UPDATE_ACTION_ATTRIBUTES) as AppUpdateActionKind[]).find(
		(kind) => button.hasAttribute(APP_UPDATE_ACTION_ATTRIBUTES[kind]),
	);
}

/**
 * 只更新“应用更新 / 自动检查更新”两行的文案与动作按钮。
 *
 * 动作由控制台统一委托，自动检查开关只改属性和文本，保留焦点。
 * 返回 false 表示当前页面没有这两行（未挂载或不在“高级”），调用方应跳过。
 */
export function syncAppUpdateSettingsMarkup(
	host: HTMLElement,
	snapshot?: AppUpdateSnapshot,
): boolean {
	const row = host.querySelector<HTMLElement>("[data-app-update-workspace]");
	const status = row?.querySelector<HTMLElement>("[data-app-update-status]");
	if (!row || !status) return false;

	const model = describeAppUpdateSettings(snapshot);
	const ownerDocument = row.ownerDocument;

	status.textContent = model.statusLabel;

	const details = row.querySelector<HTMLElement>("[data-app-update-details]");
	if (!model.details) {
		details?.remove();
	} else {
		const nextDetails = details ?? ownerDocument.createElement("span");
		if (!details) {
			nextDetails.setAttribute("data-app-update-details", "");
			status.after(nextDetails);
		}
		if (nextDetails.textContent !== model.details) nextDetails.textContent = model.details;
	}

	const actions = row.querySelector<HTMLElement>("[data-app-update-actions]");
	if (actions) {
		const currentAction = actions.querySelector<HTMLButtonElement>("button");
		if (!model.actionKind) {
			actions.replaceChildren();
		} else if (
			!currentAction ||
			readAppUpdateActionKind(currentAction) !== model.actionKind
		) {
			const nextAction = ownerDocument.createElement("button");
			nextAction.type = "button";
			nextAction.className = PET_CONSOLE_UI_CLASSES.buttonGhostCompact;
			nextAction.setAttribute(APP_UPDATE_ACTION_ATTRIBUTES[model.actionKind], "");
			nextAction.textContent = model.actionLabel;
			actions.replaceChildren(nextAction);
		} else {
			currentAction.textContent = model.actionLabel;
		}
	}

	const autoCheckAction = host.querySelector<HTMLButtonElement>(
		"[data-app-update-auto-check]",
	);
	if (autoCheckAction) {
		autoCheckAction.setAttribute("aria-checked", String(model.autoCheckEnabled));
		autoCheckAction.toggleAttribute("disabled", model.autoCheckDisabled);
		autoCheckAction.textContent = model.autoCheckLabel;
	}

	const autoCheckHint = host.querySelector<HTMLElement>(
		"[data-app-update-auto-check-hint]",
	);
	if (autoCheckHint && autoCheckHint.textContent !== model.autoCheckHint) {
		autoCheckHint.textContent = model.autoCheckHint;
	}

	return true;
}
