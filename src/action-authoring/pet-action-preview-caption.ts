import type { PetRuntimePlaybackEvent } from '../runtime/pet-runtime-contract';
import type { PetActionLine, PetActionLineTrigger, PetActionLineTouch } from '../suite/pet-action-lines';
import {
	currentPetActionCueIndex,
	findPetActionClipLines,
	PET_ACTION_LINE_DURATION_MS,
	selectPetActionLine,
} from '../suite/pet-action-line-selection';

interface PreviewLineSource {
	trigger: PetActionLineTrigger;
	materialId: string;
	touch?: PetActionLineTouch;
	lines: readonly PetActionLine[];
}

/** A caption belongs to the isolated trial. Scrubbing backwards and holding a
 * frame are intentional here, so clips use only the painted frame's clock. */
export function createPreviewCaption(host: HTMLElement) {
	const caption = document.createElement('div');
	caption.className = 'pet-action-preview-caption';
	caption.dataset.actionPreviewLine = '';
	caption.setAttribute('role', 'status');
	let playbackId: number | undefined;
	let clipId: string | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function display(text?: string) {
		if (!text) {
			caption.remove();
			return;
		}
		if (caption.textContent !== text) caption.textContent = text;
		if (caption.parentElement) return;
		// Keep the full drawing area and its status visible, even on a narrow canvas.
		const stage = host.closest('[data-action-workflow-preview-stage]') ?? host;
		if (stage.parentElement) stage.after(caption);
		else host.append(caption);
	}

	function clear() {
		clearTimeout(timer);
		playbackId = undefined;
		clipId = undefined;
		display();
	}

	function handle(event: PetRuntimePlaybackEvent, source?: PreviewLineSource) {
		if (event.type === 'started') {
			clear();
			playbackId = event.playbackId;
			return;
		}
		if (event.playbackId !== playbackId) return;
		if (event.type === 'finished') return clear();
		if (!source) return;
		if (event.type === 'visible') {
			if (event.presentation === 'static') {
				const line = selectPetActionLine(source.lines, source);
				if (line) {
					display(line.text);
					timer = setTimeout(clear, PET_ACTION_LINE_DURATION_MS);
				}
				return;
			}
			clipId = event.selection.clipRef?.id;
		}
		if (!clipId || source.trigger !== 'scheduler.free-activity') return;
		const sequence = findPetActionClipLines(source.lines, source.materialId, clipId);
		const atMs = event.type === 'progress' ? event.atMs : 0;
		const cue = sequence && sequence.cues[currentPetActionCueIndex(sequence.cues, atMs)];
		display(cue?.text);
	}

	return { handle, clear };
}
