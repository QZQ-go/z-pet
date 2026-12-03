import { readdir, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

export const JS_NOTICE_NAME = 'THIRD-PARTY-NOTICES.txt';
const tauriPlugins = new Set([
  '@tauri-apps/plugin-dialog',
  '@tauri-apps/plugin-opener',
  '@tauri-apps/plugin-store',
]);

export async function buildJsNotices(repoRoot, moduleIds) {
  repoRoot = resolve(repoRoot);
  const lock = JSON.parse(await readFile(resolve(repoRoot, 'package-lock.json'), 'utf8'));
  const packages = new Set();
  const root = `${repoRoot.replaceAll(sep, '/')}/`;
  for (const id of moduleIds) {
    if (id.startsWith('\0vite/')) {
      packages.add('node_modules/vite');
    } else {
      const path = resolve(repoRoot, id.split('?')[0]).replaceAll(sep, '/');
      if (!path.startsWith(root)) continue;
      const packagePath = path.slice(root.length).match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
      if (packagePath) packages.add(packagePath);
    }
  }

  const sections = ['Third-party notices for JavaScript bundled with z-pet'];
  for (const packagePath of [...packages].sort()) {
    const entry = lock.packages[packagePath];
    const directory = resolve(repoRoot, packagePath);
    const { name, version } = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
    if (!entry?.license || entry.version !== version) {
      throw new Error(`Missing or mismatched locked license metadata for ${packagePath}`);
    }
    let license = entry.license;
    let files;
    if (name === '@tauri-apps/api' || tauriPlugins.has(name)) {
      license = 'MIT';
      // The plugin npm archives carry only an SPDX notice. Their upstream
      // MIT text matches the text shipped in the Tauri API package.
      files = [
        resolve(repoRoot, 'node_modules/@tauri-apps/api/LICENSE-MIT'),
        resolve(directory, 'LICENSE.spdx'),
      ];
    } else {
      files = (await readdir(directory, { withFileTypes: true }))
        .filter((file) => file.isFile() && /^(?:licen[sc]e|copying|notice)(?:$|[._-])/i.test(file.name))
        .map((file) => resolve(directory, file.name))
        .sort();
    }
    if (files.length === 0) throw new Error(`No license text found for ${name}@${version}`);
    const texts = await Promise.all(files.map((file) => readFile(file, 'utf8')));
    sections.push(`${name}@${version} (${license})\n\n${texts.map((text) => text.trimEnd()).join('\n\n')}`);
  }
  return `${sections.join('\n\n----------------------------------------------------------------------------\n\n')}\n`;
}
