export const ZPET_PACKAGE_FORMAT = 'zpet';
export const ZPET_PACKAGE_VERSION = 3;

export const ZPET_PACKAGE_LIMITS = {
  manifestMaxBytes: 256 * 1024,
  assetMaxBytes: 8 * 1024 * 1024,
  totalAssetMaxBytes: 64 * 1024 * 1024,
  archiveMaxBytes: 80 * 1024 * 1024,
  assetMaxCount: 128,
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
    const candidate = `${preferredAssetId}-${index}`;
    if (!manifestAssets[candidate]) {
      return candidate;
    }
  }
}
