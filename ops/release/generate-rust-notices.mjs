import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const manifestPath = 'src-tauri/Cargo.toml';
const lockPath = 'src-tauri/Cargo.lock';
const resourcePath = 'src-tauri/resources/dependency-notices';
const noticePath = `${resourcePath}/RUST-THIRD-PARTY-NOTICES.txt`;
const exceptionsPath = 'ops/release/rust-notices';
const targets = ['aarch64-apple-darwin', 'x86_64-pc-windows-msvc'];
const registry = 'registry+https://github.com/rust-lang/crates.io-index';
const licenseFilename = /^(?:licen[cs]es?|copying|unlicense|notice|copyright)(?:$|[._-])/i;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const normalize = (text) => text.replaceAll('\r\n', '\n');
const packageKey = ({ name, version }) => `${name}@${version}`;

function cargo(command, args) {
  return execFileSync('cargo', [command, '--locked', '--manifest-path', manifestPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

// Read the four fixed fields of Cargo's generated registry package blocks.
function registryChecksums(lock) {
  const checksums = new Map();
  for (const block of lock.split(/^\[\[package\]\]$/m).slice(1)) {
    const name = block.match(/^name = "([\w-]+)"$/m)?.[1];
    const version = block.match(/^version = "([\w.+-]+)"$/m)?.[1];
    const source = block.match(/^source = "([^"]+)"$/m)?.[1];
    const checksum = block.match(/^checksum = "([0-9a-f]{64})"$/m)?.[1];
    if (source === registry && name && version && checksum) {
      checksums.set(packageKey({ name, version }), checksum);
    }
  }
  return checksums;
}

async function resolveReleasePackages() {
  const config = JSON.parse(await readFile(resolve(repoRoot, 'src-tauri/tauri.conf.json'), 'utf8'));
  const selected = new Map();
  const targetSummary = [];
  for (const target of targets) {
    const platform = target.endsWith('darwin') ? 'macos' : 'windows';
    const overlay = JSON.parse(await readFile(resolve(repoRoot, `src-tauri/tauri.${platform}.conf.json`), 'utf8'));
    // Tauri CLI 2.10.1 adds this feature before invoking cargo build.
    const features = [...new Set(['tauri/custom-protocol', ...(overlay.build?.features ?? config.build?.features ?? [])])];
    const metadata = JSON.parse(cargo('metadata', ['--format-version', '1', '--filter-platform', target, '--features', features.join(',')]));
    const candidates = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
    const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
    const { root } = metadata.resolve;
    if (candidates.get(root)?.name !== 'z-pet') throw new Error(`Unexpected z-pet Cargo workspace for ${target}`);
    // A cross-target cargo tree can pick up the current host's proc-macro dependencies.
    // The metadata graph gives a stable, conservative set for each release target.
    const pending = [root];
    const visited = new Set();
    while (pending.length > 0) {
      const id = pending.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      for (const dependency of nodes.get(id).deps) {
        if (dependency.dep_kinds.some(({ kind }) => kind === null)) pending.push(dependency.pkg);
      }
      if (id === root) continue;
      const pkg = candidates.get(id);
      if (pkg?.source !== registry) throw new Error(`Missing crates.io metadata for ${id} on ${target}`);
      const key = packageKey(pkg);
      if (!selected.has(key)) selected.set(key, { ...pkg, targets: [] });
      selected.get(key).targets.push(target);
    }
    targetSummary.push(`${target}: ${visited.size - 1} packages (features: ${features.join(', ')})`);
  }
  return { selected, targetSummary };
}

async function collectLicenseFiles(pkg, entry, usedSources) {
  const root = dirname(pkg.manifest_path);
  const paths = new Set((await readdir(root, { withFileTypes: true }))
    .filter((file) => file.isFile() && licenseFilename.test(file.name))
    .map((file) => file.name));
  if (pkg.license_file) paths.add(pkg.license_file);
  for (const path of entry?.archiveMembers ?? []) paths.add(path);

  const files = [];
  for (const path of [...paths].sort()) {
    const absolutePath = resolve(root, path);
    const member = relative(root, absolutePath).split(sep).join('/');
    if (member.startsWith('../') || !member) throw new Error(`Unexpected license path in ${pkg.id}: ${path}`);
    files.push([`crate archive member ${member}`, await readFile(absolutePath)]);
  }
  if (entry?.files.length) {
    const vcs = JSON.parse(await readFile(resolve(root, '.cargo_vcs_info.json'), 'utf8'));
    if (vcs.git?.sha1 !== entry.revision || vcs.git.dirty) {
      throw new Error(`Unexpected upstream revision for ${packageKey(pkg)}`);
    }
    for (const { file, source, sha256: expected } of entry.files) {
      const bytes = await readFile(resolve(repoRoot, exceptionsPath, file));
      if (sha256(bytes) !== expected) throw new Error(`Upstream license checksum mismatch for ${file}`);
      usedSources.add(file);
      files.push([source.replace('{revision}', entry.revision), bytes]);
    }
  }
  if (!files.length) throw new Error(`No license text found for ${packageKey(pkg)}`);
  return files;
}

async function generate() {
  const manifest = normalize(await readFile(resolve(repoRoot, manifestPath), 'utf8'));
  const lock = normalize(await readFile(resolve(repoRoot, lockPath), 'utf8'));
  const lockChecksums = registryChecksums(lock);
  const { selected, targetSummary } = await resolveReleasePackages();
  const { sources, packages } = JSON.parse(await readFile(resolve(repoRoot, exceptionsPath, 'exceptions.json'), 'utf8'));
  const usedSources = new Set();
  const texts = new Map();
  const sections = [];
  for (const key of [...selected.keys()].sort()) {
    const pkg = selected.get(key);
    const entry = packages[key];
    const checksum = lockChecksums.get(key);
    if (!pkg.license || !checksum) throw new Error(`Missing locked license metadata or checksum for ${key}`);
    const files = await collectLicenseFiles(pkg, entry && {
      revision: entry.revision,
      archiveMembers: entry.archiveMembers,
      files: (entry.sources ?? []).map((name) => ({ file: name, ...sources[name] })),
    }, usedSources);
    const origins = files.map(([origin, bytes]) => {
      const text = normalize(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
      const textHash = sha256(text);
      texts.set(textHash, text);
      return `  Text ${textHash}\n    Source: ${origin}\n    Source SHA-256: ${sha256(bytes)}`;
    });
    sections.push([
      `${key} (${pkg.license})`,
      `  Targets: ${pkg.targets.join(', ')}`,
      `  Archive: https://static.crates.io/crates/${pkg.name}/${pkg.name}-${pkg.version}.crate`,
      `  Archive SHA-256: ${checksum}`,
      ...origins,
    ].join('\n'));
  }
  const stalePackages = Object.keys(packages).filter((key) => !selected.has(key));
  const unusedSources = Object.keys(sources).filter((file) => !usedSources.has(file));
  if (stalePackages.length || unusedSources.length) {
    throw new Error(`Remove obsolete license exceptions: ${[...stalePackages, ...unusedSources].join(', ')}`);
  }

  const header = [
    'Third-party notices for Rust dependencies of z-pet',
    'Generated by ops/release/generate-rust-notices.mjs from locked, target-filtered Cargo metadata v1 normal dependencies.',
    `Cargo.toml SHA-256: ${sha256(manifest)}`,
    `Cargo.lock SHA-256: ${sha256(lock)}`,
    ...targetSummary,
    `Total distinct package versions: ${selected.size}`,
    '',
    'The target graphs conservatively include proc macros and may list crates resolved through feature unification but absent from the binaries.',
    'Archive hashes come from Cargo.lock. Identical license texts are listed once after normalizing line endings.',
    'The SPDX reference texts supplement the cited upstream license references where upstream does not provide the full license text.',
    'See NATIVE-NOTICES.txt for MPL source availability, root certificate data and WebView2 Loader notices.',
  ].join('\n');
  const separator = '\n\n----------------------------------------------------------------------------\n\n';
  const licenseTexts = [...texts.keys()].sort().map((hash) => `License text ${hash}\n\n${texts.get(hash)}`);
  return `${[header, ...sections, ...licenseTexts].join(separator)}\n`;
}

const [mode, ...extra] = process.argv.slice(2);
if (!['--check', '--write'].includes(mode) || extra.length) {
  console.error('Usage: node ops/release/generate-rust-notices.mjs --check|--write');
  process.exit(2);
}
try {
  const notices = await generate();
  const output = resolve(repoRoot, noticePath);
  if (mode === '--write') {
    await writeFile(output, notices);
  } else if (notices !== await readFile(output, 'utf8')) {
    throw new Error(`${noticePath} is stale. Run npm run release:rust-notices -- --write.`);
  }
  console.log(`${mode === '--write' ? 'Wrote' : 'Verified'} ${noticePath}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
