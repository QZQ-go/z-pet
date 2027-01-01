import type { SpeechLayout } from "./quick-reply-playback";
import {
	layoutPetActionBubble, SPEECH_FIRST_LINE_OFFSET, SPEECH_TAIL_GAP as TAIL_GAP, type PetActionBubbleLayout,
} from "../pet-action-line-bubble";
import type { PetActionLineBubblePlacement } from "../suite/pet-action-lines";
import type { PetWindowController } from "../shell/pet-window";
import { PET_FLIP_TRANSITION_CLASS, PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { fitPetOverlayInWindow, type ContextMenuWorkArea } from "./control-surface-menu";
import { resolvePetLayoutContract, type PetLayoutContract } from "./layout";
import { readPetSpeechAnchor } from "./pet-speech-anchor";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { isSingleDisplayPetOverlayMode } from "./window-mode";

const EDGE = 18;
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
	applyLayout(layout?: PetLayoutContract): Promise<PetLayoutContract | void>;
}

interface BubbleSpeech extends SpeechLayout {
	manual?: { placement: PetActionLineBubblePlacement; place(layout: PetActionBubbleLayout): void };
}

export type SetReplyBubble = (bubble: HTMLElement | null, speech?: BubbleSpeech) => void;

function readClipFrame(root: HTMLElement, frame: DOMRect | undefined, nextScale?: number) {
	const clip = root.querySelector('[data-pet-face-visibility="visible"] canvas.pet-clip')?.getBoundingClientRect();
	if (!clip?.width || !clip.height) return;
	if (nextScale === undefined || !frame?.width || !frame.height) return clip;
	// The expanded window has not resized yet. The canvas scales uniformly
	// with the subject's height, about its bottom center (see .pet-clip).
	const target = resolvePetLayoutContract(nextScale, false).subjectFrameSize;
	const ratio = target.height / frame.height;
	return {
		left: frame.left + target.width / 2 + (clip.left - frame.left - frame.width / 2) * ratio,
		top: frame.top + target.height + (clip.top - frame.bottom) * ratio,
		width: clip.width * ratio, height: clip.height * ratio,
	};
}

function planDirectedBubble(
	canvas: PetActionBubbleLayout["body"], manual: NonNullable<BubbleSpeech["manual"]>,
	size: { width: number; height: number }, work: ContextMenuWorkArea,
) {
	const layout = layoutPetActionBubble(canvas, manual.placement, size, {
		left: work.x, top: work.y, width: work.width, height: work.height,
	});
	const { body, tip } = layout;
	// A clip can extend beyond the idle silhouette. Reserve its aligned canvas
	// once, without sampling a different alpha envelope on each frame.
	const x = Math.min(canvas.left, body.left, tip.x);
	const y = Math.min(canvas.top, body.top, tip.y);
	return {
		bounds: {
			x, y,
			width: Math.max(canvas.left + canvas.width, body.left + body.width, tip.x) - x,
			height: Math.max(canvas.top + canvas.height, body.top + body.height, tip.y) - y,
		},
		commit(left: number, top: number) {
			// Translate both endpoints by the same native origin change.
			const dx = left - x;
			const dy = top - y;
			manual.place({
				...layout,
				body: { ...body, left: body.left + dx, top: body.top + dy },
				tip: { x: tip.x + dx, y: tip.y + dy },
			});
		},
	};
}

export function createReplyBubblePlacement(root: HTMLElement, shell: PetWindowController, host: ReplyBubbleLayoutHost) {
	const overlayWindow = isSingleDisplayPetOverlayMode();
	let element: HTMLElement | null = null;
	let speech: BubbleSpeech | undefined;
	// Reuse the cheek relative to the subject, independent of breathing, drag
	// and native origin changes. A new portrait or reply gets a fresh sample.
	let pinned: (Anchor & { src: string }) | undefined;
	let dirty = false;
	let running = false;
	let frame = 0;
	let retry = 0;
	let fallbackAt = 0;
	let revision = 0;
	let cancelWorkAreaRead: (() => void) | undefined;
	let constrainedWidth: number | undefined;
	// A cue handoff can replace the scheduled idle restoration before the
	// requested scale reaches the DOM. Keep it until a placement succeeds.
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

	function autoAnchor(bubble: HTMLElement, frame: DOMRect | undefined, petScale: number) {
		const image = speech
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
				: { left: window.innerWidth / 2, right: window.innerWidth / 2, y: window.innerHeight / 2 };
		}
		return anchor;
	}

	function planAutomaticBubble(bubble: HTMLElement, anchor: Anchor, work: ContextMenuWorkArea) {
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
			position.y = clamp(anchor.y - SPEECH_FIRST_LINE_OFFSET, work.y + EDGE, work.y + work.height - EDGE - height - bottomReserve);
			// Even at the bottom edge the tail must fit the first, single-line
			// bubble before its extra lines grow in.
			position.tailY = clamp(anchor.y - position.y, 16, Math.min(SPEECH_FIRST_LINE_OFFSET, height - 16));
		}
		return {
			bounds: { x: position.x, y: position.y, width, height: height + bottomReserve },
			commit(left: number, top: number) {
				bubble.dataset.petReplyBubbleSide = side;
				bubble.dataset.petSpeechBubbleSide = side === "right" ? "left" : "right";
				bubble.style.left = (layout && side === "left" ? left + width : left) + "px";
				bubble.style.top = top + "px";
				bubble.style.setProperty("--pet-reply-tail-y", position.tailY + "px");
			},
		};
	}

	async function readWorkArea(anchor: Anchor, version: number): Promise<ContextMenuWorkArea | undefined> {
		const [origin, scale] = await Promise.all([shell.getWindowOuterPosition(), shell.getScaleFactor()]);
		if (!origin || !Number.isFinite(scale) || scale <= 0 || version !== revision) return;
		const monitor = await shell.getWorkAreaAt?.({
			x: origin.x + (anchor.left + anchor.right) * 0.5 * scale,
			y: origin.y + anchor.y * scale,
		});
		if (!monitor) return;
		return {
			x: (monitor.position.x - origin.x) / scale,
			y: (monitor.position.y - origin.y) / scale,
			width: monitor.size.width / scale,
			height: monitor.size.height / scale,
		};
	}

	async function place(viewportOnly = false): Promise<void> {
		const bubble = element;
		const version = revision;
		if (!bubble) {
			await host.applyLayout();
			if (version === revision) scaleChangePending = false;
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
		const manual = speech?.manual;
		const canvas = manual ? readClipFrame(root, frame, scaleChangePending ? petScale : undefined) : undefined;
		if (manual && !canvas) return retryLater();
		// Select the monitor under the pet, even when the transparent part
		// of an offset canvas extends onto a neighbouring display.
		const subject = frame?.width && frame.height ? frame : canvas;
		const anchor = manual && subject
			? { left: subject.left, right: subject.left + subject.width, y: subject.top + subject.height / 2 }
			: autoAnchor(bubble, frame, petScale);
		if (!anchor) return;
		if (!overlayWindow && !viewportOnly && shell.getWorkAreaAt) {
			// A superseded query must not delay the next cue. Finish native
			// window writes before reading the next origin, however.
			const cancelled = new Promise<undefined>(resolve => { cancelWorkAreaRead = () => resolve(undefined); });
			try {
				const area = await Promise.race([readWorkArea(anchor, version), cancelled]);
				if (area) {
					work = area;
					expand = true;
				}
			} finally {
				cancelWorkAreaRead = undefined;
			}
		}
		if (version !== revision) return;
		if (host.blocked()) {
			retryLater();
			return;
		}
		if (!expand && scaleChangePending && !viewportOnly) {
			// A disconnected monitor can invalidate the former expanded canvas.
			await host.applyLayout();
			if (version === revision) return place(true);
			return;
		}
		const plan = manual && canvas && speech
			? planDirectedBubble(canvas, manual, speech.measure(work.width), work)
			: planAutomaticBubble(bubble, anchor, work);
		let point: { x: number; y: number } = plan.bounds;
		if (expand) {
			const currentLayout = frame?.width
				? { ...host.currentLayout(), subjectFrameOffset: { x: frame.left, y: frame.top } }
				: host.currentLayout();
			const fit = fitPetOverlayInWindow(plan.bounds, plan.bounds, currentLayout, petScale,
				currentLayout.visualCalibration, manual ? work : undefined);
			const applied = await host.applyLayout(fit.layout);
			// A simultaneous hover rail may extend the window to the left or top.
			point = applied ? {
				x: fit.position.x + applied.subjectFrameOffset.x - fit.layout.subjectFrameOffset.x,
				y: fit.position.y + applied.subjectFrameOffset.y - fit.layout.subjectFrameOffset.y,
			} : fit.position;
		}
		if (version !== revision) return;
		if (host.blocked()) return retryLater();
		plan.commit(point.x, point.y);
		scaleChangePending = false;
		externalPending = false;
		bubble.style.visibility = "";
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
				if (speech?.manual) {
					await place(true);
					return;
				}
				element.style.left = EDGE + "px";
				element.style.top = EDGE + "px";
				element.style.visibility = "";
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

	function placeBeforePaint() {
		dirty = true;
		if (running) return;
		if (frame) window.cancelAnimationFrame(frame);
		void drain();
	}

	function requestPlace(external: boolean) {
		if (!element) return;
		if (external) {
			externalPending = true;
			if (cancelWorkAreaRead) {
				++revision;
				cancelWorkAreaRead();
			}
		}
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
		externalPending = true;
		placeBeforePaint();
	}

	function retryLater() {
		window.clearTimeout(retry);
		retry = window.setTimeout(schedule, 120);
	}

	function setBubble(next: HTMLElement | null, nextSpeech?: BubbleSpeech) {
		if (nextSpeech !== speech || next !== element) {
			pinned = undefined;
			if (next && nextSpeech) delete next.dataset.petReplyBubbleSide;
		}
		speech = nextSpeech;
		++revision;
		cancelWorkAreaRead?.();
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
		flipWaitStartedAt = undefined;
		externalPending = false;
		constrainedWidth = undefined;
		if (next) {
			next.style.visibility = "hidden";
			window.addEventListener("resize", resize);
			if (speech?.manual) return placeBeforePaint();
			// The portrait cannot be sampled during a flip. Give the incoming
			// face its normal sampling budget before using the whole frame.
			const flipping = root.querySelector("." + PET_FLIP_TRANSITION_CLASS);
			fallbackAt = Date.now() + (flipping ? PET_FLIP_TRANSITION_MS : 0) + ANCHOR_SAMPLING_BUDGET_MS;
			root.addEventListener("pet-speech-anchor-change", schedule);
			root.addEventListener("load", schedule, true);
			mutations.observe(root, { attributes: true, attributeFilter: ["style"] });
			const card = root.querySelector(".pet-card");
			if (card) mutations.observe(card, { attributes: true, attributeFilter: ["class"] });
			if (!speech) sizes.observe(next);
			// A clip cue arrives after its canvas draw, still inside this frame.
			if (next.hasAttribute("data-pet-action-line")) return placeBeforePaint();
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
