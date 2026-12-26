/**
 * ZP-2026-0229: suite-owned speaking poses for quick replies.
 *
 * The desktop plays a quick reply one natural paragraph at a time and keeps one
 * pose per paragraph. This config lists which action groups may serve as the
 * ordinary speaking pose and how often a new one is drawn. It is a suite field
 * next to `actionRoutes`, not a trigger token: speaking is driven by local
 * playback, so it needs no AI capability, and packages stay readable by older
 * clients, which simply drop the unknown field.
 *
 * Only stable references live here. The drawn group, material, timers and lease
 * ids belong to the running playback and are never persisted.
 */

export const PET_SPEECH_POSE_CONFIG_VERSION = 1 as const;

export const PET_SPEECH_POSE_FREQUENCIES = ['reply', 'paragraph'] as const;

export type PetSpeechPoseFrequency = (typeof PET_SPEECH_POSE_FREQUENCIES)[number];

/** One ordinary speaking pose per reply; emotional paragraphs borrow an expression and return to it. */
export const DEFAULT_PET_SPEECH_POSE_FREQUENCY: PetSpeechPoseFrequency = 'reply';

export const PET_SPEECH_POSE_FREQUENCY_LABELS: Record<PetSpeechPoseFrequency, string> = {
	reply: '每次回复选一次',
	paragraph: '每个自然段重新选',
};

export interface PetSpeechPoseConfig {
	version: 1;
	/**
	 * Ordered speaking candidates. An empty list means the user unbound speaking:
	 * the pet then talks from its own idle pose. Missing or unavailable groups are
	 * skipped at projection time, so the list may reference them until pruned.
	 */
	actionGroupIds: string[];
	frequency: PetSpeechPoseFrequency;
}

function isSpeechPoseFrequency(value: unknown): value is PetSpeechPoseFrequency {
	return PET_SPEECH_POSE_FREQUENCIES.includes(value as PetSpeechPoseFrequency);
}

/**
 * Returns a normalized copy, or undefined when the value is absent or not a
 * speech pose config. Ids are deduplicated in order; an unknown frequency makes
 * the whole config invalid so a typo cannot silently change the selection rate.
 */
export function sanitizePetSpeechPoseConfig(value: unknown): PetSpeechPoseConfig | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	const candidate = value as Record<string, unknown>;
	if (candidate.version !== PET_SPEECH_POSE_CONFIG_VERSION) return undefined;
	if (!Array.isArray(candidate.actionGroupIds)) return undefined;
	const frequency = candidate.frequency ?? DEFAULT_PET_SPEECH_POSE_FREQUENCY;
	if (!isSpeechPoseFrequency(frequency)) return undefined;
	const actionGroupIds: string[] = [];
	for (const id of candidate.actionGroupIds) {
		if (typeof id !== 'string' || !id.trim() || actionGroupIds.includes(id)) continue;
		actionGroupIds.push(id);
	}
	return {
		version: PET_SPEECH_POSE_CONFIG_VERSION,
		actionGroupIds,
		frequency,
	};
}

/** Whether a suite explicitly unbound speaking, as opposed to never configuring it. */
export function isSpeechPoseExplicitlyUnbound(config: PetSpeechPoseConfig | undefined): boolean {
	return config !== undefined && config.actionGroupIds.length === 0;
}

/** True when both configs would make the same choice: same candidates in the same order and same frequency. */
export function isSamePetSpeechPoseConfig(
	left: PetSpeechPoseConfig | undefined,
	right: PetSpeechPoseConfig | undefined,
): boolean {
	if (left === undefined || right === undefined) return left === right;
	return left.frequency === right.frequency
		&& left.actionGroupIds.length === right.actionGroupIds.length
		&& left.actionGroupIds.every((id, index) => id === right.actionGroupIds[index]);
}
