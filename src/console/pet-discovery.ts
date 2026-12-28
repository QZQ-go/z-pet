import { arePetRecommendationsDismissed, type PetPreferences } from "../state/pet-preferences";
import type { InstallJobSummary } from "../suite/pet-install-job-client";
import type { PetHubClient, PetHubPet } from "./pet-hub-client";
import { PetHubPreviews } from "./pet-hub-preview";
import type { PetConsoleToastController } from "./pet-console-toast";
import { escapeHtml } from "./rendering";
import { formatSuiteSizeLabel } from "./suite-card-summary";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

interface DiscoveryMount {
	root: HTMLElement;
	signal: AbortSignal;
	getPreferences(): PetPreferences;
	dismiss(): Promise<boolean>;
	track(job: InstallJobSummary): void;
	toast: PetConsoleToastController;
}

interface Download {
	operationId: string;
	releaseId: string;
	expectedActiveSuiteId?: string;
	job?: InstallJobSummary;
}

function ownedStatus(pet: PetHubPet, { suiteLibrary }: PetPreferences): string {
	let owned = false;
	for (const suite of suiteLibrary.suites) {
		if (!suite.importedPackageSha256 || !pet.hashes.includes(suite.importedPackageSha256)) continue;
		if (suite.id === suiteLibrary.activeSuiteId) return "正在使用";
		owned = true;
	}
	return owned ? "已拥有" : "";
}

function downloadError(reason: unknown): string {
	switch (reason) {
		case "hub-integrity": return "文件校验未通过，请刷新后再试。";
		case "hub-incompatible": return "当前版本不支持这份桌宠包。";
		case "hub-unavailable": return "此版本已下架，请刷新桌宠列表。";
		case "install-queue-full": return "安装队列已满，请稍后重试。";
		case "io-error":
		case "storage-failure": return "保存失败，请检查可用空间。";
		default: return "请检查网络连接后重试，当前桌宠未改变。";
	}
}

// 与控制台同寿命。偏好变更会重建整个 section，目录请求和用户本次明确
// 发出的换宠指令需跨重建保留；退出控制台后，持久安装任务只负责入库。
export class PetDiscovery {
	private view: "mine" | "discover" = "mine";
	private pets?: PetHubPet[];
	private loading = false;
	private failed = false;
	private download?: Download;
	private lastFinishedId?: string;
	private mounted?: DiscoveryMount;
	private cards?: AbortController;
	private previews?: PetHubPreviews;

	constructor(private readonly client?: PetHubClient) {
		if (client) this.previews = new PetHubPreviews(client);
	}

	leave(): void {
		this.view = "mine";
		if (this.download) this.download.expectedActiveSuiteId = undefined;
	}

	mount(mount: DiscoveryMount): void {
		this.mounted = mount;
		const { root, signal } = mount;
		signal.addEventListener("abort", () => {
			this.mounted = undefined;
			this.cards?.abort();
		}, { once: true });
		const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-hub-tab]"));
		const select = (discover: boolean) => {
			this.view = discover ? "discover" : "mine";
			this.render();
			tabs[Number(discover)].focus({ preventScroll: true });
			const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
			if (main) main.scrollTop = 0;
		};
		tabs.forEach((tab, index) => {
			tab.onclick = () => select(index === 1);
			tab.onkeydown = (event) => {
				if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
				event.preventDefault();
				select(event.key === "End" || (event.key !== "Home" && index === 0));
			};
		});
		root.querySelector<HTMLButtonElement>("[data-hub-refresh]")!.onclick = () => void this.load();
		root.addEventListener("click", (event) => {
			if (!(event.target instanceof Element)) return;
			const target = event.target.closest<HTMLElement>("button");
			if (!target) return;
			if (target.matches("[data-hub-all]")) select(true);
			if (this.view === "discover" && target.matches('[data-console-target="suite"]')) select(false);
			if (target.matches("[data-hub-retry]")) void this.load();
			if (target.matches("[data-hub-dismiss]")) {
				target.setAttribute("disabled", "");
				void mount.dismiss().catch(() => false).then((saved) => {
					if (signal.aborted) return;
					if (saved) {
						if (this.view === "mine") select(false);
					} else {
						target.removeAttribute("disabled");
						mount.toast.show({ title: "未能隐藏推荐", message: "请稍后重试。" });
					}
				});
			}
			const id = target.closest<HTMLElement>("[data-hub-pet]")?.dataset.hubPet;
			if (!id) return;
			const pet = this.pets?.find((item) => item.id === id);
			if (!pet) return;
			if (target.matches("[data-hub-preview]")) {
				this.previews?.open(pet, target, signal, this.actions(pet, mount.getPreferences(), true),
					(activate) => void this.install(pet, activate));
			}
			if (target.matches("[data-hub-install]")) void this.install(pet, true);
		}, { signal });
		this.render();
		if (this.download?.job) mount.track(this.download.job);
	}

	// 终态可能先于 invoke 返回，也可能由事件和轮询同时到达。
	finish(operationId: string): Download | "duplicate" | undefined {
		if (operationId === this.lastFinishedId) return "duplicate";
		if (operationId !== this.download?.operationId) return;
		const download = this.download;
		this.lastFinishedId = operationId;
		this.download = undefined;
		return download;
	}

	private async install(pet: PetHubPet, activate: boolean): Promise<void> {
		if (!this.client || this.download || !this.mounted) return;
		const preferences = this.mounted.getPreferences();
		if (ownedStatus(pet, preferences)) return;
		const download: Download = {
			releaseId: pet.releaseId,
			operationId: "hub-" + crypto.randomUUID(),
			expectedActiveSuiteId: activate ? preferences.suiteLibrary.activeSuiteId : undefined,
		};
		this.download = download;
		this.render();
		try {
			const job = await this.client.install(pet.id, pet.releaseId, download.operationId);
			if (this.download !== download) return;
			download.job = job;
			this.render();
			this.mounted?.track(job);
		} catch (error) {
			if (this.download !== download) return;
			this.download = undefined;
			this.render();
			this.mounted?.toast.show({ title: "桌宠下载失败", message: downloadError(error) });
		}
	}

	private async load(): Promise<void> {
		if (!this.client || this.loading) return;
		this.loading = true;
		this.failed = false;
		this.render();
		try {
			this.pets = await this.client.catalog();
		} catch {
			this.failed = true;
		} finally {
			this.loading = false;
			this.render();
		}
	}

	private actions(pet: PetHubPet, preferences: PetPreferences, detail = false): string {
		const owned = ownedStatus(pet, preferences);
		const busy = this.download?.releaseId === pet.releaseId;
		const label = owned || (busy ? this.download?.job ? "安装中…" : "下载中…" : "下载并换上");
		const disabled = owned || this.download ? " disabled" : "";
		return `${detail && !owned ? `<button class="${ui.buttonGhost}" type="button" data-hub-install="save"${disabled}>仅下载</button>` : ""}
			<button type="button" class="${owned ? ui.buttonGhost : ui.buttonPrimary}" data-hub-install="activate"${disabled}>${label}</button>`;
	}

	private card(pet: PetHubPet, preferences: PetPreferences): string {
		const name = escapeHtml(pet.name);
		const meta = [...pet.tags.slice(0, 2), formatSuiteSizeLabel(pet.sizeBytes)].join(" · ");
		return `<article class="${ui.surfaceCard} pet-console-suite-card" data-hub-pet="${escapeHtml(pet.id)}">
			<div class="pet-console-image-preview pet-console-suite-card__preview"><div class="pet-hub-stage"></div></div>
			<div class="pet-console-suite-card__content">
				<h3 title="${name}">${name}</h3>
				<p class="pet-console-suite-card__metrics" title="${escapeHtml(meta)}">${escapeHtml(meta)}</p>
			</div>
			<div class="pet-console-suite-card__actions">
				<button type="button" class="${ui.buttonGhost}" data-hub-preview>${pet.previews.length ? "预览动作" : "查看详情"}</button>
				${this.actions(pet, preferences)}
			</div>
		</article>`;
	}

	private render(): void {
		if (!this.mounted) return;
		const { root, getPreferences } = this.mounted;
		const preferences = getPreferences();
		const discover = this.view === "discover";
		const recommend = !discover && !!this.client && !arePetRecommendationsDismissed(preferences);
		const workspace = root.querySelector<HTMLElement>("[data-suite-workspace]")!;
		const online = workspace.querySelector<HTMLElement>("[data-hub-online]")!;
		const refresh = root.querySelector<HTMLButtonElement>("[data-hub-refresh]")!;
		this.cards?.abort();
		online.replaceChildren();
		root.querySelectorAll<HTMLButtonElement>("[data-hub-tab]").forEach((tab) => {
			const selected = tab.dataset.hubTab === this.view;
			tab.setAttribute("aria-selected", String(selected));
			tab.tabIndex = selected ? 0 : -1;
		});
		root.querySelector<HTMLElement>("[data-suite-library]")!.hidden = discover;
		refresh.hidden = !discover || !this.client;
		refresh.disabled = this.loading;
		workspace.querySelector<HTMLElement>("[data-hub-local]")!.hidden = discover;
		workspace.querySelector<HTMLElement>("[data-hub-owned]")!.hidden = !recommend;
		const count = preferences.suiteLibrary.suites.length;
		workspace.dataset.recommend = recommend ? String(count) : "";
		online.hidden = !discover && !recommend;
		online.setAttribute("role", recommend ? "region" : "tabpanel");
		online.setAttribute("aria-labelledby", recommend ? "pet-hub-suggestions" : "pet-hub-discover");
		if (online.hidden) return;
		if (this.client && !this.pets && !this.failed && !this.loading) {
			void this.load();
			return;
		}
		const pets = this.pets ?? [];
		const visible = discover ? pets : pets.filter((pet) => !ownedStatus(pet, preferences)).slice(0, 3 - count);
		const notice = !this.client ? "请在桌面应用中浏览桌宠。"
			: this.loading ? "正在加载桌宠…"
			: this.failed ? "暂时无法连接桌宠仓库。"
			: !visible.length ? "暂无更多桌宠" : "";
		online.innerHTML = `${recommend ? `<div class="pet-hub-heading">
			<h2 id="pet-hub-suggestions">发现更多</h2>
			<button type="button" class="pet-ui-link-action" data-hub-all>查看全部${pets.length ? " " + pets.length + " 只" : ""} ›</button>
			<button type="button" class="${ui.secondaryWindowClose}" data-hub-dismiss aria-label="不再显示推荐" title="不再显示推荐">×</button>
		</div>` : ""}
		${notice ? `<div class="pet-hub-notice" role="status">${notice}${this.failed ? '<button type="button" class="pet-ui-link-action" data-hub-retry>重试</button>' : ""}</div>` : ""}
		<div class="pet-console-suite-list">${visible.map((pet) => this.card(pet, preferences)).join("")}</div>`;
		this.cards = new AbortController();
		const { signal } = this.cards;
		const stages = Array.from(online.querySelectorAll<HTMLElement>(".pet-hub-stage"));
		const show = (element: Element) => {
			if (signal.aborted) return;
			const i = stages.indexOf(element as HTMLElement);
			if (i >= 0) void this.previews?.show(stages[i], visible[i], 0, signal);
		};
		if (typeof IntersectionObserver !== "function") return stages.forEach(show);
		const observer = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				observer.unobserve(entry.target);
				show(entry.target);
			}
		});
		signal.addEventListener("abort", () => observer.disconnect(), { once: true });
		stages.forEach((stage) => observer.observe(stage));
	}
}
