import type { SpeechLayout } from "./quick-reply-playback";
import type { PetWindowController } from "../shell/pet-window";
import { PET_FLIP_TRANSITION_CLASS, PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { fitPetOverlayInWindow, type ContextMenuWorkArea } from "./control-surface-menu";
import { resolvePetLayoutContract, type PetLayoutContract } from "./layout";
import { readPetSpeechAnchor } from "./pet-speech-anchor";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { isSingleDisplayPetOverlayMode } from "./window-mode";

const EDGE = 18;
const TAIL_GAP = 18;
/** Hover action row (gap + button height) hanging below the bubble. */
const ACTION_ROW_RESERVE_PX = 30;

type Anchor = NonNullable<ReturnType<typeof readPetSpeechAnchor>>;

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(value, max));
}

export function resolveBubbleSide(
	anchor: Anchor, work: ContextMenuWorkArea, preferredWidth: number, preferredSide?: "left" | "right",
) {
	const right = work.x + work.width - EDGE - anchor.right - TAIL_GAP;
	const left = anchor.left - TAIL_GAP - work.x - EDGE;
	// ZP-2026-0229: a bubble already showing keeps its side while it still fits;
	// only the first placement of a bubble weighs the whole reply.
	const kept = preferredSide === "right" ? right >= preferredWidth ? "right" : undefined
		: preferredSide === "left" ? left >= preferredWidth ? "left" : undefined : undefined;
	const side = kept ?? (right >= preferredWidth || right >= left ? "right" : "left");
	const room = Math.max(left, right);
	// Very narrow desktops may require some overlap; keep enough room for a readable line.
	const maxWidth = Math.max(1, Math.min(work.width - EDGE * 2, Math.max(150, room)));
	return { side, maxWidth } as const;
}

/** Available space for the exceptional, pre-pose first-paragraph budget check. */
export function initialSpeechWidth(root: HTMLElement): number {
	const frame = root.querySelector("[data-pet-subject-frame]")?.getBoundingClientRect();
	const work = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
	const anchor = readPetSpeechAnchor(root);
	if (anchor) return resolveBubbleSide(anchor, work, Infinity).maxWidth;
	if (!frame?.width) return work.width;
	return resolveBubbleSide({ left: frame.left, right: frame.right, y: frame.top }, work, Infinity).maxWidth;
}

/** Sampling budget after a flip; the face anchor normally arrives well inside it. */
const ANCHOR_SAMPLING_BUDGET_MS = 360;
/** Visible phases of a spoken bubble during which a sprite change must not move the text. */
const SETTLED_SPEECH_PHASES = new Set(["speaking", "reading", "leaving", "held"]);

export function resolveBubblePosition(
	anchor: Anchor, work: ContextMenuWorkArea, side: "left" | "right",
	width: number, height: number, bottomReserve = 0,
) {
	const x = side === "right" ? anchor.right + TAIL_GAP : anchor.left - TAIL_GAP - width;
	const y = clamp(anchor.y - height * 0.65, work.y + EDGE, work.y + work.height - EDGE - height - bottomReserve);
	return {
		x: clamp(x, work.x + EDGE, work.x + work.width - EDGE - width),
		y,
		tailY: clamp(anchor.y - y, 16, height - 16),
	};
}

/**
 * text-wrap: balance equalizes wrapped lines inside the width cap, which leaves
 * dead space at the trailing edge of every line. Measure the real longest line
 * so the bubble can shrink from the cap to the balanced content.
 */
function measureSnugBubbleWidth(bubble: HTMLElement): number | undefined {
	const open = bubble.querySelector<HTMLElement>(".pet-reply-bubble__open");
	const text = bubble.querySelector<HTMLElement>(".pet-reply-bubble__text");
	if (!open || !text) return undefined;
	const range = bubble.ownerDocument.createRange();
	range.selectNodeContents(text);
	const rects = range.getClientRects();
	let maxLine = 0;
	// Animated text has one inline span per grapheme. Its range can have
	// several (even overlapping) rectangles on a single line.
	let top = -Infinity;
	let left = Infinity;
	let right = -Infinity;
	const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
	for (let index = 0; index < rects.length; index += 1) {
		const rect = rects[index];
		if (rect.top - top > lineHeight / 2) {
			top = rect.top;
			left = Infinity;
			right = -Infinity;
		}
		left = Math.min(left, rect.left);
		right = Math.max(right, rect.right);
		maxLine = Math.max(maxLine, right - left);
	}
	range.detach();
	if (!(maxLine > 0)) return undefined;
	const styles = bubble.ownerDocument.defaultView?.getComputedStyle(open);
	const paddingLeft = styles ? Number.parseFloat(styles.paddingLeft) : 0;
	const paddingRight = styles ? Number.parseFloat(styles.paddingRight) : 0;
	const padding = (Number.isFinite(paddingLeft) ? paddingLeft : 0)
		+ (Number.isFinite(paddingRight) ? paddingRight : 0);
	return Math.ceil(maxLine + padding) + 1;
}

function updateFullReplyHint(bubble: HTMLElement): void {
	const hint = bubble.querySelector<HTMLElement>('[data-pet-reply-bubble-more="auto"]');
	const text = bubble.querySelector<HTMLElement>(".pet-reply-bubble__text");
	if (!hint || !text) return;
	// WebKit can report the clamped height as scrollHeight. Measure at the
	// final width without the clamp before fitting the native window.
	const height = text.offsetHeight;
	text.style.webkitLineClamp = "unset";
	hint.hidden = text.offsetHeight <= height;
	text.style.removeProperty("-webkit-line-clamp");
}

export interface ReplyBubbleLayoutHost {
	currentLayout(): PetLayoutContract;
	petScale(): number;
	blocked(): boolean;
	applyLayout(layout?: PetLayoutContract): Promise<void>;
}

export type SetReplyBubble = (bubble: HTMLElement | null, speech?: SpeechLayout, onPlaced?: () => void) => void;

export function createReplyBubblePlacement(root: HTMLElement, shell: PetWindowController, host: ReplyBubbleLayoutHost) {
	const overlayWindow = isSingleDisplayPetOverlayMode();
	let element: HTMLElement | null = null;
	let speech: SpeechLayout | undefined;
	let placed: (() => void) | undefined;

	function reveal(bubble: HTMLElement) {
		bubble.style.visibility = "";
		const acknowledge = placed;
		placed = undefined;
		acknowledge?.();
	}
	// Reuse the cheek relative to the subject, independent of breathing, drag
	// and native origin changes. A new portrait or reply gets a fresh sample.
	let pinned: (Anchor & { src: string }) | undefined;
	let dirty = false;
	let running = false;
	let frame = 0;
	let retry = 0;
	let fallbackAt = 0;
	let revision = 0;
	let constrainedWidth: number | undefined;
	let scaleChangePending = false;
	// ZP-2026-0229: a flip that starts after the bubble was handed over still
	// gets its full sampling budget; external geometry changes are the only
	// reason to move a bubble that is already being read.
	let flipWaitStartedAt: number | undefined;
	let externalPending = false;

	const mutations = new MutationObserver(schedule);
	const sizes = new ResizeObserver(schedule);

	function measurePreview(bubble: HTMLElement, anchor: Anchor, work: ContextMenuWorkArea) {
		// Measure unconstrained content before choosing a side (a short reply can fit on either).
		if (constrainedWidth !== undefined) bubble.style.removeProperty("--pet-reply-max-width");
		bubble.style.removeProperty("width");
		const naturalWidth = bubble.getBoundingClientRect().width;
		const { side, maxWidth } = resolveBubbleSide(anchor, work, naturalWidth);
		constrainedWidth = naturalWidth > maxWidth ? Math.floor(maxWidth) : undefined;
		if (constrainedWidth !== undefined) bubble.style.setProperty("--pet-reply-max-width", constrainedWidth + "px");
		const snugWidth = measureSnugBubbleWidth(bubble);
		if (snugWidth !== undefined && snugWidth < bubble.getBoundingClientRect().width - 1) {
			bubble.style.width = snugWidth + "px";
		}
		updateFullReplyHint(bubble);
		const { width, height } = bubble.getBoundingClientRect();
		return { width, height, side };
	}

	async function place() {
		const bubble = element;
		const version = revision;
		if (!bubble) {
			await host.applyLayout();
			return;
		}
		if (host.blocked()) {
			bubble.style.visibility = "hidden";
			retryLater();
			return;
		}
		let work = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
		let expand = false;
		const petScale = host.petScale();
		const frame = root.querySelector("[data-pet-subject-frame]")?.getBoundingClientRect();
		const image = (speech || bubble.hasAttribute("data-pet-action-line"))
			? root.querySelector<HTMLImageElement>('[data-pet-face-visibility="visible"] .pet-image') : undefined;
		const src = image?.currentSrc || image?.src;
		const reuse = src && pinned?.src === src && frame?.width && frame.height
			&& !root.querySelector("." + PET_FLIP_TRANSITION_CLASS);
		let anchor = reuse && pinned && frame ? {
			left: frame.left + pinned.left * frame.width,
			right: frame.left + pinned.right * frame.width,
			y: frame.top + pinned.y * frame.height,
		} : readPetSpeechAnchor(root);
		if (!reuse && anchor && src && frame?.width && frame.height) {
			pinned = {
				src, left: (anchor.left - frame.left) / frame.width, right: (anchor.right - frame.left) / frame.width,
				y: (anchor.y - frame.top) / frame.height,
			};
		}
		if (scaleChangePending && anchor && frame?.width && frame.height) {
			// An external scale change arrives before the expanded frame is resized.
			// Project the measured face into the requested frame around its pinned origin.
			const target = resolvePetLayoutContract(petScale, false).subjectFrameSize;
			anchor = {
				left: frame.left + (anchor.left - frame.left) * target.width / frame.width,
				right: frame.left + (anchor.right - frame.left) * target.width / frame.width,
				y: frame.top + (anchor.y - frame.top) * target.height / frame.height,
			};
		}
		if (!anchor) {
			// Leave the last valid placement alone during a flip. A missing sprite
			// must still allow the first reply to be read and opened.
			if (bubble.style.visibility !== "hidden" && !scaleChangePending) return;
			const flipping = root.querySelector("." + PET_FLIP_TRANSITION_CLASS) !== null;
			if (flipping) {
				// The pose is prepared before placement, so the flip may only be
				// starting now. Wait for it to land before sampling the new face.
				flipWaitStartedAt ??= Date.now();
				if (Date.now() - flipWaitStartedAt < PET_FLIP_TRANSITION_MS + ANCHOR_SAMPLING_BUDGET_MS) {
					retryLater();
					return;
				}
			} else if (Date.now() < fallbackAt) {
				retryLater();
				return;
			}
			anchor = frame?.width
				? { left: frame.left, right: frame.right, y: frame.top + frame.height / 2 }
				: { left: work.width / 2, right: work.width / 2, y: work.height / 2 };
		}
		if (!overlayWindow && shell.getWorkAreaAt) {
			const [origin, scale] = await Promise.all([shell.getWindowOuterPosition(), shell.getScaleFactor()]);
			if (origin && scale > 0) {
				const monitor = await shell.getWorkAreaAt({
					x: origin.x + (anchor.left + anchor.right) * 0.5 * scale,
					y: origin.y + anchor.y * scale,
				});
				if (monitor) {
					work = { x: (monitor.position.x - origin.x) / scale, y: (monitor.position.y - origin.y) / scale,
						width: monitor.size.width / scale, height: monitor.size.height / scale };
					expand = true;
				}
			}
		}
		if (version !== revision) return;
		if (host.blocked()) {
			retryLater();
			return;
		}
		const layout = speech?.measure(resolveBubbleSide(anchor, work, Infinity).maxWidth);
		// Choose a side for the whole reply on entry. Once chosen, keep it
		// as long as the next bubble fits, even if the viewport has narrowed.
		const currentSide = bubble.dataset.petReplyBubbleSide === "left" || bubble.dataset.petReplyBubbleSide === "right"
			? bubble.dataset.petReplyBubbleSide
			: undefined;
		const { width, height, side } = layout
			? { ...layout, ...resolveBubbleSide(anchor, work, currentSide ? layout.width : speech!.preferredWidth() ?? layout.width, currentSide) }
			: measurePreview(bubble, anchor, work);
		if (layout) bubble.style.setProperty("--pet-reply-max-width", width + "px");
		const bottomReserve = bubble.hasAttribute("data-pet-action-line") ? 0 : ACTION_ROW_RESERVE_PX;
		const position = resolveBubblePosition(anchor, work, side, width, height, bottomReserve);
		if (layout) {
			// Pin the first line to the cheek. The panel can then grow downwards.
			position.y = clamp(anchor.y - 30, work.y + EDGE, work.y + work.height - EDGE - height - ACTION_ROW_RESERVE_PX);
			// Even at the bottom edge the tail must fit the first, single-line
			// bubble before its extra lines grow in.
			position.tailY = clamp(anchor.y - position.y, 16, Math.min(30, height - 16));
		}
		let point: { x: number; y: number } = position;
		if (expand) {
			const currentLayout = frame?.width
				? { ...host.currentLayout(), subjectFrameOffset: { x: frame.left, y: frame.top } }
				: host.currentLayout();
			const plan = fitPetOverlayInWindow(position, { width, height: height + bottomReserve }, currentLayout, petScale);
			point = plan.position;
			await host.applyLayout(plan.layout);
		} else if (scaleChangePending) {
			// A disconnected monitor can invalidate the former expanded canvas.
			await host.applyLayout();
		}
		if (version !== revision) return;
		if (host.blocked()) {
			retryLater();
			return;
		}
		scaleChangePending = false;
		externalPending = false;
		bubble.dataset.petReplyBubbleSide = side;
		// 共享气泡外壳以尾巴所在边缘描述方向：气泡在桌宠右侧时尾巴朝左。
		bubble.dataset.petSpeechBubbleSide = side === "right" ? "left" : "right";
		bubble.style.left = (layout && side === "left" ? point.x + width : point.x) + "px";
		bubble.style.top = point.y + "px";
		bubble.style.setProperty("--pet-reply-tail-y", position.tailY + "px");
		reveal(bubble);
		speech?.play();
	}

	async function drain() {
		frame = 0;
		running = true;
		let version = revision;
		try {
			while (dirty) {
				dirty = false;
				version = revision;
				await place();
			}
		} catch (error) {
			recordRendererDiagnostic({ surface: "main", category: "reply-bubble-placement",
				severity: "warn", message: "failed to place desktop reply bubble", error });
			// A native move may fail during a display change. Keep the reply accessible within the viewport.
			if (version === revision && element && !host.blocked()) {
				element.style.left = EDGE + "px";
				element.style.top = EDGE + "px";
				reveal(element);
				if (speech) {
					element.dataset.petReplyBubbleSide = "right";
					element.dataset.petSpeechBubbleSide = "left";
					const { width } = speech.measure(window.innerWidth - 2 * EDGE);
					element.style.setProperty("--pet-reply-max-width", width + "px");
					speech.play();
				}
			}
		} finally {
			running = false;
			if (dirty) queue();
		}
	}

	function queue() {
		dirty = true;
		if (!frame && !running) frame = window.requestAnimationFrame(() => { void drain(); });
	}

	function requestPlace(external: boolean) {
		if (!element) return;
		if (external) externalPending = true;
		// While a bubble is being read only external geometry may move it; a late
		// anchor sample or a sprite change waits for the next bubble.
		if (speech && !externalPending && SETTLED_SPEECH_PHASES.has(element.dataset.petSpeech ?? "")) return;
		queue();
	}

	/** Anchor samples, sprite loads and style changes: never move a bubble that is being read. */
	function schedule() {
		requestPlace(false);
	}

	/** Window moves, scale and workspace changes re-place even a bubble that is being read. */
	function scheduleExternal(): void {
		requestPlace(true);
	}

	// Resize events precede paint. Refit the visible text in this frame so
	// even a large viewport change cannot flash the old offscreen position.
	function resize() {
		if (!speech || running || (!overlayWindow && shell.getWorkAreaAt)) {
			scheduleExternal();
			return;
		}
		if (frame) window.cancelAnimationFrame(frame);
		externalPending = true;
		dirty = true;
		void drain();
	}

	function retryLater() {
		window.clearTimeout(retry);
		retry = window.setTimeout(schedule, 120);
	}

	function setBubble(next: HTMLElement | null, nextSpeech?: SpeechLayout, onPlaced?: () => void) {
		placed = onPlaced;
		if (nextSpeech !== speech || next !== element) {
			pinned = undefined;
			if (next && nextSpeech) delete next.dataset.petReplyBubbleSide;
		}
		speech = nextSpeech;
		++revision;
		window.clearTimeout(retry);
		window.removeEventListener("resize", resize);
		root.removeEventListener("pet-speech-anchor-change", schedule);
		root.removeEventListener("load", schedule, true);
		mutations.disconnect();
		sizes.disconnect();
		if (element) {
			element.style.removeProperty("--pet-reply-max-width");
			element.style.removeProperty("width");
		}
		element = next;
		scaleChangePending = false;
		flipWaitStartedAt = undefined;
		externalPending = false;
		constrainedWidth = undefined;
		if (next) {
			next.style.visibility = "hidden";
			// The portrait cannot be sampled during a flip. Give the incoming
			// face its normal sampling budget before using the whole frame.
			const flipping = root.querySelector("." + PET_FLIP_TRANSITION_CLASS);
			fallbackAt = Date.now() + (flipping ? PET_FLIP_TRANSITION_MS : 0) + ANCHOR_SAMPLING_BUDGET_MS;
			root.addEventListener("pet-speech-anchor-change", schedule);
			root.addEventListener("load", schedule, true);
			window.addEventListener("resize", resize);
			mutations.observe(root, { attributes: true, attributeFilter: ["style"] });
			const card = root.querySelector(".pet-card");
			if (card) mutations.observe(card, { attributes: true, attributeFilter: ["class"] });
			if (!speech) sizes.observe(next);
		}
		queue();
	}
	function reflowScale(): boolean {
		if (!element) return false;
		// Discard any monitor measurement for the previous scale. The preferences
		// listener updates host.petScale() before the next animation frame.
		++revision;
		scaleChangePending = true;
		requestPlace(true);
		return true;
	}

	return { setBubble, schedule: scheduleExternal, reflowScale };
}
