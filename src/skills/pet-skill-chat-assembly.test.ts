import { describe, expect, it } from 'vitest';
import {
	assemblePetSkillMetadataSection,
} from './pet-skill-chat-assembly';
import { PET_SKILL_LIMITS, type PetChatSkillsSnapshot, type PetChatSkillSnapshotSkill } from './pet-skill-contract';

function skill(overrides: Partial<PetChatSkillSnapshotSkill> = {}): PetChatSkillSnapshotSkill {
	return {
		skillId: 'import/example-image-gen',
		name: 'example-image-gen',
		description: 'Generate images through the local platform.',
		fingerprint: 'a'.repeat(64),
		...overrides,
	};
}

function snapshot(skills: PetChatSkillSnapshotSkill[]): PetChatSkillsSnapshot {
	return { format: 'z-pet-skills-chat-snapshot', version: 1, skills };
}

/**
 * Reproduces the index-size regression with 39 ready external Skills and
 * descriptions up to 845 characters.
 */
const MEASURED_SCALE_SOURCE_ORDER = [
	'archive-download',
	'asset-library',
	'backup-verify',
	'deployment-review',
	'mail-draft',
];
const MEASURED_SCALE_DESCRIPTION_CHARS = [845, 273, 60, 420, 150, 90, 300, 115];

function measuredScaleSample(): PetChatSkillSnapshotSkill[] {
	return Array.from({ length: 39 }, (_unused, index) => {
		// The selected rows appear after the previous eight-row cutoff.
		const named = MEASURED_SCALE_SOURCE_ORDER[index - 24];
		const name = named ?? `workflow-${String(index + 1).padStart(2, '0')}`;
		const target = MEASURED_SCALE_DESCRIPTION_CHARS[index % MEASURED_SCALE_DESCRIPTION_CHARS.length];
		return skill({
			skillId: `global:agents/${name}`,
			name,
			description: `${name} workflow. `.padEnd(target, '.'),
		});
	});
}

describe('assemblePetSkillMetadataSection', () => {
	it('lists all visible skills inside the declared boundaries', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'global:agents/x', name: 'x', description: 'Auto skill.' }),
			skill(),
		]));
		expect(assembly).toBeDefined();
		expect(assembly!.systemPromptSection).toContain('BEGIN Z-PET SKILL INDEX');
		expect(assembly!.systemPromptSection).toContain('- global:agents/x: Auto skill.');
		expect(assembly!.systemPromptSection).toContain('example-image-gen');
		expect(assembly!.trace.skillCount).toBe(2);
		expect(assembly!.trace.truncatedCount).toBe(0);
	});

	it('routes a project question through on-demand tools without injecting the guide body', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide',
				description: 'Explain missing skills and local data.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- builtin/zpet-guide: Explain missing skills and local data.');
		expect(assembly!.systemPromptSection).toContain('skills_list');
		expect(assembly!.systemPromptSection).toContain('skills_load');
		expect(assembly!.systemPromptSection).toContain('Choose a relevant workflow from the user’s request.');
		expect(assembly!.systemPromptSection).not.toContain('Private guide body sentinel.');
	});

	it('returns undefined without visible skills', () => {
		expect(assemblePetSkillMetadataSection(snapshot([]))).toBeUndefined();
	});

	it('caps the listed skills and reports the overflow', () => {
		const skills = Array.from({ length: PET_SKILL_LIMITS.metadataMaxSkills + 3 }, (_unused, index) =>
			skill({ skillId: `import/s${index}`, name: `s${index}` }));
		const assembly = assemblePetSkillMetadataSection(snapshot(skills));
		expect(assembly!.trace.skillCount).toBe(PET_SKILL_LIMITS.metadataMaxSkills + 3);
		expect(assembly!.trace.truncatedCount).toBe(3);
		expect(assembly!.systemPromptSection.match(/^- import\/s\d+:/gmu)).toHaveLength(PET_SKILL_LIMITS.metadataMaxSkills);
	});

	it('compresses each index line to the per-skill description budget', () => {
		const description = 'd'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars + 500);
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'import/long-description', name: 'long-description', description }),
		]));
		expect(assembly!.systemPromptSection).toContain(
			`- import/long-description: ${'d'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars)}`,
		);
		// The stored metadata budget is a separate, larger boundary.
		expect(PET_SKILL_LIMITS.descriptionMaxLength).toBeGreaterThan(PET_SKILL_LIMITS.metadataDescriptionMaxChars);
	});

	it('keeps a workflow with an empty description listed instead of skipping it', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'import/silent', name: 'silent', description: '' }),
			skill({ skillId: 'import/next', name: 'next', description: 'Next workflow.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- import/silent\n');
		expect(assembly!.systemPromptSection).toContain('- import/next: Next workflow.');
	});

	it('routes daily and operations workflows at the measured scale', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot(measuredScaleSample()));
		const listed = assembly!.systemPromptSection.match(/^- global:agents\/[^:]+:/gmu) ?? [];
		// The old 8-row cap exposed only the alphabetically-first cluster.
		expect(listed.length).toBeGreaterThan(8);
		expect(assembly!.trace.skillCount).toBe(39);
		expect(assembly!.trace.truncatedCount).toBe(39 - listed.length);
		expect(assembly!.trace.injectedChars).toBeLessThanOrEqual(PET_SKILL_LIMITS.metadataMaxChars);
		for (const name of MEASURED_SCALE_SOURCE_ORDER) {
			expect(assembly!.systemPromptSection).toContain(`- global:agents/${name}: `);
		}
	});

	it('reserves every ID before sharing description space', () => {
		const skills = Array.from({ length: PET_SKILL_LIMITS.metadataMaxSkills }, (_unused, index) =>
			skill({
				skillId: `import/full-${String(index).padStart(2, '0')}`,
				name: `full-${String(index).padStart(2, '0')}`,
				description: 'f'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars),
			}));
		const assembly = assemblePetSkillMetadataSection(snapshot(skills));
		const listed = assembly!.systemPromptSection.match(/^- import\/full-\d+:/gmu) ?? [];
		expect(assembly!.trace.injectedChars).toBeLessThanOrEqual(PET_SKILL_LIMITS.metadataMaxChars);
		expect(listed).toHaveLength(PET_SKILL_LIMITS.metadataMaxSkills);
		expect(assembly!.trace.truncatedCount).toBe(PET_SKILL_LIMITS.metadataMaxSkills - listed.length);
	});
});
