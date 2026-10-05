import type { PetAppliedPetAction } from './pet-applied-actions';
import { getRequiredMotionDurationMsForPresets } from './pet-motion-contract';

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

export function resolveAppliedActionMotionDurationMs(appliedAction: PetAppliedPetAction): number {
	if (appliedAction.motionCycleMs !== undefined) {
		return appliedAction.motionCycleMs;
	}

	if (appliedAction.mode === 'working' && resolveAppliedActionLivePlaybackMode(appliedAction) === 'once') {
		// Working holds its material after entry. Hand motion back when the last
		// preset ends, without waiting through the template's static hold time.
		return getRequiredMotionDurationMsForPresets(appliedAction.effectPresets)
			|| appliedAction.definition.motion.motionCycleMs;
	}

	return appliedAction.definition.motion.motionCycleMs;
}

function getAppliedActionCompletionKey(appliedAction: PetAppliedPetAction): string {
	return [
		appliedAction.reviewActionId,
		appliedAction.mode,
		appliedAction.triggerType,
		appliedAction.playbackMode,
		appliedAction.definition.motion.motionCycleMs.toString(),
		appliedAction.motionCycleMs?.toString() ?? 'legacy-preset-timing',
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
		}, resolveAppliedActionMotionDurationMs(appliedAction));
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
