import { describe, expect, it } from 'vitest';
import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

describe('pet-playground-registry', () => {
	it('exports only current review surfaces with the interaction blueprint as the default', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(4);
		expect(getPetPlaygroundDemoById('touch-bounce')?.label).toBe('轻弹手感');
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('action-orchestration-workflow');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById('starter-counter')).toBeUndefined();
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('交互蓝图');
		expect(getPetPlaygroundDemoById('ui-governance')?.label).toBe('UI 参考');
		expect(getPetPlaygroundDemoById('motion-reel')?.label).toBe('动效片段');
		expect(getPetPlaygroundDemoById('lab-blueprint')).toBeUndefined();
		expect(getPetPlaygroundDemoById('action-orchestration-workflow')?.label).toBe('交互蓝图');
		expect(getPetPlaygroundDemoById('gallery-image-detail-window')).toBeUndefined();
		expect(getPetPlaygroundDemoById('console-blueprint')).toBeUndefined();
		expect(getPetPlaygroundDemoById('conversation-workspace-blueprint')).toBeUndefined();
		expect(getPetPlaygroundDemoById('settings-workspace-blueprint')).toBeUndefined();
		expect(getPetPlaygroundDemoById('pet-action-review')).toBeUndefined();
		expect(getPetPlaygroundDemoById('pet-console-toast-feedback')).toBeUndefined();
		expect(getPetPlaygroundDemoById('action-group-card-refactor')).toBeUndefined();
		expect(getPetPlaygroundDemoById('pet-applied-actions')).toBeUndefined();
		expect(getPetPlaygroundDemoById('design-drafts-comparison')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-drill-in')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-side-slide')).toBeUndefined();
	});
});
