import { describe, expect, it } from "vitest";
import {
	classifyNativeRendererFrameAssetSrcKind,
	createNativeRendererFrameProjection,
	createNativeRendererFrameProjectionDiagnostic,
	type NativeRendererFrameProjectionPlan,
} from "./native-renderer-frame-projection";
import { createPetRuntimeProjection } from "./runtime-projection";
import type { PetResolvedAppearanceSnapshot } from "../asset-store/pet-image-manager";
import type { PetMode } from "../runtime/pet-state";

function resolveSnapshot(slot: PetMode): PetResolvedAppearanceSnapshot {
	return {
		slot,
		assetKey: `${slot}:asset`,
		src: `/assets/${slot}.webp`,
		hitTestSrc: `/assets/${slot}-hit.webp`,
	};
}

describe("native renderer frame projection", () => {
	it("creates idle, once action, and loop action frame plans from runtime projection", () => {
		const runtimeProjection = createPetRuntimeProjection({
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 6_500,
					selectedAppliedActionId: "peek-out",
				},
				"rest-phone": {
					durationMs: 8_000,
					selectedAppliedActionId: "soft-breath",
				},
			},
		});

		const result = createNativeRendererFrameProjection({
			runtimeProjection,
			resolveSnapshot,
			sampleSize: 384,
			idleFrameCount: 30,
			actionFrameCount: 42,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) {
			return;
		}

		expect(result.plans.map((plan) => plan.manifest.playbackKind)).toEqual([
			"idle-loop",
			"flip-handoff",
			"flip-handoff",
			"once-then-idle",
			"loop",
		]);
		expect(result.plans[0]).toMatchObject({
			id: "idle:idle-loop",
			cacheCommit: {
				submitOn: "open",
				hotPathFrameTransfer: false,
			},
			manifest: {
				mode: "idle",
				actionToken: "idle",
				actionGroupId: "idle",
				frameCount: 30,
				durationMs: 0,
				logicalSize: { maxEdgePx: 384 },
				alphaHitTestThreshold: 24,
				diagnosticSourceKind: "image-manager",
				assetSrcKind: "system",
				selectedAppliedActionId: null,
				returnToActionToken: null,
				transitionFromActionToken: null,
				transitionToActionToken: null,
			},
		});
		expect(result.plans[1].manifest).toEqual(expect.objectContaining({
			mode: "action",
			actionToken: "working",
			actionGroupId: "working",
			playbackKind: "flip-handoff",
			transitionFromActionToken: "idle",
			transitionToActionToken: "working",
		}));
		expect(result.plans[1].transitionFromVisualSource).toEqual(
			expect.objectContaining({ src: "/assets/idle.webp" }),
		);
		expect(result.plans[2].manifest).toEqual(expect.objectContaining({
			mode: "idle",
			actionToken: "idle",
			actionGroupId: "idle",
			playbackKind: "flip-handoff",
			transitionFromActionToken: "working",
			transitionToActionToken: "idle",
		}));
		expect(result.plans[2].transitionFromVisualSource).toEqual(
			expect.objectContaining({ src: "/assets/working.webp" }),
		);
		expect(result.plans[3].manifest).toEqual(expect.objectContaining({
			mode: "action",
			actionToken: "feedback-head-pat",
			actionGroupId: "feedback-head-pat",
			playbackKind: "once-then-idle",
			frameCount: 42,
			durationMs: 6_500,
			selectedAppliedActionId: "peek-out",
			returnToActionToken: "idle",
			transitionFromActionToken: "idle",
			transitionToActionToken: "feedback-head-pat",
		}));
		expect(result.plans[4].manifest).toEqual(expect.objectContaining({
			mode: "action",
			actionToken: "rest-phone",
			actionGroupId: "rest-phone",
			playbackKind: "loop",
			durationMs: 8_000,
			selectedAppliedActionId: "soft-breath",
			effectPresets: ["translate-y-bob", "micro-tilt"],
			returnToActionToken: "idle",
			transitionFromActionToken: "idle",
			transitionToActionToken: "rest-phone",
		}));
	});

	it("keeps visual sources out of diagnostic manifests", () => {
		const runtimeProjection = createPetRuntimeProjection({
			appearanceSources: {
				idle: "asset://local/private-idle.webp",
			},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 8_000,
					selectedAppliedActionId: "soft-breath",
				},
			},
			actionGroupMaterialPools: [
				{
					actionGroupId: "feedback-head-pat",
					coverAssetRef: { type: "user", assetId: "private-head-pat" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "private-head-pat" },
							enabled: true,
						},
					],
					resolvedMaterialSources: {
						"private-head-pat": "asset://local/private-head-pat.webp",
					},
				},
			],
		});

		const result = createNativeRendererFrameProjection({
			runtimeProjection,
			resolveSnapshot,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) {
			return;
		}

		const oncePlan = result.plans.find(
			(plan) => plan.manifest.playbackKind === "once-then-idle",
		);
		const onceDiagnostic = result.diagnostics.find(
			(diagnostic) => diagnostic.playbackKind === "once-then-idle",
		);

		expect(oncePlan?.visualSource.src).toBe(
			"asset://local/private-head-pat.webp",
		);
		expect(onceDiagnostic).toEqual(expect.objectContaining({
			diagnosticSourceKind: "action-group-material-pool",
			assetSrcKind: "app-data",
			hasVisualSource: true,
			hasHitTestSource: true,
		}));
		expect(JSON.stringify(result.diagnostics)).not.toContain("asset://local");
		expect(JSON.stringify(result.diagnostics)).not.toContain("private-head-pat");
	});

	it("requires fallback when the once action group is inactive", () => {
		const runtimeProjection = createPetRuntimeProjection({
			appearanceSources: {
				"feedback-head-pat": "",
			},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 8_000,
					selectedAppliedActionId: "soft-breath",
				},
			},
		});

		const result = createNativeRendererFrameProjection({
			runtimeProjection,
			resolveSnapshot,
		});

		expect(result).toEqual({
			ok: false,
			fallbackReason: "missing-once-action-group",
			diagnostics: {
				mode: "action",
				actionToken: "feedback-head-pat",
				actionGroupId: "feedback-head-pat",
			},
		});
	});

	it("creates redacted diagnostics from a single internal plan", () => {
		const plan: NativeRendererFrameProjectionPlan = {
			id: "custom:loop",
			visualSource: {
				src: "data:image/png;base64,secret",
				hitTestSrc: "C:/Users/QZQ/private-hit.png",
				diagnosticSourceKind: "action-group-resolved-visual",
			},
			manifest: {
				mode: "action",
				actionToken: "rest-phone",
				actionGroupId: "custom-rest",
				playbackKind: "loop",
				frameCount: 12,
				durationMs: 4_000,
				logicalSize: { maxEdgePx: 320 },
				alphaHitTestThreshold: 24,
				diagnosticSourceKind: "action-group-resolved-visual",
				assetSrcKind: "user",
				selectedAppliedActionId: "soft-breath",
				effectPresets: ["translate-y-bob"],
				returnToActionToken: "idle",
				transitionFromActionToken: "idle",
				transitionToActionToken: "rest-phone",
			},
			cacheCommit: {
				submitOn: "action-switch",
				hotPathFrameTransfer: false,
			},
		};

		const diagnostics = createNativeRendererFrameProjectionDiagnostic(plan);

		expect(diagnostics).toEqual({
			...plan.manifest,
			hasVisualSource: true,
			hasHitTestSource: true,
		});
		expect(JSON.stringify(diagnostics)).not.toContain("data:image");
		expect(JSON.stringify(diagnostics)).not.toContain("C:/Users");
	});

	it("classifies visual source kind without exposing the source value", () => {
		expect(classifyNativeRendererFrameAssetSrcKind("asset://pet.webp")).toBe(
			"app-data",
		);
		expect(classifyNativeRendererFrameAssetSrcKind("data:image/png;base64,abc")).toBe(
			"user",
		);
		expect(classifyNativeRendererFrameAssetSrcKind("/pets/idle.webp")).toBe(
			"system",
		);
		expect(classifyNativeRendererFrameAssetSrcKind("https://example.test/pet.webp")).toBe(
			"unknown",
		);
	});
});
