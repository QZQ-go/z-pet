import type { PetTouchBouncePreferences } from './pet-runtime-contract';
import type { ViewportPoint } from './pet-hit-test';
import { resolvePetHitTestGeometry } from './pet-hit-test-geometry';

interface BouncePose {
  squeeze: number;
  tilt: number;
}

const rest: BouncePose = { squeeze: 0, tilt: 0 };

function between(from: BouncePose, to: BouncePose, t: number): BouncePose {
  return {
    squeeze: from.squeeze + (to.squeeze - from.squeeze) * t,
    tilt: from.tilt + (to.tilt - from.tilt) * t,
  };
}

/** Retarget from the last painted pose. Rapid taps can add at most 25% to a peak. */
export function bounceCurve(strength: number, fractionX: number, from = rest) {
  const compression = Math.max(0, Math.min(1, from.squeeze / 0.02));
  const amount = strength * (1 + 0.25 * compression);
  const side = Math.max(-1, Math.min(1, (0.5 - fractionX) * 4));
  const peak = { squeeze: 0.02 * amount, tilt: 1.6 * side * amount };
  const rebound = between(rest, peak, -0.3);
  const hit = 60 / 260;
  const release = 150 / 260;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (t: number): BouncePose => {
    if (t <= 0) return from;
    if (t < hit) return between(from, peak, 1 - (1 - t / hit) ** 2);
    if (t < release) return between(peak, rebound, ease((t - hit) / (release - hit)));
    if (t < 1) return between(rebound, rest, ease((t - release) / (1 - release)));
    return rest;
  };
}

export function createPetTouchBounce(card: HTMLElement) {
  const layer = card.querySelector<HTMLElement>('.pet-card__flip-layer');
  const flash = card.querySelector<SVGElement>('.pet-card__touch-flash');
  let sparkle: Animation | undefined;
  let frame: number | undefined;
  let pose = rest;

  function settle() {
    if (frame === undefined || !layer) return;
    cancelAnimationFrame(frame);
    frame = undefined;
    pose = rest;
    layer.style.rotate = '';
    layer.style.scale = '';
  }

  function clearFlash() {
    sparkle = undefined;
    if (!flash) return;
    flash.style.left = '';
    flash.style.top = '';
  }

  function reset() {
    settle();
    sparkle?.cancel();
    clearFlash();
  }

  function showFlash(point: ViewportPoint, rect: DOMRect, reducedMotion: boolean) {
    if (!flash) return;
    flash.style.left = `${point.x - rect.left}px`;
    flash.style.top = `${point.y - rect.top}px`;
    sparkle?.cancel();
    const animation = flash.animate?.(reducedMotion ? [{ opacity: 1 }, { opacity: 1 }] : [
      { opacity: 1, transform: 'scale(0.55)' },
      { opacity: 0, transform: 'scale(1.15)' },
    ], { duration: 210, easing: 'ease-out' });
    if (!animation) return clearFlash();
    sparkle = animation;
    animation.onfinish = () => {
      if (sparkle === animation) clearFlash();
    };
  }

  function confirm(point: ViewportPoint, reducedMotion: boolean) {
    settle();
    showFlash(point, card.getBoundingClientRect(), reducedMotion);
  }

  function tap(
    point: ViewportPoint,
    { strengthPercent, durationMs }: PetTouchBouncePreferences,
    reducedMotion: boolean,
    canvas?: HTMLCanvasElement,
  ) {
    if (reducedMotion || !layer) return confirm(point, reducedMotion);
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0) return;
    // A clip can extend past the card and have an off-centre baseline. Use
    // the same inverse as its live alpha mask, including a previous bounce.
    const clip = canvas && resolvePetHitTestGeometry({ card, image: canvas, point });
    const x = clip?.point.x ?? point.x - rect.left;
    const width = clip?.cardRect.width ?? rect.width;
    // A fractional centre must be reachable with integer mouse coordinates.
    const fractionX = Math.abs(x - width / 2) <= 0.5 ? 0.5 : x / width;
    showFlash(point, rect, reducedMotion);
    if (frame !== undefined) cancelAnimationFrame(frame);
    const sample = bounceCurve(strengthPercent / 100, fractionX, pose);
    const start = performance.now();
    const step = (now: number) => {
      if (now >= start + durationMs) return settle();
      pose = sample((now - start) / durationMs);
      // Individual properties compose outside rotateY and its transition.
      layer.style.rotate = `${pose.tilt}deg`;
      layer.style.scale = `${1 + pose.squeeze / 2} ${1 - pose.squeeze}`;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  return { tap, confirm, reset };
}
