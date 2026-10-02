import { describe, expect, it } from "vitest";
import {
	PET_ACTION_EFFECT_PRESET_PRESENTATIONS,
	type PetActionEffectPreset,
} from "../runtime/pet-motion-contract";
import {
	createPetActionDurationPresentation,
	createPetActionEffectComposition,
	createPetActionEffectTechnicalDisclosure,
	formatPetActionDurationText,
	getPetActionEffectIntensityLabel,
	getPetActionPlaybackSemantics,
	resolvePetActionEffectPresetPresentation,
} from "./action-effect-presentation";

const allPresets = Object.keys(PET_ACTION_EFFECT_PRESET_PRESENTATIONS) as PetActionEffectPreset[];

describe("action-effect-presentation", () => {
	it("resolves a readable presentation for every declared effect preset", () => {
		expect(allPresets).toHaveLength(8);

		for (const preset of allPresets) {
			const view = resolvePetActionEffectPresetPresentation(preset);

			expect(view.summary, `Expected ${preset} summary`).toBeTruthy();
			expect(view.properties.length, `Expected ${preset} properties`).toBeGreaterThan(0);
			expect(view.isMetadataFallback, `Expected ${preset} to declare metadata`).toBe(false);
			expect(view.layer, `Expected ${preset} layer`).not.toBeNull();
			expect(view.onceDurationMs, `Expected ${preset} once duration`).toBeGreaterThan(0);
			expect(["轻微", "明显", "强烈"], `Expected ${preset} intensity label`).toContain(
				view.intensityLabel,
			);

			for (const property of view.properties) {
				expect(property, `Expected ${preset} property to stay qualitative`).not.toMatch(
					/px|deg|%|clip-path|transform|rotate|filter|opacity|scale/i,
				);
			}
		}
	});

	it("maps intensity tokens to stable Chinese labels", () => {
		expect(getPetActionEffectIntensityLabel("subtle")).toBe("轻微");
		expect(getPetActionEffectIntensityLabel("noticeable")).toBe("明显");
		expect(getPetActionEffectIntensityLabel("strong")).toBe("强烈");
	});

	it("falls back to explicit markers instead of blank labels for undeclared presets", () => {
		const view = resolvePetActionEffectPresetPresentation(
			"unknown-motion" as PetActionEffectPreset,
		);

		expect(view.isMetadataFallback).toBe(true);
		expect(view.summary).toBe("动效 unknown-motion");
		expect(view.properties).toEqual(["效果说明待补充"]);
		expect(view.intensity).toBe("noticeable");
		expect(view.intensityLabel).toBe("明显");
		expect(view.layer).toBeNull();
		expect(view.onceDurationMs).toBeNull();
	});

	it("explains loop and once playback semantics without a user-facing toggle", () => {
		expect(getPetActionPlaybackSemantics("loop")).toEqual({
			playbackType: "loop",
			label: "循环播放",
			description: "可持续播放，直到停止",
		});

		expect(getPetActionPlaybackSemantics("once")).toEqual({
			playbackType: "once",
			label: "单次播放",
			description: "播放一次后回到基础状态",
		});
	});

	it("formats template durations as compact seconds", () => {
		expect(formatPetActionDurationText(2400)).toBe("2.4s");
		expect(formatPetActionDurationText(5000)).toBe("5s");
		expect(formatPetActionDurationText(780)).toBe("0.8s");
		expect(formatPetActionDurationText(980)).toBe("1s");
		expect(formatPetActionDurationText(1200)).toBe("1.2s");
		expect(formatPetActionDurationText(0)).toBe("0s");
	});

	it("keeps the template motion cycle separate from the action group stay duration", () => {
		const separated = createPetActionDurationPresentation({
			templateMotionCycleMs: 2400,
			actionGroupStayMs: 5000,
		});

		expect(separated.templateMotionCycleLabel).toBe("模板运动周期");
		expect(separated.templateMotionCycleText).toBe("2.4s");
		expect(separated.actionGroupStayLabel).toBe("动作组停留时长");
		expect(separated.actionGroupStayText).toBe("5s");
		expect(separated.hasSeparatedStayDuration).toBe(true);
		expect(separated.stayExceedsMotionCycle).toBe(true);
		expect(separated.note).toBe("动作先完成模板运动周期，再按动作组停留时长保持。");

		const shorterStay = createPetActionDurationPresentation({
			templateMotionCycleMs: 2400,
			actionGroupStayMs: 1200,
		});

		expect(shorterStay.hasSeparatedStayDuration).toBe(true);
		expect(shorterStay.stayExceedsMotionCycle).toBe(false);
		expect(shorterStay.note).toBeNull();

		const withoutStay = createPetActionDurationPresentation({
			templateMotionCycleMs: 2400,
		});

		expect(withoutStay.hasSeparatedStayDuration).toBe(false);
		expect(withoutStay.actionGroupStayLabel).toBeNull();
		expect(withoutStay.actionGroupStayText).toBeNull();
		expect(withoutStay.note).toBeNull();
	});

	it("composes effect summaries, deduplicated properties and the dominant intensity", () => {
		const breath = createPetActionEffectComposition(["translate-y-bob", "micro-tilt"]);

		expect(breath.summaryText).toBe("上下轻晃 · 细小歪头");
		expect(breath.properties).toEqual(["垂直位移", "歪头"]);
		expect(breath.dominantIntensity).toBe("subtle");
		expect(breath.dominantIntensityLabel).toBe("轻微");
		expect(breath.isEmpty).toBe(false);

		const mixed = createPetActionEffectComposition(["scale-pulse", "alert-pop", "micro-tilt"]);

		expect(mixed.properties).toEqual(["缩放", "垂直位移", "弹起", "歪头"]);
		expect(mixed.dominantIntensity).toBe("strong");
		expect(mixed.dominantIntensityLabel).toBe("强烈");

		const empty = createPetActionEffectComposition([]);

		expect(empty.isEmpty).toBe(true);
		expect(empty.summaryText).toBe("暂无动效组成");
		expect(empty.dominantIntensity).toBe("subtle");
	});

	it("discloses technical facts: motion tokens, layers, durations and handoff contracts", () => {
		const disclosure = createPetActionEffectTechnicalDisclosure({
			actionId: "soft-breath",
			baseSlotId: "idle",
			playbackType: "loop",
			effectPresets: ["translate-y-bob", "micro-tilt"],
		});

		expect(disclosure.actionId).toBe("soft-breath");
		expect(disclosure.baseSlotId).toBe("idle");
		expect(disclosure.playbackType).toBe("loop");
		expect(disclosure.motionTokens).toEqual(["translate-y-bob", "micro-tilt"]);
		expect(disclosure.layerTokens).toEqual(["frame", "tilt"]);
		expect(disclosure.requiredMotionDurationMs).toBe(900);
		expect(disclosure.onceDurationMsByPreset).toEqual([
			{ id: "translate-y-bob", onceDurationMs: 780 },
			{ id: "micro-tilt", onceDurationMs: 900 },
		]);
		expect(disclosure.handoffs[0]).toMatchObject({
			presetId: "translate-y-bob",
			hasHandoff: true,
			endPose: "neutral",
			handoffTarget: "base-continuous-motion",
			ownsProperties: ["transform"],
		});
		expect(disclosure.handoffs[0].summary).toBe(
			"结束后回到中立姿态，向基础连续动效交还 transform",
		);
		expect(disclosure.runtimeOnceUnsafeMotionTokens).toEqual([]);
	});

	it("flags runtime-once-unsafe presets and missing handoff metadata in the disclosure", () => {
		const disclosure = createPetActionEffectTechnicalDisclosure({
			effectPresets: ["soft-opacity-breath"],
		});

		expect(disclosure.motionTokens).toEqual(["soft-opacity-breath"]);
		expect(disclosure.layerTokens).toEqual(["image"]);
		expect(disclosure.requiredMotionDurationMs).toBe(1000);
		expect(disclosure.runtimeOnceUnsafeMotionTokens).toEqual(["soft-opacity-breath"]);
		expect(disclosure.handoffs[0].hasHandoff).toBe(false);
		expect(disclosure.handoffs[0].endPose).toBeNull();
		expect(disclosure.handoffs[0].ownsProperties).toEqual([]);
		expect(disclosure.handoffs[0].summary).toBe(
			"soft-opacity-breath 未声明 handoff 元数据，不允许用于运行时单次动作。",
		);
	});
});
