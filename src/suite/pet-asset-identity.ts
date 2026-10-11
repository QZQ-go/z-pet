import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { BUILT_IN_ASSET_REGISTRY, type AssetRegistryEntry, type InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { SuiteAssetRef, SuiteAppearanceRefs } from '../state/pet-preferences';

/**
 * Asset identity has one direction of authority:
 * canonical ref + registry resolution, then the owner-local raw source, then
 * a previously resolved cache. Raw/cache values are runtime projections and
 * are never exported as package facts.
 */
export function resolveIdentitySource({
  ref,
  rawSource,
  resolvedCache,
  installedAssetRegistry = {},
}: {
  ref?: SuiteAssetRef | null;
  rawSource?: string;
  resolvedCache?: string;
  installedAssetRegistry?: InstalledAssetRegistry;
}): string | undefined {
  const resolved = resolveIdentityEntry(ref ?? undefined, installedAssetRegistry)?.src;
  return normalizeSource(resolved) ?? normalizeSource(rawSource) ?? normalizeSource(resolvedCache);
}

function resolveIdentityEntry(
  ref: SuiteAssetRef | undefined,
  installedAssetRegistry: InstalledAssetRegistry,
): AssetRegistryEntry | undefined {
  if (!ref) return undefined;
  const entry = ref.type === 'system'
    ? BUILT_IN_ASSET_REGISTRY[ref.assetId]
    : installedAssetRegistry[ref.assetId];
  return entry?.type === ref.type ? entry : undefined;
}

export function resolveIdentitySources({
  refs,
  rawSources,
  resolvedCache,
  installedAssetRegistry = {},
}: {
  refs: SuiteAppearanceRefs;
  rawSources?: Partial<Record<PetVisualSlot, string>>;
  resolvedCache?: Partial<Record<PetVisualSlot, string>>;
  installedAssetRegistry?: InstalledAssetRegistry;
}): Partial<Record<PetVisualSlot, string>> {
  const slots = new Set([
    ...Object.keys(refs),
    ...Object.keys(rawSources ?? {}),
    ...Object.keys(resolvedCache ?? {}),
  ]);
  return [...slots].reduce<Partial<Record<PetVisualSlot, string>>>((sources, rawSlot) => {
    const slot = rawSlot as PetVisualSlot;
    const source = resolveIdentitySource({
      ref: refs[slot],
      rawSource: rawSources?.[slot],
      resolvedCache: resolvedCache?.[slot],
      installedAssetRegistry,
    });
    if (source) sources[slot] = source;
    return sources;
  }, {});
}

function normalizeSource(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}
