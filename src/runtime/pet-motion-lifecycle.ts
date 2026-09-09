import type { PetAppliedPetAction } from './pet-applied-actions';

interface CreatePetMotionLifecycleOptions {
	readonly onAppliedActionComplete: (appliedAction: PetAppliedPetAction) => void;
}

export function resolveAppliedActionLivePlaybackMode(
	appliedAction: PetAppliedPetAction | null,
): 'once' | 'loop' | null {
	if (!appliedAction) {
		return null;
	}

	if (
		appliedAction.triggerType === 'manual'
		&& appliedAction.mode === 'feedback-head-pat'
		&& appliedAction.playbackMode === 'once'
	) {
		return 'loop';
	}

	return appliedAction.playbackMode;
}

function getAppliedActionCompletionKey(appliedAction: PetAppliedPetAction): string {
	return [
		appliedAction.reviewActionId,
		appliedAction.mode,
		appliedAction.triggerType,
		appliedAction.playbackMode,
		appliedAction.definition.durationMs.toString(),
		appliedAction.effectPresets.join(' '),
	].join('|');
}

export function createPetMotionLifecycle({ onAppliedActionComplete }: CreatePetMotionLifecycleOptions) {
	let completionTimeoutId: ReturnType<typeof setTimeout> | null = null;
	let completionToken = 0;
	let armedCompletionKey: string | null = null;
	let currentAppliedAction: PetAppliedPetAction | null = null;
	let completionStartedAtMs: number | null = null;
	let pausedRemainingMs: number | null = null;

	function clearCompletionTimeout(): void {
		if (completionTimeoutId !== null) {
			globalThis.clearTimeout(completionTimeoutId);
			completionTimeoutId = null;
		}

		completionToken += 1;
	}

	function syncAppliedAction(appliedAction: PetAppliedPetAction | null): void {
		currentAppliedAction = appliedAction;

		if (!appliedAction || resolveAppliedActionLivePlaybackMode(appliedAction) !== 'once') {
			armedCompletionKey = null;
			completionStartedAtMs = null;
			pausedRemainingMs = null;
			clearCompletionTimeout();
			return;
		}

		const completionKey = getAppliedActionCompletionKey(appliedAction);

		if (completionKey === armedCompletionKey) {
			return;
		}

		clearCompletionTimeout();
		armedCompletionKey = completionKey;
		completionStartedAtMs = Date.now();
		pausedRemainingMs = null;

		const token = completionToken;
		completionTimeoutId = globalThis.setTimeout(() => {
			completionTimeoutId = null;

			if (token !== completionToken) {
				return;
			}

			onAppliedActionComplete(appliedAction);
		}, appliedAction.definition.durationMs);
	}

	function resolveLivePlaybackMode(): 'once' | 'loop' | null {
		return resolveAppliedActionLivePlaybackMode(currentAppliedAction);
	}

	return {
		syncAppliedAction,
		resolveLivePlaybackMode,
		pause(): void {
			if (completionTimeoutId === null || completionStartedAtMs === null || currentAppliedAction === null) return;
			const durationMs = currentAppliedAction.definition.durationMs;
			pausedRemainingMs = Math.max(0, durationMs - (Date.now() - completionStartedAtMs));
			clearCompletionTimeout();
		},
		resume(): void {
			if (pausedRemainingMs === null || currentAppliedAction === null) return;
			const appliedAction = currentAppliedAction;
			const remainingMs = pausedRemainingMs;
			pausedRemainingMs = null;
			completionStartedAtMs = Date.now();
			const token = completionToken;
			completionTimeoutId = globalThis.setTimeout(() => {
				completionTimeoutId = null;
				if (token === completionToken) onAppliedActionComplete(appliedAction);
			}, remainingMs);
		},
		clear: clearCompletionTimeout,
	};
}
