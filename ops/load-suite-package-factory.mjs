import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Node authoring consumes the TypeScript factory directly. Bitmap imports are
// irrelevant to stable built-in ids, so the adapter omits bundled image bytes.
const build = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/suite/pet-suite-package-factory.ts', import.meta.url))],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.jpeg': 'empty' },
});

export const { createSystemBackedPetSuiteManifest } = await import(
  `data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString('base64')}`
);
