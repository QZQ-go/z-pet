import { describe, expect, it } from "vitest";
import {
	arePetChatStageProfilesEqual,
	clonePetChatStageProfile,
	DEFAULT_PET_CHAT_STAGE_PROFILE,
	isDefaultPetChatStageProfile,
	PET_CHAT_STAGE_OFFSET_RATIO_MAX,
	PET_CHAT_STAGE_SCALE_MULTIPLIER_MAX,
	PET_CHAT_STAGE_SCALE_MULTIPLIER_MIN,
	sanitizePetChatStageProfile,
} from "./pet-chat-stage-profile";

describe("sanitizePetChatStageProfile", () => {
	it("keeps a valid profile unchanged", () => {
		const profile = sanitizePetChatStageProfile({
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.2,
			offsetY: 0.15,
		});

		expect(profile).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.2,
			offsetY: 0.15,
		});
	});

	it("clamps an out-of-range multiplier and offsets into the safe range", () => {
		const profile = sanitizePetChatStageProfile({
			schemaVersion: 1,
			scaleMultiplier: 9,
			offsetX: -4,
			offsetY: 3,
		});

		expect(profile).toEqual({
			schemaVersion: 1,
			scaleMultiplier: PET_CHAT_STAGE_SCALE_MULTIPLIER_MAX,
			offsetX: -PET_CHAT_STAGE_OFFSET_RATIO_MAX,
			offsetY: PET_CHAT_STAGE_OFFSET_RATIO_MAX,
		});
	});

	it("clamps a shrinking multiplier to the minimum", () => {
		const profile = sanitizePetChatStageProfile({
			schemaVersion: 1,
			scaleMultiplier: 0.1,
		});

		expect(profile?.scaleMultiplier).toBe(PET_CHAT_STAGE_SCALE_MULTIPLIER_MIN);
	});

	it("replaces non-finite numbers with the identity default per field", () => {
		const profile = sanitizePetChatStageProfile({
			schemaVersion: 1,
			scaleMultiplier: Number.NaN,
			offsetX: "0.5" as unknown as number,
			offsetY: Infinity,
		});

		expect(profile).toEqual({
			schemaVersion: 1,
			scaleMultiplier: DEFAULT_PET_CHAT_STAGE_PROFILE.scaleMultiplier,
			offsetX: DEFAULT_PET_CHAT_STAGE_PROFILE.offsetX,
			offsetY: DEFAULT_PET_CHAT_STAGE_PROFILE.offsetY,
		});
	});

	it("rejects structurally invalid profiles so callers fall back to identity", () => {
		expect(sanitizePetChatStageProfile(undefined)).toBeUndefined();
		expect(sanitizePetChatStageProfile(null)).toBeUndefined();
		expect(sanitizePetChatStageProfile("chat")).toBeUndefined();
		expect(sanitizePetChatStageProfile([{ schemaVersion: 1 }])).toBeUndefined();
		expect(sanitizePetChatStageProfile({ schemaVersion: 2, scaleMultiplier: 1 })).toBeUndefined();
	});
});

describe("chat stage profile helpers", () => {
	it("clones without sharing the source object", () => {
		const source = { schemaVersion: 1 as const, scaleMultiplier: 1.4, offsetX: 0.1, offsetY: -0.1 };
		const clone = clonePetChatStageProfile(source);

		expect(clone).toEqual(source);
		expect(clone).not.toBe(source);
	});

	it("treats a missing profile and the identity profile as default", () => {
		expect(isDefaultPetChatStageProfile(undefined)).toBe(true);
		expect(isDefaultPetChatStageProfile(DEFAULT_PET_CHAT_STAGE_PROFILE)).toBe(true);
		expect(isDefaultPetChatStageProfile({ schemaVersion: 1, scaleMultiplier: 1.1, offsetX: 0, offsetY: 0 })).toBe(false);
	});

	it("compares explicit profiles by value and distinguishes automatic placement from an explicit bottom anchor", () => {
		expect(arePetChatStageProfilesEqual(undefined, undefined)).toBe(true);
		expect(arePetChatStageProfilesEqual(undefined, DEFAULT_PET_CHAT_STAGE_PROFILE)).toBe(false);
		expect(arePetChatStageProfilesEqual(
			{ schemaVersion: 1, scaleMultiplier: 1.2, offsetX: 0.1, offsetY: 0 },
			{ schemaVersion: 1, scaleMultiplier: 1.2, offsetX: 0.1, offsetY: 0 },
		)).toBe(true);
		expect(arePetChatStageProfilesEqual(
			{ schemaVersion: 1, scaleMultiplier: 1.2, offsetX: 0, offsetY: 0 },
			{ schemaVersion: 1, scaleMultiplier: 1.3, offsetX: 0, offsetY: 0 },
		)).toBe(false);
	});
});
