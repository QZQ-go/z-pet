import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import { BUILT_IN_CLIP_PAGE_BYTES } from "../asset-store/pet-bundled-clip-pages";
import type { PetSuiteClip } from "../suite/pet-suite-model";
import type { ActionEditorBlueprintSelection } from "./action-editor-assets-state";
import type { createGalleryPanelCatalog, GalleryPortrait } from "./action-editor-gallery-catalog-adapter";
import { formatSuiteAssetRefKey } from "./action-editor-material-pool-actions";
import { CLIP_KIND_LABELS, clipDurationLabel, type GalleryClip } from "./clip-catalog";
import { mountClipPoster } from "./clip-poster";
import { mountGalleryClipPlayer } from "./gallery-clip-player";
import { escapeHtml } from "./rendering";
import { formatSuiteSizeLabel } from "./suite-card-summary";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

type GalleryCatalog = ReturnType<typeof createGalleryPanelCatalog>;

interface ClipDetailOptions {
	root: HTMLElement;
	opener: HTMLButtonElement;
	signal: AbortSignal;
	catalog: GalleryCatalog;
	sequence: readonly GalleryClip[];
	initial: GalleryClip | GalleryPortrait;
	registry: InstalledAssetRegistry;
	index?: InstalledAssetStoreIndex;
	autoplay: boolean;
	openImage: (portrait: GalleryPortrait) => void;
	navigateToBlueprint: (selection: ActionEditorBlueprintSelection) => void;
}

function clipSize(clip: PetSuiteClip, index?: InstalledAssetStoreIndex): string {
	const sizes = new Map(index?.assets.map(asset => [asset.assetId, asset.size]));
	let total = 0;
	for (const page of clip.pages) {
		const bytes = page.type === "system" ? BUILT_IN_CLIP_PAGE_BYTES[page.assetId] : sizes.get(page.assetId);
		if (bytes === undefined) return "未知";
		total += bytes;
	}
	return formatSuiteSizeLabel(total);
}

function clipInformation(entry: GalleryClip, options: ClipDetailOptions): string {
	const { clip, bindings } = entry;
	const fields = [
		["片长", clipDurationLabel(clip)], ["衔接方式", CLIP_KIND_LABELS[clip.kind]],
		["分辨率", `${clip.width} × ${clip.height}`], ["帧率", `${clip.fps} fps`],
		["文件大小", clipSize(clip, options.index)], ["来源", entry.origin === "system" ? "系统素材" : "用户资产"],
	];
	const rows = bindings.map((binding, index) => {
		const { material, name, headPat } = binding;
		const portrait = options.catalog.portraits.get(formatSuiteAssetRefKey(material.assetRef));
		const status = !material.enabled ? "素材已停用" : material.clipRef?.enabled ? "已启用" : "短片已停用";
		return `<section class="pet-gallery-detail__binding">
			<div class="pet-gallery-detail__route">
				<strong>${headPat ? "用户反馈" : "自由活动"} › ${escapeHtml(name)}</strong>
				<span>${status}</span>
			</div>
			<div class="pet-gallery-detail__links">
				<button type="button" class="pet-gallery-detail__portrait" data-clip-portrait-link="${index}"${portrait ? "" : " disabled"}>
					${portrait ? `<img src="${escapeHtml(portrait.src)}" alt="" />` : ""}
					<span>代表图<strong>${portrait ? escapeHtml(portrait.title) : "资源缺失"}</strong></span>
				</button>
				<button type="button" class="${ui.buttonGhostCompact}" data-gallery-clip-blueprint="${index}" aria-label="在交互蓝图中查看 ${escapeHtml(name)}">前往蓝图</button>
			</div>
		</section>`;
	});
	const actionCount = new Set(bindings.map(binding => binding.actionGroupId)).size;
	return `<dl class="pet-ui-description-list pet-gallery-detail__facts">
		${fields.map(([key, value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join("")}
	</dl><h3>引用动作 · ${actionCount}</h3>${rows.join("")}`;
}

/** One secondary window owns the active decoder, including while navigating via a portrait. */
export function openGalleryClipDetail(options: ClipDetailOptions): void {
	const { root, signal, opener, registry, catalog, sequence } = options;
	if (signal.aborted || root.querySelector("[data-gallery-clip-detail]")) return;
	const modal = document.createElement("div");
	modal.className = `${ui.secondaryWindowModal} pet-gallery-detail`;
	modal.innerHTML = `
		<div class="${ui.secondaryWindowScrim}" data-gallery-detail-close></div>
		<section class="${ui.secondaryWindow}" role="dialog" aria-modal="true" aria-labelledby="gallery-media-title" data-gallery-clip-detail>
			<header class="${ui.secondaryWindowHeader}">
				<h2 class="${ui.secondaryWindowTitle}" id="gallery-media-title" aria-live="polite"></h2>
				<div class="pet-gallery-detail__nav" data-clip-navigation>
					<button type="button" class="${ui.buttonGhostCompact}" data-clip-prev aria-label="上一段短片">‹</button>
					<span data-clip-position></span>
					<button type="button" class="${ui.buttonGhostCompact}" data-clip-next aria-label="下一段短片">›</button>
				</div>
				<button type="button" class="${ui.secondaryWindowClose}" data-gallery-detail-close aria-label="关闭详情">×</button>
			</header>
			<div class="${ui.secondaryWindowBody} pet-gallery-detail__body">
				<div class="pet-gallery-detail__stage"></div>
				<div class="pet-gallery-detail__info"></div>
			</div>
		</section>`;
	const background = [...root.children].filter(child => !child.hasAttribute("inert"));
	for (const child of background) child.setAttribute("inert", "");
	root.append(modal);
	const title = modal.querySelector<HTMLElement>("h2")!;
	const body = modal.querySelector<HTMLElement>(".pet-gallery-detail__body")!;
	const stage = modal.querySelector<HTMLElement>(".pet-gallery-detail__stage")!;
	const info = modal.querySelector<HTMLElement>(".pet-gallery-detail__info")!;
	const navigation = modal.querySelector<HTMLElement>("[data-clip-navigation]")!;
	const previous = modal.querySelector<HTMLButtonElement>("[data-clip-prev]")!;
	const next = modal.querySelector<HTMLButtonElement>("[data-clip-next]")!;
	const dismiss = modal.querySelector<HTMLButtonElement>("button[data-gallery-detail-close]")!;
	let current = options.initial;
	let view = new AbortController();

	function close() {
		signal.removeEventListener("abort", close);
		view.abort();
		modal.remove();
		for (const child of background) child.removeAttribute("inert");
		if (!signal.aborted) opener.focus({ preventScroll: true });
	}

	function show(item: GalleryClip | GalleryPortrait) {
		current = item;
		view.abort();
		view = new AbortController();
		const position = "clip" in item ? sequence.indexOf(item) : -1;
		navigation.hidden = position < 0 || sequence.length < 2;
		previous.disabled = position <= 0;
		next.disabled = position === sequence.length - 1;
		navigation.querySelector("span")!.textContent = `${position + 1} / ${sequence.length}`;
		if ("clip" in item) {
			title.textContent = item.name;
			info.innerHTML = clipInformation(item, options);
			mountGalleryClipPlayer(stage, item.clip, registry, view.signal, options.autoplay);
		} else {
			title.textContent = item.title;
			stage.innerHTML = `<button class="pet-gallery-detail__image" type="button" data-portrait-open aria-label="打开图片详情"><img alt="" src="${escapeHtml(item.src)}" /></button>`;
			const related = item.clips;
			info.innerHTML = `<h3>使用这张代表图的短片 · ${related.length}</h3>
				<div class="pet-gallery-detail__related">${related.map((entry, index) => `
					<button type="button" data-related-clip="${index}">
						<canvas hidden aria-hidden="true"></canvas><img alt="" src="${escapeHtml(item.src)}" />
						<strong>${escapeHtml(entry.name)}</strong><span>${clipDurationLabel(entry.clip)}</span>
					</button>`).join("")}</div>`;
			info.querySelectorAll("canvas").forEach((canvas, index) => mountClipPoster(canvas, related[index].clip, registry, view.signal));
		}
		title.title = title.textContent;
		body.scrollTop = info.scrollTop = 0;
		if (!navigation.contains(document.activeElement) || navigation.hidden || document.activeElement?.matches(":disabled")) {
			dismiss.focus({ preventScroll: true });
		}
	}

	function step(delta: number) {
		if (navigation.hidden || !("clip" in current)) return;
		const entry = sequence[sequence.indexOf(current) + delta];
		if (entry) show(entry);
	}
	signal.addEventListener("abort", close, { once: true });
	modal.querySelectorAll("[data-gallery-detail-close]").forEach(node => node.addEventListener("click", close));
	previous.addEventListener("click", () => step(-1));
	next.addEventListener("click", () => step(1));
	body.addEventListener("click", event => {
		const button = event.target instanceof Element ? event.target.closest("button") : null;
		if (!button) return;
		if (!("clip" in current)) {
			if (button.hasAttribute("data-portrait-open")) return options.openImage(current);
			const clip = current.clips[Number(button.dataset.relatedClip)];
			if (clip) show(clip);
			return;
		}
		const { clipPortraitLink, galleryClipBlueprint } = button.dataset;
		if (clipPortraitLink !== undefined) {
			const { material } = current.bindings[Number(clipPortraitLink)];
			const portrait = catalog.portraits.get(formatSuiteAssetRefKey(material.assetRef));
			if (portrait) show(portrait);
		} else if (galleryClipBlueprint !== undefined) {
			const { actionGroupId, headPat } = current.bindings[Number(galleryClipBlueprint)];
			close();
			options.navigateToBlueprint({ actionGroupId, stateGroupId: headPat ? "user-feedback" : "free-activity" });
		}
	});
	modal.addEventListener("keydown", event => {
		if (event.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			close();
		} else if (event.key === "Tab") {
			const controls = [...modal.querySelectorAll<HTMLElement>("button:enabled, input:enabled")].filter(node => !node.closest("[hidden]"));
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (document.activeElement === (event.shiftKey ? first : last)) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
			}
		} else if (!(event.target instanceof HTMLInputElement) && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
			event.preventDefault();
			step(event.key === "ArrowLeft" ? -1 : 1);
		}
	});
	show(current);
}
