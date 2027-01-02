// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import * as assets from "../asset-store/pet-clip-assets";
import type { PetSuiteClip } from "../suite/pet-suite-model";
import { mountGalleryClipPlayer } from "./gallery-clip-player";
import { mountClipPoster } from "./clip-poster";

const clip: PetSuiteClip = {
	kind: "idle", idleSha256: "0".repeat(64), width: 16, height: 16,
	fps: 24, frameCount: 13, columns: 3, rows: 2,
	alignment: { centerX: 8, baselineY: 16, scale: 1 },
	pages: [0, 1, 2].map(page => ({ type: "system", assetId: String(page) })),
};

function setup() {
	vi.useFakeTimers();
	const host = document.createElement("div");
	document.body.append(host);
	const controller = new AbortController();
	const draw = vi.fn();
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
	const close = vi.fn();
	const decode = vi.fn(async (page: number, _signal: AbortSignal) => ({
		image: { width: 48, height: 32, close, page } as unknown as ImageBitmap,
		masks: new Uint8Array(Math.min(6, clip.frameCount - page * 6) * 32),
	}));
	vi.spyOn(assets, "createPetClipReaders").mockReturnValue({ decodePage: decode, readPage: vi.fn() });
	function mount() {
		mountGalleryClipPlayer(host, clip, {}, controller.signal);
		const button = (name: string) => host.querySelector<HTMLButtonElement>(`[data-gallery-clip-${name}]`)!;
		const range = host.querySelector<HTMLInputElement>("[data-gallery-clip-seek]")!;
		function seek(frame: number) {
			range.valueAsNumber = frame;
			range.dispatchEvent(new Event("input"));
		}
		return { range, seek, play: button("play"), previous: button("previous-frame"), next: button("next-frame") };
	}
	return { host, controller, draw, close, decode, mount };
}

afterEach(() => {
	document.body.replaceChildren();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("gallery clip player", () => {
	it("crops the middle frame from one sheet for the poster and releases its bitmap", async () => {
		const canvas = document.createElement("canvas");
		canvas.hidden = true;
		document.body.append(canvas);
		const drawImage = vi.fn();
		vi.spyOn(canvas, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
		const bitmap = { close: vi.fn() };
		vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
		const readPage = vi.fn().mockResolvedValue(new Blob());
		vi.spyOn(assets, "createPetClipReaders").mockReturnValue({ readPage, decodePage: vi.fn() });
		const { signal } = new AbortController();
		mountClipPoster(canvas, { ...clip, frameCount: 15 }, {}, signal);
		await vi.waitFor(() => expect(canvas.hidden).toBe(false));
		expect(readPage).toHaveBeenCalledExactlyOnceWith(1, signal);
		expect(drawImage).toHaveBeenCalledExactlyOnceWith(bitmap, 16, 0, 16, 16, 0, 0, 16, 16);
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	it("steps across sheets, holds the requested frame, and seeks again after the single-use clock ends", async () => {
		const { mount, draw, host, controller } = setup();
		const { play, previous, next, range, seek } = mount();
		await vi.advanceTimersByTimeAsync(100);
		expect(range.valueAsNumber).toBeGreaterThan(1);
		play.click();
		seek(6);
		await vi.advanceTimersByTimeAsync(32);
		expect(draw.mock.lastCall?.slice(0, 3)).toEqual([expect.objectContaining({ page: 0 }), 32, 16]);
		next.click();
		await vi.advanceTimersByTimeAsync(1000);
		expect(draw.mock.lastCall?.slice(0, 3)).toEqual([expect.objectContaining({ page: 1 }), 0, 0]);
		expect(host.textContent).toContain("7 / 13 帧");
		expect(range.getAttribute("aria-valuetext")).toContain("0.25 秒");
		play.click();
		await vi.advanceTimersByTimeAsync(500);
		expect(play.textContent).toBe("重播");
		expect(next.disabled).toBe(true);
		previous.click();
		previous.click();
		await vi.advanceTimersByTimeAsync(64);
		expect(range.valueAsNumber).toBe(11);
		expect(draw.mock.lastCall?.slice(0, 3)).toEqual([expect.objectContaining({ page: 1 }), 16, 16]);
		seek(13);
		play.click();
		await vi.advanceTimersByTimeAsync(32);
		expect(previous.disabled).toBe(true);
		controller.abort();
	});

	it("holds the first frame for reduced motion until explicitly played", async () => {
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const { mount, controller } = setup();
		const { play, range } = mount();
		await vi.advanceTimersByTimeAsync(1000);
		expect(range.valueAsNumber).toBe(1);
		expect(play.textContent).toBe("播放");
		play.click();
		await vi.advanceTimersByTimeAsync(100);
		expect(range.valueAsNumber).toBeGreaterThan(1);
		controller.abort();
	});

	it("can retry a failed decode", async () => {
		const { mount, decode, controller, host } = setup();
		decode.mockRejectedValueOnce(new Error("decode failed"));
		const { play, range } = mount();
		await vi.advanceTimersByTimeAsync(0);
		expect(host.textContent).toContain("无法读取短片");
		expect(range.disabled).toBe(true);
		expect(play.textContent).toBe("重试");
		play.click();
		await vi.advanceTimersByTimeAsync(100);
		expect(range.disabled).toBe(false);
		expect(range.valueAsNumber).toBeGreaterThan(1);
		controller.abort();
	});

	it("cancels the in-flight decoder on close and ignores a late result", async () => {
		const { mount, close, draw, decode, controller } = setup();
		const page = await decode(0, controller.signal);
		let resolve!: (result: typeof page) => void;
		decode.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
		mount();
		controller.abort();
		expect(decode.mock.lastCall?.[1].aborted).toBe(true);
		resolve(page);
		await vi.advanceTimersByTimeAsync(0);
		expect(draw).not.toHaveBeenCalled();
		expect(close).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
});
