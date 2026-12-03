/**
 * Agent Skill contract for the companion assistant (ZP-2026-0081).
 *
 * These types mirror the native skill registry owned by
 * `src-tauri/src/commands/skills/`. The WebView never discovers skill
 * directories itself; it consumes snapshots sanitized here. Skills are
 * descriptive workflow documents: reading one never grants tools, file
 * access or permissions — execution keeps flowing through the existing
 * assistant tool, approval and task boundaries.
 */
export type PetSkillSourceKind = 'builtin' | 'import' | 'global';
export type PetSkillImportMode = 'copy' | 'symlink';

export interface PetSkillDescriptor {
	/** Stable registry id: `builtin/<name>`, `import/<slug>` or `global:<eco>/<name>`. */
	skillId: string;
	/** Invocable `$name` token. */
	name: string;
	description: string;
	sourceKind: PetSkillSourceKind;
	/** Human label, e.g. `builtin`, `import` or the ecosystem id (`agents`, `codex`...). */
	sourceLabel: string;
	/** Absolute path of the skill directory; display and diagnostics only. */
	directoryPath: string;
	/** SHA-256 over the SKILL.md bytes at discovery time. */
	fingerprint: string;
	/** SKILL.md length in bytes at discovery time. */
	entryBytes: number;
	/** SKILL.md modification time in epoch milliseconds. */
	updatedAt: number;
	/** Top-level scripts were detected; informational, never blocks import. */
	hasScripts: boolean;
	/** Unknown frontmatter fields preserved verbatim; never used for permission decisions. */
	unknownFrontmatter: Readonly<Record<string, string>>;
}

export interface PetSkillImportRecord {
	skillId: string;
	name: string;
	/** Absolute path of the original directory the user imported from. */
	originPath: string;
	mode: PetSkillImportMode;
	importedAt: number;
}

export type PetSkillDiagnosticCode =
	| 'ready'
	| 'invalid-format'
	| 'missing-dependency'
	| 'name-conflict';

export type PetSkillSourceState = 'ready' | 'disabled' | 'empty' | 'unreadable';

export interface PetSkillSourceStatus {
	sourceId: string;
	label: string;
	kind: PetSkillSourceKind;
	/** Display path; empty for the bundled builtin source. */
	path: string;
	/** Whether this source is currently part of discovery. */
	enabled: boolean;
	state: PetSkillSourceState;
}

export interface PetSkillRegistrySkill {
	descriptor: PetSkillDescriptor;
	diagnostic: PetSkillDiagnosticCode;
	/** Extra context for non-ready diagnostics (e.g. the conflicting name). */
	detail?: string;
}

export interface PetSkillRegistrySnapshot {
	format: 'z-pet-skills-registry';
	version: 1;
	policy: { externalDiscovery: boolean };
	sources: PetSkillSourceStatus[];
	skills: PetSkillRegistrySkill[];
	imports: PetSkillImportRecord[];
	scannedAt: number;
}

export interface PetChatSkillSnapshotSkill {
	skillId: string;
	name: string;
	description: string;
	fingerprint: string;
	/** Only the explicitly selected guide has a body at the send boundary. */
	body?: string;
	bodyTruncated?: boolean;
	bodyError?: string;
	entryBytes?: number;
	maxEntryBytes?: number;
}

export interface PetChatSkillsSnapshot {
	format: 'z-pet-skills-chat-snapshot';
	version: 1;
	snapshotId?: string;
	selectedSkillId?: string;
	selectedToken?: string;
	skills: PetChatSkillSnapshotSkill[];
}

/**
 * Size and shape budgets shared by the native registry and the WebView
 * consumers. The Rust side mirrors these values; changes must move both.
 */
export const PET_SKILL_LIMITS = {
	nameMaxLength: 96,
	descriptionMaxLength: 1024,
	unknownFieldMaxLength: 1024,
	unknownFieldMaxCount: 32,
	/** Discovery caps per source directory. */
	registryMaxSkillsPerSource: 256,
	/** Bounds the selected UTF-8 prefix received from native IPC. */
	chatSnapshotBodyMaxBytes: 131_072,
	bodyContextMaxChars: 32_768,
	metadataMaxSkills: 96,
	metadataDescriptionMaxChars: 240,
	metadataMaxChars: 12_000,
} as const;

const PET_SKILL_SOURCE_KINDS = ['builtin', 'import', 'global'] as const;
const PET_SKILL_IMPORT_MODES = ['copy', 'symlink'] as const;
const PET_SKILL_DIAGNOSTICS = [
	'ready',
	'invalid-format',
	'missing-dependency',
	'name-conflict',
] as const;
const PET_SKILL_SOURCE_STATES = ['ready', 'disabled', 'empty', 'unreadable'] as const;

const SKILL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;
const SKILL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/:_-]{0,191}$/u;
const HEX64_PATTERN = /^[a-f0-9]{64}$/u;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export function isPetSkillNameCandidate(value: unknown): value is string {
	return typeof value === 'string'
		&& value.length > 0
		&& value.length <= PET_SKILL_LIMITS.nameMaxLength
		&& SKILL_NAME_PATTERN.test(value);
}

export interface ParsedPetSkillFrontmatter {
	name?: string;
	description?: string;
	unknown: Record<string, string>;
}

/**
 * Tolerant parser for the common Agent Skill frontmatter subset: a leading
 * `---` block of flat `key: value` scalars. Multi-line or structured YAML is
 * not supported — unknown shapes are dropped, and only `name` /
 * `description` participate in behavior. Everything else is preserved as
 * opaque strings that never feed permission decisions.
 */
export function parsePetSkillFrontmatter(markdown: string): ParsedPetSkillFrontmatter {
	const result: ParsedPetSkillFrontmatter = { unknown: {} };
	const lines = markdown.replace(/\r\n?/gu, '\n').split('\n');
	if (lines[0]?.trim() !== '---') {
		return result;
	}

	let closed = false;
	for (let index = 1; index < lines.length; index += 1) {
		const line = lines[index];
		if (line.trim() === '---') {
			closed = true;
			break;
		}
		if (line.startsWith(' ') || line.startsWith('\t')) {
			continue;
		}

		const match = /^([A-Za-z0-9_-]+):[ \t]*([\s\S]*)$/u.exec(line);
		if (!match) {
			continue;
		}

		const key = match[1];
		const value = unquoteFrontmatterScalar(match[2].trim());
		if (key === 'name' && result.name === undefined && isPetSkillNameCandidate(value)) {
			result.name = value;
			continue;
		}
		if (key === 'description' && result.description === undefined && isBoundedSkillText(value, PET_SKILL_LIMITS.descriptionMaxLength)) {
			result.description = value;
			continue;
		}
		if (key !== 'name' && key !== 'description'
			&& Object.keys(result.unknown).length < PET_SKILL_LIMITS.unknownFieldMaxCount
			&& isBoundedSkillText(value, PET_SKILL_LIMITS.unknownFieldMaxLength)) {
			Object.defineProperty(result.unknown, key, { value, enumerable: true, configurable: true, writable: true });
		}
	}

	if (!closed) {
		// An unterminated frontmatter block is not valid metadata; keep the
		// parsed prefix out of the result so callers treat it as absent.
		return { unknown: {} };
	}

	return result;
}

function unquoteFrontmatterScalar(value: string): string {
	if (value.length >= 2
		&& ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
		return value.slice(1, -1);
	}
	return value;
}

function isBoundedSkillText(value: string, maxLength: number): boolean {
	return value.length > 0 && Array.from(value).length <= maxLength && !CONTROL_CHARS_PATTERN.test(value);
}

export function sanitizePetSkillImportMode(value: unknown): PetSkillImportMode | undefined {
	return PET_SKILL_IMPORT_MODES.includes(value as PetSkillImportMode)
		? value as PetSkillImportMode
		: undefined;
}

function sanitizeBoundedString(value: unknown, maxLength: number): string | undefined {
	if (typeof value !== 'string' || value.length === 0 || Array.from(value).length > maxLength) {
		return undefined;
	}
	if (CONTROL_CHARS_PATTERN.test(value)) {
		return undefined;
	}
	return value;
}

function sanitizeDescriptor(value: unknown): PetSkillDescriptor | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	const skillId = sanitizeBoundedString(candidate.skillId, 192);
	const name = sanitizeBoundedString(candidate.name, PET_SKILL_LIMITS.nameMaxLength);
	const description = sanitizeBoundedString(candidate.description, PET_SKILL_LIMITS.descriptionMaxLength);
	const sourceKind = PET_SKILL_SOURCE_KINDS.includes(candidate.sourceKind as PetSkillSourceKind)
		? candidate.sourceKind as PetSkillSourceKind
		: undefined;
	const sourceLabel = sanitizeBoundedString(candidate.sourceLabel, 64);
	const directoryPath = sanitizeBoundedString(candidate.directoryPath, 1024);
	const fingerprint = typeof candidate.fingerprint === 'string' && HEX64_PATTERN.test(candidate.fingerprint)
		? candidate.fingerprint
		: undefined;
	const entryBytes = typeof candidate.entryBytes === 'number' && Number.isSafeInteger(candidate.entryBytes) && candidate.entryBytes >= 0
		? candidate.entryBytes
		: undefined;
	const updatedAt = typeof candidate.updatedAt === 'number' && Number.isSafeInteger(candidate.updatedAt) && candidate.updatedAt >= 0
		? candidate.updatedAt
		: undefined;
	const hasScripts = typeof candidate.hasScripts === 'boolean' ? candidate.hasScripts : undefined;
	const unknownFrontmatter = typeof candidate.unknownFrontmatter === 'object' && candidate.unknownFrontmatter !== null && !Array.isArray(candidate.unknownFrontmatter)
		? candidate.unknownFrontmatter
		: {};
	const unknown: Record<string, string> = {};
	for (const [key, raw] of Object.entries(unknownFrontmatter)) {
		const text = sanitizeBoundedString(raw, PET_SKILL_LIMITS.unknownFieldMaxLength);
		if (text !== undefined && Object.keys(unknown).length < PET_SKILL_LIMITS.unknownFieldMaxCount) {
			unknown[key] = text;
		}
	}

	if (!skillId || !SKILL_ID_PATTERN.test(skillId) || !name || !SKILL_NAME_PATTERN.test(name)
		|| !description || !sourceKind || !sourceLabel || !directoryPath
		|| !fingerprint || entryBytes === undefined || updatedAt === undefined || hasScripts === undefined) {
		return undefined;
	}

	return {
		skillId,
		name,
		description,
		sourceKind,
		sourceLabel,
		directoryPath,
		fingerprint,
		entryBytes,
		updatedAt,
		hasScripts,
		unknownFrontmatter: unknown,
	};
}

function sanitizeRegistrySkill(value: unknown): PetSkillRegistrySkill | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	const descriptor = sanitizeDescriptor(candidate.descriptor);
	if (!descriptor) {
		return undefined;
	}
	const diagnostic = PET_SKILL_DIAGNOSTICS.includes(candidate.diagnostic as PetSkillDiagnosticCode)
		? candidate.diagnostic as PetSkillDiagnosticCode
		: undefined;
	if (!diagnostic) {
		return undefined;
	}
	const detail = sanitizeBoundedString(candidate.detail, 200);
	return { descriptor, diagnostic, ...(detail !== undefined ? { detail } : {}) };
}

function sanitizeSourceStatus(value: unknown): PetSkillSourceStatus | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	const sourceId = sanitizeBoundedString(candidate.sourceId, 192);
	const label = sanitizeBoundedString(candidate.label, 64);
	const kind = PET_SKILL_SOURCE_KINDS.includes(candidate.kind as PetSkillSourceKind)
		? candidate.kind as PetSkillSourceKind
		: undefined;
	const path = typeof candidate.path === 'string' && candidate.path.length <= 1024 && !CONTROL_CHARS_PATTERN.test(candidate.path)
		? candidate.path
		: '';
	const enabled = typeof candidate.enabled === 'boolean' ? candidate.enabled : undefined;
	const state = PET_SKILL_SOURCE_STATES.includes(candidate.state as PetSkillSourceState)
		? candidate.state as PetSkillSourceState
		: undefined;
	if (!sourceId || !label || !kind || enabled === undefined || !state) {
		return undefined;
	}
	return { sourceId, label, kind, path, enabled, state };
}

function sanitizeImportRecord(value: unknown): PetSkillImportRecord | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	const skillId = sanitizeBoundedString(candidate.skillId, 192);
	const name = sanitizeBoundedString(candidate.name, PET_SKILL_LIMITS.nameMaxLength);
	const originPath = sanitizeBoundedString(candidate.originPath, 1024);
	const mode = sanitizePetSkillImportMode(candidate.mode);
	const importedAt = typeof candidate.importedAt === 'number' && Number.isSafeInteger(candidate.importedAt) && candidate.importedAt >= 0
		? candidate.importedAt
		: undefined;
	if (!skillId || !name || !originPath || !mode || importedAt === undefined) {
		return undefined;
	}
	return { skillId, name, originPath, mode, importedAt };
}

/**
 * Boundary sanitizer for the IPC result of `skills_registry_snapshot`.
 * Invalid entries are dropped, never fatal: the console would rather show a
 * shorter list than trust a malformed row.
 */
export function sanitizePetSkillRegistrySnapshot(value: unknown): PetSkillRegistrySnapshot | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	if (candidate.format !== 'z-pet-skills-registry' || candidate.version !== 1) {
		return undefined;
	}
	const policy = typeof candidate.policy === 'object' && candidate.policy !== null
		? candidate.policy as Record<string, unknown>
		: undefined;
	if (!policy || typeof policy.externalDiscovery !== 'boolean') {
		return undefined;
	}
	const sources = Array.isArray(candidate.sources)
		? candidate.sources.map(sanitizeSourceStatus).filter((entry): entry is PetSkillSourceStatus => entry !== undefined)
		: [];
	const skills = Array.isArray(candidate.skills)
		? candidate.skills.map(sanitizeRegistrySkill).filter((entry): entry is PetSkillRegistrySkill => entry !== undefined)
		: [];
	const imports = Array.isArray(candidate.imports)
		? candidate.imports.map(sanitizeImportRecord).filter((entry): entry is PetSkillImportRecord => entry !== undefined)
		: [];
	const scannedAt = typeof candidate.scannedAt === 'number' && Number.isSafeInteger(candidate.scannedAt) && candidate.scannedAt >= 0
		? candidate.scannedAt
		: 0;
	return {
		format: 'z-pet-skills-registry',
		version: 1,
		policy: { externalDiscovery: policy.externalDiscovery },
		sources,
		skills,
		imports,
		scannedAt,
	};
}

const petSkillTextEncoder = new TextEncoder();

function truncateUtf8(value: string, maxBytes: number): { text: string; truncated: boolean } {
	const bytes = petSkillTextEncoder.encode(value);
	if (bytes.length <= maxBytes) return { text: value, truncated: false };
	return {
		text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(0, maxBytes), { stream: true }),
		truncated: true,
	};
}

function sanitizeChatSnapshotSkill(value: unknown, selectedSkillId?: string): PetChatSkillSnapshotSkill | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	const skillId = sanitizeBoundedString(candidate.skillId, 192);
	const name = sanitizeBoundedString(candidate.name, PET_SKILL_LIMITS.nameMaxLength);
	const description = sanitizeBoundedString(candidate.description, PET_SKILL_LIMITS.descriptionMaxLength);
	const fingerprint = typeof candidate.fingerprint === 'string' && HEX64_PATTERN.test(candidate.fingerprint)
		? candidate.fingerprint
		: undefined;
	const selected = skillId === selectedSkillId;
	const body = selected && typeof candidate.body === 'string' ? candidate.body : undefined;
	const bodyError = selected ? sanitizeBoundedString(candidate.bodyError, 200) : undefined;
	const { entryBytes, maxEntryBytes } = candidate;
	if (!skillId || !SKILL_ID_PATTERN.test(skillId) || !name || !SKILL_NAME_PATTERN.test(name) || !description || !fingerprint) {
		return undefined;
	}
	const boundedBody = body === undefined ? undefined : truncateUtf8(body, PET_SKILL_LIMITS.chatSnapshotBodyMaxBytes);
	return {
		skillId,
		name,
		description,
		fingerprint,
		...(boundedBody ? { body: boundedBody.text, bodyTruncated: candidate.bodyTruncated === true || boundedBody.truncated } : {}),
		...(bodyError ? { bodyError } : {}),
		...(bodyError && typeof entryBytes === 'number' && Number.isSafeInteger(entryBytes) && entryBytes > 0 ? { entryBytes } : {}),
		...(bodyError && typeof maxEntryBytes === 'number' && Number.isSafeInteger(maxEntryBytes) && maxEntryBytes > 0 ? { maxEntryBytes } : {}),
	};
}

/**
 * Boundary sanitizer for the send-boundary `skills_chat_snapshot` result.
 * The native side already applies the external-source visibility policy.
 * Every sanitized row is therefore available to metadata routing and
 * one-shot `$skill-name` loading.
 */
export function sanitizePetChatSkillsSnapshot(value: unknown): PetChatSkillsSnapshot | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as Record<string, unknown>;
	if (candidate.format !== 'z-pet-skills-chat-snapshot' || candidate.version !== 1) {
		return undefined;
	}
	const snapshotId = sanitizeBoundedString(candidate.snapshotId, 96);
	const selectedToken = isPetSkillNameCandidate(candidate.selectedToken) ? candidate.selectedToken : undefined;
	const candidateSkillId = sanitizeBoundedString(candidate.selectedSkillId, 192);
	const selectedSkillId = candidateSkillId && selectedToken && SKILL_ID_PATTERN.test(candidateSkillId) ? candidateSkillId : undefined;
	const skills = Array.isArray(candidate.skills)
		? candidate.skills.map((entry) => sanitizeChatSnapshotSkill(entry, selectedSkillId)).filter((entry): entry is PetChatSkillSnapshotSkill => entry !== undefined)
		: [];
	return {
		format: 'z-pet-skills-chat-snapshot', version: 1, skills,
		...(snapshotId ? { snapshotId } : {}),
		...(selectedSkillId ? { selectedSkillId, selectedToken } : {}),
	};
}

/** Flat record of primitives; shallow copies are full clones. */
export function clonePetSkillRegistrySnapshot(snapshot: PetSkillRegistrySnapshot): PetSkillRegistrySnapshot {
	return {
		...snapshot,
		policy: { ...snapshot.policy },
		sources: snapshot.sources.map((source) => ({ ...source })),
		skills: snapshot.skills.map((skill) => ({
			...skill,
			descriptor: { ...skill.descriptor, unknownFrontmatter: { ...skill.descriptor.unknownFrontmatter } },
		})),
		imports: snapshot.imports.map((record) => ({ ...record })),
	};
}

export function clonePetChatSkillsSnapshot(snapshot: PetChatSkillsSnapshot): PetChatSkillsSnapshot {
	return {
		...snapshot,
		skills: snapshot.skills.map((skill) => ({ ...skill })),
	};
}
