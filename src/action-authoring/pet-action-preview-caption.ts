import type { PetRuntimePlaybackEvent } from '../runtime/pet-runtime-contract';
import type { PetActionLine, PetActionLineCue, PetActionLineTrigger, PetActionLineTouch } from '../suite/pet-action-lines';
import { mountPreviewBubble, type PreviewBubbleEdit } from './pet-action-preview-bubble';
import {
	findPetActionClipLines,
	selectPetActionLine,
} from '../suite/pet-action-line-selection';
import {
	petActionLineAt,
	playPetActionLine,
	planPetActionClipLines,
	type PetActionLinePlan,
} from '../suite/pet-action-line-timing';

interface PreviewLineSource {
	trigger: PetActionLineTrigger;
	materialId: string;
	touch?: PetActionLineTouch;
	lines: readonly PetActionLine[];
}

/** A caption belongs to the isolated trial. Scrubbing backwards and holding a
 * frame are intentional here, so clips use only the painted frame's clock. */
export function createPreviewCaption(host: HTMLElement, petScale = 1, bubbleEdit?: (index: number) => PreviewBubbleEdit | undefined) {
	const doc = host.ownerDocument;
	const caption = doc.createElement('div');
	caption.className = 'pet-action-preview-caption';
	caption.dataset.actionPreviewLine = '';
	caption.setAttribute('role', 'status');
	caption.setAttribute('aria-atomic', 'true');
	const visibleText = doc.createElement('span');
	visibleText.setAttribute('aria-hidden', 'true');
	caption.append(visibleText);
	let playbackId: number | undefined;
	let clip: { id: string; durationMs: number; atMs: number; plan: PetActionLinePlan; cues: PetActionLineCue[] } | undefined;
	let bubble: { index: number; text: string; opener?: HTMLButtonElement; view: NonNullable<ReturnType<typeof mountPreviewBubble>> } | undefined;
	let cancelStill: (() => void) | undefined;
	let announcedCue: number | undefined;

	function display(prefix: string, text: string, cueIndex?: number) {
		if (visibleText.textContent !== prefix) visibleText.textContent = prefix;
		if (!caption.parentElement) {
			// Keep the full drawing area visible, even on a narrow canvas.
			const stage = host.closest('[data-action-workflow-preview-stage]') ?? host;
			if (stage.parentElement) stage.after(caption);
			else host.append(caption);
		}
		// Two consecutive cues may have the same words. A timing-only edit
		// to the current cue, however, should not announce it again.
		if (announcedCue !== cueIndex || caption.getAttribute('aria-label') !== text) {
			announcedCue = cueIndex;
			caption.setAttribute('aria-label', text);
		}
	}

	function hide() {
		bubble?.view.destroy();
		bubble = undefined;
		if (!caption.parentElement) return;
		caption.remove();
		caption.removeAttribute('aria-label');
		announcedCue = undefined;
	}

	function render() {
		const line = clip && petActionLineAt(clip.plan, clip.atMs);
		if (!line || !clip) return hide();
		const { cueIndex, text, prefix } = line;
		const cue = clip.cues[cueIndex];
		const edit = bubbleEdit?.(cueIndex);
		if (edit || cue.bubblePlacement) {
			if (!bubble || bubble.index !== cueIndex || bubble.text !== text || bubble.opener !== edit?.opener) {
				hide();
				const view = mountPreviewBubble(host, cue, petScale, edit);
				if (view) bubble = { index: cueIndex, text, opener: edit?.opener, view };
			}
			if (bubble) {
				bubble.view.update(cue.bubblePlacement);
				bubble.view.show(edit ? text : prefix);
				return;
			}
		}
		if (bubble) hide();
		display(prefix, text, cueIndex);
	}

	function clear() {
		cancelStill?.();
		cancelStill = undefined;
		playbackId = undefined;
		clip = undefined;
		hide();
	}

	function refreshLines(source: PreviewLineSource) {
		if (!clip || source.trigger !== 'scheduler.free-activity') return;
		const sequence = findPetActionClipLines(source.lines, source.materialId, clip.id);
		clip.cues = sequence?.cues ?? [];
		clip.plan = planPetActionClipLines(clip.cues, clip.durationMs);
		render();
	}

	function handle(event: PetRuntimePlaybackEvent, source?: PreviewLineSource) {
		if (event.type === 'started') {
			clear();
			playbackId = event.playbackId;
			return;
		}
		if (event.playbackId !== playbackId || event.type === 'touch-repeat') return;
		if (event.type === 'finished') return clear();
		if (event.type === 'progress') {
			if (!clip) return;
			clip.atMs = event.atMs;
			return render();
		}
		if (!source || clip || cancelStill) return;
		if (event.presentation === 'clip' && source.trigger === 'scheduler.free-activity') {
			const id = event.selection.clipRef?.id;
			if (!id) return;
			clip = { id, durationMs: event.durationMs ?? Infinity, atMs: event.atMs ?? 0, plan: [], cues: [] };
			return refreshLines(source);
		}
		const line = selectPetActionLine(source.lines, source);
		if (!line) return;
		cancelStill = playPetActionLine(line.text, {
			durationMs: event.durationMs,
			reducedMotion: doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
			show: prefix => display(prefix, line.text),
			onEnd: hide,
		});
	}

	return { handle, clear, refreshLines, cancelBubbleDrag: () => bubble?.view.cancelDrag() ?? false };
}
