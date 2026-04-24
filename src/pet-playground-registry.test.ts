import { describe, expect, it } from 'vitest';
import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

	describe('pet-playground-registry', () => {
	it('exports the gallery detail demo, action review, console toast feedback, and action group card refactor preview with the gallery detail demo as the stable default', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(4);
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('gallery-image-detail-window');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById('starter-counter')).toBeUndefined();
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('图库图片详情窗');
		expect(getPetPlaygroundDemoById('gallery-image-detail-window')?.label).toBe(
			'图库图片详情窗',
		);
		expect(getPetPlaygroundDemoById('pet-action-review')?.label).toBe('桌宠动作评审');
		expect(getPetPlaygroundDemoById('pet-console-toast-feedback')?.label).toBe('控制台提示反馈');
		expect(getPetPlaygroundDemoById('action-group-card-refactor')?.label).toBe('动作组卡片重构');
		expect(getPetPlaygroundDemoById('pet-applied-actions')).toBeUndefined();
		expect(getPetPlaygroundDemoById('design-drafts-comparison')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-drill-in')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-side-slide')).toBeUndefined();
	});
});
