import { describe, expect, it } from 'vitest';

import { buildSceneUrl, resampleCapturedFrames } from './readme-motion.mjs';

/** 模拟一次约 30fps 的抓帧时间线。 */
function capturedTimeline(durationMs, stepMs = 33) {
	const frames = [];
	for (let at = 0; at <= durationMs; at += stepMs) frames.push({ at });
	return frames;
}

describe('readme-motion', () => {
	it('重采样后的帧时长覆盖整段录制', () => {
		const frames = capturedTimeline(2000);
		const plan = resampleCapturedFrames(frames, { idleFps: 10, flipFps: 20 });
		const total = plan.reduce((sum, frame) => sum + frame.durationMs, 0);
		const capturedSpan = frames[frames.length - 1].at - frames[0].at;
		// 末帧补一个静息间隔，允许超出但不应缺失。
		expect(total).toBeGreaterThanOrEqual(capturedSpan);
		expect(total - capturedSpan).toBeLessThanOrEqual(1000 / 10 + 5);
	});

	it('翻牌段按翻牌帧率采样，静息段按静息帧率采样', () => {
		const frames = capturedTimeline(3000);
		const plan = resampleCapturedFrames(frames, {
			idleFps: 10,
			flipFps: 20,
			phaseLog: [{ at: 1000, phase: 'trigger' }, { at: 1680, phase: 'action' }],
		});
		const inFlip = plan.filter((frame) => frame.at > 1050 && frame.at < 1650);
		const inIdle = plan.filter((frame) => frame.at > 1900 && frame.at < 2500);
		// 源抓帧网格本身有上限，这里只要求翻牌段比等长静息段更密。
		expect(inFlip.length).toBeGreaterThan(inIdle.length);
		expect(inIdle.length).toBeGreaterThanOrEqual(3);
		expect(plan[0].at).toBe(frames[0].at);
	});

	it('每一帧的时长都是可编码的正整数毫秒，且时间点严格递增', () => {
		const plan = resampleCapturedFrames(capturedTimeline(1500, 40));
		for (const frame of plan) {
			expect(Number.isInteger(frame.durationMs)).toBe(true);
			expect(frame.durationMs).toBeGreaterThanOrEqual(10);
		}
		for (let i = 1; i < plan.length; i += 1) {
			expect(plan[i].at).toBeGreaterThan(plan[i - 1].at);
		}
	});

	it('空录制不产生帧计划', () => {
		expect(resampleCapturedFrames([])).toEqual([]);
	});

	it('场景 URL 带上三个素材入口，供套组覆盖外观', () => {
		const url = new URL(
			buildSceneUrl({
				baseUrl: 'http://127.0.0.1:1420/?view=playground&demo=motion-reel',
				imagePaths: { idle: '/a/idle.webp', 'head-pat': '/a/head-pat.webp', working: '/a/working.webp' },
			}),
		);
		expect(url.searchParams.get('view')).toBe('playground');
		expect(url.searchParams.get('demo')).toBe('motion-reel');
		expect(url.searchParams.get('idle')).toBe('/a/idle.webp');
		expect(url.searchParams.get('headPat')).toBe('/a/head-pat.webp');
		expect(url.searchParams.get('working')).toBe('/a/working.webp');
	});
});
