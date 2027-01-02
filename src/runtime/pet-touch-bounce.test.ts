// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPetStageVisualSnapshot } from '../asset-store/pet-appearance';
import { DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES as defaults } from './pet-runtime-contract';
import { createAlphaHitTester, type PetHitTestArgs } from './pet-hit-test';
import { renderPetStage } from './pet-stage';
import { bounceCurve, createPetTouchBounce } from './pet-touch-bounce';

function mount() {
  document.body.innerHTML = renderPetStage({
    visualSnapshot: createPetStageVisualSnapshot({ mode: 'working', frontAssetSrc: '/a.png', backAssetSrc: '/b.png' }),
  });
  const card = document.querySelector<HTMLElement>('.pet-card')!;
  const layer = card.querySelector<HTMLElement>('.pet-card__flip-layer')!;
  const flash = card.querySelector<SVGElement>('.pet-card__touch-flash')!;
  const rect = new DOMRect(30, 50, 100, 200);
  vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect);
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel, onfinish: null as (() => void) | null }));
  Object.defineProperty(flash, 'animate', { value: animate });

  let now = 0;
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) => {
    frames.set(++id, step);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
  function tick(elapsed: number) {
    now += elapsed;
    const pending = Array.from(frames.values());
    frames.clear();
    pending.forEach(step => step(now));
  }
  return { card, layer, rect, flash, animate, cancel, frames, tick, bounce: createPetTouchBounce(card) };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('pet touch bounce', () => {
  it('compresses at 60ms, rebounds at 150ms and caps tilt a quarter frame from centre', () => {
    const sample = bounceCurve(1, 0.5);
    expect(sample(60 / 260)).toEqual({ squeeze: 0.02, tilt: 0 });
    expect(sample(150 / 260).squeeze).toBeCloseTo(-0.006);
    expect(sample(1)).toEqual({ squeeze: 0, tilt: 0 });
    const tilt = (x: number) => bounceCurve(1, x)(60 / 260).tilt;
    expect([0, 0.25, 0.375, 0.625, 0.75, 1].map(tilt)).toEqual([1.6, 1.6, 0.8, -0.8, -1.6, -1.6]);
  });

  it('keeps rapid taps continuous and bounded at maximum strength', () => {
    let pose = { squeeze: 0, tilt: 0 };
    for (let i = 0; i < 100; ++i) {
      const sample = bounceCurve(2, i % 2, pose);
      expect(sample(0)).toEqual(pose);
      pose = sample((i % 37 + 1) / 100);
      expect(Math.abs(pose.squeeze)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(pose.tilt)).toBeLessThanOrEqual(4);
      expect(sample(1.1)).toEqual({ squeeze: 0, tilt: 0 });
    }
  });

  it('retargets one active frame from the drawn pose and leaves the flash on its own clock', () => {
    const { bounce, layer, flash, tick, frames, animate, cancel } = mount();
    expect(frames.size).toBe(0);
    bounce.tap({ x: 55, y: 70 }, defaults, false);
    tick(60);
    expect(layer.style.rotate).toBe('1.6deg');
    expect(layer.style.scale).toBe('1.01 0.98');
    expect(layer.contains(flash)).toBe(false);
    expect([flash.style.left, flash.style.top]).toEqual(['25px', '20px']);
    bounce.tap({ x: 80, y: 120 }, { durationMs: 140, strengthPercent: 200 }, false);
    expect(frames.size).toBe(1);
    tick(0);
    expect(layer.style.rotate).toBe('1.6deg');
    tick(140 * 60 / 260);
    expect(layer.style.rotate).toBe('0deg');
    expect(layer.style.scale).toBe('1.025 0.95');
    tick(140 - 140 * 60 / 260);
    expect(layer.style.rotate).toBe('');
    expect(layer.style.scale).toBe('');
    expect(frames.size).toBe(0);
    expect(animate).toHaveBeenLastCalledWith([
      { opacity: 1, transform: 'scale(0.55)' }, { opacity: 0, transform: 'scale(1.15)' },
    ], { duration: 210, easing: 'ease-out' });
    expect(cancel).toHaveBeenCalledTimes(1);
    animate.mock.results[0].value.onfinish();
    expect(flash.style.left).toBe('50px');
    animate.mock.results[1].value.onfinish();
    expect(flash.style.left).toBe('');
  });

  it('keeps a full response flash-only and stops all motion on reduction or teardown', () => {
    const { bounce, layer, frames, tick, animate, cancel } = mount();
    const point = { x: 55, y: 70 };
    bounce.confirm(point, false);
    expect(animate).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
    bounce.tap(point, defaults, false);
    tick(60);
    bounce.tap(point, defaults, true);
    expect(animate).toHaveBeenLastCalledWith([{ opacity: 1 }, { opacity: 1 }], { duration: 210, easing: 'ease-out' });
    expect(frames.size).toBe(0);
    expect(layer.style.scale).toBe('');
    bounce.tap(point, defaults, false);
    tick(60);
    bounce.reset();
    bounce.reset();
    expect(frames.size).toBe(0);
    expect(cancel).toHaveBeenCalledTimes(4);
    expect(layer.style.rotate).toBe('');
    expect(layer.style.scale).toBe('');
  });

  it('maps the actual clip canvas and samples its shifted alpha on the landed back face', () => {
    const { bounce, layer, card, rect, tick } = mount();
    const back = layer.querySelector<HTMLElement>('.pet-card__face--back')!;
    const halfTurn = 'matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)';
    layer.style.transform = halfTurn;
    back.style.transform = halfTurn;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    canvas.style.cssText = 'width:200px;height:200px;object-fit:contain';
    back.querySelector('.pet-image')!.after(canvas);
    const bounds = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 50, 200, 200));
    const mask = new Uint8Array(200 * 200 / 8);
    const pixel = 45 * 200 + 49;
    mask[pixel >> 3] = 0x80 >> (pixel % 8);
    const hit = createAlphaHitTester({ resolveSnapshot: () => { throw new Error('clip has no still'); } });
    const args: PetHitTestArgs = {
      mode: 'free-activity', cardRect: rect, clipFrame: { canvas, mask }, point: { x: 99.5, y: 95.5 },
    };
    expect(hit.isInteractiveAtSettled!(args)).toBe(true);
    bounce.tap(args.point, defaults, false, canvas);
    tick(60);
    // Right of the card centre, but left of the canvas centre.
    expect(layer.style.rotate).toBe('1.6deg');
    expect(layer.style.transform).toBe(halfTurn);
    const radians = 1.6 * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    // Rotate the compressed canvas around the card's foot (80, 250).
    function project(x: number, y: number) {
      const dx = (x - 80) * 1.01;
      const dy = (y - 250) * 0.98;
      return { x: 80 + dx * cos - dy * sin, y: 250 + dx * sin + dy * cos };
    }
    const left = project(50, 250).x;
    const top = project(50, 50).y;
    bounds.mockReturnValue(new DOMRect(left, top, project(250, 50).x - left, project(250, 250).y - top));
    expect(hit.isInteractiveAtSettled!(args)).toBe(false);
    args.point = project(args.point.x, args.point.y);
    expect(hit.isInteractiveAtSettled!(args)).toBe(true);
    bounce.tap(project(150.4, 95.5), defaults, false, canvas);
    tick(60);
    expect(layer.style.rotate).toBe('0deg');
    card.classList.add('pet-card--flipping');
    expect(hit.isInteractiveAtSettled!(args)).toBe(false);
    bounce.reset();
  });
});
