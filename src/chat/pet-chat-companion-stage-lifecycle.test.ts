// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { PET_CHAT_COMPANION_STAGE_READY_EVENT } from "../shell/pet-chat-handoff";
import { createAiChatTraceStore } from "./pet-chat-observability";
import { createPetChatCompanionStageLifecycleController } from "./pet-chat-companion-stage-lifecycle";
import type { PetChatCompanionStageSnapshot } from "./pet-chat-companion-stage";
import { createStaticFreeActivityPreferences } from "../pet-app/test-helpers";

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/pet-idle.webp",
		working: "/pet-working.webp",
		"free-activity": "/pet-rest-phone.webp",
		"feedback-head-pat": "/pet-feedback-head-pat.webp",
		"feedback-shy": "/pet-feedback-shy.webp",
		"feedback-phone-call": "/pet-feedback-phone-call.webp",
		"feedback-thinking": "/pet-feedback-thinking.webp",
		expression: "/pet-expression.webp",
		"expression-singing": "/pet-expression-singing.webp",
		"expression-crying": "/pet-expression-crying.webp",
		"expression-angry": "/pet-expression-angry.webp",
		"expression-happy": "/pet-expression-happy.webp",
		"expression-sleepy": "/pet-expression-sleepy.webp",
		"expression-smug": "/pet-expression-smug.webp",
		"expression-confused": "/pet-expression-confused.webp",
	});
}

function createRoot(): HTMLElement {
	const root = document.createElement("div");
	root.innerHTML = `
		<aside data-chat-companion-stage>
			<div data-chat-companion-stage-runtime></div>
		</aside>
	`;
	return root;
}

function createSnapshot(handoffId = "handoff-1") {
	return {
		handoffId,
		appearance: createTestAppearance(),
		preferences: loadPetPreferences({ getItem: vi.fn(() => null) }),
		petScale: 0.8,
	};
}

describe("pet-chat-companion-stage-lifecycle", () => {
	it("refits an idle replacement with the same URL and retains the current draft", async () => {
		const root = createRoot();
		const host = root.querySelector<HTMLElement>('[data-chat-companion-stage-runtime]')!;
		vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 500));
		const controller = createPetChatCompanionStageLifecycleController({
			root, traceStore: createAiChatTraceStore(), emit: vi.fn(async () => undefined),
			getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn(),
		});
		const src = '/pet-idle.webp';
		const entry = (revision: number) => ({
			type: 'user' as const, assetId: 'user:idle', src, hitTestSrc: src,
			geometryMetadata: { assetIdentity: { assetId: 'user:idle', indexedSrc: src, revision } },
		});
		const snapshot: PetChatCompanionStageSnapshot = {
			...createSnapshot(), installedAssetRegistry: { 'user:idle': entry(1) },
		};
		snapshot.preferences.suiteLibrary.suites[0].appearanceRefs.idle = { type: 'user', assetId: 'user:idle' };
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		const oldRuntime = host.querySelector('.pet-stage');
		controller.setChatStageProfile({ schemaVersion: 1, scaleMultiplier: 0.7, offsetX: 0, offsetY: -0.1 });
		snapshot.installedAssetRegistry!['user:idle'] = entry(2);
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		expect(host.querySelector('.pet-stage')).not.toBe(oldRuntime);
		expect(controller.getLayout()?.profileFit?.requestedMultiplier).toBe(0.7);
		controller.dispose();
	});

	it("keeps a mounted stage available when initial readiness precedes handoff registration", async () => {
		const root = createRoot();
		const controller = createPetChatCompanionStageLifecycleController({
			root, traceStore: createAiChatTraceStore(),
			emit: vi.fn(async () => { throw new Error("relay-unknown-handoff"); }),
			getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn(),
		});
		const snapshot = createSnapshot();
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		expect(root.querySelector<HTMLElement>("[data-chat-companion-stage]")?.dataset.companionStageStatus).toBe("ready");
		expect(controller.getRuntimeBridge()).not.toBeNull();
		controller.dispose();
	});
	it('remounts on suite changes, applies pending preview, and cleans up on disposal', async () => {
		const root = createRoot();
		const host = root.querySelector<HTMLElement>('[data-chat-companion-stage-runtime]')!;
		vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 500));
		const controller = createPetChatCompanionStageLifecycleController({ root, traceStore: createAiChatTraceStore(), emit: vi.fn(async () => undefined), getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn() });
		const snapshot = createSnapshot();
		controller.setChatStageProfile({ schemaVersion: 1, scaleMultiplier: 0.7, offsetX: 0, offsetY: -0.1 });
		const firstKey = controller.getMountKey(snapshot);
		await controller.sync(snapshot, firstKey);
		const firstRuntime = host.querySelector('.pet-stage');
		const firstScale = controller.getLayout()!.scale;
		controller.setChatStageProfile({ schemaVersion: 1, scaleMultiplier: 0.8, offsetX: 0, offsetY: -0.1 });
		expect(host.querySelector('.pet-stage')).toBe(firstRuntime);
		expect(controller.getLayout()!.scale).toBeGreaterThan(firstScale);
		snapshot.preferences.suiteLibrary.activeSuiteId = 'other-suite';
		expect(controller.getMountKey(snapshot)).not.toBe(firstKey);
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		expect(host.querySelector('.pet-stage')).not.toBe(firstRuntime);
		controller.dispose();
		expect(host.innerHTML).toBe('');
		expect(controller.getRuntimeBridge()).toBeNull();
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		expect(host.innerHTML).toBe('');
	});

	it("mounts the companion stage and preserves the host for the same mount key", async () => {
		const root = createRoot();
		const emit = vi.fn(async () => undefined);
		const controller = createPetChatCompanionStageLifecycleController({
			root,
			traceStore: createAiChatTraceStore(),
			emit,
			getIsPresenceFolded: () => false,
			onPresenceFoldedChange: vi.fn(),
		});
		const snapshot = createSnapshot();
		const mountKey = controller.getMountKey(snapshot);

		await controller.sync(snapshot, mountKey);

		const host = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		expect(host?.dataset.companionStageStatus).toBe("ready");
		expect(host?.querySelector(".pet-stage--embedded")).not.toBeNull();
		expect(controller.getRuntimeBridge()).not.toBeNull();
		expect(controller.getPreservedHost(snapshot, mountKey)).toBe(host);
		expect(emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			sourceWindow: "pet-chat",
			targetWindow: "main",
			stage: "companion",
			supports: ["idle", "thinking", "emotion", "action", "error"],
		});

		await controller.sync(snapshot, mountKey);

		expect(root.querySelector("[data-chat-companion-stage]")).toBe(host);
	});

	it("applies the active suite’s idle motion and updates it in place", async () => {
		vi.useFakeTimers();
		const root = createRoot();
		const controller = createPetChatCompanionStageLifecycleController({
			root, traceStore: createAiChatTraceStore(), emit: vi.fn(async () => undefined),
			getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn(),
		});

		try {
			const snapshot = createSnapshot();
			const suite = snapshot.preferences.suiteLibrary.suites[0];
			suite.idleMotionStyle = "vertical";
			const mountKey = controller.getMountKey(snapshot);
			await controller.sync(snapshot, mountKey);
			const stage = root.querySelector<HTMLElement>(".pet-stage")!;
			await vi.advanceTimersByTimeAsync(400);
			const verticalTransform = stage.style.getPropertyValue("--pet-idle-transform");
			expect(verticalTransform).toContain("translateY(-");
			expect(verticalTransform).toContain("rotate(0deg)");

			delete suite.idleMotionStyle;
			expect(controller.getMountKey(snapshot)).toBe(mountKey);
			await controller.sync(snapshot, mountKey);
			await vi.advanceTimersByTimeAsync(400);
			expect(root.querySelector(".pet-stage")).toBe(stage);
			const swayTransform = stage.style.getPropertyValue("--pet-idle-transform");
			expect(swayTransform).toContain("rotate(");
			expect(swayTransform).not.toContain("rotate(0deg)");
		} finally {
			controller.dispose();
			vi.useRealTimers();
		}
	});

	it("applies the bundled pet's profile-level idle motion choice and updates it in place", async () => {
		vi.useFakeTimers();
		const root = createRoot();
		const controller = createPetChatCompanionStageLifecycleController({
			root, traceStore: createAiChatTraceStore(), emit: vi.fn(async () => undefined),
			getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn(),
		});

		try {
			const snapshot = createSnapshot();
			const builtin = snapshot.preferences.suiteLibrary.suites[0];
			expect(builtin.id).toBe("default-suite");
			expect(builtin.idleMotionStyle).toBe("vertical");
			snapshot.preferences.builtinIdleMotionOverride = "sway";
			const mountKey = controller.getMountKey(snapshot);
			await controller.sync(snapshot, mountKey);
			const stage = root.querySelector<HTMLElement>(".pet-stage")!;
			await vi.advanceTimersByTimeAsync(400);
			const swayTransform = stage.style.getPropertyValue("--pet-idle-transform");
			expect(swayTransform).toContain("rotate(");
			expect(swayTransform).not.toContain("rotate(0deg)");

			snapshot.preferences.builtinIdleMotionOverride = "vertical";
			expect(controller.getMountKey(snapshot)).toBe(mountKey);
			await controller.sync(snapshot, mountKey);
			await vi.advanceTimersByTimeAsync(400);
			expect(root.querySelector(".pet-stage")).toBe(stage);
			const verticalTransform = stage.style.getPropertyValue("--pet-idle-transform");
			expect(verticalTransform).toContain("translateY(-");
			expect(verticalTransform).toContain("rotate(0deg)");
			expect(builtin.idleMotionStyle).toBe("vertical");
		} finally {
			controller.dispose();
			vi.useRealTimers();
		}
	});

	it("applies the profile-wide free-activity interval to a mounted companion", async () => {
		vi.useFakeTimers();
		const root = createRoot();
		const controller = createPetChatCompanionStageLifecycleController({
			root, traceStore: createAiChatTraceStore(), emit: vi.fn(async () => undefined),
			getIsPresenceFolded: () => false, onPresenceFoldedChange: vi.fn(),
		});

		try {
			const snapshot = createSnapshot();
			snapshot.preferences = createStaticFreeActivityPreferences();
			snapshot.preferences.freeActivityIntervalSeconds = 60;
			snapshot.preferences.schedulerConfig = { freeActivityDelayMs: 14_000, freeActivityDelayJitterMs: 0 };
			const mountKey = controller.getMountKey(snapshot);
			await controller.sync(snapshot, mountKey);
			const stage = root.querySelector<HTMLElement>(".pet-stage")!;
			await vi.advanceTimersByTimeAsync(59_999);
			expect(stage.classList.contains("pet--idle")).toBe(true);

			snapshot.preferences.freeActivityIntervalSeconds = 5;
			await controller.sync(snapshot, mountKey);
			expect(root.querySelector(".pet-stage")).toBe(stage);
			await vi.advanceTimersByTimeAsync(4_999);
			expect(stage.classList.contains("pet--idle")).toBe(true);
			await controller.sync(snapshot, mountKey);
			await vi.advanceTimersByTimeAsync(1);
			expect(stage.classList.contains("pet--free-activity")).toBe(true);
		} finally {
			controller.dispose();
			vi.useRealTimers();
		}
	});

	it("emits ready for later handoff requests after the stage has mounted", async () => {
		const root = createRoot();
		const emit = vi.fn(async () => undefined);
		let requestHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (_eventName: string, handler: (event: { payload: unknown }) => void) => {
			requestHandler = handler;
			return vi.fn();
		});
		const controller = createPetChatCompanionStageLifecycleController({
			root,
			traceStore: createAiChatTraceStore(),
			emit,
			stageRequestListen: listen,
			getIsPresenceFolded: () => false,
			onPresenceFoldedChange: vi.fn(),
		});
		const snapshot = createSnapshot();

		controller.ensureStageRequestListener(snapshot);
		await controller.sync(snapshot, controller.getMountKey(snapshot));
		emit.mockClear();

		requestHandler?.({
			payload: {
				handoffId: "handoff-2",
				sourceWindow: "main",
				targetWindow: "pet-chat",
				createdAt: "2026-06-02T00:00:00.000Z",
			},
		});

		await vi.waitFor(() => {
			expect(emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
				handoffId: "handoff-2",
				sourceWindow: "pet-chat",
				targetWindow: "main",
				stage: "companion",
				supports: ["idle", "thinking", "emotion", "action", "error"],
			});
		});
	});

	it("routes system presence commands to the folded state callback", async () => {
		const root = createRoot();
		const onPresenceFoldedChange = vi.fn();
		let isFolded = false;
		let commandHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (_eventName: string, handler: (event: { payload: unknown }) => void) => {
			commandHandler = handler;
			return vi.fn();
		});
		const controller = createPetChatCompanionStageLifecycleController({
			root,
			traceStore: createAiChatTraceStore(),
			presenceCommandListen: listen,
			getIsPresenceFolded: () => isFolded,
			onPresenceFoldedChange,
		});
		const snapshot = createSnapshot();

		controller.ensurePresenceCommandListener(snapshot);
		commandHandler?.({
			payload: {
				command: "hide",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		expect(onPresenceFoldedChange).toHaveBeenCalledWith(true);

		isFolded = true;
		commandHandler?.({
			payload: {
				command: "hide",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		expect(onPresenceFoldedChange).toHaveBeenCalledTimes(1);
	});
});
