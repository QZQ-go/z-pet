import { isTauriRuntime } from "../pet-app/runtime-environment";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepository } from "../state/pet-preferences-repository";
import {
	exportLegacyPreferencesCandidateFile,
	importLegacyPreferencesCandidateFile,
	listLegacyPreferencesCandidates,
	parseLegacyPreferencesCandidateFile,
	restoreArchivedLegacyPreferencesCandidate,
} from "../state/pet-preferences-legacy-recovery";
import type { LegacyCandidateSummary } from "../state/pet-preferences-repository";
import type { PetConsoleToastController } from "./pet-console-toast";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

const CANDIDATE_SOURCE_LABELS: Record<string, string> = {
	"tauri-dev-origin": "开发构建",
	"tauri-packaged-origin": "正式构建",
	"manual-import": "导入文件",
	"browser-dev-origin": "浏览器开发",
};

const CANDIDATE_STATUS_LABELS: Record<string, string> = {
	parsed: "可恢复",
	"invalid-json": "内容损坏",
	oversized: "超过大小上限",
	unreadable: "无法读取",
};

function candidateSourceLabel(sourceCategory: string): string {
	return CANDIDATE_SOURCE_LABELS[sourceCategory] ?? sourceCategory;
}

/** 跨环境读取文件文本：jsdom 等环境缺少 Blob.text()，回落 FileReader。 */
function readFileText(file: File): Promise<string> {
	if (typeof file.text === "function") {
		return file.text();
	}

	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error ?? new Error("Unable to read file"));
		reader.readAsText(file);
	});
}

function candidateStatusLabel(parseStatus: string): string {
	return CANDIDATE_STATUS_LABELS[parseStatus] ?? parseStatus;
}

function formatCandidateTime(collectedAt: string): string {
	const parsed = new Date(collectedAt);
	return Number.isNaN(parsed.getTime()) ? collectedAt : parsed.toLocaleString();
}

function renderCandidateRow(summary: LegacyCandidateSummary): string {
	const restorable = summary.parseStatus === "parsed";
	const hashPrefix = summary.contentHash.replace(/^unavailable:/, "").slice(0, 16);

	return `
		<li class="pet-legacy-recovery-row" data-legacy-candidate-id="${summary.candidateId}">
			<div class="pet-legacy-recovery-row__copy">
				<strong>${candidateSourceLabel(summary.sourceCategory)}${summary.originNote ? ` · ${summary.originNote}` : ""}</strong>
				<span>${restorable ? `${summary.suiteCount ?? 0} 个套组` : candidateStatusLabel(summary.parseStatus)} · ${hashPrefix} · ${formatCandidateTime(summary.collectedAt)}</span>
			</div>
			<div class="pet-legacy-recovery-row__actions">
				${restorable ? `<button class="${ui.buttonGhost}" type="button" data-legacy-recovery-restore>恢复</button>` : ""}
			</div>
		</li>
	`.trim();
}

export function renderLegacyRecoverySettingsGroup(): string {
	return `
		<section class="pet-console-advanced-group" data-legacy-recovery-workspace>
			<div class="pet-console-advanced-group__header"><h2>旧设置</h2></div>
			<div class="pet-console-advanced-block">
				<div class="pet-console-advanced-row">
					<div class="pet-console-advanced-row__copy"><strong>旧设置候选</strong><span>查看迁移前本地旧设置的留档候选，恢复或导入候选文件</span></div>
					<div class="pet-console-advanced-row__actions"><button class="${ui.buttonGhost}" type="button" data-legacy-recovery-open>查看候选</button></div>
				</div>
			</div>
		</section>
	`.trim();
}

interface LegacyRecoveryPanelOptions {
	root: HTMLElement;
	toastController: Pick<PetConsoleToastController, "show">;
	/** 整库替换提交（canonical 已建立时的恢复路径）。 */
	operations: Pick<PetPreferencesOperations, "replacePreferences">;
	onRestored: () => void;
}

export function mountLegacyRecoveryPanelInteractions({
	root,
	toastController,
	operations,
	onRestored,
}: LegacyRecoveryPanelOptions): () => void {
	const controller = new AbortController();
	let modal: HTMLElement | null = null;
	let busy = false;
	let disposed = false;
	let returnFocus: HTMLElement | null = null;
	let restoreBackground: (() => void) | null = null;
	let confirmingCandidateId: string | null = null;

	const query = <T extends HTMLElement>(selector: string): T | null =>
		modal?.querySelector<T>(selector) ?? null;
	const setError = (message: string): void => {
		const error = query<HTMLElement>("[data-legacy-recovery-error]");
		if (error) {
			error.textContent = message;
			error.hidden = !message;
		}
	};
	const setBusy = (next: boolean): void => {
		busy = next;
		query<HTMLElement>("[role=dialog]")?.setAttribute("aria-busy", String(next));
		modal?.querySelectorAll<HTMLButtonElement>("button").forEach((control) => {
			control.disabled = next;
		});
	};

	const renderCandidates = (candidates: LegacyCandidateSummary[]): void => {
		const body = query<HTMLElement>("[data-legacy-recovery-body]");
		if (!body) return;

		if (candidates.length === 0) {
			body.innerHTML = `
				<p class="pet-legacy-recovery-note">暂无留档候选。迁移前的旧设置会在此留档；也可以从其他设备导入候选文件。</p>
			`;
			return;
		}

		body.innerHTML = `
			<ul class="pet-legacy-recovery-list" data-legacy-recovery-list>
				${candidates.map(renderCandidateRow).join("")}
			</ul>
		`;
	};

	const refresh = async (): Promise<void> => {
		setBusy(true);
		setError("");
		try {
			const candidates = await listLegacyPreferencesCandidates();
			if (disposed || !modal) return;
			renderCandidates(candidates);
		} catch {
			if (!disposed && modal) {
				renderCandidates([]);
				setError("无法读取候选列表，请稍后重试。");
			}
		} finally {
			setBusy(false);
		}
	};

	const showRestoreConfirmation = (candidateId: string): void => {
		confirmingCandidateId = candidateId;
		const confirmHost = query<HTMLElement>("[data-legacy-recovery-confirm]");
		if (!confirmHost) return;
		confirmHost.hidden = false;
		const copy = confirmHost.querySelector<HTMLElement>("[data-legacy-recovery-confirm-copy]");
		if (copy) {
			copy.textContent = "将用该候选整体替换当前所有偏好设置（套组、图库、人格与应用偏好）。当前设置会先保留恢复点。";
		}
		confirmHost.querySelector<HTMLButtonElement>("[data-legacy-recovery-confirm-accept]")?.focus();
	};

	const hideRestoreConfirmation = (): void => {
		confirmingCandidateId = null;
		const confirmHost = query<HTMLElement>("[data-legacy-recovery-confirm]");
		if (confirmHost) confirmHost.hidden = true;
	};

	const restore = async (candidateId: string): Promise<void> => {
		setBusy(true);
		setError("");
		try {
			const result = await restoreArchivedLegacyPreferencesCandidate(candidateId, {
				commit: (next) => operations.replacePreferences(next),
			});

			if (disposed) return;

			if (result.status === "restored") {
				close();
				onRestored();
				toastController.show({ title: "旧设置已恢复", message: "当前偏好设置已被候选内容整体替换。", tone: "success" });
				return;
			}

			if (result.status === "conflict") {
				await refresh();
				setError("偏好设置刚刚发生了变化，请重新确认后再恢复。");
				return;
			}

			if (result.status === "candidate-unavailable" || result.status === "invalid-candidate") {
				await refresh();
				setError("该候选已不可用或内容无效。");
				return;
			}

			setError("恢复失败，请稍后重试。");
		} finally {
			setBusy(false);
		}
	};

	const importFile = async (file: File): Promise<void> => {
		setBusy(true);
		setError("");
		try {
			const text = await readFileText(file);
			const parsed = parseLegacyPreferencesCandidateFile(text);
			if ("error" in parsed) {
				setError(parsed.error === "invalid-json" ? "候选文件不是有效的 JSON。" : "该文件不是 z-pet 旧设置候选文件。");
				return;
			}

			const result = await importLegacyPreferencesCandidateFile({
				raw: parsed.raw,
				originNote: parsed.originNote,
			});

			if (disposed) return;

			if (result.status === "archived") {
				toastController.show({ title: "候选已导入", tone: "success" });
				await refresh();
				return;
			}
			if (result.status === "already-archived") {
				toastController.show({ title: "候选已存在", message: "相同内容的候选此前已留档。", tone: "neutral" });
				return;
			}
			if (result.status === "invalid-request") {
				setError(result.reason === "oversized" ? "候选内容超过大小上限。" : "候选内容为空。");
				return;
			}

			setError("导入失败，请稍后重试。");
		} catch {
			if (!disposed) setError("无法读取候选文件，请重试。");
		} finally {
			setBusy(false);
		}
	};

	const exportCurrentOriginCandidate = (): void => {
		const exported = exportLegacyPreferencesCandidateFile();
		if (!exported) {
			setError("当前页面没有可导出的旧设置。");
			return;
		}

		const blob = new Blob([exported.content], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = exported.fileName;
		anchor.click();
		URL.revokeObjectURL(url);
		toastController.show({ title: "候选已导出", message: `已生成 ${exported.fileName}。`, tone: "success" });
	};

	const close = (restoreFocus = true): void => {
		modal?.remove();
		modal = null;
		confirmingCandidateId = null;
		restoreBackground?.();
		restoreBackground = null;
		if (restoreFocus && returnFocus?.isConnected) returnFocus.focus();
		returnFocus = null;
	};

	const open = (trigger: HTMLElement): void => {
		if (modal) return;
		returnFocus = trigger;
		modal = document.createElement("div");
		modal.className = `${ui.secondaryWindowModal} pet-legacy-recovery-modal`;
		modal.dataset.legacyRecoveryModal = "true";
		modal.innerHTML = `
			<div class="${ui.secondaryWindowScrim}" data-legacy-recovery-close></div>
			<form class="${ui.secondaryWindow} pet-legacy-recovery-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-legacy-recovery-title" tabindex="-1" novalidate>
				<header class="${ui.secondaryWindowHeader}">
					<h2 id="pet-legacy-recovery-title" class="${ui.secondaryWindowTitle}">旧设置候选</h2>
					<button class="${ui.secondaryWindowClose}" type="button" data-legacy-recovery-close aria-label="关闭旧设置候选窗口">×</button>
				</header>
				<div class="${ui.secondaryWindowBody}">
					<div class="pet-legacy-recovery-body" data-legacy-recovery-body>
						<p class="pet-legacy-recovery-note" role="status">${isTauriRuntime() ? "正在读取…" : "正在读取…"}</p>
					</div>
					<div class="pet-legacy-recovery-confirm" data-legacy-recovery-confirm hidden>
						<p data-legacy-recovery-confirm-copy></p>
						<div class="pet-legacy-recovery-confirm__actions">
							<button class="${ui.buttonGhost}" type="button" data-legacy-recovery-confirm-cancel>取消</button>
							<button class="${ui.buttonDanger}" type="button" data-legacy-recovery-confirm-accept>确认恢复</button>
						</div>
					</div>
					<p class="pet-legacy-recovery-error" data-legacy-recovery-error role="alert" hidden></p>
				</div>
				<footer class="${ui.secondaryWindowFooter}">
					<button class="${ui.buttonGhost}" type="button" data-legacy-recovery-import>导入候选文件</button>
					<button class="${ui.buttonGhost}" type="button" data-legacy-recovery-export>导出当前候选</button>
					<button class="${ui.buttonGhost}" type="button" data-legacy-recovery-close>关闭</button>
				</footer>
			</form>`;

		const background = [...root.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
		const previousInert = background.map((child) => child.hasAttribute("inert"));
		background.forEach((child) => child.setAttribute("inert", ""));
		restoreBackground = () => background.forEach((child, index) => { if (!previousInert[index]) child.removeAttribute("inert"); });
		root.append(modal);
		query<HTMLElement>("[role=dialog]")?.focus();

		if (!isTauriRuntime()) {
			renderCandidates([]);
			const body = query<HTMLElement>("[data-legacy-recovery-body]");
			if (body) {
				body.innerHTML = `<p class="pet-legacy-recovery-note">旧设置候选的检查与恢复只在桌面应用中可用。浏览器开发页面的设置保存在独立沙盒中。</p>`;
			}
			return;
		}

		void refresh();
	};

	root.querySelector<HTMLElement>("[data-legacy-recovery-open]")?.addEventListener("click", (event) => open(event.currentTarget as HTMLElement), { signal: controller.signal });

	const handleModalClick = (event: Event): void => {
		if (!(event.target instanceof Element) || busy) return;
		if (event.target.closest("[data-legacy-recovery-close]")) {
			close();
			return;
		}
		if (event.target.closest("[data-legacy-recovery-export]")) {
			exportCurrentOriginCandidate();
			return;
		}
		if (event.target.closest("[data-legacy-recovery-confirm-cancel]")) {
			hideRestoreConfirmation();
			return;
		}
		const confirmAccept = event.target.closest<HTMLButtonElement>("[data-legacy-recovery-confirm-accept]");
		if (confirmAccept && confirmingCandidateId) {
			const candidateId = confirmingCandidateId;
			hideRestoreConfirmation();
			void restore(candidateId);
			return;
		}
		const restoreButton = event.target.closest<HTMLButtonElement>("[data-legacy-recovery-restore]");
		if (restoreButton) {
			const row = restoreButton.closest<HTMLElement>("[data-legacy-candidate-id]");
			const candidateId = row?.dataset.legacyCandidateId;
			if (candidateId) showRestoreConfirmation(candidateId);
		}
	};

	const importInput = document.createElement("input");
	importInput.type = "file";
	importInput.accept = "application/json,.json";
	importInput.hidden = true;
	importInput.dataset.legacyRecoveryFileInput = "true";
	importInput.addEventListener("change", () => {
		const file = importInput.files?.[0];
		importInput.value = "";
		if (file && modal) void importFile(file);
	}, { signal: controller.signal });

	const handleImportClick = (event: Event): void => {
		if (busy || !(event.target instanceof Element) || !event.target.closest("[data-legacy-recovery-import]")) return;
		if (modal) importInput.click();
	};

	root.addEventListener("click", (event) => {
		if (!modal) return;
		handleModalClick(event);
		handleImportClick(event);
	}, { signal: controller.signal });

	root.addEventListener("keydown", (event) => {
		if (!modal) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!busy) close();
			return;
		}
		if (event.key !== "Tab") return;
		const controls = [...modal.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((control) => !control.closest("[hidden]"));
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (!first) { event.preventDefault(); query<HTMLElement>("[role=dialog]")?.focus(); }
		else if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last.focus(); }
		else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); first.focus(); }
	}, { capture: true, signal: controller.signal });

	root.append(importInput);

	return () => {
		disposed = true;
		controller.abort();
		importInput.remove();
		close(false);
	};
}

/**
 * needs-selection bootstrap 表面：canonical 未建立且存在多份留档候选时，
 * 由用户显式选定一份初始化（或导入候选文件后重试）。
 */
export function mountConsoleLegacySelectionSurface(
	root: HTMLElement,
	options: {
		pendingCandidates: LegacyCandidateSummary[];
		repository: Pick<PetPreferencesRepository, "initializeFromLegacy">;
		reload?: () => void;
	},
): () => void {
	const controller = new AbortController();
	const reload = options.reload ?? (() => window.location.reload());
	let busy = false;
	let status: HTMLElement | null = null;

	const setStatus = (message: string): void => {
		if (status) status.textContent = message;
	};

	const select = async (candidateId: string): Promise<void> => {
		if (busy) return;
		busy = true;
		setStatus("正在初始化偏好设置…");
		try {
			const initialization = await options.repository.initializeFromLegacy({
				status: "selected",
				candidateId,
			});
			if (initialization.status === "ready") {
				setStatus("已应用所选候选，正在重新打开控制台…");
				reload();
				return;
			}
			setStatus(
				initialization.status === "invalid-legacy"
					? "所选候选无法使用，请选择其他候选。"
					: "初始化失败，请稍后重试。",
			);
		} catch {
			setStatus("初始化失败，请稍后重试。");
		} finally {
			busy = false;
		}
	};

	const importFile = async (file: File): Promise<void> => {
		if (busy) return;
		busy = true;
		setStatus("正在导入候选文件…");
		try {
			const text = await readFileText(file);
			const parsed = parseLegacyPreferencesCandidateFile(text);
			if ("error" in parsed) {
				setStatus(parsed.error === "invalid-json" ? "候选文件不是有效的 JSON。" : "该文件不是 z-pet 旧设置候选文件。");
				return;
			}

			const result = await importLegacyPreferencesCandidateFile({
				raw: parsed.raw,
				originNote: parsed.originNote,
			});
			if (result.status === "archived") {
				setStatus("候选已导入，请在列表中选择它。");
				reload();
				return;
			}
			if (result.status === "already-archived") {
				setStatus("相同内容的候选此前已留档，请在列表中选择。");
				return;
			}
			setStatus(result.status === "invalid-request" ? "候选内容为空或超过大小上限。" : "导入失败，请稍后重试。");
		} catch {
			setStatus("无法读取候选文件，请重试。");
		} finally {
			busy = false;
		}
	};

	root.innerHTML = `
		<div class="console-bootstrap-failure" data-console-needs-selection>
			<h2>检测到多份迁移前的旧设置</h2>
			<p>为避免静默覆盖，请选择要沿用的一份候选来初始化偏好设置；其他候选会继续留档，之后可在控制台的「高级 → 旧设置」中检查或恢复。</p>
			<ul class="pet-legacy-selection-list" data-legacy-selection-candidates>
				${options.pendingCandidates.map((summary) => {
					const selectable = summary.parseStatus === "parsed";
					return `
						<li class="pet-legacy-recovery-row" data-legacy-candidate-id="${summary.candidateId}">
							<div class="pet-legacy-recovery-row__copy">
								<strong>${candidateSourceLabel(summary.sourceCategory)}${summary.originNote ? ` · ${summary.originNote}` : ""}</strong>
								<span>${selectable ? `${summary.suiteCount ?? 0} 个套组` : candidateStatusLabel(summary.parseStatus)} · ${summary.contentHash.slice(0, 16)} · ${formatCandidateTime(summary.collectedAt)}</span>
							</div>
							<div class="pet-legacy-recovery-row__actions">
								${selectable ? `<button class="${ui.buttonGhost}" type="button" data-legacy-selection-select>使用这份候选</button>` : ""}
							</div>
						</li>
					`.trim();
				}).join("")}
			</ul>
			<div class="pet-legacy-selection-actions">
				<button class="${ui.buttonGhost}" type="button" data-legacy-selection-import>导入候选文件</button>
			</div>
			<p class="pet-legacy-recovery-note" data-legacy-selection-status role="status"></p>
		</div>
	`.trim();

	status = root.querySelector<HTMLElement>("[data-legacy-selection-status]");

	const importInput = document.createElement("input");
	importInput.type = "file";
	importInput.accept = "application/json,.json";
	importInput.hidden = true;
	importInput.dataset.legacySelectionFileInput = "true";
	importInput.addEventListener("change", () => {
		const file = importInput.files?.[0];
		importInput.value = "";
		if (file) void importFile(file);
	}, { signal: controller.signal });
	root.append(importInput);

	root.addEventListener("click", (event) => {
		if (!(event.target instanceof Element) || busy) return;
		const selectButton = event.target.closest<HTMLButtonElement>("[data-legacy-selection-select]");
		if (selectButton) {
			const row = selectButton.closest<HTMLElement>("[data-legacy-candidate-id]");
			const candidateId = row?.dataset.legacyCandidateId;
			if (candidateId) void select(candidateId);
			return;
		}
		if (event.target.closest("[data-legacy-selection-import]")) importInput.click();
	}, { signal: controller.signal });

	return () => {
		controller.abort();
		importInput.remove();
	};
}
