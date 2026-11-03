import type { PetSuiteAvatarCrop } from "../state/pet-preferences-types";
import { readPetImageDataUrl } from "../asset-store/pet-image-data-url";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";
import {
	createAvatarCrop, moveAvatarCrop, normalizeAvatarCrop, resizeAvatarCrop, scaleAvatarCrop,
	type AvatarCropCorner, type AvatarCropRect, type AvatarImageSize,
} from "./avatar-crop-geometry";

export interface AvatarCropResult {
	dataUrl: string;
	crop: PetSuiteAvatarCrop;
}

export function openAvatarCropDialog({ src, initialCrop, signal, onSave, onClear }: {
	src: string;
	initialCrop?: PetSuiteAvatarCrop;
	signal: AbortSignal;
	onSave: (result: AvatarCropResult) => Promise<void>;
	// 传入即提供「清除头像」入口：清除当前自定义头像并关闭对话框；
	// 不传（没有可清除的自定义头像）时按钮不渲染。
	onClear?: () => Promise<void>;
}): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const modal = document.createElement("div");
		modal.className = `${ui.secondaryWindowModal} pet-console-avatar-crop-modal`;
		modal.innerHTML = `
			<button class="${ui.secondaryWindowScrim}" type="button" data-avatar-crop-cancel aria-label="关闭裁切窗口"></button>
			<section class="${ui.secondaryWindow} pet-console-avatar-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-avatar-crop-title" tabindex="-1">
				<header class="${ui.secondaryWindowHeader}">
					<h2 class="${ui.secondaryWindowTitle}" id="pet-avatar-crop-title">裁切头像</h2>
					<button class="${ui.secondaryWindowClose}" type="button" data-avatar-crop-cancel aria-label="关闭裁切窗口">×</button>
				</header>
				<div class="${ui.secondaryWindowBody} pet-console-avatar-crop-body">
					<div class="pet-console-avatar-crop-workspace">
						<div class="pet-console-avatar-crop-editor">
							<div class="pet-console-avatar-crop-stage" data-avatar-crop-stage>
								<div class="pet-console-avatar-crop-image" data-avatar-crop-image hidden>
									<img alt="裁切原图" draggable="false" data-avatar-crop-source />
									<div class="pet-console-avatar-crop-selection" data-avatar-crop-selection tabindex="0" role="group" aria-label="方形裁切框">
										<div class="pet-console-avatar-crop-grid" aria-hidden="true"></div>
										${(["nw", "ne", "sw", "se"] as const).map((corner) => `<span class="pet-console-avatar-crop-handle" data-avatar-crop-corner="${corner}" aria-hidden="true"></span>`).join("")}
									</div>
								</div>
								<p data-avatar-crop-loading role="status">正在读取图片…</p>
							</div>
						</div>
						<aside class="pet-console-avatar-crop-preview">
							<span>头像预览</span>
							<canvas width="256" height="256" data-avatar-crop-canvas role="img" aria-label="裁切后的头像预览"></canvas>
							<label class="pet-console-avatar-crop-range">裁切范围<input type="range" min="1" max="100" step="0.1" value="100" data-avatar-crop-size /></label>
							<button class="${ui.buttonGhost}" type="button" data-avatar-crop-reset>重置裁切</button>
						</aside>
					</div>
					<p class="pet-console-avatar-crop-error" role="alert" data-avatar-crop-error hidden></p>
				</div>
				<footer class="${ui.secondaryWindowFooter}">
					${onClear ? `<button class="${ui.buttonGhost} pet-console-avatar-crop-clear" type="button" data-avatar-crop-clear>清除头像</button>` : ""}
					<button class="${ui.buttonGhost}" type="button" data-avatar-crop-cancel>取消</button>
					<button class="${ui.buttonPrimary}" type="button" data-avatar-crop-save disabled>保存头像</button>
				</footer>
			</section>`;
		const query = <T extends HTMLElement>(selector: string): T => modal.querySelector<T>(selector)!;
		const dialog = query<HTMLElement>('[role="dialog"]');
		const stage = query<HTMLElement>("[data-avatar-crop-stage]");
		const imageFrame = query<HTMLElement>("[data-avatar-crop-image]");
		const sourceImage = query<HTMLImageElement>("[data-avatar-crop-source]");
		const selection = query<HTMLElement>("[data-avatar-crop-selection]");
		const canvas = query<HTMLCanvasElement>("[data-avatar-crop-canvas]");
		const sizeInput = query<HTMLInputElement>("[data-avatar-crop-size]");
		const save = query<HTMLButtonElement>("[data-avatar-crop-save]");
		const reset = query<HTMLButtonElement>("[data-avatar-crop-reset]");
		const clear = modal.querySelector<HTMLButtonElement>("[data-avatar-crop-clear]");
		const loading = query<HTMLElement>("[data-avatar-crop-loading]");
		const error = query<HTMLElement>("[data-avatar-crop-error]");
		const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const background = [...document.body.children].filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute("inert"));
		background.forEach((child) => child.setAttribute("inert", ""));
		document.body.append(modal);
		let closed = false;
		let saving = false;
		let clearing = false;
		let generation = 0;
		let image: HTMLImageElement | null = null;
		let imageSize: AvatarImageSize = { width: 1, height: 1 };
		let crop: AvatarCropRect = { x: 0, y: 0, size: 1 };
		let drag: { x: number; y: number; crop: AvatarCropRect; corner?: AvatarCropCorner; scale: number; pointerId: number } | null = null;
		const events = new AbortController();
		const setError = (message: string): void => { error.textContent = message; error.hidden = !message; };
		const syncControls = (): void => {
			const busy = saving || clearing;
			sizeInput.disabled = reset.disabled = save.disabled = !image || busy;
			if (clear) clear.disabled = busy;
			selection.tabIndex = image && !busy ? 0 : -1;
			modal.querySelectorAll<HTMLButtonElement>("[data-avatar-crop-cancel]").forEach((button) => { button.disabled = busy; });
			save.textContent = saving ? "正在保存…" : "保存头像";
			if (clear) clear.textContent = clearing ? "正在清除…" : "清除头像";
			dialog.setAttribute("aria-busy", String(busy || !image && !loading.hidden));
		};
		const layoutImage = (): void => {
			if (!image || closed) return;
			const scale = Math.min(stage.clientWidth / imageSize.width, stage.clientHeight / imageSize.height);
			imageFrame.style.width = `${imageSize.width * scale}px`;
			imageFrame.style.height = `${imageSize.height * scale}px`;
		};
		const draw = (): void => {
			if (!image || closed) return;
			const normalized = normalizeAvatarCrop(crop, imageSize);
			selection.style.left = `${normalized.x * 100}%`;
			selection.style.top = `${normalized.y * 100}%`;
			selection.style.width = `${normalized.width * 100}%`;
			selection.style.height = `${normalized.height * 100}%`;
			sizeInput.value = String(crop.size / Math.min(imageSize.width, imageSize.height) * 100);
			sizeInput.setAttribute("aria-valuetext", `${Math.round(Number(sizeInput.value))}%`);
			const context = canvas.getContext("2d");
			if (!context) throw new Error("当前环境无法生成头像，请重新打开窗口。");
			context.clearRect(0, 0, 256, 256);
			context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, 256, 256);
		};
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(layoutImage);
		observer?.observe(stage);
		window.addEventListener("resize", layoutImage, { signal: events.signal });
		const close = (): void => {
			if (closed) return;
			closed = true;
			generation++;
			observer?.disconnect();
			events.abort();
			signal.removeEventListener("abort", close);
			modal.remove();
			background.forEach((child) => child.removeAttribute("inert"));
			if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
			resolve();
		};
		signal.addEventListener("abort", close, { once: true });
		const load = async (source: string, saved?: PetSuiteAvatarCrop): Promise<void> => {
			const version = ++generation;
			image = null;
			drag = null;
			imageFrame.hidden = true;
			loading.hidden = false;
			loading.textContent = "正在读取图片…";
			canvas.getContext("2d")?.clearRect(0, 0, 256, 256);
			setError("");
			syncControls();
			try {
				if (!source) {
					throw new Error("默认桌宠图片不可用，请稍后重试。");
				}
				if (closed || version !== generation) return;
				const decoded = await new Promise<HTMLImageElement>((done, fail) => {
					const candidate = new Image();
					// 导入套组素材经 asset protocol（asset://localhost）提供时必须以
					// anonymous 加载，否则绘制后的 canvas 会被跨域污染，保存时的
					// toDataURL 直接抛 SecurityError（"The operation is insecure"）。
					candidate.crossOrigin = "anonymous";
					candidate.onload = () => done(candidate);
					candidate.onerror = () => fail(new Error("默认桌宠图片无法读取，请稍后重试。"));
					candidate.src = source;
				});
				if (closed || version !== generation) return;
				if (!decoded.naturalWidth || !decoded.naturalHeight || decoded.naturalWidth > 4096 || decoded.naturalHeight > 4096) throw new Error("请使用宽高均不超过 4096 像素的图片。");
				image = decoded;
				imageSize = { width: decoded.naturalWidth, height: decoded.naturalHeight };
				crop = createAvatarCrop(imageSize, saved);
				sizeInput.min = String(Math.min(1, crop.size) / Math.min(imageSize.width, imageSize.height) * 100);
				sourceImage.src = source;
				imageFrame.hidden = false;
				loading.hidden = true;
				layoutImage();
				draw();
				syncControls();
				if (document.activeElement === dialog) selection.focus({ preventScroll: true });
			} catch (cause) {
				if (closed || version !== generation) return;
				image = null;
				imageFrame.hidden = true;
				loading.hidden = true;
				setError(cause instanceof Error ? cause.message : "默认桌宠图片无法读取，请稍后重试。");
				syncControls();
				dialog.focus();
			}
		};
		modal.querySelectorAll("[data-avatar-crop-cancel]").forEach((button) => button.addEventListener("click", () => { if (!saving && !clearing) close(); }));
		clear?.addEventListener("click", () => {
			if (!onClear || saving || clearing) return;
			clearing = true;
			syncControls();
			setError("");
			void (async () => {
				try {
					await onClear();
					if (closed) return;
					close();
				} catch (cause) {
					if (closed) return;
					setError(cause instanceof Error ? cause.message : "头像清除失败，请重试。");
					clearing = false;
					syncControls();
					clear.focus();
				}
			})();
		});
		sizeInput.addEventListener("input", () => {
			if (!image || saving || clearing) return;
			crop = scaleAvatarCrop(crop, imageSize, Number(sizeInput.value) / 100 * Math.min(imageSize.width, imageSize.height));
			draw();
		});
		reset.addEventListener("click", () => { if (image && !saving && !clearing) { crop = createAvatarCrop(imageSize); draw(); } });
		selection.addEventListener("pointerdown", (event) => {
			if (!image || saving || clearing || event.button !== 0) return;
			event.preventDefault();
			selection.focus({ preventScroll: true });
			selection.setPointerCapture(event.pointerId);
			const corner = event.target instanceof HTMLElement ? event.target.dataset.avatarCropCorner as AvatarCropCorner | undefined : undefined;
			drag = { x: event.clientX, y: event.clientY, crop: { ...crop }, corner, scale: imageFrame.getBoundingClientRect().width / imageSize.width, pointerId: event.pointerId };
		});
		selection.addEventListener("pointermove", (event) => {
			if (!drag || !image || saving || clearing || event.pointerId !== drag.pointerId || !drag.scale) return;
			const dx = (event.clientX - drag.x) / drag.scale;
			const dy = (event.clientY - drag.y) / drag.scale;
			crop = drag.corner ? resizeAvatarCrop(drag.crop, imageSize, drag.corner, dx, dy) : moveAvatarCrop(drag.crop, imageSize, dx, dy);
			draw();
		});
		for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) selection.addEventListener(name, () => { drag = null; });
		selection.addEventListener("keydown", (event) => {
			if (!image || saving || clearing) return;
			const direction = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
			if (!direction) return;
			event.preventDefault();
			const step = event.shiftKey ? 10 : 1;
			crop = moveAvatarCrop(crop, imageSize, direction[0] * step, direction[1] * step);
			draw();
		});
		window.addEventListener("keydown", (event) => {
			if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); if (!saving && !clearing) close(); return; }
			if (event.key !== "Tab") return;
			const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')].filter((control) => !control.closest("[hidden]"));
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (!first) { event.preventDefault(); dialog.focus(); }
			else if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last.focus(); }
			else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); first.focus(); }
		}, { capture: true, signal: events.signal });
		save.addEventListener("click", () => {
			if (!image || saving || clearing) return;
			saving = true;
			syncControls();
			setError("");
			void (async () => {
				try {
					const dataUrl = canvas.toDataURL("image/png");
					if (!await readPetImageDataUrl(dataUrl)) throw new Error("无法生成头像，请重试。");
					if (closed) return;
					await onSave({ dataUrl, crop: normalizeAvatarCrop(crop, imageSize) });
					close();
				} catch (cause) {
					if (closed) return;
					setError(cause instanceof Error ? cause.message : "头像保存失败，请重试。");
					saving = false;
					syncControls();
					save.focus();
				}
			})();
		});
		dialog.focus();
		void load(src, initialCrop);
	});
}
