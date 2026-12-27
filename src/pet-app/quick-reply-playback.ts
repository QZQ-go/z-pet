import {
	extractSpeechParagraphs,
	fitSpeechPlanToSegments,
	MAX_SEGMENTS,
	planSpeechSegments,
	splitSpeechParagraph,
	type SpokenParagraph,
} from "../chat/quick-reply-speech";
import { PET_REPLY_BUBBLE_TTL_MS } from "../chat/pet-desktop-reply-bubble";

/** Placement reserves the final bounds, but only the visible host receives pointer hits. */
export interface SpeechLayout {
	measure(availableWidth: number): { width: number; height: number };
	/** Widest any bubble of this reply wants to be, so one side can host the whole reply. */
	preferredWidth(): number | undefined;
	play(): void;
}

export interface SpeechPlaybackSegment {
	/** Bubble index; a long paragraph is several bubbles. */
	index: number;
	/** Natural paragraph the bubble belongs to. */
	paragraph: number;
	text: string;
	/** Whether this bubble belongs to the final spoken paragraph. */
	last: boolean;
	/** The actually retained prefix when the bubble limit cuts through this paragraph. */
	spokenParagraph?: SpokenParagraph;
}

/** What will be spoken, known before any measurement. */
export interface SpeechPlaybackPlan {
	paragraphs: readonly SpokenParagraph[];
	truncated: boolean;
}

interface PlaybackOptions {
	host: HTMLElement;
	text: string;
	durationMs: number;
	truncated?: boolean;
	onNext(): void;
	onEnd(): void;
}

const EXIT_MS = 130;
const SAVED_NOTICE: SpokenParagraph = { text: "回复已保存。", codeSpans: [] };

function beat(letter: string): number {
	return /[，、,；;：:。！？!?…]/u.test(letter) ? 250 : 50;
}

export function createQuickReplyPlayback({
	host, text, durationMs, truncated, onNext, onEnd,
}: PlaybackOptions) {
	const doc = host.ownerDocument;
	const open = host.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
	const ink = open.querySelector<HTMLElement>(".pet-reply-bubble__text")!;
	const more = open.querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!;
	const motion = doc.defaultView?.matchMedia?.("(prefers-reduced-motion: no-preference)");
	// Stage one needs no width, so the paragraphs and their emotions are known up front.
	const spoken = extractSpeechParagraphs(text, truncated);
	if (!spoken.paragraphs.length) spoken.paragraphs.push(SAVED_NOTICE);
	const plan: SpeechPlaybackPlan = { paragraphs: spoken.paragraphs, truncated: spoken.truncated };
	let bubbles: ReturnType<typeof planSpeechSegments> | undefined;
	let index = 0;
	let bounds: { width: number; height: number } | undefined;
	let widest = 0;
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
			if (!bubbles) {
				bubbles = planSpeechSegments(spoken, fits);
				if (!bubbles.segments.length) bubbles.segments.push({ paragraph: 0, text: SAVED_NOTICE.text });
				// One layout read per bubble tells placement which side fits them all.
				for (const segment of bubbles.segments) {
					sample.textContent = segment.text;
					widest = Math.max(widest, probe.getBoundingClientRect().width);
				}
			} else if (!fits(bubbles.segments[index].text)) {
				// The desktop can narrow even while typing. Refit the current
				// bubble without re-entering the paragraph or restarting its pose.
				const current = bubbles.segments[index];
				const part = splitSpeechParagraph(current.text, fits);
				bubbles.truncated ||= part.truncated;
				if (part.segments.length) {
					bubbles.segments.splice(index, 1, ...part.segments.map((text) => ({ text, paragraph: current.paragraph })));
					if (bubbles.segments.length > MAX_SEGMENTS) {
						bubbles.segments.length = MAX_SEGMENTS;
						bubbles.truncated = true;
					}
					if (phase !== "waiting") {
						setLine(part.segments[0]);
						if (phase === "speaking" && shown >= letters.length) {
							window.clearTimeout(timer);
							reveal(letters.length);
						} else {
							shown = Math.min(shown, letters.length);
							ink.textContent = letters.slice(0, shown).join("");
							more.hidden = phase === "speaking" || !bubbles.truncated;
						}
					}
				}
			}
			const line = bubbles.segments[index].text;
			sample.textContent = line;
			hint.hidden = !bubbles.truncated;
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
		more.hidden = !bubbles!.truncated;
		const last = index === bubbles!.segments.length - 1;
		const hold = last ? 1600 + 70 * shown : 900 + 30 * shown;
		schedule(Math.round(hold * durationMs / PET_REPLY_BUBBLE_TTL_MS));
	}

	function setLine(line: string) {
		letters = Array.from(new Intl.Segmenter().segment(line), item => item.segment);
		open.setAttribute("aria-label", bubbles!.truncated ? line + " 查看完整回复" : line);
	}

	function play() {
		if (disposed || phase !== "waiting" || !bubbles) return;
		setLine(bubbles.segments[index].text);
		host.dataset.petSpeech = phase = "speaking";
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
		} else if (++index < bubbles!.segments.length) {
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
		plan,
		// A very long first paragraph may already exceed the bubble budget.
		// Measure invisibly before choosing its expression, without showing text.
		checkFirstParagraphBudget(width: () => number) {
			if (spoken.paragraphs[0].text.length <= MAX_SEGMENTS) return;
			measure(width());
			if (!bubbles?.truncated || bubbles.segments.length < MAX_SEGMENTS) {
				bubbles = undefined;
				widest = 0;
			}
			bounds = undefined;
		},
		preferredWidth: () => (bubbles && widest > 0 ? Math.ceil(widest) : undefined),
		currentSegment(): SpeechPlaybackSegment {
			if (!bubbles) {
				return { index, paragraph: 0, text: plan.paragraphs[0].text, last: plan.paragraphs.length === 1 };
			}
			const { paragraph, text } = bubbles.segments[index];
			const last = paragraph === bubbles.segments[bubbles.segments.length - 1].paragraph;
			if (last && bubbles.truncated && bubbles.segments.length === MAX_SEGMENTS
				&& bubbles.segments[index - 1]?.paragraph !== paragraph) {
				const kept = fitSpeechPlanToSegments(spoken, bubbles.segments);
				return { index, paragraph, text, last, spokenParagraph: kept.paragraphs[paragraph] };
			}
			return { index, paragraph, text, last };
		},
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
