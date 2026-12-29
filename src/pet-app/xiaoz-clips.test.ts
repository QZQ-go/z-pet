import { describe, expect, it } from 'vitest';
import { BUILT_IN_ASSET_REGISTRY, DEFAULT_SYSTEM_ASSET_IDS } from '../asset-store/pet-asset-registry';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { getActiveSuite } from '../state/pet-preferences-service-state';
import { createPetRuntimeProjectionFromPreferences } from './runtime-projection';
import { getXiaozClips } from './xiaoz-clips';

describe('desktop Xiao Z clips', () => {
	const defaults = createDefaultPetPreferences();
	const suite = getActiveSuite(defaults);
	const idle = BUILT_IN_ASSET_REGISTRY[DEFAULT_SYSTEM_ASSET_IDS.idle].src;

	it('resolves the three built-in clips and their page and mask URLs in playback order', () => {
		const projection = createPetRuntimeProjectionFromPreferences(defaults);
		const source = getXiaozClips(suite, idle, projection);
		expect(source?.clips.map(clip => clip.id)).toEqual(['sleep', 'ice', 'stretch']);
		// The ice clip ends on the cold shiver after 90 frames; the others return to the idle pose after 120.
		expect(source?.clips.map(clip => clip.pages.length)).toEqual([20, 15, 20]);
		for (const clip of source!.clips) {
			expect(clip.pages.every(Boolean)).toBe(true);
			expect(clip.hitUrl).toBeTruthy();
		}
	});

	it('leaves imported pets, changed poses, curated pools and disabled activities alone', () => {
		const projection = createPetRuntimeProjectionFromPreferences(defaults);
		expect(getXiaozClips({ ...suite, provenance: { type: 'imported' } }, idle, projection)).toBeUndefined();
		expect(getXiaozClips(suite, '/custom.webp', projection)).toBeUndefined();
		const binding = projection.triggerBindings['scheduler.free-activity']!;
		projection.triggerBindings['scheduler.free-activity'] = { ...binding, poolActionGroupIds: ['rest-phone'] };
		expect(getXiaozClips(suite, idle, projection)).toBeUndefined();
		projection.triggerBindings['scheduler.free-activity'] = null;
		expect(getXiaozClips(suite, idle, projection)).toBeUndefined();
		projection.triggerBindings['scheduler.free-activity'] = binding;
		const ice = projection.runtimeFreeActivityActionGroups.find(group => group.id === 'rest-popsicle')!;
		ice.materialPool.enabledMaterials = [];
		expect(getXiaozClips(suite, idle, projection)).toBeUndefined();
	});
});
