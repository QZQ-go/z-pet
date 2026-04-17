import { describe, expect, it } from 'vitest';
import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

describe('pet-playground-registry', () => {
	it('exports the starter demo plus the merged gallery detail demo with a stable default id', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(2);
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('starter-counter');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('Starter Counter');
		expect(getPetPlaygroundDemoById('gallery-image-detail-window')?.label).toBe(
			'Gallery Detail Window',
		);
	});
});
