import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetHitTester } from "../runtime/pet-hit-test";
import type {
	LogicalPointValue,
	PetWindowController,
	PetWindowResizeAnchor,
	PhysicalPoint,
} from "../shell/pet-window";
import { resolvePetLayoutContract } from "../pet-app";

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
		idle: "/src/assets/pet-gallery-qxiaowu-idle.webp",
		working: "/src/assets/pet-gallery-qxiaowu-working.webp",
		"rest-phone": "/src/assets/pet-gallery-qxiaowu-rest-phone.webp",
		"rest-tiptoe": "/src/assets/pet-gallery-qxiaowu-rest-tiptoe.webp",
		"rest-popsicle": "/src/assets/pet-gallery-qxiaowu-rest-popsicle.webp",
		"rest-looking": "/src/assets/pet-gallery-qxiaowu-rest-looking.webp",
		"feedback-head-pat": "/src/assets/pet-gallery-qxiaowu-feedback-head-pat.webp",
		"feedback-shy": "/src/assets/pet-gallery-qxiaowu-feedback-shy.webp",
		"feedback-phone-call": "/src/assets/pet-gallery-qxiaowu-feedback-phone-call.webp",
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
