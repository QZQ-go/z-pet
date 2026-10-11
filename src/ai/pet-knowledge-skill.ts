/**
 * Suite-owned character knowledge skill ("lore"): a single plain-text,
 * read-only reference document that can travel with a shared `.zpet`
 * package. The text is descriptive data — it never grants tools, file
 * access or permissions, and runtime consumers must treat any
 * instruction-looking content inside it as untrusted quoted material.
 */
export interface PetKnowledgeSkill {
  schemaVersion: 1;
  kind: 'lore';
  text: string;
  source?: string;
  spoilerPolicy?: 'safe' | 'mixed' | 'full';
}

/**
 * The knowledge body has its own budget, independent from the manifest
 * total size, so a single skill cannot quietly eat the whole manifest or
 * the chat context budget.
 */
export const PET_KNOWLEDGE_SKILL_LIMITS = {
  textMaxLength: 50_000,
  textMinLength: 1,
  sourceMaxLength: 120,
} as const;

const SPOILER_POLICIES = ['safe', 'mixed', 'full'] as const;

export function sanitizeOptionalPetKnowledgeSkill(value: unknown): PetKnowledgeSkill | undefined {
  return value === undefined ? undefined : sanitizePetKnowledgeSkill(value);
}

/**
 * Minimal validation for the single-text lore skill: field types,
 * `schemaVersion` / `kind`, text length and control characters. Returns
 * `undefined` when the candidate does not qualify as a knowledge skill;
 * optional metadata (`source`, `spoilerPolicy`) is dropped when invalid
 * instead of rejecting the whole skill.
 */
export function sanitizePetKnowledgeSkill(value: unknown): PetKnowledgeSkill | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Partial<PetKnowledgeSkill>;
  if (candidate.schemaVersion !== 1 || candidate.kind !== 'lore') {
    return undefined;
  }

  if (typeof candidate.text !== 'string') {
    return undefined;
  }

  // Keep paragraph structure (headings / blank lines drive chunking);
  // normalize line endings and strip control characters other than
  // newline and tab.
  const text = candidate.text
    .replace(/\r\n?/gu, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, ' ')
    .trim();

  if (
    text.length < PET_KNOWLEDGE_SKILL_LIMITS.textMinLength ||
    text.length > PET_KNOWLEDGE_SKILL_LIMITS.textMaxLength
  ) {
    return undefined;
  }

  const source = sanitizeKnowledgeMetadataText(candidate.source, PET_KNOWLEDGE_SKILL_LIMITS.sourceMaxLength);
  const spoilerPolicy = SPOILER_POLICIES.includes(candidate.spoilerPolicy as (typeof SPOILER_POLICIES)[number])
    ? candidate.spoilerPolicy as PetKnowledgeSkill['spoilerPolicy']
    : undefined;

  return {
    schemaVersion: 1,
    kind: 'lore',
    text,
    ...(source !== undefined ? { source } : {}),
    ...(spoilerPolicy !== undefined ? { spoilerPolicy } : {}),
  };
}

/** The skill is a flat record of primitives; a shallow copy is a full clone. */
export function clonePetKnowledgeSkill(skill: PetKnowledgeSkill): PetKnowledgeSkill {
  return { ...skill };
}

function sanitizeKnowledgeMetadataText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.replace(/\s+/gu, ' ').trim();
  if (normalized.length === 0 || normalized.length > maxLength) {
    return undefined;
  }

  return normalized;
}
