// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import type { PetAssetGeometrySnapshot } from './pet-asset-geometry';
import type { PetVisualGeometry } from './pet-geometry';
import { createPetVisualFrameController } from './pet-visual-frame';

function createRect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		x: left,
		y: top,
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		toJSON: () => ({}),
	} as DOMRect;
}

describe('pet-visual-frame', () => {
	it('applies overlay pixel vars from the currently visible image box', () => {
		document.body.innerHTML = `
			<div id="root"></div>
			<div class="pet-stage"></div>
			<div class="pet-resize-overlay"></div>
			<div data-pet-subject-frame></div>
			<div class="pet-card pet-card--front-visible">
				<div class="pet-card__face pet-card__face--front"><img class="pet-image" src="/idle.webp" /></div>
				<div class="pet-card__face pet-card__face--back"><img class="pet-image" src="/idle.webp" /></div>
			</div>
		`;

		const root = document.querySelector<HTMLElement>('#root');
		const stage = document.querySelector<HTMLElement>('.pet-stage');
		const overlay = document.querySelector<HTMLElement>('.pet-resize-overlay');
		const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');
		const card = document.querySelector<HTMLElement>('.pet-card');
		const frontImage = document.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');

		if (!root || !stage || !overlay || !subjectFrame || !card || !frontImage) {
			throw new Error('Expected visual-frame harness to mount');
		}

		const geometry: PetVisualGeometry = {
			bounds: {
				left: 0.1,
				top: 0.2,
				right: 0.9,
				bottom: 0.8,
			},
			imageSize: {
				width: 100,
				height: 100,
			},
		};

		vi.spyOn(subjectFrame, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));
		vi.spyOn(frontImage, 'getBoundingClientRect').mockReturnValue(createRect(130, 210, 60, 220));

		const controller = createPetVisualFrameController({
			root,
			stage,
			resizeOverlay: overlay,
			subjectFrame,
			getVisibleImage: () => frontImage,
		});

		controller.applyVisualGeometry(geometry);

		expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px');
		expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('124.000000px');
		expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('288.000000px');
		expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('316.000000px');
	});

	it('keeps pixel vars stable when the visible image rect is transformed by animation', () => {
		document.body.innerHTML = `
			<div id="root"></div>
			<div class="pet-stage"></div>
			<div class="pet-resize-overlay"></div>
			<div data-pet-subject-frame></div>
			<img class="pet-image" src="/idle.webp" />
		`;

		const root = document.querySelector<HTMLElement>('#root');
		const stage = document.querySelector<HTMLElement>('.pet-stage');
		const overlay = document.querySelector<HTMLElement>('.pet-resize-overlay');
		const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');
		const image = document.querySelector<HTMLImageElement>('.pet-image');

		if (!root || !stage || !overlay || !subjectFrame || !image) {
			throw new Error('Expected visual-frame harness to mount');
		}

		const geometry: PetVisualGeometry = {
			bounds: {
				left: 0.1,
				top: 0.2,
				right: 0.9,
				bottom: 0.8,
			},
			imageSize: {
				width: 100,
				height: 100,
			},
		};

		vi.spyOn(subjectFrame, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));
		vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(createRect(160, 240, 42, 160));

		const controller = createPetVisualFrameController({
			root,
			stage,
			resizeOverlay: overlay,
			subjectFrame,
			getVisibleImage: () => image,
		});

		controller.applyVisualGeometry(geometry);

		expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px');
		expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('124.000000px');
		expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('288.000000px');
		expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('316.000000px');
	});

	it('clears pixel vars while the next geometry is pending', () => {
		document.body.innerHTML = `
			<div id="root"></div>
			<div class="pet-stage"></div>
			<div class="pet-resize-overlay"></div>
			<div data-pet-subject-frame></div>
		`;

		const root = document.querySelector<HTMLElement>('#root');
		const stage = document.querySelector<HTMLElement>('.pet-stage');
		const overlay = document.querySelector<HTMLElement>('.pet-resize-overlay');
		const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');

		if (!root || !stage || !overlay || !subjectFrame) {
			throw new Error('Expected visual-frame harness to mount');
		}

		root.style.setProperty('--pet-visual-left-px', '36.000000px');

		const controller = createPetVisualFrameController({
			root,
			stage,
			resizeOverlay: overlay,
			subjectFrame,
			getVisibleImage: () => null,
		});

		controller.setVisualGeometryPending(true);

		expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('');
		expect(overlay.getAttribute('data-visual-geometry-pending')).toBe('true');
	});

	it('applies fallback geometry snapshots without marking the overlay unavailable', () => {
		document.body.innerHTML = `
			<div id="root"></div>
			<div class="pet-stage"></div>
			<div class="pet-resize-overlay" data-visual-geometry-pending="true"></div>
			<div data-pet-subject-frame></div>
		`;

		const root = document.querySelector<HTMLElement>('#root');
		const stage = document.querySelector<HTMLElement>('.pet-stage');
		const overlay = document.querySelector<HTMLElement>('.pet-resize-overlay');
		const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');

		if (!root || !stage || !overlay || !subjectFrame) {
			throw new Error('Expected visual-frame harness to mount');
		}

		const controller = createPetVisualFrameController({
			root,
			stage,
			resizeOverlay: overlay,
			subjectFrame,
			getVisibleImage: () => null,
		});
		const snapshot: PetAssetGeometrySnapshot = {
			status: 'fallback',
			imageUrl: '/broken.webp',
			alphaThreshold: 96,
			geometry: {
				bounds: {
					left: 0,
					top: 0,
					right: 1,
					bottom: 1,
				},
				imageSize: {
					width: 320,
					height: 440,
				},
			},
			source: 'full-frame-fallback',
		};

		controller.applyGeometrySnapshot(snapshot, {
			width: 320,
			height: 440,
		});

		expect(overlay.getAttribute('data-visual-geometry-pending')).toBeNull();
		expect(overlay.getAttribute('data-visual-geometry-unavailable')).toBeNull();
		expect(root.style.getPropertyValue('--pet-visual-left-ratio')).toBe('0.000000');
		expect(root.style.getPropertyValue('--pet-visual-top-ratio')).toBe('0.000000');
		expect(root.style.getPropertyValue('--pet-visual-right-ratio')).toBe('1.000000');
		expect(root.style.getPropertyValue('--pet-visual-bottom-ratio')).toBe('1.000000');
	});

	it('refreshes visual bounds through the geometry resolver snapshot boundary', async () => {
		document.body.innerHTML = `
			<div id="root"></div>
			<div class="pet-stage"></div>
			<div class="pet-resize-overlay"></div>
			<div data-pet-subject-frame></div>
		`;

		const root = document.querySelector<HTMLElement>('#root');
		const stage = document.querySelector<HTMLElement>('.pet-stage');
		const overlay = document.querySelector<HTMLElement>('.pet-resize-overlay');
		const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');

		if (!root || !stage || !overlay || !subjectFrame) {
			throw new Error('Expected visual-frame harness to mount');
		}

		const resolveGeometry = vi.fn(async () => ({
			status: 'fallback' as const,
			imageUrl: '/pet.webp',
			alphaThreshold: 96,
			geometry: {
				bounds: {
					left: 0,
					top: 0,
					right: 1,
					bottom: 1,
				},
				imageSize: {
					width: 320,
					height: 440,
				},
			},
			source: 'full-frame-fallback' as const,
		}));
		const controller = createPetVisualFrameController({
			root,
			stage,
			resizeOverlay: overlay,
			subjectFrame,
			getVisibleImage: () => null,
		});

		controller.refreshVisualBounds({
			mode: 'idle',
			resolveSnapshot: () => ({ hitTestSrc: '/pet.webp' }),
			alphaThreshold: 96,
			resolveGeometry,
			stageBaseSize: {
				width: 320,
				height: 440,
			},
		});

		expect(overlay.getAttribute('data-visual-geometry-pending')).toBe('true');

		await Promise.resolve();

		expect(resolveGeometry).toHaveBeenCalledWith({
			imageUrl: '/pet.webp',
			alphaThreshold: 96,
			stageBaseSize: {
				width: 320,
				height: 440,
			},
		});
		expect(overlay.getAttribute('data-visual-geometry-pending')).toBeNull();
		expect(root.style.getPropertyValue('--pet-visual-right-ratio')).toBe('1.000000');
	});
});
