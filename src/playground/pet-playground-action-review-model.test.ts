import { describe, expect, it } from 'vitest';

import {
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_ACTION_REVIEW_BASE_SLOTS,
	PET_ACTION_REVIEW_DEFINITIONS,
} from './pet-playground-action-review-model';

function getActionLabel(actionId: string): string | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId)?.label;
}

	describe('PET_ACTION_REVIEW_DEFINITIONS', () => {
		it('uses the latest requested labels for renamed actions', () => {
			expect(getActionLabel('stretch-pop')).toBe('跳一跳');
			expect(getActionLabel('peek-out')).toBe('快乐摇摆');
			expect(getActionLabel('double-take')).toBe('嘿！');
			expect(getActionLabel('panic-shake')).toBe('害羞抖动');
		});

	it('keeps the canonical idle action on the base idle motion with sway-and-bob breathing presets', () => {
		const softBreath = PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === 'soft-breath');

		expect(softBreath).toMatchObject({
			englishName: 'soft breath',
			baseSlot: 'idle',
			effectPresets: ['translate-y-bob', 'micro-tilt'],
		});
	});

	it('exposes centralized bilingual semantics for base slots and motion presets', () => {
		expect(PET_ACTION_REVIEW_BASE_SLOTS.idle).toMatchObject({
			label: '待机',
			englishName: 'Idle',
		});
		expect(PET_ACTION_EFFECT_PRESET_SEMANTICS['peek-hide-reveal']).toMatchObject({
			id: 'peek-hide-reveal',
			label: '探头显隐',
			englishName: 'Peek-hide reveal',
		});
		expect(PET_ACTION_EFFECT_PRESET_SEMANTICS['alert-pop']).toMatchObject({
			id: 'alert-pop',
			label: '警觉弹起',
			englishName: 'Alert pop',
		});
	});

	it('exposes a canonical flat action-item list that includes the idle system baseline item', () => {
		const idleSystemItem = PET_ACTION_REVIEW_CANONICAL_ITEMS.find((item) => item.id === 'idle-baseline');
		const softBreath = PET_ACTION_REVIEW_CANONICAL_ITEMS.find((item) => item.id === 'soft-breath');

		expect(idleSystemItem).toMatchObject({
			id: 'idle-baseline',
			label: '默认待机',
			baseSlot: 'idle',
			role: 'system-baseline',
			deletable: false,
			isFallbackAnchor: true,
		});
		expect(softBreath).toMatchObject({
			id: 'soft-breath',
			role: 'action-template',
			baseSlot: 'idle',
		});
	});
	});
