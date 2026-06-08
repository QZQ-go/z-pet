// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { savePetPreferences } from "../state/pet-preferences";
import { createStorageStub, createTestAppearance } from "./test-helpers";
import { createPetAppInitialMountState } from "./initial-mount-state";

describe("pet-app initial mount state", () => {
	beforeEach(() => {
		vi.stubGlobal("localStorage", createStorageStub());
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 440,
		});
		Object.defineProperty(window.screen, "availWidth", {
			configurable: true,
			value: 900,
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("derives the first mount snapshot from storage, screen bounds, and the current mode", () => {
		const storage = createStorageStub();
		savePetPreferences(storage, {
			petScale: 2,
			restConfig: {
				idleRestDelayMs: 1200,
				idleRestDelayJitterMs: 200,
				restDurationMs: 6000,
				restDurationJitterMs: 300,
			},
			appearanceSources: {},
			dividerPercent: 50,
			localAppState: {
				petScale: 2,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 50,
				petWindowPosition: { x: 1200, y: 1200 },
			},
		});

		const initialState = createPetAppInitialMountState({
			appearance: createTestAppearance(),
			storage,
		});

		expect(initialState.configuredPetScale).toBe(2);
		expect(initialState.initialEffectivePetScale).toBeCloseTo(0.5739, 3);
		expect(initialState.initialPetScale).toBeCloseTo(initialState.initialEffectivePetScale);
		expect(initialState.savedWindowPosition).toBeUndefined();
		expect(initialState.initialAsset).toEqual({
			slot: "idle",
			assetKey: "idle",
			src: "/src/assets/pet-idle.webp",
			hitTestSrc: "/src/assets/pet-idle.webp",
		});
		expect(initialState.initialAppearance).toEqual(
			createDefaultPetAppearanceConfig({
				idle: "/src/assets/pet-idle.webp",
				working: "/src/assets/pet-working.webp",
				"rest-phone": "/src/assets/pet-rest-phone.webp",
				"rest-tiptoe": "/src/assets/pet-rest-tiptoe.webp",
				"rest-popsicle": "/src/assets/pet-rest-popsicle.webp",
				"rest-looking": "/src/assets/pet-rest-looking.webp",
				"feedback-head-pat": "/src/assets/pet-feedback-head-pat.webp",
				"feedback-shy": "/src/assets/pet-feedback-shy.webp",
				"feedback-phone-call": "/src/assets/pet-feedback-phone-call.webp",
			}),
		);
	});
});
