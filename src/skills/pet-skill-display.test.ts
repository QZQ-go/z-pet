import { describe, expect, it } from 'vitest';
import { resolvePetSkillDisplay } from './pet-skill-display';
import type { PetSkillDescriptor } from './pet-skill-contract';

function descriptor(overrides: Partial<PetSkillDescriptor> = {}): PetSkillDescriptor {
	return {
		skillId: 'builtin/zpet-character-production',
		name: 'zpet-character-production',
		description: 'Design, make and maintain a desktop pet.',
		sourceKind: 'builtin',
		sourceLabel: 'builtin',
		directoryPath: '/app/skills/zpet-character-production',
		fingerprint: 'a'.repeat(64),
		entryBytes: 100,
		updatedAt: 1,
		hasScripts: false,
		unknownFrontmatter: {},
		...overrides,
	};
}

describe('resolvePetSkillDisplay', () => {
	it('uses localized name and description independently', () => {
		const display = resolvePetSkillDisplay(descriptor({
			unknownFrontmatter: {
				'x-zpet-display-name-zh-CN': '制作桌宠',
				'x-zpet-display-description-zh-CN': '从参考图生成桌宠。',
			},
		}));

		expect(display).toEqual({
			name: '制作桌宠',
			description: '从参考图生成桌宠。',
			isLocalized: true,
		});
	});

	it('falls back to canonical copy when localized metadata is absent or blank', () => {
		const display = resolvePetSkillDisplay(descriptor({
			unknownFrontmatter: {
				'x-zpet-display-name-zh-CN': '  ',
			},
		}));

		expect(display).toEqual({
			name: 'zpet-character-production',
			description: 'Design, make and maintain a desktop pet.',
			isLocalized: false,
		});
	});

	it('keeps the two bundled entry names canonical while showing routed Chinese metadata', () => {
		expect(resolvePetSkillDisplay(descriptor({
			skillId: 'builtin/zpet-guide',
			name: 'zpet-guide',
			description: 'Route z-pet operations and references.',
			unknownFrontmatter: {
				'x-zpet-display-name-zh-CN': 'z-pet 使用指南',
				'x-zpet-display-description-zh-CN': '按需查找操作、数据和历史资料。',
			},
		}))).toEqual({
			name: 'z-pet 使用指南',
			description: '按需查找操作、数据和历史资料。',
			isLocalized: true,
		});
	});
});
