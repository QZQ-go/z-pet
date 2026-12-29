export const ZPET_PACKAGE_FORMAT = 'zpet';
// Still-only packages continue to use v3. The versions are independent of
// the install job, action groups, routes and the outer backup archive.
export const ZPET_PACKAGE_VERSION = 3;
export const ZPET_CLIP_PACKAGE_VERSION = 4;

export function isSupportedZpetPackageVersion(version: unknown): version is 3 | 4 {
  return version === ZPET_PACKAGE_VERSION || version === ZPET_CLIP_PACKAGE_VERSION;
}

export const ZPET_PACKAGE_LIMITS = {
  manifestMaxBytes: 2 * 1024 * 1024,
  assetMaxBytes: 8 * 1024 * 1024,
  totalAssetMaxBytes: 512 * 1024 * 1024,
  archiveMaxBytes: 520 * 1024 * 1024,
  assetMaxCount: 2048,
  imageMaxDimension: 4096,
  pathMaxLength: 160,
  assetIdMaxLength: 80,
  metadataTextMaxLength: 80,
  metadataVersionMaxLength: 40,
  metadataDescriptionMaxLength: 1000,
} as const;

export function createUniquePackageAssetId(
  preferredAssetId: string,
  manifestAssets: Readonly<Record<string, unknown>>,
): string {
  if (!manifestAssets[preferredAssetId]) {
    return preferredAssetId;
  }

  for (let index = 2; ; index += 1) {
    const suffix = `-${index}`;
    const candidate = preferredAssetId.slice(0, ZPET_PACKAGE_LIMITS.assetIdMaxLength - suffix.length) + suffix;
    if (!manifestAssets[candidate]) {
      return candidate;
    }
  }
}
