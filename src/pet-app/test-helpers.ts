import { vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetHitTester } from "../runtime/pet-hit-test";
import type {
	LogicalPointValue,
	PetWindowController,
	PetWindowResizeAnchor,
	PhysicalPoint,
} from "../shell/pet-window";
import { resolvePetLayoutContract } from "../pet-app/layout";
import { decodePreferencesEnvelope, encodePreferencesEnvelope } from "../state/pet-preferences-envelope";
import { sanitizePetPreferences } from "../state/pet-preferences-migration";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import {
	createPetPreferencesSaveCandidate,
	createStoredPetPreferencesValue,
} from "../state/pet-preferences-storage";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { getActiveSuite, updateActiveSuite } from "../state/pet-preferences-service-state";
import { PREFERENCES_SANDBOX_STORAGE_KEY } from "../state/pet-preferences-sandbox-keys";
import type { PetPreferences, PetPreferencesInput } from "../state/pet-preferences-types";

/** Free-activity materials with an enabled clip are clip-only. Tests that
 * only need an ordinary static activity can disable those bindings. */
export function createStaticFreeActivityPreferences(
	preferences: PetPreferences = createEditablePetPreferences(),
): PetPreferences {
	const groups = structuredClone(getActiveSuite(preferences).actionGroupsV2!);
	for (const group of groups.groups) {
		if (group.behavior.stateGroupId !== "free-activity") continue;
		for (const material of group.visual.materialPool.materials) {
			if (material.clipRef) material.clipRef.enabled = false;
		}
	}
	return updateActiveSuite(preferences, { actionGroupsV2: groups });
}

export function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

/**
 * 主窗口集成测试的 storage 接线（ZP-2026-0067）：注入 mountPetApp 的 storage
 * 必须同时是 window.localStorage，避免 jsdom 下 Node 实验性 localStorage 与
 * window.localStorage 冲突。
 */
export function stubGlobalLocalStorage(storage: Storage): void {
	vi.stubGlobal("localStorage", storage);
}

/**
 * 预写 sandbox canonical 种子（ZP-2026-0070：legacy localStorage 不再自动采集）。
 * 旧测试通过 `savePetPreferences(storage, prefs)` 写 legacy key 等 bootstrap 采集；
 * 现在直接以 revision 0→1 提交到 sandbox envelope，mount 后读到同一份种子。
 */
export async function seedSandboxPreferences(
	storage: Storage,
	preferences: PetPreferencesInput,
): Promise<void> {
	const repository = createBrowserSandboxPreferencesRepository({
		storage,
		eventTarget: null,
	});
	const initialization = await repository.initializeDefault();
	if (initialization.status !== "ready") {
		throw new Error(`sandbox seed initialization failed: ${initialization.status}`);
	}

	const outcome = await repository.commit({
		expectedRevision: 0,
		operationId: "test:seed-sandbox-preferences",
		mutation: { kind: "app-field", fingerprint: "seed-sandbox-preferences" },
		nextPreferences: sanitizePetPreferences(
			createStoredPetPreferencesValue(
				sanitizePetPreferences(
					createPetPreferencesSaveCandidate(preferences, createDefaultPetPreferences()),
				),
			),
		),
	});

	if (outcome.status !== "committed" && outcome.status !== "already-committed") {
		throw new Error(`sandbox seed commit failed: ${outcome.status}`);
	}
}

/** 读取主窗口 sandbox canonical envelope 中的当前偏好（测试断言用）。 */
export function readSandboxPreferences(storage: Storage): PetPreferences {
	const raw = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);

	if (!raw) {
		throw new Error("Expected sandbox canonical envelope to exist");
	}

	const decoded = decodePreferencesEnvelope(raw);

	if (decoded.status !== "ok") {
		throw new Error(`Expected valid sandbox envelope, got ${decoded.status}`);
	}

	return decoded.envelope.preferences;
}

/**
 * 模拟另一窗口提交：推进 sandbox canonical revision 并派发 storage 事件。
 * 变更结果先同步回 active suite（与 operations updateSuiteById 的投影行为一致），
 * 再走 candidate→sanitize→stored 管线，保证写入 canonical 的内容满足投影派生约束。
 */
export function commitSandboxPreferencesFromAnotherWindow(
	storage: Storage,
	mutate: (preferences: PetPreferences) => PetPreferences,
): void {
	const raw = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);

	if (!raw) {
		throw new Error("Expected sandbox canonical envelope to exist");
	}

	const decoded = decodePreferencesEnvelope(raw);

	if (decoded.status !== "ok") {
		throw new Error(`Expected valid sandbox envelope, got ${decoded.status}`);
	}

	const envelope = decoded.envelope;
	const mutated = mutate(envelope.preferences);
	// 与 operations setAppearanceSource 语义一致：自定义 source 覆盖的 slot 摘除 ref，
	// 否则 resolveSuiteAppearanceSources 会用系统 ref 解析结果压过自定义 source。
	const overriddenAppearanceSlots = new Set(
		Object.keys(mutated.appearanceSources).filter(
			(slot) =>
				mutated.appearanceSources[slot as keyof typeof mutated.appearanceSources] !==
				envelope.preferences.appearanceSources[slot as keyof typeof envelope.preferences.appearanceSources],
		),
	);
	const synchronizedAppearanceRefs = Object.fromEntries(
		Object.entries(mutated.appearanceRefs ?? {}).filter(
			([slot]) => !overriddenAppearanceSlots.has(slot),
		),
	);
	const synchronized: PetPreferences = {
		...mutated,
		schedulerConfig: mutated.schedulerConfig,
		appearanceRefs: synchronizedAppearanceRefs,
		suiteLibrary: {
			...mutated.suiteLibrary,
			suites: mutated.suiteLibrary.suites.map((suite) =>
				suite.id === mutated.suiteLibrary.activeSuiteId
					? {
							...suite,
							schedulerConfig: mutated.schedulerConfig,
							restConfig: mutated.restConfig,
							appearanceSources: mutated.appearanceSources,
							appearanceRefs: synchronizedAppearanceRefs,
							actionEditorActionGroupSettings: mutated.actionEditorActionGroupSettings,
							actionGroups: mutated.actionGroups,
							...(mutated.actionGroupsV2
								? { actionGroupsV2: mutated.actionGroupsV2 }
								: {}),
							createdActionGroups: mutated.createdActionGroups,
							actionGroupMaterialPools: mutated.actionGroupMaterialPools,
							removedActionEditorActionGroupIds: mutated.removedActionEditorActionGroupIds,
							triggerBindings: mutated.triggerBindings,
						}
					: suite,
			),
		},
	};
	const candidate = createPetPreferencesSaveCandidate(synchronized, envelope.preferences);
	const nextRaw = encodePreferencesEnvelope({
		...envelope,
		revision: envelope.revision + 1,
		revisionWatermark: Math.max(
			envelope.revisionWatermark ?? envelope.revision,
			envelope.revision + 1,
		),
		updatedAt: "2026-09-22T00:00:00Z",
		preferences: createStoredPetPreferencesValue(
			sanitizePetPreferences(candidate),
		),
	});

	storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical, nextRaw);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: PREFERENCES_SANDBOX_STORAGE_KEY.canonical,
			newValue: nextRaw,
		}),
	);
}

export type WindowControllerSpy = PetWindowController & {
	setInteractiveCalls: boolean[];
	focusWindowCalls: number;
	showWindowCalls: number;
	hideWindowCalls: number;
	startDraggingCalls: number;
	startResizingCalls: string[];
	closeWindowCalls: number;
	centerWindowCalls: number;
	syncWindowSizeCalls: Array<{ width: number; height: number }>;
	syncWindowSizeCenterCalls: Array<{ width: number; height: number }>;
	syncWindowSizeBottomCenterCalls: Array<{ width: number; height: number }>;
	syncWindowSizeAnchorCalls: PetWindowResizeAnchor[];
	syncWindowSizePointCalls: Array<{
		current: LogicalPointValue;
		next: LogicalPointValue;
	}>;
	setWindowOuterPositionCalls: PhysicalPoint[];
	saveWindowOuterPositionCalls: PhysicalPoint[];
	loadSavedWindowOuterPositionCalls: number;
	savedWindowOuterPosition: PhysicalPoint | null;
	windowOperationCalls: string[];
	minWindowSizeCalls: Array<{ width: number; height: number } | null>;
	cursorPosition: PhysicalPoint | null;
	windowOuterPosition: PhysicalPoint | null;
	windowOuterSize: { width: number; height: number };
	scaleFactor: number;
	triggerFocusChange: (focused: boolean) => Promise<void>;
	triggerVisibilityChange: (visible: boolean, payload?: { reason?: string }) => Promise<void>;
	triggerResize: (size: { width: number; height: number }) => Promise<void>;
	triggerScaleChange: () => Promise<void>;
	triggerMove: (position: PhysicalPoint) => Promise<void>;
};

export function createWindowControllerSpy(): WindowControllerSpy {
	const setInteractiveCalls: boolean[] = [];
	const focusChangeHandlers = new Set<
		(focused: boolean) => void | Promise<void>
	>();
	const visibilityChangeHandlers = new Set<
		(visible: boolean, payload?: { reason?: string }) => void | Promise<void>
	>();
	const resizeHandlers = new Set<
		(size: { width: number; height: number }) => void | Promise<void>
	>();
	const scaleChangeHandlers = new Set<
		(scaleFactor: number) => void | Promise<void>
	>();
	const moveHandlers = new Set<
		(position: PhysicalPoint) => void | Promise<void>
	>();
	const windowOperationCalls: string[] = [];

	return {
		setInteractiveCalls,
		focusWindowCalls: 0,
		showWindowCalls: 0,
		hideWindowCalls: 0,
		startDraggingCalls: 0,
		startResizingCalls: [],
		closeWindowCalls: 0,
		centerWindowCalls: 0,
		syncWindowSizeCalls: [],
		syncWindowSizeCenterCalls: [],
		syncWindowSizeBottomCenterCalls: [],
		syncWindowSizeAnchorCalls: [],
		syncWindowSizePointCalls: [],
		setWindowOuterPositionCalls: [],
		saveWindowOuterPositionCalls: [],
		loadSavedWindowOuterPositionCalls: 0,
		savedWindowOuterPosition: null,
		windowOperationCalls,
		minWindowSizeCalls: [],
		cursorPosition: null,
		windowOuterPosition: { x: 0, y: 0 },
		windowOuterSize: { width: 360, height: 480 },
		scaleFactor: 1,
		async setInteractive(interactive: boolean): Promise<void> {
			setInteractiveCalls.push(interactive);
		},
		async focusWindow(): Promise<void> {
			this.focusWindowCalls += 1;
		},
		async showWindow(): Promise<void> {
			windowOperationCalls.push("show-window");
			this.showWindowCalls += 1;
		},
		async hideWindow(): Promise<void> {
			windowOperationCalls.push("hide-window");
			this.hideWindowCalls += 1;
		},
		async showWindowTransient(): Promise<void> {
			windowOperationCalls.push("show-window-transient");
			this.showWindowCalls += 1;
		},
		async hideWindowTransient(): Promise<void> {
			windowOperationCalls.push("hide-window-transient");
			this.hideWindowCalls += 1;
		},
		async centerWindow(): Promise<void> {
			windowOperationCalls.push("center-window");
			this.centerWindowCalls += 1;
		},
		async loadSavedWindowOuterPosition(): Promise<PhysicalPoint | null> {
			this.loadSavedWindowOuterPositionCalls += 1;
			return this.savedWindowOuterPosition;
		},
		async startDragging(): Promise<void> {
			this.startDraggingCalls += 1;
		},
		async startResizing(
			corner: Parameters<NonNullable<PetWindowController["startResizing"]>>[0],
		): Promise<boolean> {
			this.startResizingCalls.push(corner);
			return true;
		},
		async setMinWindowSize(size): Promise<void> {
			this.minWindowSizeCalls.push(size);
		},
		async closeWindow(): Promise<void> {
			this.closeWindowCalls += 1;
		},
		async syncWindowSizeKeepingBottomCenter(size): Promise<void> {
			windowOperationCalls.push("sync-window-size");
			this.syncWindowSizeCalls.push(size);
			this.syncWindowSizeBottomCenterCalls.push(size);
			this.syncWindowSizeAnchorCalls.push("bottom-center");
			this.windowOuterSize = size;
		},
		async syncWindowSizeKeepingCenter(size): Promise<void> {
			windowOperationCalls.push("sync-window-size");
			this.syncWindowSizeCalls.push(size);
			this.syncWindowSizeCenterCalls.push(size);
			this.windowOuterSize = size;
		},
		async syncWindowSizeKeepingAnchor(size, anchor): Promise<void> {
			if (anchor === "bottom-center") {
				await this.syncWindowSizeKeepingBottomCenter(size);
				return;
			}

			windowOperationCalls.push("sync-window-size");
			this.syncWindowSizeCalls.push(size);
			this.syncWindowSizeAnchorCalls.push(anchor);
			this.windowOuterSize = size;
		},
		async syncWindowSizeKeepingPoint(size, anchor): Promise<void> {
			windowOperationCalls.push("sync-window-size");
			this.syncWindowSizeCalls.push(size);
			this.syncWindowSizePointCalls.push({
				current: anchor.current,
				next: anchor.next ?? anchor.current,
			});
			this.windowOuterSize = size;
		},
		async setWindowOuterPosition(position): Promise<void> {
			windowOperationCalls.push("set-window-position");
			this.setWindowOuterPositionCalls.push(position);
			this.windowOuterPosition = position;
		},
		async saveWindowOuterPosition(position): Promise<void> {
			windowOperationCalls.push("save-window-position");
			this.saveWindowOuterPositionCalls.push({
				x: Math.round(position.x),
				y: Math.round(position.y),
			});
		},
		async getWindowOuterSize(): Promise<{ width: number; height: number }> {
			return this.windowOuterSize;
		},
		async getCursorPosition(): Promise<PhysicalPoint | null> {
			return this.cursorPosition;
		},
		async getWindowOuterPosition(): Promise<PhysicalPoint | null> {
			return this.windowOuterPosition;
		},
		async getScaleFactor(): Promise<number> {
			return this.scaleFactor;
		},
		async onFocusChanged(
			handler: (focused: boolean) => void | Promise<void>,
		): Promise<() => void> {
			focusChangeHandlers.add(handler);

			return () => {
				focusChangeHandlers.delete(handler);
			};
		},
		async triggerFocusChange(focused: boolean): Promise<void> {
			for (const handler of focusChangeHandlers) {
				await handler(focused);
			}
		},
		async onVisibilityChanged(
			handler: (visible: boolean, payload?: { reason?: string }) => void | Promise<void>,
		): Promise<() => void> {
			visibilityChangeHandlers.add(handler);

			return () => {
				visibilityChangeHandlers.delete(handler);
			};
		},
		async triggerVisibilityChange(visible: boolean, payload?: { reason?: string }): Promise<void> {
			for (const handler of visibilityChangeHandlers) {
				await handler(visible, payload);
			}
		},
		async onResized(
			handler: (size: { width: number; height: number }) => void | Promise<void>,
		): Promise<() => void> {
			resizeHandlers.add(handler);

			return () => {
				resizeHandlers.delete(handler);
			};
		},
		async triggerResize(size: { width: number; height: number }): Promise<void> {
			this.windowOuterSize = size;
			for (const handler of resizeHandlers) {
				await handler(size);
			}
		},
		async onScaleChanged(
			handler: (scaleFactor: number) => void | Promise<void>,
		): Promise<() => void> {
			scaleChangeHandlers.add(handler);

			return () => {
				scaleChangeHandlers.delete(handler);
			};
		},
		async triggerScaleChange(): Promise<void> {
			for (const handler of scaleChangeHandlers) {
				await handler(this.scaleFactor);
			}
		},
		async onMoved(
			handler: (position: PhysicalPoint) => void | Promise<void>,
		): Promise<() => void> {
			moveHandlers.add(handler);

			return () => {
				moveHandlers.delete(handler);
			};
		},
		async triggerMove(position: PhysicalPoint): Promise<void> {
			this.windowOuterPosition = position;
			for (const handler of moveHandlers) {
				await handler(position);
			}
		},
	};
}

export function createHitTesterSpy(): PetHitTester & {
	calls: string[];
	responses: Record<string, boolean>;
} {
	return {
		calls: [],
		responses: {
			idle: false,
			working: true,
			"rest-phone": true,
			"rest-tiptoe": true,
			"rest-popsicle": true,
			"rest-looking": true,
			"feedback-head-pat": true,
			"feedback-shy": true,
			"feedback-phone-call": true,
			"feedback-thinking": true,
		},
		async isInteractiveAt({ mode }): Promise<boolean> {
			this.calls.push(mode);
			return this.responses[mode];
		},
	};
}

export function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/src/assets/pet-xiaoz-idle.webp",
		working: "/src/assets/pet-xiaoz-working.webp",
		"free-activity": "/src/assets/pet-xiaoz-idle.webp",
		"feedback-head-pat": "/src/assets/pet-xiaoz-feedback-head-pat.webp",
		"feedback-shy": "/src/assets/pet-xiaoz-feedback-shy.webp",
		"feedback-phone-call": "/src/assets/pet-xiaoz-feedback-phone-call.webp",
	});
}

export function openContextMenu(root: HTMLElement): HTMLElement {
	const card = root.querySelector<HTMLElement>(".pet-card");

	card?.dispatchEvent(
		new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 80,
			clientY: 120,
		}),
	);

	const menu = root.querySelector<HTMLElement>(".pet-context-menu");

	if (!menu) {
		throw new Error("Expected context menu to mount");
	}

	return menu;
}

export function enterResizeMode(root: HTMLElement): void {
	openContextMenu(root);
	root
		.querySelector<HTMLElement>('[data-action="resize"]')
		?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

export function openSettingsConsole(root: HTMLElement): void {
	openContextMenu(root);
	root
		.querySelector<HTMLElement>('[data-action="open-settings"]')
		?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

export function openChatWindowFromMenu(root: HTMLElement): HTMLElement {
	const menu = openContextMenu(root);
	root
		.querySelector<HTMLElement>('[data-action="open-chat"]')
		?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	return menu;
}

export function getResizeHandle(root: HTMLElement, corner: string): HTMLElement {
	const handle = root.querySelector<HTMLElement>(
		`.pet-resize-handle[data-resize-corner="${corner}"]`,
	);

	if (!handle) {
		throw new Error(`Expected ${corner} resize handle to mount`);
	}

	return handle;
}

export function getVisiblePetImage(root: HTMLElement): HTMLImageElement | null {
	const card = root.querySelector<HTMLElement>(".pet-card");

	if (!card) {
		return null;
	}

	const selector = card.classList.contains("pet-card--back-visible")
		? ".pet-card__face--back .pet-image"
		: ".pet-card__face--front .pet-image";

	return root.querySelector<HTMLImageElement>(selector);
}

export async function flushMicrotasks(times = 2): Promise<void> {
	for (let index = 0; index < times; index += 1) {
		await Promise.resolve();
	}
}

export function getLastItem<T>(items: T[]): T | undefined {
	return items[items.length - 1];
}

export function resolveSubjectFrameAnchorPointForTest(
	petScale: number,
	isEditing: boolean,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue {
	const contract = resolvePetLayoutContract(petScale, isEditing);
	const left = contract.subjectFrameOffset.x;
	const top = contract.subjectFrameOffset.y;
	const right = left + contract.subjectFrameSize.width;
	const bottom = top + contract.subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + contract.subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}

export function resolveCenteredSubjectFrameAnchorPointForTest(
	windowSize: { width: number; height: number } | undefined,
	petScale: number,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue | undefined {
	if (!windowSize) {
		return undefined;
	}

	const { subjectFrameSize } = resolvePetLayoutContract(petScale, true);
	const left = (windowSize.width - subjectFrameSize.width) / 2;
	const top = (windowSize.height - subjectFrameSize.height) / 2;
	const right = left + subjectFrameSize.width;
	const bottom = top + subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}
