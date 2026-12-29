import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Node-side entry for the headless `.zpet` importer (ZP-2026-0148).
//
// The import pipeline lives in the browser bundle: its module graph reaches a
// bundled `.webp` avatar through preferences normalization, so plain Node ESM cannot load
// it. Bundle one module graph through esbuild (bitmap loaders mapped to empty)
// and import the output as a data URL, so every consumer shares a single
// instance of the src modules instead of one copy per build.
const entrySource = `
export { parsePetSuitePackageArchive, readPetSuitePackageArchiveEntries, readPetSuitePackageArchiveManifestJson, serializePetSuitePackageArchive } from '../src/suite/pet-suite-package-archive';
export { validatePetSuiteClipBundlePixels, validatePetSuiteClipPackage } from '../src/suite/pet-suite-clip-package';
export { createPetSuitePackageBundleFromEntries } from '../src/suite/pet-suite-package-source';
export { isSupportedZpetPackageVersion } from '../src/suite/pet-suite-package-format';
export { importPetSuitePackageBundleWithResult } from '../src/state/pet-preferences-package-io';
export { mapManifestIssueToFailureReason } from '../src/suite/pet-suite-package-import';
export { diagnosePetSuitePackageManifest } from '../src/suite/pet-suite-package-manifest';
export { createPetSuitePackageManifestFixture, createSingleMaterial, createFixtureActionGroup, createFixtureActionRoute, createSanitizedFixtureActionRoutes } from '../src/suite/pet-suite-package-manifest-fixture';
export { sanitizePetPreferences } from '../src/state/pet-preferences-migration';
export { createPetPreferencesSaveCandidate, createStoredPetPreferencesValue } from '../src/state/pet-preferences-storage';
export { createNextImportedSuiteId } from '../src/state/pet-preferences-suite-library';
export { decodePreferencesEnvelope } from '../src/state/pet-preferences-envelope';
export { PreferencesRepositoryEngine } from '../src/state/pet-preferences-repository-engine';
export { createPreferencesMutationIdentity } from '../src/state/pet-preferences-repository';
export { deleteAppDataAsset, loadAppDataAssetStoreIndex } from '../src/asset-store/pet-app-data-asset-store';
export { buildInstalledUserAssetRegistry, resolveInstalledUserAssetPath } from '../src/asset-store/pet-installed-asset-store';
`;

const build = buildSync({
  stdin: {
    contents: entrySource,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    sourcefile: 'zpet-import-api-entry.ts',
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.jpeg': 'empty' },
});

export const {
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveEntries,
  readPetSuitePackageArchiveManifestJson,
  serializePetSuitePackageArchive,
  validatePetSuiteClipPackage,
  createPetSuitePackageBundleFromEntries,
  isSupportedZpetPackageVersion,
  validatePetSuiteClipBundlePixels,
  importPetSuitePackageBundleWithResult,
  mapManifestIssueToFailureReason,
  diagnosePetSuitePackageManifest,
  createPetSuitePackageManifestFixture,
  createSingleMaterial,
  createFixtureActionGroup,
  createFixtureActionRoute,
  createSanitizedFixtureActionRoutes,
  sanitizePetPreferences,
  createPetPreferencesSaveCandidate,
  createStoredPetPreferencesValue,
  createNextImportedSuiteId,
  decodePreferencesEnvelope,
  PreferencesRepositoryEngine,
  createPreferencesMutationIdentity,
  deleteAppDataAsset,
  loadAppDataAssetStoreIndex,
  buildInstalledUserAssetRegistry,
  resolveInstalledUserAssetPath,
} = await import(`data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString('base64')}`);
