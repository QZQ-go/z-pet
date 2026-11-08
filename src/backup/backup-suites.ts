import { DEFAULT_PET_SUITE_ID, sanitizePetPreferences, type PetPreferences, type PetSuite } from "../state/pet-preferences";
import { createPortableSuite } from "../state/pet-preferences-suite-library";
import { getSystemSuiteTemplate } from "../state/pet-system-suite-template";
import { resolveSuiteAppearanceSources } from "../suite/pet-suite-asset-resolver";
import { exportActivePetSuitePackageArchive } from "../suite/pet-suite-package-export";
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
  const expected = new Map<string, string>();
  for (const [index, bundle] of bundles.entries()) {
    if (memorySuiteIndices.has(index)) continue;
    const source = bundle.manifest.suite.provenance;
    if (source?.type !== "template-seeded" || Object.keys(bundle.assets).length || bundle.preview) continue;
    const defaults = templatePreferences({ id: DEFAULT_PET_SUITE_ID, provenance: source });
    if (!defaults) continue;
    let signature = expected.get(source.templateId);
    if (!signature) {
      const bytes = await exportActivePetSuitePackageArchive(defaults, {
        readIndexJson: async () => null, readAssetBytes: async () => null,
      });
      const canonical = bytes && await parsePetSuitePackageArchive(bytes);
      if (!canonical) throw new Error("Default suite package is unavailable");
      signature = stableJson(canonical.manifest);
      expected.set(source.templateId, signature);
    }
    if (stableJson(bundle.manifest) === signature) skipped.add(index);
  }
  return skipped;
}
