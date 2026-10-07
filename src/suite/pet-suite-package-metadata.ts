import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';

export interface PetSuitePackageMetadata {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
}

export function sanitizePackageMetadata(value: unknown): PetSuitePackageMetadata | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<Record<keyof PetSuitePackageMetadata, unknown>>;
  const id = sanitizeText(candidate.id, ZPET_PACKAGE_LIMITS.metadataTextMaxLength);
  const name = sanitizeText(candidate.name, ZPET_PACKAGE_LIMITS.metadataTextMaxLength);
  if (!id || !name || !/^[A-Za-z0-9._~-]+$/.test(id)) return null;
  return {
    id,
    name,
    author: sanitizeText(candidate.author, ZPET_PACKAGE_LIMITS.metadataTextMaxLength) ?? '',
    version: sanitizeText(candidate.version, ZPET_PACKAGE_LIMITS.metadataVersionMaxLength) ?? '',
    description: sanitizeText(candidate.description, ZPET_PACKAGE_LIMITS.metadataDescriptionMaxLength) ?? '',
  };
}

function sanitizeText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength
    && !/[\u0000-\u001f\u007f]/u.test(text)
    && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(text)
    && !/^(?:\/|[A-Za-z]:[\\/])/.test(text)
    && !/(?:api[_-]?key|access[_-]?token|bearer\s+|password\s*=|secret[_-]?key)/iu.test(text)
    ? text
    : null;
}
