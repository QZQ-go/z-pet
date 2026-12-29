import { DEFAULT_PET_SUITE_ID, sanitizePetPreferences, type PetPreferences, type PetSuite } from "../state/pet-preferences";
import { createPortableSuite } from "../suite/pet-suite-portable";
import { getSystemSuiteTemplate } from "../state/pet-system-suite-template";
import { resolveSuiteAppearanceSources } from "../suite/pet-suite-asset-resolver";
import { exportActivePetSuitePackageArchive } from "../state/pet-preferences-package-io";
import { parsePetSuitePackageArchive } from "../suite/pet-suite-package-archive";
import type { PetSuitePackageBundle } from "../suite/pet-suite-package-bundle";

// Compare content, not display names or source tags alone: seeded pets are editable.
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => entry && typeof entry === "object" && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left.localeCompare(right)))
    : entry);
}

function templatePreferences(suite: Pick<PetSuite, "id" | "provenance">): PetPreferences | null {
  const source = suite.provenance;
  if (source?.type !== "template-seeded") return null;
  const template = getSystemSuiteTemplate(source.templateId);
  // Unknown or older template content must be preserved as ordinary user data.
  if (!template || template.version !== source.templateVersion) return null;
  return sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id,
    suites: [template.createWorkingSuite({ id: suite.id })] } });
}

function suiteContent(suite: PetSuite): string {
  // Fresh defaults have no cached URLs; loaded preferences resolve the same system refs.
  return stableJson(createPortableSuite({ ...suite, appearanceSources: resolveSuiteAppearanceSources(suite) }));
}

export function getBackupSuites(preferences: PetPreferences, memorySuiteIds: ReadonlySet<string> = new Set()): PetSuite[] {
  return preferences.suiteLibrary.suites.filter((suite) => {
    if (memorySuiteIds.has(suite.id)) return true;
    const defaults = templatePreferences(suite);
    return !defaults || suiteContent(suite) !== suiteContent(defaults.suiteLibrary.suites[0]);
  });
}

/** Old backups included stock pets. Skip exact stock packages without rewriting authenticated bytes. */
export async function findBundledDefaultSuites(
  bundles: readonly PetSuitePackageBundle[], memorySuiteIndices: ReadonlySet<number> = new Set(),
): Promise<Set<number>> {
  const skipped = new Set<number>();
  const expected = new Map<string, PetSuitePackageBundle>();
  for (const [index, bundle] of bundles.entries()) {
    if (memorySuiteIndices.has(index)) continue;
    const source = bundle.manifest.suite.provenance;
    if (source?.type !== "template-seeded" || bundle.preview) continue;
    const defaults = templatePreferences({ id: DEFAULT_PET_SUITE_ID, provenance: source });
    if (!defaults) continue;
    let canonical = expected.get(source.templateId);
    if (!canonical) {
      const bytes = await exportActivePetSuitePackageArchive(defaults, {
        readIndexJson: async () => null, readAssetBytes: async () => null,
      });
      canonical = bytes ? await parsePetSuitePackageArchive(bytes) ?? undefined : undefined;
      if (!canonical) throw new Error("Default suite package is unavailable");
      expected.set(source.templateId, canonical);
    }
    // A v4 stock manifest also owns binary pages. A changed performance
    // with the same page sizes is still user content.
    if (stableJson(bundle.manifest) !== stableJson(canonical.manifest)) continue;
    const stock = canonical.assets;
    const identical = Object.entries(bundle.assets).every(([id, asset]) => {
      const bytes = stock[id]?.bytes;
      return bytes?.length === asset.bytes.length && bytes.every((value, i) => value === asset.bytes[i]);
    });
    if (identical) skipped.add(index);
  }
  return skipped;
}
