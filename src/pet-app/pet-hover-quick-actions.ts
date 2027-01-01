export const PET_HOVER_QUICK_ACTIONS_ENTER_DELAY_MS = 400;
export const PET_HOVER_QUICK_ACTIONS_LEAVE_DELAY_MS = 800;
export const PET_HOVER_QUICK_ACTIONS_EXIT_MS = 160;

export interface PetHoverQuickActionsSample {
	x: number;
	y: number;
	insidePet: boolean;
	insideActions: boolean;
	eligible: boolean;
}

export interface PetHoverQuickActionsOptions {
	onShow: () => void;
	onBeginLeave: () => void;
	onHide: () => void;
	enterDelayMs?: number;
	leaveDelayMs?: number;
	exitDurationMs?: number;
}

type QuickActionsState = 'hidden' | 'pending' | 'visible' | 'leaving' | 'disposed';

/** Controls quick-action timing while consuming the runtime's existing hit samples. */
export function createPetHoverQuickActions({
	onShow,
	onBeginLeave,
	onHide,
	enterDelayMs = PET_HOVER_QUICK_ACTIONS_ENTER_DELAY_MS,
	leaveDelayMs = PET_HOVER_QUICK_ACTIONS_LEAVE_DELAY_MS,
	exitDurationMs = PET_HOVER_QUICK_ACTIONS_EXIT_MS,
}: PetHoverQuickActionsOptions) {
	let state: QuickActionsState = 'hidden';
	let pointer: PetHoverQuickActionsSample = {
		x: 0,
		y: 0,
		insidePet: false,
		insideActions: false,
		eligible: false,
	};
	let focused = false;
	let blockedUntilPointerExit = false;
	let enterTimer: ReturnType<typeof setTimeout> | null = null;
	let leaveTimer: ReturnType<typeof setTimeout> | null = null;
	let exitTimer: ReturnType<typeof setTimeout> | null = null;

	function clearTimer(timer: ReturnType<typeof setTimeout> | null): void {
		if (timer !== null) globalThis.clearTimeout(timer);
	}

	function clearEnterTimer(): void {
		clearTimer(enterTimer);
		enterTimer = null;
	}

	function clearLeaveTimers(): void {
		clearTimer(leaveTimer);
		clearTimer(exitTimer);
		leaveTimer = null;
		exitTimer = null;
	}

	function beginLeave(): void {
		leaveTimer = null;
		if (state !== 'visible' || focused || pointer.insidePet || pointer.insideActions) return;
		state = 'leaving';
		onBeginLeave();
		exitTimer = globalThis.setTimeout(() => {
			exitTimer = null;
			if (state !== 'leaving') return;
			state = 'hidden';
			onHide();
		}, exitDurationMs);
	}

	function startLeaveTimer(): void {
		if (leaveTimer !== null || state !== 'visible') return;
		leaveTimer = globalThis.setTimeout(beginLeave, leaveDelayMs);
	}

	function show(): void {
		clearLeaveTimers();
		if (state === 'leaving') {
			state = 'visible';
			onShow();
			return;
		}
		if (state === 'hidden' || state === 'pending') {
			clearEnterTimer();
			state = 'visible';
			onShow();
		}
	}

	function sample(next: PetHoverQuickActionsSample): void {
		if (state === 'disposed') return;
		const previous = pointer;
		pointer = next;
		if (!next.eligible) {
			cancel();
			return;
		}

		if (blockedUntilPointerExit) {
			// A flip can briefly miss at the same pixel. Require movement from an outside sample.
			const wasOutside = previous.eligible && !previous.insidePet && !previous.insideActions;
			if (!wasOutside || focused || (previous.x === next.x && previous.y === next.y)) return;
			blockedUntilPointerExit = false;
		}

		const insideSurface = next.insidePet || next.insideActions || focused;
		if (state === 'leaving' && insideSurface) {
			show();
			return;
		}
		if (next.insidePet) {
			clearLeaveTimers();
			if (state === 'hidden' && enterTimer === null) {
				state = 'pending';
				enterTimer = globalThis.setTimeout(() => {
					enterTimer = null;
					if (state === 'pending' && pointer.eligible && pointer.insidePet) show();
					else if (state === 'pending') state = 'hidden';
				}, enterDelayMs);
			}
			return;
		}

		clearEnterTimer();
		if (state === 'pending') state = 'hidden';
		if (insideSurface) {
			clearLeaveTimers();
			return;
		}
		startLeaveTimer();
	}

	function setFocused(nextFocused: boolean): void {
		if (state === 'disposed' || focused === nextFocused) return;
		focused = nextFocused;
		sample(pointer);
	}

	function cancel(options: { blockUntilPointerExit?: boolean } = {}): void {
		if (state === 'disposed') return;
		clearEnterTimer();
		clearLeaveTimers();
		if (options.blockUntilPointerExit !== undefined) {
			blockedUntilPointerExit = options.blockUntilPointerExit;
		}
		const wasVisible = state === 'visible' || state === 'leaving';
		state = 'hidden';
		if (wasVisible) onHide();
	}

	function dispose(): void {
		if (state === 'disposed') return;
		cancel();
		state = 'disposed';
	}

	return {
		sample,
		setFocused,
		cancel,
		dispose,
		isVisible: () => state === 'visible' || state === 'leaving',
		isLeaving: () => state === 'leaving',
	};
}
