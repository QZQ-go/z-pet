import type { PetRuntimeActionGroupMode } from "../runtime/pet-runtime-contract";
import type { PetRuntimeSpeechPoseCandidate } from "../runtime/pet-runtime-projection";

/**
 * ZP-2026-0229: draws the ordinary speaking pose of a quick reply from the
 * suite's speaking candidates. The bags are private to speaking: a draw never
 * touches the free activity cycle or its candidates, and a pinned replay of an
 * earlier choice does not consume anything.
 */
export type PetSpeechPoseCandidate = PetRuntimeSpeechPoseCandidate;

export interface PetSpeechPoseSelection {
	actionToken: PetRuntimeActionGroupMode;
	actionGroupId: string;
	materialId?: string;
}

interface ShuffleBag {
	signature: string;
	remaining: string[];
	last: string | null;
}

function drawFromBag(bag: ShuffleBag, items: readonly string[], avoid: string | null, random: () => number): string | null {
	const signature = items.join("\u0000");
	if (bag.remaining.length === 0 || bag.signature !== signature) {
		bag.signature = signature;
		bag.remaining = [...items];
		// Fisher-Yates over the current candidate order.
		for (let index = bag.remaining.length - 1; index > 0; index -= 1) {
			const swapIndex = Math.min(index, Math.max(0, Math.floor(random() * (index + 1))));
			[bag.remaining[index], bag.remaining[swapIndex]] = [bag.remaining[swapIndex], bag.remaining[index]];
		}
	}
	if (bag.remaining.length === 0) return null;
	// Consecutive paragraphs may repeat a pose, but a fresh bag avoids leading with it.
	if (bag.remaining.length > 1 && avoid !== null && bag.remaining[0] === avoid) {
		[bag.remaining[0], bag.remaining[1]] = [bag.remaining[1], bag.remaining[0]];
	}
	const picked = bag.remaining.shift()!;
	bag.last = picked;
	return picked;
}

export function sameSpeechPose(left: PetSpeechPoseSelection | null | undefined, right: PetSpeechPoseSelection | null | undefined): boolean {
	if (!left || !right) return left === right;
	return left.actionToken === right.actionToken
		&& left.actionGroupId === right.actionGroupId
		&& left.materialId === right.materialId;
}

export function speechPoseKey(pose: PetSpeechPoseSelection | null | undefined): string | null {
	return pose ? JSON.stringify([pose.actionToken, pose.actionGroupId, pose.materialId ?? null]) : null;
}

/** Whether a selection can still be replayed: same group, and the material is still enabled. */
export function isSpeechPoseAvailable(
	pose: PetSpeechPoseSelection | null | undefined,
	candidates: readonly PetSpeechPoseCandidate[],
): pose is PetSpeechPoseSelection {
	if (!pose) return false;
	const candidate = candidates.find((entry) => entry.actionGroupId === pose.actionGroupId && entry.actionToken === pose.actionToken);
	if (!candidate) return false;
	return pose.materialId === undefined || candidate.materialIds.includes(pose.materialId);
}

export function createQuickReplySpeechPoseSelector(random: () => number = Math.random) {
	const groupBag: ShuffleBag = { signature: "", remaining: [], last: null };
	const materialBags = new Map<string, ShuffleBag>();

	return {
		pickSpeechPose(
			candidates: readonly PetSpeechPoseCandidate[],
			previous: PetSpeechPoseSelection | null | undefined,
		): PetSpeechPoseSelection | null {
			if (candidates.length === 0) return null;
			const groupIds = candidates.map((candidate) => candidate.actionGroupId);
			const uniqueGroupIds = [...new Set(groupIds)];
			const actionGroupId = uniqueGroupIds.length === 1
				? uniqueGroupIds[0]
				: drawFromBag(groupBag, uniqueGroupIds, previous?.actionGroupId ?? groupBag.last, random);
			const candidate = candidates.find((entry) => entry.actionGroupId === actionGroupId);
			if (!candidate) return null;
			if (candidate.materialIds.length === 0) {
				return { actionToken: candidate.actionToken, actionGroupId: candidate.actionGroupId };
			}
			let bag = materialBags.get(candidate.actionGroupId);
			if (!bag) {
				bag = { signature: "", remaining: [], last: null };
				materialBags.set(candidate.actionGroupId, bag);
			}
			// After an expression the reply returns to its own material, so the
			// previous choice of this reply is the one to avoid repeating.
			const avoid = previous?.actionGroupId === candidate.actionGroupId ? previous.materialId ?? null : bag.last;
			const materialId = candidate.materialIds.length === 1
				? candidate.materialIds[0]
				: drawFromBag(bag, candidate.materialIds, avoid, random);
			return { actionToken: candidate.actionToken, actionGroupId: candidate.actionGroupId, materialId: materialId ?? undefined };
		},
	};
}
