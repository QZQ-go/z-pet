import {
	createPetActionLineBubble, initialPetActionBubblePlacement, layoutPetActionBubble, type PetActionBubbleLayout,
} from '../pet-action-line-bubble';
import { PET_STAGE_BASE_HEIGHT_PX } from '../runtime/pet-runtime-contract';
import type { PetActionLineBubblePlacement, PetActionLineCue } from '../suite/pet-action-lines';

export interface PreviewBubbleEdit {
	opener: HTMLButtonElement;
	commit(placement: PetActionLineBubblePlacement): void;
}

type PointName = keyof PetActionLineBubblePlacement;
type Frame = PetActionBubbleLayout['body'];

function movePoint(value: PetActionLineBubblePlacement, point: PointName, dx: number, dy: number) {
	const clamp = (n: number) => point === 'tip' ? Math.max(0, Math.min(1, n)) : Math.max(-1, Math.min(2, n));
	const next = { x: clamp(value[point].x + dx), y: clamp(value[point].y + dy) };
	if (next.x === value[point].x && next.y === value[point].y) return value;
	return { ...value, [point]: next };
}

function mountHandles(host: HTMLElement, edit: PreviewBubbleEdit, preview: (value: PetActionLineBubblePlacement) => void) {
	const doc = host.ownerDocument;
	const hint = doc.createElement('div');
	hint.className = 'pet-clip-panel__bubble-hint';
	hint.id = 'pet-clip-bubble-hint';
	hint.setAttribute('role', 'status');
	host.after(hint);
	let value: PetActionLineBubblePlacement;
	let canvas: Frame;
	let drag: { id: number; handle: HTMLButtonElement; x: number; y: number } | undefined;

	function cancelDrag() {
		if (!drag) return false;
		const { handle, id } = drag;
		drag = undefined;
		if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
		preview(value);
		handle.focus({ preventScroll: true });
		return true;
	}

	function control(point: PointName, label: string) {
		const handle = doc.createElement('button');
		handle.type = 'button';
		handle.dataset.clipBubbleHandle = point;
		handle.setAttribute('aria-label', label);
		handle.setAttribute('aria-describedby', hint.id);
		handle.addEventListener('keydown', event => {
			const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
			const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
			if (!dx && !dy) return;
			event.preventDefault();
			event.stopPropagation();
			if (drag) return;
			const next = movePoint(value, point, dx / canvas.width, dy / canvas.height);
			if (next !== value) edit.commit(next);
		});
		handle.addEventListener('pointerdown', event => {
			if (drag || event.button !== 0) return;
			event.preventDefault();
			handle.focus({ preventScroll: true });
			handle.setPointerCapture?.(event.pointerId);
			drag = { handle, id: event.pointerId, x: event.clientX, y: event.clientY };
		});
		// Resolve every draft from the original grab point. No intermediate
		// screen coordinates are accumulated or written back to the cue.
		function move(event: PointerEvent) {
			if (!drag || drag.id !== event.pointerId || drag.handle !== handle) return;
			const dx = (event.clientX - drag.x) / canvas.width;
			const dy = (event.clientY - drag.y) / canvas.height;
			const next = movePoint(value, point, dx, dy);
			if (event.type === 'pointermove') return preview(next);
			drag = undefined;
			if (next !== value) edit.commit(next);
			else preview(value);
		}
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', move);
		for (const type of ['pointercancel', 'lostpointercapture']) {
			handle.addEventListener(type, () => { if (drag?.handle === handle) cancelDrag(); });
		}
		host.append(handle);
		return handle;
	}

	const center = control('center', '移动气泡');
	const tip = control('tip', '移动尾尖');
	if (doc.activeElement === edit.opener) center.focus({ preventScroll: true });
	return {
		cancelDrag,
		place(placement: PetActionLineBubblePlacement, frame: Frame, { body, tailVisible }: PetActionBubbleLayout, scale: number) {
			if (!drag) {
				value = placement;
				canvas = frame;
			}
			for (const [handle, point] of [[center, placement.center], [tip, placement.tip]] as const) {
				handle.style.left = frame.left + point.x * frame.width + 'px';
				handle.style.top = frame.top + point.y * frame.height + 'px';
			}
			center.style.width = body.width * scale + 'px';
			center.style.height = body.height * scale + 'px';
			const message = tailVisible ? '拖动气泡或尾尖，方向键微调' : '尾尖在气泡内，请将它移出气泡。';
			if (hint.textContent !== message) hint.textContent = message;
		},
		destroy() {
			if (doc.activeElement === center || doc.activeElement === tip) edit.opener.focus({ preventScroll: true });
			center.remove();
			tip.remove();
			hint.remove();
		},
	};
}

/** Measure once at desktop size, then fit the union of the canvas and full
 * speech bubble. Changing the prefix never moves the camera or the tail. */
export function mountPreviewBubble(host: HTMLElement, cue: PetActionLineCue, petScale: number, edit?: PreviewBubbleEdit) {
	const stage = host.querySelector<HTMLElement>('.pet-stage');
	const canvas = stage?.querySelector<HTMLCanvasElement>('[data-pet-face-visibility="visible"] canvas.pet-clip');
	if (!stage || !canvas) return;
	const bubble = createPetActionLineBubble(host.ownerDocument, cue.text, !edit);
	const size = bubble.measure();
	const layer = host.ownerDocument.createElement('div');
	layer.className = 'pet-action-preview-bubble';
	bubble.element.style.position = 'absolute';
	if (edit) bubble.element.style.animation = 'none';
	layer.append(bubble.element);
	host.append(layer);
	let placement = cue.bubblePlacement;
	let frame: Frame;
	let screen: Frame;
	let scale: number;
	let handles: ReturnType<typeof mountHandles> | undefined;

	function draw(value: PetActionLineBubblePlacement, layout = layoutPetActionBubble(frame, value, size)) {
		bubble.place(layout);
		handles?.place(value, screen, layout, scale);
	}

	function update(next: PetActionLineBubblePlacement | undefined) {
		if (!next || next === placement) return;
		placement = next;
		if (!screen) return;
		const layout = layoutPetActionBubble(frame, next, size);
		const { body } = layout;
		const left = screen.left + body.left * scale;
		const top = screen.top + body.top * scale;
		if (left < 8 || top < 8 || left + body.width * scale > host.clientWidth - 8 || top + body.height * scale > host.clientHeight - 8) {
			fit();
		} else draw(next, layout);
	}

	const fit = () => {
		stage.style.removeProperty('transform');
		const viewport = host.getBoundingClientRect();
		const subject = stage.getBoundingClientRect();
		const rect = canvas.getBoundingClientRect();
		if (!subject.height || !rect.width || !rect.height || !viewport.width || !viewport.height) return;
		const toDesktop = Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale) / subject.height;
		frame = { left: 0, top: 0, width: rect.width * toDesktop, height: rect.height * toDesktop };
		placement ??= initialPetActionBubblePlacement(canvas, frame, size);
		const layout = layoutPetActionBubble(frame, placement, size);
		const { body } = layout;
		const left = Math.min(0, body.left);
		const top = Math.min(0, body.top);
		const width = Math.max(frame.width, body.left + body.width) - left;
		const height = Math.max(frame.height, body.top + body.height) - top;
		const padding = edit ? 20 : 12;
		scale = Math.max(0.01, Math.min((viewport.width - 2 * padding) / width, (viewport.height - 2 * padding) / height));
		screen = {
			left: (viewport.width - width * scale) / 2 - left * scale,
			top: (viewport.height - height * scale) / 2 - top * scale,
			width: scale * frame.width, height: scale * frame.height,
		};
		const zoom = scale * toDesktop;
		const x = screen.left - (subject.left - viewport.left) - (rect.left - subject.left) * zoom;
		const y = screen.top - (subject.top - viewport.top) - (rect.top - subject.top) * zoom;
		stage.style.transformOrigin = 'top left';
		stage.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
		layer.style.transform = `translate(${screen.left}px, ${screen.top}px) scale(${scale})`;
		if (edit) handles ??= mountHandles(host, {
			opener: edit.opener,
			commit(next) {
				// Keep even coincident points editable while the validated player
				// ignores that position and the dialog asks for repair.
				update(next);
				edit.commit(next);
			},
		}, draw);
		draw(placement, layout);
	};
	fit();
	const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fit);
	observer?.observe(host);
	return {
		show: bubble.show,
		update,
		cancelDrag: () => handles?.cancelDrag() ?? false,
		destroy() {
			observer?.disconnect();
			handles?.destroy();
			layer.remove();
			stage.style.removeProperty('transform');
			stage.style.removeProperty('transform-origin');
		},
	};
}
