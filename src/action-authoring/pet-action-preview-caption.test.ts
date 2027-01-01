// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PetRuntimePlaybackEvent } from '../runtime/pet-runtime-contract';
import type { PetActionClipLines, PetActionLine } from '../suite/pet-action-lines';
import { createPreviewCaption } from './pet-action-preview-caption';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function playback(presentation: 'clip' | 'static', durationMs?: number) {
	const selection = {
		suiteId: 'suite', actionGroupId: 'activity', materialId: 'portrait', source: 'preview',
		...presentation === 'clip' ? { kind: 'clip-candidate', clipRef: { id: 'clip', enabled: true } }
			: { kind: 'static', reason: 'source-not-eligible' },
	} as const;
	const base = { playbackId: 1, selection, revision: 'one' };
	return {
		started: { type: 'started', ...base } as PetRuntimePlaybackEvent,
		visible: { type: 'visible', ...base, presentation, durationMs } as PetRuntimePlaybackEvent,
		progress: (atMs: number) => ({ type: 'progress', ...base, atMs }) as PetRuntimePlaybackEvent,
		finished: { type: 'finished', ...base, outcome: 'cancelled' } as PetRuntimePlaybackEvent,
	};
}

const portrait = {
	trigger: 'pet-click.head' as const,
	materialId: 'portrait',
	touch: 'single' as const,
};

describe('preview action captions', () => {
	it('reveals still text by grapheme, exposes the whole line once and clears at the actual action end', async () => {
		vi.setSystemTime(0);
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('static', 1_000);
		caption.handle(events.started);
		caption.handle(events.visible, { ...portrait, lines: [{ ...portrait, text: '喵👨‍👩‍👧‍👦…！' }] });
		const node = host.querySelector<HTMLElement>('[data-action-preview-line]')!;
		expect(node.textContent).toBe('喵');
		expect(node.getAttribute('aria-label')).toBe('喵👨‍👩‍👧‍👦…！');
		expect(node.querySelector('[aria-hidden="true"]')?.textContent).toBe('喵');
		await vi.advanceTimersByTimeAsync(50);
		expect(node.textContent).toBe('喵👨‍👩‍👧‍👦');
		await vi.advanceTimersByTimeAsync(50);
		expect(node.textContent).toBe('喵👨‍👩‍👧‍👦…');
		await vi.advanceTimersByTimeAsync(250);
		expect(node.textContent).toBe('喵👨‍👩‍👧‍👦…！');
		await vi.advanceTimersByTimeAsync(1_000);
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
	});

	it('uses only painted clip progress for seeks, dropped pages and backwards scrubs', () => {
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('clip', 10_000);
		const lines: PetActionLine[] = [{ trigger: 'scheduler.free-activity', materialId: 'portrait', clipId: 'clip', cues: [
			{ atMs: 1_000, text: '喵！蝴蝶，等等我～' },
			{ atMs: 8_000, text: '喵呜……', revealPoints: [{ graphemeIndex: 1, atMs: 8_334 }] },
		] }];
		caption.handle(events.started);
		caption.handle(events.visible, { ...portrait, trigger: 'scheduler.free-activity', lines });
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
		caption.handle(events.progress(7_750));
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
		caption.handle(events.progress(8_000));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵');
		caption.handle(events.progress(8_250));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵');
		caption.handle(events.progress(8_334));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵呜');
		caption.handle(events.progress(1_000));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵');
		caption.handle(events.progress(4_000));
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
		caption.handle(events.progress(8_334));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵呜');
		caption.handle(events.finished);
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
	});

	it('shows the whole still immediately with reduced motion and still clears on time', async () => {
		const media = vi.fn().mockReturnValue({
			matches: true, media: '', onchange: null,
			addListener: vi.fn(), removeListener: vi.fn(),
			addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
		});
		vi.stubGlobal('matchMedia', media);
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('static', 700);
		caption.handle(events.started);
		caption.handle(events.visible, { ...portrait, lines: [{ ...portrait, text: '喵……好吗？' }] });
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵……好吗？');
		await vi.advanceTimersByTimeAsync(699);
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('喵……好吗？');
		await vi.advanceTimersByTimeAsync(1);
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
		vi.unstubAllGlobals();
	});

	it('recomputes edited clip text at the held frame without advancing the player', () => {
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('clip', 4_000);
		const lines: PetActionLine[] = [{ trigger: 'scheduler.free-activity', materialId: 'portrait', clipId: 'clip', cues: [
			{ atMs: 2_800, text: '好冷……喵。' },
		] }];
		const source = { ...portrait, trigger: 'scheduler.free-activity' as const, lines };
		caption.handle(events.started);
		caption.handle(events.visible, source);
		caption.handle(events.progress(3_000));
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('好冷…');
		(lines[0] as PetActionClipLines).cues = [{ atMs: 2_800, text: '刚写的句子' }];
		caption.refreshLines(source);
		expect(host.querySelector('[data-action-preview-line]')?.textContent).toBe('刚写的句子');
		caption.handle(events.finished);
		caption.refreshLines(source);
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
	});

	it('keeps the clip end when the first line is authored while paused, and only announces changed text', () => {
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('clip', 5_000);
		const source = { trigger: 'scheduler.free-activity', materialId: 'portrait', lines: [] as PetActionLine[] } as const;
		caption.handle(events.started);
		caption.handle(events.visible, source);
		caption.handle(events.progress(4_900));
		source.lines.push({ trigger: source.trigger, materialId: 'portrait', clipId: 'clip', cues: [
			{ atMs: 4_900, text: '喵呜……' },
		] });
		caption.refreshLines(source);
		const node = host.querySelector<HTMLElement>('[data-action-preview-line]')!;
		expect(node.textContent).toBe('喵呜……');
		const announce = vi.spyOn(node, 'setAttribute');
		caption.refreshLines(source);
		expect(announce).not.toHaveBeenCalled();
		caption.handle(events.progress(5_000));
		expect(host.contains(node)).toBe(false);
	});

	it('publishes one accessible label per cue even for identical lines', () => {
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('clip', 4_000);
		const trigger = 'scheduler.free-activity';
		const lines: PetActionLine[] = [{ trigger, materialId: 'portrait', clipId: 'clip', cues: [
			{ atMs: 0, text: '喵。' }, { atMs: 1_000, text: '喵。' },
		] }];
		caption.handle(events.started);
		caption.handle(events.visible, { trigger, materialId: 'portrait', lines });
		const node = host.querySelector('[role=status]')!;
		expect(node.getAttribute('aria-label')).toBe('喵。');
		const announce = vi.spyOn(node, 'setAttribute');
		for (const ms of [50, 999, 1000, 1050]) caption.handle(events.progress(ms));
		expect(announce).toHaveBeenCalledExactlyOnceWith('aria-label', '喵。');
	});

	it('falls back to the portrait line for a restricted clip and ignores stale playback', () => {
		vi.setSystemTime(0);
		const host = document.createElement('div');
		const caption = createPreviewCaption(host);
		const events = playback('static', 500);
		const visible = { ...events.visible, reason: 'restricted' } as PetRuntimePlaybackEvent;
		const lines: PetActionLine[] = [
			{ trigger: 'pet-click.head', materialId: 'portrait', text: '别句。' },
			{ trigger: 'scheduler.free-activity', materialId: 'portrait', clipId: 'clip', cues: [{ atMs: 0, text: '片里的字。' }] },
		];
		caption.handle(events.started);
		caption.handle(visible, { ...portrait, trigger: 'scheduler.free-activity', lines });
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
		caption.handle({ ...events.visible, playbackId: 0 }, { ...portrait, lines: [{ ...portrait, text: '旧句。' }] });
		expect(host.querySelector('[data-action-preview-line]')).toBeNull();
	});
});
