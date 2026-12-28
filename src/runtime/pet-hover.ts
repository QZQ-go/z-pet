const ENTER_DELAY_MS = 120;
const LEAVE_DELAY_MS = 150;
const REARM_DISTANCE_PX = 2;

interface PetHoverSample {
	readonly x: number;
	readonly y: number;
	readonly inside: boolean;
	readonly eligible: boolean;
}

interface PetHoverOptions {
	readonly onEnter: (point: PetHoverSample) => void;
	readonly onLeave: (immediate: boolean) => void;
}

/** Only debounce the pet's reaction. The current alpha hit still controls click-through. */
export function createPetHover({ onEnter, onLeave }: PetHoverOptions) {
	let active = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let latest: PetHoverSample | undefined;
	let blockedAt: PetHoverSample | undefined;

	function clearTimer(): void {
		if (timer === null) return;
		globalThis.clearTimeout(timer);
		timer = null;
	}

	function cancel(immediate = true): void {
		clearTimer();
		blockedAt = latest;
		if (!active) return;
		active = false;
		onLeave(immediate);
	}

	function sample(point: PetHoverSample): void {
		latest = point;
		if (!point.eligible) {
			cancel();
			return;
		}

		// Restoring the idle pose can put the pet back under a stationary cursor.
		if (blockedAt) {
			if (Math.hypot(point.x - blockedAt.x, point.y - blockedAt.y) < REARM_DISTANCE_PX) return;
			blockedAt = undefined;
		}

		if (point.inside === active) {
			clearTimer();
			return;
		}
		if (timer !== null) return;
		timer = globalThis.setTimeout(() => {
			timer = null;
			if (active) {
				cancel(false);
				return;
			}
			active = true;
			onEnter(latest ?? point);
		}, active ? LEAVE_DELAY_MS : ENTER_DELAY_MS);
	}

	return { sample, cancel, isActive: () => active };
}
