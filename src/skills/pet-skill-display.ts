import type { PetSkillDescriptor } from './pet-skill-contract';

export const PET_SKILL_DISPLAY_LOCALE = 'zh-CN';

export interface PetSkillDisplayCopy {
	name: string;
	description: string;
	isLocalized: boolean;
}

/**
 * Resolve user-facing copy without changing the canonical Skill identity or
 * description used by the assistant runtime. Skill authors can opt in with
 * `x-zpet-display-name-<locale>` and `x-zpet-display-description-<locale>`
 * frontmatter fields; missing fields fall back independently to English.
 */
export function resolvePetSkillDisplay(
	descriptor: PetSkillDescriptor,
	locale = PET_SKILL_DISPLAY_LOCALE,
): PetSkillDisplayCopy {
	const name = readLocalizedField(descriptor, 'name', locale) ?? descriptor.name;
	const description = readLocalizedField(descriptor, 'description', locale) ?? descriptor.description;

	return {
		name,
		description,
		isLocalized: name !== descriptor.name || description !== descriptor.description,
	};
}

function readLocalizedField(
	descriptor: PetSkillDescriptor,
	field: 'name' | 'description',
	locale: string,
): string | undefined {
	const normalizedLocale = locale.trim();
	if (!normalizedLocale) return undefined;
	const value = descriptor.unknownFrontmatter[`x-zpet-display-${field}-${normalizedLocale}`];
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}
