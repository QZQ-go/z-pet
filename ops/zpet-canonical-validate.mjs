import {
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveManifestJson,
  diagnosePetSuitePackageManifest,
  createPetSuitePackageBundleFromEntries,
  validatePetSuiteClipBundlePixels,
} from './load-zpet-import-api.mjs';
import { createCanonicalValidatorCli } from './zpet-canonical-validate-core.mjs';

// Dev/checkout entry for the canonical `.zpet` v2 validation adapter
// (ZP-2026-0152). Runs against the live src modules through the in-memory
// esbuild bridge; the distributable standalone bundle is produced by
// `npm run build:authoring` (ops/build-authoring-components.mjs).

const cli = createCanonicalValidatorCli({
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveManifestJson,
  diagnosePetSuitePackageManifest,
  createPetSuitePackageBundleFromEntries,
  validatePetSuiteClipBundlePixels,
});

const exitCode = await cli.main(process.argv.slice(2));
if (exitCode !== 0) {
  process.exit(exitCode);
}
