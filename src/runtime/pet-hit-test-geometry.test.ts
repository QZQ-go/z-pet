// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapViewportPointToImagePixel } from './pet-hit-test';
import { resolvePetHitTestGeometry } from './pet-hit-test-geometry';

function createHarness() {
  document.body.innerHTML = `
    <div class="pet-stage">
      <button class="pet-card pet-card--front-visible">
        <div class="pet-card__flip-layer">
          <span class="pet-card__face" data-pet-face-visibility="visible">
            <span class="pet-motion-frame">
              <img class="pet-image" style="width: 100px; height: 200px; object-fit: contain; object-position: 50% 50%;" />
            </span>
          </span>
        </div>
      </button>
    </div>`;
  const stage = document.querySelector<HTMLElement>('.pet-stage')!;
  const card = document.querySelector<HTMLElement>('.pet-card')!;
  const flip = document.querySelector<HTMLElement>('.pet-card__flip-layer')!;
  const face = document.querySelector<HTMLElement>('.pet-card__face')!;
  const motion = document.querySelector<HTMLElement>('.pet-motion-frame')!;
  const image = document.querySelector<HTMLImageElement>('.pet-image')!;
  const bounds = vi.spyOn(image, 'getBoundingClientRect');
  function setBounds(left: number, top: number, width: number, height: number) {
    bounds.mockReturnValue({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) });
  }
  setBounds(30, 50, 100, 200);
  return { stage, card, flip, face, motion, image, setBounds, resolve: (x: number, y: number) => resolvePetHitTestGeometry({ card, image, point: { x, y } }) };
}

function setClipBox(element: HTMLElement, rect = new DOMRect(30, 50, 100, 200)) {
  element.style.width = '100px';
  element.style.height = '200px';
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect);
}

describe('pet hit-test geometry', () => {
  beforeEach(() => { document.body.removeAttribute('style'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('maps the current image box and keeps object-fit letterboxing in source-pixel mapping', () => {
    const h = createHarness();
    const center = h.resolve(80, 150)!;
    expect(center).toEqual({
      point: { x: 50, y: 100 },
      cardRect: { left: 0, top: 0, right: 100, bottom: 200, width: 100, height: 200 },
      opacity: 1,
    });
    const letterbox = h.resolve(80, 75)!;
    expect(mapViewportPointToImagePixel(letterbox.point, letterbox.cardRect, { width: 100, height: 100 })).toBeNull();
    expect(mapViewportPointToImagePixel(center.point, center.cardRect, { width: 100, height: 100 })).toEqual({ x: 50, y: 50 });
  });

	 it('maps pointer coordinates through the calibrated image scale and translation', () => {
		const h = createHarness();
		h.image.style.transform = 'matrix(2, 0, 0, 2, -10, -20)';
		h.setBounds(20, 30, 200, 400);

		const geometry = h.resolve(120, 230)!;
		expect(geometry.point).toEqual({ x: 50, y: 100 });
		expect(mapViewportPointToImagePixel(geometry.point, geometry.cardRect, { width: 100, height: 200 }))
			.toEqual({ x: 50, y: 100 });
	});

  it('uses observed bounds for translation and non-central transform origins', () => {
    const h = createHarness();
    h.motion.style.transform = 'matrix(1, 0, 0, 1, 30, -10)';
    h.motion.style.transformOrigin = '0px 0px';
    h.setBounds(60, 40, 100, 200);
    expect(h.resolve(85, 110)?.point).toEqual({ x: 25, y: 70 });
  });

  it('inverts nested scale and rotation in DOM order', () => {
    const h = createHarness();
    h.image.style.transform = 'matrix(2, 0, 0, 1, 0, 0)';
    h.motion.style.transform = 'matrix(0, 1, -1, 0, 0, 0)';
    h.setBounds(100, 50, 200, 200);
    expect(h.resolve(150, 100)?.point).toEqual({ x: 25, y: 150 });
  });

  it('supports CSS individual rotate and scale before transform', () => {
    const h = createHarness();
    h.motion.style.setProperty('rotate', 'z 90deg');
    h.motion.style.setProperty('scale', '2 1');
    h.motion.style.setProperty('translate', '25px -12px');
    h.setBounds(100, 50, 200, 200);
    const point = h.resolve(150, 100)!.point;
    expect(point.x).toBeCloseTo(25);
    expect(point.y).toBeCloseTo(150);
  });

  it('supports numeric Z-axis rotation and reflected scale', () => {
    const h = createHarness();
    h.motion.style.setProperty('rotate', '0 0 -1 0.25turn');
    h.setBounds(100, 50, 200, 100);
    expect(h.resolve(125, 125)?.point.x).toBeCloseTo(25);
    expect(h.resolve(125, 125)?.point.y).toBeCloseTo(25);
    h.motion.style.setProperty('rotate', 'none');
    h.motion.style.setProperty('scale', '-1 1');
    h.setBounds(30, 50, 100, 200);
    expect(h.resolve(40, 75)?.point).toEqual({ x: 90, y: 25 });
  });

  it('includes the stage and document ancestors in coordinate mapping', () => {
    const h = createHarness();
    h.stage.style.transform = 'matrix(2, 0, 0, 2, 0, 0)';
    document.body.style.transform = 'matrix(1.5, 0, 0, 1.5, 0, 0)';
    h.setBounds(60, 90, 300, 600);
    expect(h.resolve(135, 240)?.point).toEqual({ x: 25, y: 50 });
  });

  it('cancels the two landed back-face half turns without mirroring the source', () => {
    const h = createHarness();
    h.card.className = 'pet-card pet-card--back-visible';
    h.face.classList.add('pet-card__face--back');
    const halfTurn = 'matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)';
    h.flip.style.transform = halfTurn;
    h.face.style.transform = halfTurn;
    expect(h.resolve(40, 75)?.point).toEqual({ x: 10, y: 25 });
  });

  it('rejects points within a rotated bounding box but outside the rotated image', () => {
    const h = createHarness();
    const diagonal = Math.SQRT1_2;
    h.image.style.transform = `matrix(${diagonal}, ${diagonal}, ${-diagonal}, ${diagonal}, 0, 0)`;
    h.setBounds(0, 0, 300 * diagonal, 300 * diagonal);
    expect(h.resolve(1, 1)).toBeNull();
    const mapped = h.resolve(150 * diagonal, 150 * diagonal)!;
    expect(mapped.point.x).toBeCloseTo(50);
    expect(mapped.point.y).toBeCloseTo(100);
  });

  it.each([
    ['inset(10px)', [10, 10, 10, 10]],
    ['inset(10% 20%)', [20, 20, 20, 20]],
    ['inset(10px 20px 30px)', [10, 20, 30, 20]],
    ['inset(10% 20px 15% 5px)', [20, 20, 30, 5]],
  ] as const)('keeps the visible interior and removes all four inset strips for %s', (clipPath, [top, right, bottom, left]) => {
    const h = createHarness();
    setClipBox(h.motion);
    h.motion.style.clipPath = clipPath;

    expect(h.resolve(80, 150)?.point).toEqual({ x: 50, y: 100 });
    expect(h.resolve(30 + left - 1, 150)).toBeNull();
    expect(h.resolve(130 - right + 1, 150)).toBeNull();
    expect(h.resolve(80, 50 + top - 1)).toBeNull();
    expect(h.resolve(80, 250 - bottom + 1)).toBeNull();
    expect(h.resolve(30 + left + 1, 150)).not.toBeNull();
    expect(h.resolve(130 - right - 1, 150)).not.toBeNull();
    expect(h.resolve(80, 50 + top + 1)).not.toBeNull();
    expect(h.resolve(80, 250 - bottom - 1)).not.toBeNull();
  });

  it.each([
    ['10px', [10, 10, 10, 10]],
    ['10px 20px', [10, 20, 10, 20]],
    ['10px 20px 30px', [10, 20, 30, 20]],
    ['10px 20px 30px 40px', [10, 20, 30, 40]],
  ] as const)('maps all four rounded inset corners for radius shorthand %s', (radius, corners) => {
    const h = createHarness();
    setClipBox(h.motion);
    h.motion.style.clipPath = `inset(0 round ${radius})`;
    expect(h.resolve(80, 150)).not.toBeNull();

    for (let index = 0; index < corners.length; index += 1) {
      const right = index === 1 || index === 2;
      const bottom = index >= 2;
      const nearCorner = corners[index] * 0.25;
      const insideCurve = corners[index] * 0.35;
      expect(h.resolve(right ? 130 - nearCorner : 30 + nearCorner, bottom ? 250 - nearCorner : 50 + nearCorner)).toBeNull();
      expect(h.resolve(right ? 130 - insideCurve : 30 + insideCurve, bottom ? 250 - insideCurve : 50 + insideCurve)).not.toBeNull();
    }
  });

  it('uses separate horizontal and vertical radii after an inset', () => {
    const h = createHarness();
    setClipBox(h.motion);
    h.motion.style.clipPath = 'inset(10px round 10px 20px 30px 40px / 20px 30px 40px 50px)';

    for (const [x, y] of [[11, 11], [89, 11], [89, 189], [11, 189]]) {
      expect(h.resolve(30 + x, 50 + y)).toBeNull();
    }
    for (const [x, y] of [[21, 11], [71, 11], [61, 189], [49, 189]]) {
      expect(h.resolve(30 + x, 50 + y)).not.toBeNull();
    }
    expect(h.resolve(80, 150)).not.toBeNull();
  });

  it('resolves percentage radii against each axis of the clipping box', () => {
    const h = createHarness();
    setClipBox(h.motion);
    h.motion.style.clipPath = 'inset(0 round 10% / 20%)';

    expect(h.resolve(31, 51)).toBeNull();
    expect(h.resolve(40, 51)).not.toBeNull();
    expect(h.resolve(31, 90)).not.toBeNull();
  });

  it.each([
    'inset(0 32% 0 0 round 18px)',
    'inset(0 18.75% 0 0 round 18px)',
    'inset(0 0 0 10% round 18px)',
    'inset(0 0 0 0 round 18px)',
  ])('keeps the visible center hittable during peek-out frame %s', (clipPath) => {
    const h = createHarness();
    setClipBox(h.motion);
    h.motion.style.clipPath = clipPath;

    expect(h.resolve(80, 150)?.point).toEqual({ x: 50, y: 100 });
  });

  it('maps a rotated clipping ancestor independently from its scaled image', () => {
    const h = createHarness();
    setClipBox(h.motion, new DOMRect(100, 50, 200, 100));
    h.motion.style.transform = 'matrix(0, 1, -1, 0, 0, 0)';
    h.motion.style.clipPath = 'inset(0 40% 0 0)';
    h.image.style.transform = 'matrix(2, 0, 0, 1, 0, 0)';
    h.setBounds(100, 50, 200, 200);

    // The points land at x=50 and x=75 in the clipping ancestor, but x=25
    // and x=37.5 in the image. Only the ancestor's first 60px are visible.
    expect(h.resolve(200, 100)?.point).toEqual({ x: 25, y: 100 });
    expect(h.resolve(200, 125)).toBeNull();
  });

  it('intersects image clipping with every clipping ancestor', () => {
    const h = createHarness();
    setClipBox(h.motion);
    setClipBox(h.face);
    h.motion.style.clipPath = 'inset(0 0 0 20px)';
    h.face.style.clipPath = 'inset(0 0 50px 0)';
    h.image.style.clipPath = 'inset(60px 0 0)';

    expect(h.resolve(80, 150)?.point).toEqual({ x: 50, y: 100 });
    expect(h.resolve(40, 150)).toBeNull();
    expect(h.resolve(80, 225)).toBeNull();
    expect(h.resolve(80, 90)).toBeNull();
  });

  it.each([
    ['active flip', (h: ReturnType<typeof createHarness>) => { h.card.classList.add('pet-card--flipping'); }],
    ['partial 3D turn', (h: ReturnType<typeof createHarness>) => { h.flip.style.transform = 'matrix3d(0.866, 0, -0.5, 0, 0, 1, 0, 0, 0.5, 0, 0.866, 0, 0, 0, 0, 1)'; }],
    ['perspective ancestor', (h: ReturnType<typeof createHarness>) => { h.stage.style.perspective = '1200px'; }],
    ['depth translation', (h: ReturnType<typeof createHarness>) => { h.motion.style.setProperty('translate', '0px 0px 10px'); }],
    ['individual 3D rotation', (h: ReturnType<typeof createHarness>) => { h.motion.style.setProperty('rotate', 'x 45deg'); }],
    ['unsupported clip shape', (h: ReturnType<typeof createHarness>) => { h.motion.style.clipPath = 'circle(40% at 50% 50%)'; }],
    ['mask', (h: ReturnType<typeof createHarness>) => { h.motion.style.setProperty('mask-image', 'linear-gradient(black, transparent)'); }],
    ['collapsed transform', (h: ReturnType<typeof createHarness>) => { h.motion.style.transform = 'matrix(0, 0, 0, 1, 0, 0)'; }],
    ['unrecognized transform', (h: ReturnType<typeof createHarness>) => { h.motion.style.transform = 'rotate(12deg)'; }],
    ['hidden image', (h: ReturnType<typeof createHarness>) => { h.image.hidden = true; }],
    ['stale hidden face', (h: ReturnType<typeof createHarness>) => { h.face.dataset.petFaceVisibility = 'hidden'; }],
    ['hidden ancestor', (h: ReturnType<typeof createHarness>) => { h.stage.style.visibility = 'hidden'; }],
    ['unsupported image fit', (h: ReturnType<typeof createHarness>) => { h.image.style.objectFit = 'cover'; }],
    ['off-center object position', (h: ReturnType<typeof createHarness>) => { h.image.style.objectPosition = '0% 0%'; }],
    ['image padding', (h: ReturnType<typeof createHarness>) => { h.image.style.paddingLeft = '4px'; }],
  ])('stays click-through for %s', (_name, mutate) => {
    const h = createHarness();
    mutate(h);
    expect(h.resolve(80, 150)).toBeNull();
  });

  it('combines opacity and rejects visuals below the alpha threshold', () => {
    const h = createHarness();
    h.image.style.opacity = '0.8';
    h.motion.style.opacity = '0.8';
    expect(h.resolve(80, 150)?.opacity).toBeCloseTo(0.64);
    h.stage.style.opacity = '0.5';
    expect(h.resolve(80, 150)).toBeNull();
    expect(resolvePetHitTestGeometry({ card: h.card, image: h.image, point: { x: 80, y: 150 }, alphaThreshold: 64 })?.opacity).toBeCloseTo(0.32);
  });

  it('rejects inconsistent or missing measurements and non-finite points', () => {
    const h = createHarness();
    h.setBounds(30, 50, 150, 200);
    expect(h.resolve(80, 150)).toBeNull();
    h.setBounds(30, 50, 100, 200);
    expect(h.resolve(Number.NaN, 150)).toBeNull();
    h.image.style.width = '';
    expect(h.resolve(80, 150)).toBeNull();
  });

  it('does not depend on image decode readiness or read natural pixel dimensions', () => {
    const h = createHarness();
    expect(h.image.naturalWidth).toBe(0);
    expect(h.resolve(80, 150)).not.toBeNull();
    expect(resolvePetHitTestGeometry({ card: document.createElement('div'), image: h.image, point: { x: 80, y: 150 } })).toBeNull();
  });
});
