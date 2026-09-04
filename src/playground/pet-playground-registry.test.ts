import { describe, expect, it } from 'vitest';
import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

describe('pet-playground-registry', () => {
	it('exports playground demos with the gallery detail demo as the stable default', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(8);
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('gallery-image-detail-window');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById('starter-counter')).toBeUndefined();
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('图库图片详情窗');
		expect(getPetPlaygroundDemoById('gallery-image-detail-window')?.label).toBe(
			'图库图片详情窗',
		);
		expect(getPetPlaygroundDemoById('ui-governance')?.label).toBe('UI 治理');
		expect(getPetPlaygroundDemoById('console-blueprint')?.label).toBe('控制台蓝图');
		expect(getPetPlaygroundDemoById('lab-blueprint')?.label).toBe('Lab 蓝图');
		expect(getPetPlaygroundDemoById('workspace-blueprint')).toBeUndefined();
		expect(getPetPlaygroundDemoById('conversation-workspace-blueprint')?.label).toBe('聊天工作区蓝图');
		expect(getPetPlaygroundDemoById('settings-workspace-blueprint')?.label).toBe('设置工作区蓝图');
		expect(getPetPlaygroundDemoById('pet-action-review')?.label).toBe('桌宠动作开发控制台');
		expect(getPetPlaygroundDemoById('action-orchestration-workflow')?.label).toBe('动作编排工作流');
		expect(getPetPlaygroundDemoById('pet-console-toast-feedback')).toBeUndefined();
		expect(getPetPlaygroundDemoById('action-group-card-refactor')).toBeUndefined();
		expect(getPetPlaygroundDemoById('pet-applied-actions')).toBeUndefined();
		expect(getPetPlaygroundDemoById('design-drafts-comparison')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-drill-in')).toBeUndefined();
		expect(getPetPlaygroundDemoById('control-panel-image-picker-side-slide')).toBeUndefined();
	});
});
