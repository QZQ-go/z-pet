import { describe, expect, it } from 'vitest';
import frontmatterFixtureShape from '../../contracts/skill-frontmatter-parity.v1.json';
import frontmatterFixtureText from '../../contracts/skill-frontmatter-parity.v1.json?raw';
const frontmatterFixture: typeof frontmatterFixtureShape = JSON.parse(frontmatterFixtureText);
import {
	clonePetChatSkillsSnapshot,
	clonePetSkillRegistrySnapshot,
	isPetSkillNameCandidate,
	parsePetSkillFrontmatter,
	PET_SKILL_LIMITS,
	sanitizePetChatSkillsSnapshot,
	sanitizePetSkillImportMode,
	sanitizePetSkillRegistrySnapshot,
} from './pet-skill-contract';

function validDescriptor(overrides: Record<string, unknown> = {}) {
	return {
		skillId: 'import/example-image-gen',
		name: 'example-image-gen',
		description: 'Generate images through the local platform.',
		sourceKind: 'import',
		sourceLabel: 'import',
		directoryPath: '/Users/demo/.agents/skills/example-image-gen',
		fingerprint: 'a'.repeat(64),
		entryBytes: 1234,
		updatedAt: 1_760_000_000_000,
		hasScripts: true,
		unknownFrontmatter: { 'allowed-tools': 'Read, Bash' },
		...overrides,
	};
}

function validRegistrySnapshot(overrides: Record<string, unknown> = {}) {
	return {
		format: 'z-pet-skills-registry',
		version: 1,
		policy: { externalDiscovery: false },
		sources: [
			{ sourceId: 'builtin', label: 'builtin', kind: 'builtin', path: '', enabled: true, state: 'ready' },
		],
		skills: [
			{ descriptor: validDescriptor(), diagnostic: 'ready' },
		],
		imports: [
			{
				skillId: 'import/example-image-gen',
				name: 'example-image-gen',
				originPath: '/Users/demo/.agents/skills/example-image-gen',
				mode: 'copy',
				importedAt: 1_760_000_000_000,
			},
		],
		scannedAt: 1_760_000_000_000,
		...overrides,
	};
}

describe('parsePetSkillFrontmatter', () => {
	for (const entry of frontmatterFixture.cases) {
		it(`shared v1 fixture: ${entry.id}`, () => {
			const repeated = entry.repeatDescription;
			const description = repeated?.text.repeat(repeated.count);
			const markdown = description ? `---\nname: skill\ndescription: ${description}\n---` : entry.markdown;
			const expected = entry.expectedRepeat ? { name: 'skill', description, unknown: {} } : entry.expected;
			expect(parsePetSkillFrontmatter(markdown)).toEqual(expected);
		});
	}
	it('parses the common name/description subset', () => {
		const parsed = parsePetSkillFrontmatter('---\nname: banana\ndescription: "Grow bananas."\n---\n# Body\n');
		expect(parsed.name).toBe('banana');
		expect(parsed.description).toBe('Grow bananas.');
		expect(parsed.unknown).toEqual({});
	});

	it('preserves unknown flat fields verbatim and drops known-but-invalid values', () => {
		const parsed = parsePetSkillFrontmatter(
			'---\nname: banana\nallowed-tools: Read, Bash\nmetadata-x: plain\nname: second-name\n---\nbody',
		);
		expect(parsed.name).toBe('banana');
		expect(parsed.unknown).toEqual({ 'allowed-tools': 'Read, Bash', 'metadata-x': 'plain' });
	});

	it('rejects invalid names and over-long descriptions instead of clamping', () => {
		const parsed = parsePetSkillFrontmatter(
			`---\nname: "not a name!"\ndescription: ${'x'.repeat(PET_SKILL_LIMITS.descriptionMaxLength + 1)}\n---\n`,
		);
		expect(parsed.name).toBeUndefined();
		expect(parsed.description).toBeUndefined();
	});

	it('returns empty metadata when the block is unterminated', () => {
		const parsed = parsePetSkillFrontmatter('---\nname: banana\ndescription: dangling');
		expect(parsed.name).toBeUndefined();
		expect(parsed.unknown).toEqual({});
	});

	it('returns empty metadata when no frontmatter exists', () => {
		expect(parsePetSkillFrontmatter('# Just a doc\n')).toEqual({ unknown: {} });
	});

	it('keeps quoted whitespace and ignores indented nested keys', () => {
		const parsed = parsePetSkillFrontmatter('---\r\nname: skill\r\ndescription: "  padded  "\r\n  nested: ignored\r\n---\r\n');
		expect(parsed.description).toBe('  padded  ');
		expect(parsed.unknown).toEqual({});
	});

	it('caps the preserved unknown field count', () => {
		const lines = Array.from({ length: PET_SKILL_LIMITS.unknownFieldMaxCount + 5 }, (_unused, index) => `f${index}: v${index}`);
		const parsed = parsePetSkillFrontmatter(`---\n${lines.join('\n')}\n---\n`);
		expect(Object.keys(parsed.unknown)).toHaveLength(PET_SKILL_LIMITS.unknownFieldMaxCount);
	});
});

describe('name / enum sanitizers', () => {
	it('accepts invocable names only', () => {
		expect(isPetSkillNameCandidate('example-image-gen')).toBe(true);
		expect(isPetSkillNameCandidate('Banana_2')).toBe(true);
		expect(isPetSkillNameCandidate('-nope')).toBe(false);
		expect(isPetSkillNameCandidate('no.pe')).toBe(false);
		expect(isPetSkillNameCandidate('')).toBe(false);
		expect(isPetSkillNameCandidate('x'.repeat(PET_SKILL_LIMITS.nameMaxLength + 1))).toBe(false);
	});

	it('validates import modes', () => {
		expect(sanitizePetSkillImportMode('symlink')).toBe('symlink');
		expect(sanitizePetSkillImportMode('link')).toBeUndefined();
	});
});

describe('sanitizePetSkillRegistrySnapshot', () => {
	it('accepts a complete snapshot and clones defensively', () => {
		const snapshot = sanitizePetSkillRegistrySnapshot(validRegistrySnapshot());
		expect(snapshot?.skills).toHaveLength(1);
		expect(snapshot?.policy.externalDiscovery).toBe(false);
		const clone = clonePetSkillRegistrySnapshot(snapshot!);
		expect(clone).toEqual(snapshot);
		expect(clone.skills[0].descriptor).not.toBe(snapshot!.skills[0].descriptor);
	});

	it('drops malformed rows without failing the whole snapshot', () => {
		const snapshot = sanitizePetSkillRegistrySnapshot(validRegistrySnapshot({
			skills: [
				{ descriptor: validDescriptor(), diagnostic: 'ready' },
				{ descriptor: validDescriptor({ fingerprint: 'zz' }), diagnostic: 'ready' },
				{ descriptor: validDescriptor({ skillId: 'global:agents/x?bad' }), diagnostic: 'ready' },
				{ descriptor: validDescriptor({ skillId: 'x'.repeat(193) }), diagnostic: 'ready' },
				{ descriptor: validDescriptor(), diagnostic: 'nonsense' },
			],
			sources: [
				{ sourceId: 'global:agents', label: 'agents', kind: 'global', path: '/x', enabled: false, state: 'disabled' },
				{ sourceId: '', label: 'broken', kind: 'global', path: '/x', enabled: true, state: 'ready' },
			],
		}));
		expect(snapshot?.skills).toHaveLength(1);
		expect(snapshot?.sources).toHaveLength(1);
		expect(snapshot?.sources[0].sourceId).toBe('global:agents');
	});

	it('rejects unknown formats and versions', () => {
		expect(sanitizePetSkillRegistrySnapshot(validRegistrySnapshot({ format: 'other' }))).toBeUndefined();
		expect(sanitizePetSkillRegistrySnapshot(validRegistrySnapshot({ version: 2 }))).toBeUndefined();
		expect(sanitizePetSkillRegistrySnapshot(null)).toBeUndefined();
	});

	it('rejects snapshots without a boolean policy', () => {
		expect(sanitizePetSkillRegistrySnapshot(validRegistrySnapshot({ policy: {} }))).toBeUndefined();
	});
});

describe('sanitizePetChatSkillsSnapshot', () => {
	function chatSkill(overrides: Record<string, unknown> = {}) {
		return {
			skillId: 'import/example-image-gen',
			name: 'example-image-gen',
			description: 'Generate images.',
			fingerprint: 'b'.repeat(64),
			body: '---\nname: example-image-gen\n---\nWorkflow body',
			bodyTruncated: false,
			...overrides,
		};
	}

	it('accepts visible skills and clones flatly', () => {
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			skills: [chatSkill(), chatSkill({ skillId: 'builtin/zpet-character-production', name: 'zpet-character-production' })],
		});
		expect(snapshot?.skills).toHaveLength(2);
		const clone = clonePetChatSkillsSnapshot(snapshot!);
		expect(clone).toEqual(snapshot);
		expect(clone.skills[0]).not.toBe(snapshot!.skills[0]);
	});

	it('keeps all visible skills in model context', () => {
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			skills: [chatSkill(), chatSkill({ skillId: 'import/other', name: 'other' })],
		});
		expect(snapshot?.skills).toHaveLength(2);
	});

	it('accepts metadata-only rows and drops an invalid fingerprint', () => {
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			skills: [
				chatSkill({ fingerprint: 'nope' }),
				chatSkill({ body: undefined }),
				chatSkill({ bodyTruncated: 'yes' }),
			],
		});
		expect(snapshot?.skills).toHaveLength(2);
		expect(snapshot?.skills.every((entry) => entry.body === undefined)).toBe(true);
	});

	it('keeps entries beyond the automatic index cap for explicit selection', () => {
		const rows = Array.from({ length: PET_SKILL_LIMITS.metadataMaxSkills + 4 }, (_unused, index) =>
			chatSkill({ skillId: `import/s${index}`, name: `s${index}` }));
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			skills: rows,
		});
		expect(snapshot?.skills).toHaveLength(rows.length);
	});

	it('caps chat bodies by UTF-8 bytes and reports sanitizer truncation', () => {
		const body = '界'.repeat(PET_SKILL_LIMITS.chatSnapshotBodyMaxBytes);
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			selectedSkillId: 'import/example-image-gen', selectedToken: 'example-image-gen',
			skills: [chatSkill({ body, bodyTruncated: false })],
		});
		const bounded = snapshot?.skills[0];
		expect(bounded?.bodyTruncated).toBe(true);
		expect(new TextEncoder().encode(bounded?.body ?? '').length).toBeLessThanOrEqual(PET_SKILL_LIMITS.chatSnapshotBodyMaxBytes);
	});

	it('accepts the body and size diagnostic only for the selected row', () => {
		const snapshot = sanitizePetChatSkillsSnapshot({
			format: 'z-pet-skills-chat-snapshot',
			version: 1,
			snapshotId: 'snapshot-13',
			selectedSkillId: 'import/selected',
			selectedToken: 'old-name',
			skills: [
				chatSkill(),
				chatSkill({ skillId: 'import/selected', name: 'new-name', body: undefined,
					bodyError: 'skill-entry-too-large', entryBytes: 300_000, maxEntryBytes: 262_144 }),
			],
		});
		expect(snapshot).toMatchObject({ snapshotId: 'snapshot-13', selectedSkillId: 'import/selected', selectedToken: 'old-name' });
		expect(snapshot?.skills[0]?.body).toBeUndefined();
		expect(snapshot?.skills[1]).toMatchObject({ bodyError: 'skill-entry-too-large', entryBytes: 300_000, maxEntryBytes: 262_144 });
	});
});
