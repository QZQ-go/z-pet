import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('authoring component distribution build', () => {
	it('mirrors the canonical validator and pinned v2 assembler into Tauri resources', () => {
		execFileSync(process.execPath, ['ops/build-authoring-components.mjs'], {
			cwd: repoRoot,
			stdio: 'pipe',
		});

		const distRoot = path.join(repoRoot, 'dist-authoring');
		const resourceRoot = path.join(repoRoot, 'src-tauri/resources/authoring/components');
		const distManifestBytes = readFileSync(path.join(distRoot, 'authoring-components.json'));
		const resourceManifestBytes = readFileSync(path.join(resourceRoot, 'authoring-components.json'));
		const manifest = JSON.parse(distManifestBytes.toString('utf8'));

		expect(resourceManifestBytes).toEqual(distManifestBytes);
		expect(manifest).toMatchObject({
			format: 'z-pet-authoring-components',
			version: 1,
		});
		const canonical = manifest.components.find(({ name }) => name === 'zpet-canonical-validate');
		expect(canonical).toMatchObject({
			name: 'zpet-canonical-validate',
			path: 'zpet-canonical-validate.mjs',
			contract: 'zpet-canonical-validation',
			contractVersion: 1,
		});
		const assembler = manifest.components.find(({ name }) => name === 'zpet-v2-assembler');
		expect(assembler).toMatchObject({
			version: '0.2.0',
			sourceRepository: 'QZQ/z-pet-tool',
			sourceCommit: '9d424a8a10129ab8398ccaaf8807585526a1faa4',
		});
		expect(assembler.files).toHaveLength(4);

		for (const component of manifest.components) {
			if (component.name === 'zpet-canonical-validate') {
				const distBytes = readFileSync(path.join(distRoot, component.path));
				const resourceBytes = readFileSync(path.join(resourceRoot, component.path));
				expect(resourceBytes).toEqual(distBytes);
				expect(resourceBytes.byteLength).toBe(component.bytes);
				expect(createHash('sha256').update(resourceBytes).digest('hex')).toBe(component.sha256);
			} else {
				for (const file of component.files) {
					const distBytes = readFileSync(path.join(distRoot, file.path));
					const resourceBytes = readFileSync(path.join(resourceRoot, file.path));
					expect(resourceBytes).toEqual(distBytes);
					expect(resourceBytes.byteLength).toBe(file.bytes);
					expect(createHash('sha256').update(resourceBytes).digest('hex')).toBe(file.sha256);
				}
			}
		}
	});
});
