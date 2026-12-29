import { BUILT_IN_ASSET_REGISTRY, DEFAULT_SYSTEM_ASSET_IDS } from '../asset-store/pet-asset-registry';
import type { PetActivityClip } from '../runtime/pet-clip-player';
import type { PetRuntimeProjection } from '../runtime/pet-runtime-projection';
import type { PetSuite } from '../suite/pet-suite-model';
import { isTemplateSeededSuite } from '../suite/pet-suite-policy';

// Vite emits URLs only. The desktop player reads the selected clip on demand.
const urls = import.meta.glob<string>('../assets/motion/*/*', {
	eager: true, query: '?url', import: 'default',
});

function clip(id: string, poseSrc?: string, pages = 20, flipOut = false): PetActivityClip {
	const base = `../assets/motion/${id}/`;
	return {
		id, poseSrc, flipOut, width: 458, height: 612,
		hitUrl: urls[base + 'hit.bin'],
		pages: Array.from({ length: pages }, (_, page) =>
			urls[base + `pet-${String(page).padStart(2, '0')}.webp`]),
	};
}

const popsicleSrc = BUILT_IN_ASSET_REGISTRY['default-pet/rest-popsicle'].src;
const phoneSrc = BUILT_IN_ASSET_REGISTRY['default-pet/rest-phone'].src;
const clips = [
	clip('sleep'),
	// Ends on the cold shiver and flips back; it does not return to the holding pose.
	clip('ice', popsicleSrc, 15),
	clip('stretch'),
	clip('look'),
	// Ends hugging the phone and flips back; it does not return to the sitting pose.
	clip('phone', phoneSrc),
	// Starts on the idle pose and ends sitting on the floor; the card flips back from that frame.
	clip('butterfly', undefined, 40, true),
];

export function getXiaozClips(suite: PetSuite, idleSrc: string, projection: PetRuntimeProjection) {
	const idle = suite.appearanceRefs.idle;
	if (!isTemplateSeededSuite(suite) || idle?.type !== 'system' || idle.assetId !== DEFAULT_SYSTEM_ASSET_IDS.idle
		|| idleSrc !== BUILT_IN_ASSET_REGISTRY[idle.assetId].src) return;

	// Leave explicitly curated activity pools alone, including disabled routes.
	const defaults = ['rest-phone', 'rest-tiptoe', 'rest-popsicle'];
	const poolIds = projection.triggerBindings['scheduler.free-activity']?.poolActionGroupIds;
	if (poolIds?.length !== defaults.length || !defaults.every(id => poolIds.includes(id))) return;
	const ice = projection.runtimeFreeActivityActionGroups.find(group => group.id === 'rest-popsicle');
	if (!ice?.materialPool.enabledMaterials.some(material => material.src === popsicleSrc)) return;
	const phone = projection.runtimeFreeActivityActionGroups.find(group => group.id === 'rest-phone');
	if (!phone?.materialPool.enabledMaterials.some(material => material.src === phoneSrc)) return;
	return { suiteId: suite.id, clips };
}
