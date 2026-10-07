import { describe, expect, it } from 'vitest';
import {
	assemblePetSkillAutoMetadataSection,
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
		invocation: 'explicit',
		fingerprint: 'a'.repeat(64),
		body: 'Workflow steps for banana generation.',
		bodyTruncated: false,
		...overrides,
	};
}

function snapshot(skills: PetChatSkillSnapshotSkill[]): PetChatSkillsSnapshot {
	return { format: 'z-pet-skills-chat-snapshot', version: 1, skills };
}

describe('assemblePetSkillAutoMetadataSection', () => {
	it('lists only auto skills inside the declared boundaries', () => {
		const assembly = assemblePetSkillAutoMetadataSection(snapshot([
			skill({ skillId: 'global:agents/x', name: 'x', invocation: 'auto', description: 'Auto skill.' }),
			skill({ invocation: 'explicit' }),
		]));
		expect(assembly).toBeDefined();
		expect(assembly!.systemPromptSection).toContain('BEGIN Z-PET SKILL INDEX');
		expect(assembly!.systemPromptSection).toContain('- x: Auto skill.');
		expect(assembly!.systemPromptSection).not.toContain('banana-image-gen');
		expect(assembly!.trace.skillCount).toBe(1);
		expect(assembly!.trace.truncatedCount).toBe(0);
	});

	it('routes a project question through on-demand tools without injecting the guide body', () => {
		const assembly = assemblePetSkillAutoMetadataSection(snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide', invocation: 'auto',
				description: 'Explain missing skills and local data.', body: 'Private guide body sentinel.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- zpet-guide: Explain missing skills and local data.');
		expect(assembly!.systemPromptSection).toContain('skills_list');
		expect(assembly!.systemPromptSection).toContain('skills_load');
		expect(assembly!.systemPromptSection).toContain('The user does not need to type a $name token.');
		expect(assembly!.systemPromptSection).not.toContain('Private guide body sentinel.');
	});

	it('returns undefined without auto skills', () => {
		expect(assemblePetSkillAutoMetadataSection(snapshot([skill()]))).toBeUndefined();
		expect(assemblePetSkillAutoMetadataSection(snapshot([]))).toBeUndefined();
	});

	it('caps the listed skills and reports the overflow', () => {
		const autos = Array.from({ length: PET_SKILL_LIMITS.autoMetadataMaxSkills + 3 }, (_unused, index) =>
			skill({ skillId: `import/s${index}`, name: `s${index}`, invocation: 'auto' }));
		const assembly = assemblePetSkillAutoMetadataSection(snapshot(autos));
		expect(assembly!.trace.skillCount).toBe(PET_SKILL_LIMITS.autoMetadataMaxSkills + 3);
		expect(assembly!.trace.truncatedCount).toBe(3);
		expect(assembly!.systemPromptSection.match(/^- s\d+:/gmu)).toHaveLength(PET_SKILL_LIMITS.autoMetadataMaxSkills);
	});
});

describe('explicit invocation', () => {
	it('extracts unique $name tokens', () => {
		expect(findPetSkillInvocationTokens('use $banana-image-gen and $banana-image-gen again')).toEqual(['banana-image-gen']);
		expect(findPetSkillInvocationTokens('no tokens here')).toEqual([]);
		expect(findPetSkillInvocationTokens('$0kay and $-nope')).toEqual(['0kay']);
	});

	it('resolves enabled skills by exact name and ignores disabled ones', () => {
		const snap = snapshot([
			skill(),
			skill({ skillId: 'import/other', name: 'other', invocation: 'off' }),
		]);
		const match = resolvePetSkillInvocation('please use $banana-image-gen', snap);
		expect(match?.skill.skillId).toBe('import/banana-image-gen');
		const disabled = resolvePetSkillInvocation('please use $other', snap);
		expect(disabled).toBeUndefined();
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
			invocation: 'explicit',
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
