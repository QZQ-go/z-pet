import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildJsNotices, JS_NOTICE_NAME } from './build-js-notices.mjs';

// Build the standalone authoring components (ZP-2026-0152) into
// `dist-authoring/`. Unlike the dev entries, which rebuild the src module
// graph in memory through esbuild at import time, these bundles are
// self-contained: the Python authoring tools and app distribution consume
// them with a plain Node interpreter and no checkout, no esbuild, no
// npm install at run time.

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
// Tests/build consumers can supply an isolated output root without mutating
// the live app's resources while another build reads them.
const outputRootIndex = process.argv.indexOf('--output-root');
if (process.argv.length > 2 && (outputRootIndex !== 2 || process.argv.length !== 4 || !process.argv[3])) {
  throw new Error('Usage: build-authoring-components.mjs [--output-root <directory>]');
}
const outputRoot = outputRootIndex === -1 ? repoRoot : path.resolve(process.argv[3]);
const outDir = path.resolve(outputRoot, 'dist-authoring');
const resourceDir = path.resolve(outputRoot, 'src-tauri/resources/authoring/components');
const vendorLockPath = path.join(repoRoot, 'ops/authoring/zpet-tool-v2.lock.json');

const pkg = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'));

const entrySource = `
import { createCanonicalValidatorCli } from './zpet-canonical-validate-core.mjs';
import { parsePetSuitePackageArchive, readPetSuitePackageArchiveManifestJson } from '../src/suite/pet-suite-package-archive';
import { diagnosePetSuitePackageManifest } from '../src/suite/pet-suite-package-manifest';
import { createPetSuitePackageBundleFromEntries } from '../src/suite/pet-suite-package-source';
import { validatePetSuiteClipBundlePixels } from '../src/suite/pet-suite-clip-package';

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
`;

const components = [
  {
    name: 'zpet-canonical-validate',
    path: 'zpet-canonical-validate.mjs',
    contract: 'zpet-canonical-validation',
    contractVersion: 1,
    description: 'Canonical .zpet v3/v4 validation adapter over the app parser (parsePetSuitePackageArchive / createPetSuitePackageBundleFromEntries).',
  },
];

const vendorLock = JSON.parse(await readFile(vendorLockPath, 'utf8'));
if (vendorLock.format !== 'z-pet-vendored-authoring-component'
  || vendorLock.version !== 1
  || vendorLock.name !== 'zpet-v2-assembler'
  || vendorLock.componentVersion !== '0.3.6'
  || vendorLock.sourceRepository !== 'QZQ/z-pet-tool'
  || vendorLock.sourceCommit !== '2417597985b0244be1f6598ef68116b5d27ae113'
  || !Array.isArray(vendorLock.files)
  || vendorLock.files.length !== 4) {
	throw new Error('Invalid pinned z-pet-tool v2 source lock');
}

const expectedVendorFiles = new Map([
	['ops/authoring/vendor/zpet-tool-v2/bgremove/__init__.py', 'python/bgremove/__init__.py'],
	['ops/authoring/vendor/zpet-tool-v2/bgremove/zpet.py', 'python/bgremove/zpet.py'],
	['ops/authoring/vendor/zpet-tool-v2/bgremove/zpet_v2.py', 'python/bgremove/zpet_v2.py'],
	['ops/authoring/vendor/zpet-tool-v2/bgremove/contracts/hatch-interaction-profile.v2.json', 'python/bgremove/contracts/hatch-interaction-profile.v2.json'],
]);
for (const root of [outDir, resourceDir]) {
	await rm(path.join(root, 'python/bgremove'), { recursive: true, force: true });
}

const vendorFiles = [];
for (const file of vendorLock.files) {
	if (typeof file.source !== 'string' || typeof file.path !== 'string'
		|| expectedVendorFiles.get(file.source) !== file.path) {
		throw new Error('Unsafe path in z-pet-tool v2 source lock');
	}
	const bytes = await readFile(path.resolve(repoRoot, file.source));
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	if (bytes.byteLength !== file.bytes || sha256 !== file.sha256) {
		throw new Error(`Pinned z-pet-tool v2 source mismatch: ${file.source}`);
	}
	vendorFiles.push({ path: file.path, bytes: bytes.byteLength, sha256 });
	for (const root of [outDir, resourceDir]) {
		const destination = path.resolve(root, file.path);
		if (!destination.startsWith(root + path.sep)) throw new Error('z-pet-tool v2 target escaped component directory');
		await mkdir(path.dirname(destination), { recursive: true });
		await writeFile(destination, bytes);
	}
}
if (vendorFiles.length !== expectedVendorFiles.size
	|| new Set(vendorFiles.map(({ path: relative }) => relative)).size !== expectedVendorFiles.size) {
	throw new Error('Incomplete or duplicated z-pet-tool v2 source lock');
}

await mkdir(outDir, { recursive: true });

// Photon loads its sibling .wasm via fs in Node. The distributed validator
// must run as a single file, including on a machine with no node_modules.
const inlinePhotonWasm = {
  name: 'inline-photon-wasm',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]photon-node[\\/]photon_rs\.js$/ }, async ({ path: file }) => {
      const source = await readFile(file, 'utf8');
      const load = `const path = require('path').join(__dirname, 'photon_rs_bg.wasm');
const bytes = require('fs').readFileSync(path);`;
      if (!source.includes(load)) throw new Error('Check the pinned Photon WebAssembly loader');
      return { contents: source.replace(load, "const bytes = require('./photon_rs_bg.wasm');"), loader: 'js' };
    });
  },
};

const bundledModules = new Set();
for (const component of components) {
  const result = await build({
    absWorkingDir: repoRoot,
    stdin: {
      contents: entrySource,
      resolveDir: here,
      sourcefile: 'zpet-canonical-validate-entry.mjs',
      loader: 'js',
    },
    bundle: true,
    metafile: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile: path.join(outDir, component.path),
    plugins: [inlinePhotonWasm],
    loader: { '.wasm': 'binary', '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.jpeg': 'empty' },
    banner: {
      js: `// Generated by npm run build:authoring. See ${JS_NOTICE_NAME} for bundled dependency licenses.
import { createRequire as createAuthoringRequire } from "node:module";
const require = createAuthoringRequire(import.meta.url);`,
    },
    logLevel: 'silent',
  });
  if (result.errors.length > 0) {
    throw new Error(`esbuild failed for ${component.name}: ${JSON.stringify(result.errors)}`);
  }
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [modulePath, module] of Object.entries(output.inputs)) {
      if (module.bytesInOutput > 0) bundledModules.add(modulePath);
    }
  }
}

const notices = await buildJsNotices(repoRoot, bundledModules);
const vendorLicense = path.join(path.dirname(vendorLockPath), 'vendor/zpet-tool-v2/LICENSE');
for (const root of [outDir, resourceDir]) {
  await writeFile(path.join(root, JS_NOTICE_NAME), notices, 'utf8');
}
await copyFile(vendorLicense, path.join(outDir, 'zpet-tool-v2-MIT.txt'));

const manifestEntries = [];
for (const component of components) {
  const filePath = path.join(outDir, component.path);
  const bytes = await readFile(filePath);
  manifestEntries.push({
    ...component,
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
}

const manifest = {
  format: 'z-pet-authoring-components',
  version: 1,
  appVersion: pkg.version,
  generatedAt: new Date().toISOString(),
  components: [
		...manifestEntries,
		{
			name: 'zpet-v2-assembler',
			version: vendorLock.componentVersion,
			contract: 'zpet-authoring-config',
			contractVersion: 1,
			sourceRepository: vendorLock.sourceRepository,
			sourceCommit: vendorLock.sourceCommit,
			files: vendorFiles,
		},
	],
};

await writeFile(path.join(outDir, 'authoring-components.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

// Tauri already bundles `src-tauri/resources/authoring/` as `authoring/`.
// Mirror the standalone artifacts into that app-resource tree so the build
// hook's output is included in desktop packages without a checkout-time path
// to dist-authoring or any build tool at runtime.
await mkdir(resourceDir, { recursive: true });
for (const component of manifestEntries) {
  await copyFile(path.join(outDir, component.path), path.join(resourceDir, component.path));
}
console.log(`[build:authoring] zpet-v2-assembler ${vendorLock.componentVersion} from ${vendorLock.sourceCommit.slice(0, 12)} -> python/bgremove/ (${vendorFiles.length} locked files)`);
await writeFile(path.join(resourceDir, 'authoring-components.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

for (const component of manifestEntries) {
  console.log(`[build:authoring] ${component.name} -> dist-authoring/${component.path} + resources/authoring/components/${component.path} (${component.bytes} bytes, sha256 ${component.sha256.slice(0, 16)}…)`);
}
