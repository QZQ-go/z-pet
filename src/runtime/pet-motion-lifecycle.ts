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

	if (appliedAction.livePlaybackModeOverride) {
		return appliedAction.livePlaybackModeOverride;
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
			clearCompletionTimeout();
			return;
		}

		const completionKey = getAppliedActionCompletionKey(appliedAction);

		if (completionKey === armedCompletionKey) {
			return;
		}

		clearCompletionTimeout();
		armedCompletionKey = completionKey;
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
		clear: clearCompletionTimeout,
	};
}
