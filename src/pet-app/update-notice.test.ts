// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPetStageVisualSnapshot } from "../asset-store/pet-appearance";
import { renderPetStage } from "../runtime/pet-stage";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { tauriPetVisibilityReasonController } from "../shell/pet-visibility-reason";
import { listenForAppUpdateNotice, markAppUpdateNotice } from "../update/app-update-notice";
import { collectMountedPetAppElements } from "./mounted-elements";
import { getPetContextMenuGroups } from "./pet-context-menu-actions";
import { createInteractiveOverlayHitTest } from "./runtime";
import { attachPetUpdateNotice } from "./update-notice";

vi.mock("../update/app-update-notice", () => ({
	listenForAppUpdateNotice: vi.fn(async () => vi.fn()),
	markAppUpdateNotice: vi.fn(async () => {}),
}));
vi.mock("../shell/pet-console-window", () => ({ openPetConsoleWindow: vi.fn() }));

let notice: ReturnType<typeof attachPetUpdateNotice>;
function mount(occupied = () => false) {
	document.body.innerHTML = renderPetStage({
		contextMenuGroups: getPetContextMenuGroups("desktop"),
		visualSnapshot: createPetStageVisualSnapshot({ mode: "idle", frontAssetSrc: "/pet", backAssetSrc: "/work" }),
	});
	const elements = collectMountedPetAppElements(document.body);
	vi.spyOn(elements.card, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 320, 440));
	elements.frontFace!.dataset.petFaceVisibility = "visible";
	vi.spyOn(elements.frontImage!, "naturalWidth", "get").mockReturnValue(320);
	const overlays = new Set<HTMLElement>();
	notice = attachPetUpdateNotice(elements, overlays, occupied);
	const [emit] = vi.mocked(listenForAppUpdateNotice).mock.calls[0];
	const hit = createInteractiveOverlayHitTest(() => Array.from(overlays));
	return { ...elements, emit, overlays, hit };
}
const candidate = { version: "0.3.1", shown: false };
const bar = () => document.querySelector<HTMLElement>(".pet-update-notice");

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
	notice?.dispose();
	vi.clearAllMocks();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	document.body.replaceChildren();
});

describe("desktop update notice", () => {
	it("does not restart the entry delay on every breathing frame or geometry refresh", async () => {
		const { emit, stage } = mount();
		emit(candidate);
		for (let frame = 0; frame < 20; frame++) {
			stage.style.setProperty("--pet-idle-transform", "translateY(" + frame + "px)");
			window.dispatchEvent(new Event("resize"));
			await vi.advanceTimersByTimeAsync(16);
		}
		expect(bar()).not.toBeNull();
		expect(markAppUpdateNotice).toHaveBeenCalledOnce();
	});

	it("places the pill above the visible sprite, moving below and inwards at the top edge", async () => {
		const { emit, stage, card } = mount();
		stage.style.cssText = "--pet-visual-top-px: 10px; --pet-visual-bottom-px: 410px; --pet-visual-left-px: 30px; --pet-visual-right-px: 270px";
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 190, 38));
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		expect(bar()!.style.left).toBe("155px");
		expect(bar()!.style.top).toBe("68px");
		vi.mocked(card.getBoundingClientRect).mockReturnValue(new DOMRect(-80, 0, 320, 440));
		window.dispatchEvent(new Event("resize"));
		expect(bar()!.style.left).toBe("4px");
		expect(bar()!.style.top).toBe("414px");
	});

	it("waits through other desktop surfaces and gestures, then yields without replaying", async () => {
		let busy = true;
		const { emit, card, stage, contextMenu } = mount(() => busy);
		card.focus();
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		busy = false;
		stage.dataset.petPressed = "";
		notice.refresh();
		await vi.advanceTimersByTimeAsync(500);
		delete stage.dataset.petPressed;
		contextMenu.hidden = false;
		await vi.advanceTimersByTimeAsync(500);
		expect(markAppUpdateNotice).not.toHaveBeenCalled();
		contextMenu.hidden = true;
		await vi.advanceTimersByTimeAsync(500);
		expect(markAppUpdateNotice).toHaveBeenCalledWith("shown", candidate.version);
		expect(document.activeElement).toBe(card);
		emit({ ...candidate, shown: true });
		expect(bar()).not.toBeNull();
		busy = true;
		notice.refresh();
		busy = false;
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		expect(bar()).toBeNull();
		expect(markAppUpdateNotice).toHaveBeenCalledTimes(1);
	});

	it("counts eight seconds outside native pill hover and keyboard focus", async () => {
		const { emit, overlays, hit, card } = mount();
		emit(candidate);
		await vi.advanceTimersByTimeAsync(2_250);
		vi.spyOn(bar()!, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 190, 38));
		expect(hit({ x: 11, y: 11 })).toBe(false);
		expect(hit({ x: 190, y: 29 })).toBe(true);
		await vi.advanceTimersByTimeAsync(10_000);
		bar()!.querySelector("button")!.focus();
		expect(hit({ x: 0, y: 0 })).toBe(false);
		await vi.advanceTimersByTimeAsync(10_000);
		card.focus();
		await vi.advanceTimersByTimeAsync(5_999);
		expect(bar()).not.toBeNull();
		await vi.advanceTimersByTimeAsync(1);
		expect(bar()).toBeNull();
		expect(overlays.size).toBe(0);
	});

	it("honors restored acknowledgements, withdrawal and replacement", async () => {
		const { emit } = mount();
		emit({ ...candidate, shown: true });
		await vi.advanceTimersByTimeAsync(500);
		expect(bar()).toBeNull();
		emit({ version: "0.3.2", shown: false });
		await vi.advanceTimersByTimeAsync(500);
		expect(bar()).not.toBeNull();
		emit({ version: "0.4.0", shown: false });
		expect(bar()).toBeNull();
		await vi.advanceTimersByTimeAsync(500);
		expect(markAppUpdateNotice).toHaveBeenLastCalledWith("shown", "0.4.0");
		emit({ version: null, shown: false });
		expect(bar()).toBeNull();
	});

	it.each(["escape", "dismiss"])("closes on %s without opening the console", async action => {
		const { emit } = mount();
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		expect(bar()).not.toBeNull();
		if (action === "escape") window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		else bar()!.querySelector<HTMLButtonElement>(".pet-update-notice__dismiss")!.click();
		expect(bar()).toBeNull();
		expect(openPetConsoleWindow).not.toHaveBeenCalled();
	});

	it("opens the update panel and leaves the viewed acknowledgement to the console", async () => {
		const { emit } = mount();
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		bar()!.querySelector<HTMLButtonElement>(".pet-update-notice__view")!.click();
		expect(openPetConsoleWindow).toHaveBeenCalledWith({ section: "app-update" });
		expect(markAppUpdateNotice).toHaveBeenCalledTimes(1);
		expect(markAppUpdateNotice).toHaveBeenCalledWith("shown", candidate.version);
		expect(bar()).toBeNull();
	});

	it("retries a transient startup failure without waiting for another desktop interaction", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.mocked(listenForAppUpdateNotice).mockRejectedValueOnce(new Error("starting"));
		const snapshot = vi.spyOn(tauriPetVisibilityReasonController, "readPresenceSnapshot")
			.mockRejectedValueOnce(new Error("not ready"))
			.mockResolvedValue({ mainWindowVisible: true, activePresence: "desktop", visibilityReason: "visible",
				chatWindowOpen: false, chatPresenceFolded: false });
		mount();
		await vi.advanceTimersByTimeAsync(1_100);
		expect(listenForAppUpdateNotice).toHaveBeenCalledTimes(2);
		vi.mocked(listenForAppUpdateNotice).mock.calls[1][0](candidate);
		await vi.advanceTimersByTimeAsync(2_000);
		expect(snapshot).toHaveBeenCalledTimes(2);
		expect(bar()).not.toBeNull();
		expect(markAppUpdateNotice).toHaveBeenCalledOnce();
	});

	it("ignores a late presence answer after the host withdraws the candidate", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		const snapshot = vi.spyOn(tauriPetVisibilityReasonController, "readPresenceSnapshot");
		let resolve!: (value: Awaited<ReturnType<typeof snapshot>>) => void;
		snapshot.mockReturnValue(new Promise(done => { resolve = done; }));
		const { emit } = mount();
		emit(candidate);
		await vi.advanceTimersByTimeAsync(500);
		expect(snapshot).toHaveBeenCalledOnce();
		emit({ version: null, shown: false });
		resolve({ mainWindowVisible: true, activePresence: "desktop", visibilityReason: "visible",
			chatWindowOpen: false, chatPresenceFolded: false });
		await vi.advanceTimersByTimeAsync(500);
		expect(markAppUpdateNotice).not.toHaveBeenCalled();
	});
});
