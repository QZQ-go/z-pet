import { planQuickReplySpeech, splitSpeechParagraph } from "../chat/quick-reply-speech";
import { PET_REPLY_BUBBLE_TTL_MS } from "../chat/pet-desktop-reply-bubble";

/** Placement reserves the final bounds, but only the visible host receives pointer hits. */
export interface SpeechLayout {
	measure(availableWidth: number): { width: number; height: number };
	play(): void;
}

interface PlaybackOptions {
	host: HTMLElement;
	text: string;
	durationMs: number;
	truncated?: boolean;
	onSegment(segment: { index: number; text: string; last: boolean }): void;
	onNext(): void;
	onEnd(): void;
}

const EXIT_MS = 130;

function beat(letter: string): number {
	return /[，、,；;：:。！？!?…]/u.test(letter) ? 250 : 50;
}

export function createQuickReplyPlayback({
	host, text, durationMs, truncated, onSegment, onNext, onEnd,
}: PlaybackOptions) {
	const doc = host.ownerDocument;
	const open = host.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
	const ink = open.querySelector<HTMLElement>(".pet-reply-bubble__text")!;
	const more = open.querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!;
	const motion = doc.defaultView?.matchMedia?.("(prefers-reduced-motion: no-preference)");
	let plan: ReturnType<typeof planQuickReplySpeech> | undefined;
	let index = 0;
	let bounds: { width: number; height: number } | undefined;
	let letters: string[] = [];
	let shown = 0;
	let phase: "waiting" | "speaking" | "reading" | "leaving" = "waiting";
	let timer: number | undefined;
	let deadline = 0;
	let remaining = 0;
	let paused = false;
	let disposed = false;
	host.dataset.petSpeech = phase;

	function measure(availableWidth: number) {
		const limit = Math.max(1, Math.floor(availableWidth));
		if (bounds && bounds.width <= limit) return bounds;
		// Use the actual button typography and padding, outside the live region.
		const probe = host.cloneNode(true) as HTMLElement;
		probe.removeAttribute("data-pet-reply-bubble-host");
		probe.removeAttribute("role");
		probe.removeAttribute("aria-live");
		probe.setAttribute("aria-hidden", "true");
		probe.inert = true;
		probe.style.visibility = "hidden";
		probe.style.animation = "none";
		probe.style.width = "";
		probe.style.setProperty("--pet-reply-max-width", limit + "px");
		doc.body.append(probe);
		try {
			const sample = probe.querySelector<HTMLElement>(".pet-reply-bubble__text")!;
			const hint = probe.querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!;
			const lineHeight = Number.parseFloat(getComputedStyle(sample).lineHeight);
			const fits = (value: string) => {
				sample.textContent = value;
				return !lineHeight || sample.offsetHeight <= 3 * lineHeight + 1;
			};
			hint.hidden = true;
			if (!plan) {
				plan = planQuickReplySpeech(text, { truncated, fits });
				if (!plan.segments.length) plan.segments.push("回复已保存。");
			} else if (phase === "waiting" && !fits(plan.segments[index])) {
				// A move, scale change or new pose can narrow the next segment.
				const part = splitSpeechParagraph(plan.segments[index], fits);
				plan.truncated ||= part.truncated;
				if (part.segments.length) plan.segments.splice(index, 1, ...part.segments);
			}
			const line = plan.segments[index];
			sample.textContent = line;
			hint.hidden = !plan.truncated;
			// Smallest width that preserves the line count. During playback this
			// is a cap, not a fixed width, so the first glyph needs only one line.
			const rect = probe.getBoundingClientRect();
			const height = Math.ceil(rect.height);
			let high = Math.ceil(rect.width);
			let low = 1;
			while (low < high) {
				const mid = Math.floor((low + high) / 2);
				probe.style.width = mid + "px";
				if (probe.offsetHeight <= height && sample.scrollWidth <= sample.clientWidth && hint.scrollWidth <= hint.clientWidth) high = mid;
				else low = mid + 1;
			}
			bounds = { width: high, height };
			return bounds;
		} finally {
			probe.remove();
		}
	}

	function schedule(delay: number) {
		remaining = delay;
		if (paused || disposed) return;
		deadline = Date.now() + delay;
		timer = window.setTimeout(advance, delay);
	}

	function reveal(count: number) {
		shown = count;
		ink.textContent = letters.slice(0, shown).join("");
		if (shown < letters.length) {
			schedule(beat(letters[shown - 1]));
			return;
		}
		host.dataset.petSpeech = phase = "reading";
		more.hidden = !plan!.truncated;
		const last = index === plan!.segments.length - 1;
		const hold = last ? 1600 + 70 * shown : 900 + 30 * shown;
		schedule(Math.round(hold * durationMs / PET_REPLY_BUBBLE_TTL_MS));
	}

	function play() {
		if (disposed || phase !== "waiting" || !plan) return;
		const line = plan.segments[index];
		letters = Array.from(new Intl.Segmenter().segment(line), item => item.segment);
		open.setAttribute("aria-label", plan.truncated ? line + " 查看完整回复" : line);
		host.dataset.petSpeech = phase = "speaking";
		onSegment({ index, text: line, last: index === plan.segments.length - 1 });
		reveal(motion?.matches && !paused ? 1 : letters.length);
	}

	function advance() {
		timer = undefined;
		if (disposed || paused) return;
		if (phase === "speaking") {
			reveal(shown + 1);
		} else if (phase === "reading" && motion?.matches) {
			host.dataset.petSpeech = phase = "leaving";
			schedule(EXIT_MS);
		} else if (++index < plan!.segments.length) {
			bounds = undefined;
			host.dataset.petSpeech = phase = "waiting";
			more.hidden = true;
			onNext();
		} else {
			onEnd();
		}
	}

	return {
		measure, play,
		setReading(reading: boolean) {
			if (disposed || paused === reading) return;
			paused = reading;
			if (phase === "waiting") return;
			if (reading) {
				window.clearTimeout(timer);
				remaining = Math.max(0, deadline - Date.now());
				if (phase === "speaking") reveal(letters.length);
				if (phase === "leaving") host.dataset.petSpeech = "held";
			} else {
				host.dataset.petSpeech = phase;
				schedule(remaining);
			}
		},
		dispose() {
			disposed = true;
			window.clearTimeout(timer);
			delete host.dataset.petSpeech;
		},
	};
}
