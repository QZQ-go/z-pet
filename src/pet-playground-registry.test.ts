import { describe, expect, it } from 'vitest';
import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

describe('pet-playground-registry', () => {
	it('exports the gallery detail demo, action review, design-drafts comparison, and both control-panel picker comparisons with the gallery detail demo as the stable default', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(5);
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('gallery-image-detail-window');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById('starter-counter')).toBeUndefined();
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('图库图片详情窗');
		expect(getPetPlaygroundDemoById('gallery-image-detail-window')?.label).toBe(
			'图库图片详情窗',
		);
		expect(getPetPlaygroundDemoById('pet-action-review')?.label).toBe('桌宠动作评审');
		expect(getPetPlaygroundDemoById('design-drafts-comparison')?.label).toBe('设计稿对比评审');
		expect(getPetPlaygroundDemoById('control-panel-image-picker-drill-in')?.label).toBe(
			'控制面板选图 / 下钻式',
		);
		expect(getPetPlaygroundDemoById('control-panel-image-picker-side-slide')?.label).toBe(
			'控制面板选图 / 侧滑式',
		);
	});
});
