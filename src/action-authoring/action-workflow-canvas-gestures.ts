const GRAPH_WHEEL_ZOOM_STEP = 1.12;

export function graphViewportFor(target: EventTarget | null): HTMLElement | null {
	return target instanceof Element ? target.closest<HTMLElement>('[data-action-workflow-graph-viewport]') : null;
}

interface CanvasGestureOptions {
	onDragStart(): void;
	onPan(dx: number, dy: number, viewport?: HTMLElement): void;
	onZoom(update: (zoom: number) => number, clientX: number, clientY: number): void;
	onKeyboardFocus(target: HTMLElement): void;
}

export function mountWorkflowCanvasGestures(
	canvasHost: HTMLElement,
	{ onDragStart, onPan, onZoom, onKeyboardFocus }: CanvasGestureOptions,
) {
	let drag: { pointerId: number; x: number; y: number; active: boolean } | null = null;
	let pinch: { scale: number; x: number; y: number } | null = null;
	let suppressCanvasClick = false;
	const finishCanvasDrag = (): void => {
		const pointerId = drag?.pointerId;
		if (drag?.active) suppressCanvasClick = true;
		drag = null;
		canvasHost.classList.remove('is-panning');
		if (pointerId !== undefined && canvasHost.hasPointerCapture?.(pointerId)) canvasHost.releasePointerCapture(pointerId);
	};
	const handleCanvasPointerDown = (event: PointerEvent): void => {
		suppressCanvasClick = false;
		if (drag || !graphViewportFor(event.target) || (event.button !== 0 && event.button !== 1) || event.isPrimary === false) return;
		pinch = null;
		drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
		if (event.button === 1) event.preventDefault();
	};
	const handleCanvasPointerMove = (event: PointerEvent): void => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		if (event.buttons === 0) { finishCanvasDrag(); return; }
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		if (!drag.active && Math.hypot(dx, dy) < 4) return;
		if (!drag.active) {
			drag.active = true;
			// Playback may replace the viewport during a drag; capture its stable host.
			onDragStart();
			canvasHost.setPointerCapture?.(event.pointerId);
			canvasHost.classList.add('is-panning');
		}
		event.preventDefault();
		drag.x = event.clientX;
		drag.y = event.clientY;
		onPan(dx, dy);
	};
	const handleCanvasPointerEnd = (event: PointerEvent): void => {
		if (drag?.pointerId === event.pointerId) finishCanvasDrag();
	};
	const handleCanvasClick = (event: MouseEvent): void => {
		if (!suppressCanvasClick || event.detail === 0) return;
		suppressCanvasClick = false;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	const handleCanvasDragStart = (event: DragEvent): void => {
		if (graphViewportFor(event.target)) event.preventDefault();
	};
	const handleCanvasWheel = (event: WheelEvent): void => {
		const viewport = graphViewportFor(event.target);
		if (!viewport) return;
		event.preventDefault();
		if (pinch || !Number.isFinite(event.deltaX) || !Number.isFinite(event.deltaY)) return;
		if (event.ctrlKey && event.deltaMode === 0) {
			// Chromium encodes pinch scale as -100 * log(scale) in wheel deltaY.
			if (event.deltaY) onZoom((zoom) => zoom * Math.exp(-event.deltaY / 100), event.clientX, event.clientY);
			return;
		}
		if (event.ctrlKey || event.metaKey) {
			const stepSize = event.deltaMode === 1 ? 3 : event.deltaMode === 2 ? 1 : 100;
			const steps = Math.max(-3, Math.min(3, event.deltaY / stepSize));
			if (steps) onZoom((zoom) => zoom * GRAPH_WHEEL_ZOOM_STEP ** -steps, event.clientX, event.clientY);
			return;
		}
		// Scroll has the same meaning for every device. Some browsers already map
		// Shift + wheel onto deltaX, so only remap a purely vertical event.
		const horizontal = event.shiftKey && event.deltaX === 0;
		const unitX = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
		const unitY = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
		onPan(-(horizontal ? event.deltaY : event.deltaX) * unitX, -(horizontal ? 0 : event.deltaY) * unitY, viewport);
	};
	type CanvasGestureEvent = Event & { scale: number; clientX: number; clientY: number };
	const handleCanvasGestureStart = (event: Event): void => {
		const viewport = graphViewportFor(event.target);
		if (!viewport) return;
		event.preventDefault();
		const gesture = event as CanvasGestureEvent;
		if (!Number.isFinite(gesture.scale) || gesture.scale <= 0) return;
		finishCanvasDrag();
		const bounds = viewport.getBoundingClientRect();
		pinch = {
			scale: gesture.scale,
			x: Number.isFinite(gesture.clientX) ? gesture.clientX : bounds.left + bounds.width / 2,
			y: Number.isFinite(gesture.clientY) ? gesture.clientY : bounds.top + bounds.height / 2,
		};
	};
	const handleCanvasGestureChange = (event: Event): void => {
		if (!pinch) return;
		// Cancel WebKit's gesture-to-wheel fallback so the same pinch is applied once.
		event.preventDefault();
		const gesture = event as CanvasGestureEvent;
		if (!Number.isFinite(gesture.scale) || gesture.scale <= 0) return;
		const previousScale = pinch.scale;
		onZoom((zoom) => zoom * gesture.scale / previousScale, pinch.x, pinch.y);
		pinch.scale = gesture.scale;
	};
	const handleCanvasGestureEnd = (event: Event): void => {
		if (!pinch) return;
		event.preventDefault();
		pinch = null;
	};
	const cancelCanvasGesture = (): void => { pinch = null; };
	const handleCanvasFocus = (event: FocusEvent): void => {
		const viewport = graphViewportFor(event.target);
		if (!viewport || drag || !(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return;
		onKeyboardFocus(event.target);
	};

	canvasHost.addEventListener('pointerdown', handleCanvasPointerDown);
	canvasHost.addEventListener('lostpointercapture', finishCanvasDrag);
	canvasHost.addEventListener('click', handleCanvasClick, true);
	canvasHost.addEventListener('dragstart', handleCanvasDragStart);
	canvasHost.addEventListener('wheel', handleCanvasWheel, { passive: false });
	canvasHost.addEventListener('gesturestart', handleCanvasGestureStart, { passive: false });
	window.addEventListener('gesturechange', handleCanvasGestureChange, { passive: false });
	window.addEventListener('gestureend', handleCanvasGestureEnd, { passive: false });
	window.addEventListener('blur', cancelCanvasGesture);
	canvasHost.addEventListener('focusin', handleCanvasFocus);
	window.addEventListener('pointermove', handleCanvasPointerMove);
	window.addEventListener('pointerup', handleCanvasPointerEnd);
	window.addEventListener('pointercancel', handleCanvasPointerEnd);
	window.addEventListener('blur', finishCanvasDrag);

	return {
		cancelPinch: cancelCanvasGesture,
		destroy() {
			finishCanvasDrag();
			cancelCanvasGesture();
			canvasHost.removeEventListener('pointerdown', handleCanvasPointerDown);
			canvasHost.removeEventListener('lostpointercapture', finishCanvasDrag);
			canvasHost.removeEventListener('click', handleCanvasClick, true);
			canvasHost.removeEventListener('dragstart', handleCanvasDragStart);
			canvasHost.removeEventListener('wheel', handleCanvasWheel);
			canvasHost.removeEventListener('gesturestart', handleCanvasGestureStart);
			window.removeEventListener('gesturechange', handleCanvasGestureChange);
			window.removeEventListener('gestureend', handleCanvasGestureEnd);
			window.removeEventListener('blur', cancelCanvasGesture);
			canvasHost.removeEventListener('focusin', handleCanvasFocus);
			window.removeEventListener('pointermove', handleCanvasPointerMove);
			window.removeEventListener('pointerup', handleCanvasPointerEnd);
			window.removeEventListener('pointercancel', handleCanvasPointerEnd);
			window.removeEventListener('blur', finishCanvasDrag);
		},
	};
}
