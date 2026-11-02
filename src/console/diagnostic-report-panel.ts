import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";
import {
	buildSnapshotPreview,
	saveDiagnosticReportFile,
	type DiagnosticReportSnapshotPreview,
	type SaveDiagnosticReportResult,
} from "../diagnostics/diagnostic-report-export";

export interface DiagnosticReportPanelToast {
	show(options: {
		title: string;
		message?: string;
		tone?: "success" | "neutral" | "warning" | string;
	}): unknown;
}

export interface DiagnosticReportPanelOptions {
	/** Generates the frozen snapshot shown in the panel; called once per open. */
	generateReport: () => Promise<string>;
	copyToClipboard: (text: string) => Promise<void>;
	toastController: DiagnosticReportPanelToast;
	/** Injectable for tests. */
	saveReport?: (reportJson: string) => Promise<SaveDiagnosticReportResult>;
}

export interface DiagnosticReportPanelController {
	open(trigger: HTMLElement): void;
	dispose(): void;
}

/**
 * Shared low-sensitivity confirmation panel (ZP-2026-0162 §7.2): both the
 * copy and the save entry first build one frozen snapshot, show its sources,
 * coverage and privacy note, then let the user pick copy / save / cancel.
 * The snapshot is never silently refreshed while the panel is open.
 */
export function createDiagnosticReportPanel({
	generateReport,
	copyToClipboard,
	toastController,
	saveReport = (json) => saveDiagnosticReportFile(json),
}: DiagnosticReportPanelOptions): DiagnosticReportPanelController {
	const controller = new AbortController();
	let modal: HTMLElement | undefined;
	let returnFocus: HTMLElement | undefined;
	let busy = false;
	let preview: DiagnosticReportSnapshotPreview | null = null;

	function query<T extends HTMLElement>(selector: string): T | null {
		return modal?.querySelector<T>(selector) ?? null;
	}

	function close(): void {
		if (!modal) return;
		modal.remove();
		modal = undefined;
		preview = null;
		busy = false;
		returnFocus?.focus({ preventScroll: true });
		returnFocus = undefined;
	}

	function setBusy(next: boolean): void {
		busy = next;
		for (const button of modal?.querySelectorAll<HTMLButtonElement>(
			"[data-diagnostic-panel-copy], [data-diagnostic-panel-save]",
		) ?? []) {
			button.disabled = next;
		}
	}

	function renderPreviewBody(): void {
		const body = query<HTMLElement>("[data-diagnostic-panel-body]");
		if (!body || !preview) return;

		const sources = preview.sourceSummary
			.map(
				(source) =>
					`<tr><td>${source.source}</td><td>${
						source.available
							? source.returnedCount === null
								? "可用"
								: `${source.returnedCount} 条`
							: `不可用（${source.reason ?? "unknown"}）`
					}</td></tr>`,
			)
			.join("");

		body.innerHTML = `
			<p class="pet-diagnostic-panel-note">报告为低敏摘要，但仍可能包含错误摘要；分享前请自行确认内容。报告不会自动上传。</p>
			<dl class="pet-diagnostic-panel-meta">
				<div><dt>生成时间</dt><dd>${preview.generatedAt || "未知"}</dd></div>
				<div><dt>格式</dt><dd>JSON · schema v${preview.schemaVersion}</dd></div>
				<div><dt>大小</dt><dd>${(preview.byteLength / 1024).toFixed(1)} KiB</dd></div>
				<div><dt>省略项</dt><dd>${preview.omissionCount}</dd></div>
			</dl>
			<table class="pet-diagnostic-panel-sources"><thead><tr><th>来源</th><th>状态</th></tr></thead><tbody>${sources}</tbody></table>`;
	}

	async function prepare(): Promise<void> {
		try {
			const json = await generateReport();
			if (!modal) return;
			preview = buildSnapshotPreview(json);
			renderPreviewBody();
			const copyButton = query<HTMLButtonElement>("[data-diagnostic-panel-copy]");
			const saveButton = query<HTMLButtonElement>("[data-diagnostic-panel-save]");
			if (copyButton) copyButton.disabled = false;
			if (saveButton) saveButton.disabled = false;
		} catch {
			if (!modal) return;
			const body = query<HTMLElement>("[data-diagnostic-panel-body]");
			if (body) {
				body.innerHTML =
					'<p class="pet-diagnostic-panel-note" role="alert">报告生成失败；可关闭后重试。复制与保存暂不可用。</p>';
			}
		}
	}

	async function copy(): Promise<void> {
		if (!preview) return;
		try {
			await copyToClipboard(preview.json);
			toastController.show({
				title: "诊断报告已复制",
				message: "已将脱敏报告复制到剪贴板。",
				tone: "success" as const,
			});
			close();
		} catch {
			toastController.show({
				title: "诊断报告复制失败",
				message: "剪贴板写入失败；报告仍可保存为文件。",
				tone: "neutral" as const,
			});
		}
	}

	async function save(): Promise<void> {
		if (!preview) return;
		const result = await saveReport(preview.json);
		if (result.status === "cancelled") return;
		if (result.status === "saved") {
			toastController.show({
				title: "诊断报告已保存",
				message: `已保存到所选位置。`,
				tone: "success" as const,
			});
			close();
			return;
		}
		toastController.show({
			title: "诊断报告保存失败",
			message: `原因：${result.reason}。报告仍可复制到剪贴板。`,
			tone: "neutral" as const,
		});
	}

	function open(trigger: HTMLElement): void {
		if (modal) return;
		returnFocus = trigger;
		preview = null;

		modal = document.createElement("div");
		modal.className = `${ui.secondaryWindowModal} pet-diagnostic-panel-modal`;
		modal.innerHTML = `
			<div class="${ui.secondaryWindowScrim}" data-diagnostic-panel-close></div>
			<form class="${ui.secondaryWindowCompact} ${ui.compactControls} pet-ui-standard-actions pet-diagnostic-panel" role="dialog" aria-modal="true" aria-labelledby="pet-diagnostic-panel-title" tabindex="-1">
				<header class="${ui.secondaryWindowHeader}">
					<h2 id="pet-diagnostic-panel-title" class="${ui.secondaryWindowTitle}">诊断报告</h2>
					<button class="${ui.secondaryWindowClose}" type="button" data-diagnostic-panel-close aria-label="关闭诊断报告窗口">×</button>
				</header>
				<div class="${ui.secondaryWindowBody}">
					<div class="pet-diagnostic-panel-body" data-diagnostic-panel-body><p role="status">正在生成报告快照…</p></div>
				</div>
				<footer class="${ui.secondaryWindowFooter}">
					<button class="${ui.buttonGhost}" type="button" data-diagnostic-panel-close>取消</button>
					<button class="${ui.buttonGhost}" type="button" data-diagnostic-panel-copy disabled>复制到剪贴板</button>
					<button class="${ui.buttonPrimary}" type="button" data-diagnostic-panel-save disabled>保存为 JSON…</button>
				</footer>
			</form>`;

		document.body.append(modal);
		query<HTMLElement>("[role=dialog]")?.focus();

		modal.addEventListener(
			"click",
			(event) => {
				if (
					!busy &&
					event.target instanceof Element &&
					event.target.closest("[data-diagnostic-panel-close]")
				) {
					close();
				}
			},
			{ signal: controller.signal },
		);
		modal.addEventListener(
			"submit",
			(event) => event.preventDefault(),
			{ signal: controller.signal },
		);
		modal.addEventListener(
			"click",
			(event) => {
				if (busy || !(event.target instanceof Element)) return;
				if (event.target.closest("[data-diagnostic-panel-copy]")) {
					setBusy(true);
					void copy().finally(() => setBusy(false));
				} else if (event.target.closest("[data-diagnostic-panel-save]")) {
					setBusy(true);
					void save().finally(() => setBusy(false));
				}
			},
			{ signal: controller.signal },
		);

		void prepare();
	}

	window.addEventListener(
		"keydown",
		(event) => {
			if (!modal) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopImmediatePropagation();
				if (!busy) close();
				return;
			}
			if (event.key !== "Tab") return;
			const controls = [
				...modal.querySelectorAll<HTMLElement>(
					"button:not(:disabled)",
				),
			];
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (!first) {
				event.preventDefault();
				query<HTMLElement>("[role=dialog]")?.focus();
			} else if (
				event.shiftKey &&
				(document.activeElement === first ||
					!controls.includes(document.activeElement as HTMLElement))
			) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		},
		{ signal: controller.signal },
	);

	return {
		open,
		dispose() {
			controller.abort();
			close();
		},
	};
}
