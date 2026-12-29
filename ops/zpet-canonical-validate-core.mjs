import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { decodePetClipPage } from './decode-pet-clip-page.mjs';
import { projectPackageSummary } from './zpet-package-summary.mjs';

// Canonical `.zpet` v3/v4 validation adapter core (ZP-2026-0152).
//
// The Python authoring tools and any external builder must not re-derive
// package legality in a second language. This module wraps the app's
// canonical parser behind a structured, versioned JSON result: `ok` is true
// if and only if the exact functions the app importer uses
// (`parsePetSuitePackageArchive` for archives, `createPetSuitePackageBundleFromEntries`
// for delivered/directory entries), plus v4 pixel validation, accept the package.
// `result.issue` is the
// best-effort refusal classification (`diagnosePetSuitePackageManifest`); a
// null issue on an invalid package only means "no classification available",
// never "valid".
//
// The canonical API is injected so the same core runs in two shapes:
//   - dev entry (`ops/zpet-canonical-validate.mjs`) via the esbuild-in-memory
//     importer bridge, and
//   - the standalone authoring bundle (`npm run build:authoring`) compiled
//     straight from the src modules.
// The output contract is frozen in `contracts/zpet-canonical-validation.v1.json`.

export const CANONICAL_VALIDATION_FORMAT = 'zpet-canonical-validation';
export const CANONICAL_VALIDATION_VERSION = 1;
export const CANONICAL_COMPONENT_NAME = 'zpet-canonical-validate';

// Read guards only; they keep a runaway directory from being slurped into
// memory. Package legality (including the canonical 520 MiB archive budget)
// stays with the canonical parser.
export const CANONICAL_DIRECTORY_READ_LIMITS = {
  maxBytes: 520 * 1024 * 1024,
  maxEntries: 4096,
};

export class CanonicalValidationError extends Error {}

function archiveKindForPath(resolvedPath) {
  const suffix = path.extname(resolvedPath).toLowerCase();
  if (suffix === '.zpet') return 'zpet';
  if (suffix === '.zip') return 'zip';
  return null;
}

async function readDirectoryEntries(root) {
  const entries = {};
  let totalBytes = 0;
  async function walk(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const full = path.join(directory, item.name);
      if (item.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!item.isFile()) {
        throw new CanonicalValidationError(
          `unsupported directory entry (symlink or special file): ${path.relative(root, full)}`,
        );
      }
      if (Object.keys(entries).length >= CANONICAL_DIRECTORY_READ_LIMITS.maxEntries) {
        throw new CanonicalValidationError(`package directory exceeds the read guard of ${CANONICAL_DIRECTORY_READ_LIMITS.maxEntries} entries`);
      }
      const bytes = new Uint8Array(await readFile(full));
      totalBytes += bytes.byteLength;
      if (totalBytes > CANONICAL_DIRECTORY_READ_LIMITS.maxBytes) {
        throw new CanonicalValidationError(`package directory exceeds the read guard of ${CANONICAL_DIRECTORY_READ_LIMITS.maxBytes} bytes`);
      }
      entries[path.relative(root, full).split(path.sep).join('/')] = bytes;
    }
  }
  await walk(root);
  return entries;
}

export function createCanonicalValidator(api) {
  function classifyManifestJson(manifestJson) {
    return manifestJson === null ? null : api.diagnosePetSuitePackageManifest(manifestJson);
  }

  async function validatePackageSource(packagePath) {
    if (typeof packagePath !== 'string' || packagePath.trim() === '') {
      throw new CanonicalValidationError('a package path is required');
    }
    const resolved = path.resolve(packagePath.trim());
    const info = await stat(resolved).catch(() => null);
    if (!info) {
      throw new CanonicalValidationError(`package source does not exist: ${resolved}`);
    }

    let kind;
    let bundle = null;
    let issue = null;
    if (info.isDirectory()) {
      kind = 'directory';
      const entries = await readDirectoryEntries(resolved);
      bundle = api.createPetSuitePackageBundleFromEntries(entries);
      if (!bundle) {
        const manifestBytes = entries['manifest.json'];
        issue = manifestBytes
          ? classifyManifestJson(new TextDecoder().decode(manifestBytes))
          : null;
      }
    } else {
      kind = archiveKindForPath(resolved);
      if (!kind) {
        throw new CanonicalValidationError(`unsupported package source (expected .zpet, .zip or a package directory): ${resolved}`);
      }
      const bytes = new Uint8Array(await readFile(resolved));
      bundle = await api.parsePetSuitePackageArchive(bytes);
      if (!bundle) {
        issue = classifyManifestJson(await api.readPetSuitePackageArchiveManifestJson(bytes));
      }
    }

    if (bundle?.manifest.version === 4) {
      const pixels = await api.validatePetSuiteClipBundlePixels(bundle, decodePetClipPage);
      if (!pixels.ok) {
        issue = pixels.issue;
        bundle = null;
      }
    }

    return {
      format: CANONICAL_VALIDATION_FORMAT,
      version: CANONICAL_VALIDATION_VERSION,
      ok: bundle !== null,
      source: { kind },
      result: {
        ok: bundle !== null,
        issue,
        summary: bundle ? projectPackageSummary(bundle) : null,
      },
    };
  }

  return { validatePackageSource };
}

export function createCanonicalValidatorCli(api) {
  const { validatePackageSource } = createCanonicalValidator(api);

  async function readAppVersion() {
    // The standalone bundle ships next to authoring-components.json; the dev
    // entry falls back to the repository package.json two levels up.
    const candidates = [
      { url: new URL('./authoring-components.json', import.meta.url), key: 'appVersion' },
      { url: new URL('../package.json', import.meta.url), key: 'version' },
    ];
    for (const candidate of candidates) {
      try {
        const raw = JSON.parse(new TextDecoder().decode(await readFile(candidate.url)));
        const version = raw?.[candidate.key];
        if (typeof version === 'string' && version.length > 0) {
          return version;
        }
      } catch {
        // try the next candidate
      }
    }
    return null;
  }

  async function main(argv = process.argv.slice(2)) {
    if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-V')) {
      console.log(JSON.stringify({
        format: CANONICAL_VALIDATION_FORMAT,
        version: CANONICAL_VALIDATION_VERSION,
        component: CANONICAL_COMPONENT_NAME,
        appVersion: await readAppVersion(),
      }, null, 2));
      return 0;
    }

    if (argv.length !== 1 || argv[0].startsWith('-')) {
      console.error('usage: zpet-canonical-validate <package .zpet/.zip path or package directory>');
      return 2;
    }

    let result;
    try {
      result = await validatePackageSource(argv[0]);
    } catch (error) {
      console.error(`[${CANONICAL_COMPONENT_NAME}] ${error instanceof Error ? error.message : String(error)}`);
      return 2;
    }

    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  return { main, validatePackageSource, readAppVersion };
}
