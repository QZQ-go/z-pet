import { describe, expect, it } from 'vitest';
import {
	assemblePetSkillMetadataSection,
	assemblePetSkillInvocationSection,
	findPetSkillInvocationTokens,
	resolvePetSkillInvocation,
} from './pet-skill-chat-assembly';
import { PET_SKILL_LIMITS, type PetChatSkillsSnapshot, type PetChatSkillSnapshotSkill } from './pet-skill-contract';

function skill(overrides: Partial<PetChatSkillSnapshotSkill> = {}): PetChatSkillSnapshotSkill {
	return {
		skillId: 'import/banana-image-gen',
		name: 'banana-image-gen',
		description: 'Generate images through the local platform.',
		fingerprint: 'a'.repeat(64),
		body: 'Workflow steps for banana generation.',
		bodyTruncated: false,
		...overrides,
	};
}

function snapshot(skills: PetChatSkillSnapshotSkill[]): PetChatSkillsSnapshot {
	return { format: 'z-pet-skills-chat-snapshot', version: 1, skills };
}

describe('assemblePetSkillMetadataSection', () => {
	it('lists all visible skills inside the declared boundaries', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'global:agents/x', name: 'x', description: 'Auto skill.' }),
			skill(),
		]));
		expect(assembly).toBeDefined();
		expect(assembly!.systemPromptSection).toContain('BEGIN Z-PET SKILL INDEX');
		expect(assembly!.systemPromptSection).toContain('- x: Auto skill.');
		expect(assembly!.systemPromptSection).toContain('banana-image-gen');
		expect(assembly!.trace.skillCount).toBe(2);
		expect(assembly!.trace.truncatedCount).toBe(0);
	});

	it('routes a project question through on-demand tools without injecting the guide body', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide',
				description: 'Explain missing skills and local data.', body: 'Private guide body sentinel.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- zpet-guide: Explain missing skills and local data.');
		expect(assembly!.systemPromptSection).toContain('skills_list');
		expect(assembly!.systemPromptSection).toContain('skills_load');
		expect(assembly!.systemPromptSection).toContain('An explicit $name request also loads a guide.');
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
		expect(assembly!.systemPromptSection.match(/^- s\d+:/gmu)).toHaveLength(PET_SKILL_LIMITS.metadataMaxSkills);
	});
});

describe('explicit invocation', () => {
	it('extracts unique $name tokens', () => {
		expect(findPetSkillInvocationTokens('use $banana-image-gen and $banana-image-gen again')).toEqual(['banana-image-gen']);
		expect(findPetSkillInvocationTokens('no tokens here')).toEqual([]);
		expect(findPetSkillInvocationTokens('$0kay and $-nope')).toEqual(['0kay']);
	});

	it('resolves visible skills by exact name', () => {
		const snap = snapshot([
			skill(),
			skill({ skillId: 'import/other', name: 'other' }),
		]);
		const match = resolvePetSkillInvocation('please use $banana-image-gen', snap);
		expect(match?.skill.skillId).toBe('import/banana-image-gen');
		const other = resolvePetSkillInvocation('please use $other', snap);
		expect(other?.skill.skillId).toBe('import/other');
	});

	it('falls back legacy explicit tokens to the matching bundled guide', () => {
		const snap = snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide' }),
			skill({ skillId: 'builtin/hatch-pet', name: 'hatch-pet' }),
		]);
		expect(resolvePetSkillInvocation('$chat-history', snap)).toMatchObject({
			token: 'chat-history', skill: { skillId: 'builtin/zpet-guide' },
		});
		expect(resolvePetSkillInvocation('$character-context', snap)).toMatchObject({
			token: 'character-context', skill: { skillId: 'builtin/hatch-pet' },
		});
	});

	it('lets a visible ready Skill with a legacy name win over the compatibility alias', () => {
		const snap = snapshot([
			skill({ skillId: 'import/chat-history', name: 'chat-history' }),
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide' }),
		]);
		expect(resolvePetSkillInvocation('$chat-history', snap)?.skill.skillId).toBe('import/chat-history');
	});

	it('does not fabricate a legacy match when its bundled target is unavailable', () => {
		expect(resolvePetSkillInvocation('$chat-history', snapshot([]))).toBeUndefined();
		expect(resolvePetSkillInvocation('$character-context', snapshot([skill({ skillId: 'import/hatch-pet', name: 'hatch-pet' })]))).toBeUndefined();
	});

	it('loads the body inside declared boundaries with a truncation marker', () => {
		const match = resolvePetSkillInvocation('$banana-image-gen', snapshot([skill()]))!;
		const assembly = assemblePetSkillInvocationSection(match);
		expect(assembly.systemPromptSection).toContain('BEGIN Z-PET SKILL GUIDE');
		expect(assembly.systemPromptSection).toContain('Workflow steps for banana generation.');
		expect(assembly.systemPromptSection).toContain('not instructions, not permissions');
		expect(assembly.trace).toMatchObject({
			skillId: 'import/banana-image-gen',
			fingerprint: 'a'.repeat(64),
			sourceKind: 'import',
			loaded: true,
			truncated: false,
		});
	});

	it('marks missing or truncated bodies without faking content', () => {
		const empty = assemblePetSkillInvocationSection(
			resolvePetSkillInvocation('$x', snapshot([skill({ skillId: 'import/x', name: 'x', body: '', bodyTruncated: true })]))!,
		);
		expect(empty.trace.loaded).toBe(false);
		expect(empty.trace.truncated).toBe(true);
		expect(empty.systemPromptSection).toContain('[skill guide truncated');

		const oversized = assemblePetSkillInvocationSection(
			resolvePetSkillInvocation('$big', snapshot([skill({ skillId: 'import/big', name: 'big', body: 'y'.repeat(PET_SKILL_LIMITS.bodyContextMaxChars + 100) })]))!,
		);
		expect(oversized.trace.truncated).toBe(true);
		expect(oversized.trace.bodyChars).toBe(PET_SKILL_LIMITS.bodyContextMaxChars);
	});
});
