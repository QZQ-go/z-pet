/** ZP-2027-0004. Translation is a percentage of the displayed frame height. */
export type BounceMode = 'A' | 'B' | 'C';
export interface BouncePose { y: number; squeeze: number; tilt: number }
export const rest: BouncePose = { y: 0, squeeze: 0, tilt: 0 };

function between(from: BouncePose, to: BouncePose, t: number): BouncePose {
	return {
		y: from.y + (to.y - from.y) * t,
		squeeze: from.squeeze + (to.squeeze - from.squeeze) * t,
		tilt: from.tilt + (to.tilt - from.tilt) * t,
	};
}

/** Retarget from the last painted pose. Repeated taps can add at most 25% to a peak. */
export function bounceCurve(mode: BounceMode, strength: number, fractionX: number, from: BouncePose) {
	const jump = mode === 'A';
	const compression = Math.max(0, from.squeeze / 0.02, -from.y / 2.4);
	const amount = strength * (1 + 0.25 * Math.min(1, compression));
	const side = Math.max(-1, Math.min(1, (0.5 - fractionX) * 4));
	const peak = jump
		? { y: -2.4 * amount, squeeze: 0, tilt: 0 }
		: { y: 0, squeeze: 0.02 * amount, tilt: mode === 'C' ? 1.6 * side * amount : 0 };
	const rebound = between(rest, peak, jump ? -0.12 : -0.3);
	const hit = jump ? 0.35 : 60 / 260;
	const release = jump ? 0.70 : 150 / 260;
	const ease = (t: number) => t * t * (3 - 2 * t);
	return (t: number): BouncePose => {
		if (t <= 0) return from;
		if (t < hit) return between(from, peak, 1 - (1 - t / hit) ** 2);
		if (t < release) return between(peak, rebound, ease((t - hit) / (release - hit)));
		if (t < 1) return between(rebound, rest, ease((t - release) / (1 - release)));
		return rest;
	};
}

export function createBounceMotion(subject: HTMLElement) {
	let frame = 0;
	let pose = rest;
	function reset() {
		cancelAnimationFrame(frame);
		pose = rest;
		subject.style.transform = '';
	}
	function tap(mode: BounceMode, strength: number, duration: number, fractionX: number) {
		cancelAnimationFrame(frame);
		const sample = bounceCurve(mode, strength, fractionX, pose);
		const start = performance.now();
		function step(now: number) {
			if (now >= start + duration) return reset();
			pose = sample((now - start) / duration);
			const { y, squeeze, tilt } = pose;
			subject.style.transform = `translateY(${y}%) rotate(${tilt}deg) scale(${1 + squeeze / 2}, ${1 - squeeze})`;
			frame = requestAnimationFrame(step);
		}
		frame = requestAnimationFrame(step);
	}
	return { tap, reset };
}
