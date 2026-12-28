import { computePetVisualGeometry } from "../asset-store/pet-geometry";
import { PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD } from "../asset-store/pet-asset-geometry";
import { DEFAULT_PET_IDLE_ANIMATION_POLICY } from "../runtime/pet-performance-profile";
import type { PetHubClient, PetHubPet } from "./pet-hub-client";
import { escapeHtml } from "./rendering";
import { resolveSuitePreviewImageRect } from "./suite-preview-projection";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

const slotNames: Record<string, string> = {
	idle: "待机", working: "工作", "free-activity": "自由活动", "feedback-head-pat": "摸头",
	"feedback-shy": "害羞", "feedback-phone-call": "来电", "feedback-thinking": "思考",
	expression: "表情", "expression-happy": "开心", "expression-crying": "哭泣",
	"expression-sleepy": "困倦", "expression-angry": "生气", "expression-confused": "疑惑",
};

async function loadPreview(client: PetHubClient, releaseId: string, position: number) {
	const url = await client.preview(releaseId, position);
	// 预览是临时 data URL，不让全局素材几何缓存长期持有整张图片。
	const geometry = await computePetVisualGeometry(url, PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD).catch(() => null);
	return { url, geometry };
}

export class PetHubPreviews {
	private readonly cache = new Map<string, ReturnType<typeof loadPreview>>();
	constructor(private readonly client: PetHubClient) {}

	async show(stage: HTMLElement, pet: PetHubPet, index: number, signal: AbortSignal): Promise<void> {
		const preview = pet.previews[index];
		if (!preview) {
			stage.textContent = "暂无预览";
			return;
		}
		const key = pet.releaseId + "/" + preview.position;
		stage.textContent = "加载中…";
		let request = this.cache.get(key);
		if (!request) {
			request = loadPreview(this.client, pet.releaseId, preview.position);
			this.cache.set(key, request);
			if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value!);
		}
		try {
			const { url, geometry } = await request;
			if (signal.aborted) return;
			const image = document.createElement("img");
			image.alt = pet.name;
			image.draggable = false;
			image.onerror = () => {
				if (stage.contains(image)) stage.textContent = "预览加载失败";
				this.cache.delete(key);
			};
			image.src = url;
			stage.replaceChildren(image);
			if (!geometry) return;
			const resize = () => {
				const rect = resolveSuitePreviewImageRect(
					{ width: stage.clientWidth, height: stage.clientHeight },
					geometry, DEFAULT_PET_IDLE_ANIMATION_POLICY,
				);
				if (rect) Object.assign(image.style, {
					left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px",
				});
			};
			resize();
			if (typeof ResizeObserver !== "undefined") {
				const observer = new ResizeObserver(resize);
				observer.observe(stage);
				signal.addEventListener("abort", () => observer.disconnect(), { once: true });
			}
		} catch {
			this.cache.delete(key);
			if (!signal.aborted) stage.textContent = "预览加载失败";
		}
	}

	open(pet: PetHubPet, trigger: HTMLElement, signal: AbortSignal, footer: string, install: (activate: boolean) => void): void {
		const dialog = document.createElement("dialog");
		dialog.className = ui.secondaryWindowCompact + " pet-hub-dialog";
		dialog.setAttribute("aria-labelledby", "pet-hub-preview-title");
		dialog.innerHTML = `
			<header class="${ui.secondaryWindowHeader}">
				<h2 class="${ui.secondaryWindowTitle}" id="pet-hub-preview-title">${escapeHtml(pet.name)}</h2>
				<button type="button" class="${ui.secondaryWindowClose}" aria-label="关闭预览" autofocus>×</button>
			</header>
			<div class="${ui.secondaryWindowBody}">
				<div class="pet-hub-carousel">
					<button type="button" class="${ui.buttonGhost}" data-hub-prev aria-label="上一个动作">‹</button>
					<div class="pet-hub-stage"></div>
					<button type="button" class="${ui.buttonGhost}" data-hub-next aria-label="下一个动作">›</button>
				</div>
				<div class="pet-hub-caption" aria-live="polite"></div>
				${pet.author ? `<p class="pet-hub-author">作者　${escapeHtml(pet.author)}</p>` : ""}
				${pet.description ? `<p>${escapeHtml(pet.description)}</p>` : ""}
			</div>
			<footer class="${ui.secondaryWindowFooter}">${footer}</footer>`;
		document.body.append(dialog);
		const stage = dialog.querySelector<HTMLElement>(".pet-hub-stage")!;
		const caption = dialog.querySelector<HTMLElement>(".pet-hub-caption")!;
		let index = 0;
		let frame = new AbortController();
		const count = pet.previews.length;
		function close() {
			signal.removeEventListener("abort", close);
			frame.abort();
			dialog.remove();
			if (!signal.aborted) trigger.focus({ preventScroll: true });
		}
		const move = (step: number) => {
			frame.abort();
			frame = new AbortController();
			if (count) {
				index = (index + step + count) % count;
				const slot = pet.previews[index].slot;
				const label = Object.prototype.hasOwnProperty.call(slotNames, slot) ? slotNames[slot] : "动作";
				caption.textContent = `${label}　${index + 1} / ${count}`;
			}
			void this.show(stage, pet, index, frame.signal);
		};
		for (const button of dialog.querySelectorAll<HTMLButtonElement>(".pet-hub-carousel button")) {
			button.disabled = count < 2;
			button.onclick = () => move(button.hasAttribute("data-hub-prev") ? -1 : 1);
		}
		dialog.onkeydown = (event) => {
			if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
				event.preventDefault();
				move(event.key === "ArrowLeft" ? -1 : 1);
			}
		};
		dialog.onclick = (event) => {
			if (event.target !== dialog) return;
			const rect = dialog.getBoundingClientRect();
			if (event.clientX < rect.left || event.clientX > rect.right
				|| event.clientY < rect.top || event.clientY > rect.bottom) close();
		};
		dialog.oncancel = (event) => { event.preventDefault(); close(); };
		dialog.querySelector<HTMLButtonElement>("header button")!.onclick = close;
		dialog.querySelectorAll<HTMLButtonElement>("[data-hub-install]").forEach((button) => {
			button.onclick = () => { close(); install(button.dataset.hubInstall === "activate"); };
		});
		signal.addEventListener("abort", close, { once: true });
		dialog.showModal();
		move(0);
	}
}
