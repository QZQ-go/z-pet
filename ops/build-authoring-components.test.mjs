import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputs = [];
afterEach(() => outputs.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

describe('authoring component distribution build', () => {
	it('mirrors the canonical validator and pinned v2 assembler into Tauri resources', () => {
		const output = mkdtempSync(path.join(tmpdir(), 'zpet-authoring-components-test-'));
		outputs.push(output);
		execFileSync(process.execPath, ['ops/build-authoring-components.mjs', '--output-root', output], {
			cwd: repoRoot,
			stdio: 'pipe',
		});

		const distRoot = path.join(output, 'dist-authoring');
		const resourceRoot = path.join(output, 'src-tauri/resources/authoring/components');
		const distManifestBytes = readFileSync(path.join(distRoot, 'authoring-components.json'));
		const resourceManifestBytes = readFileSync(path.join(resourceRoot, 'authoring-components.json'));
		const manifest = JSON.parse(distManifestBytes.toString('utf8'));

		expect(resourceManifestBytes).toEqual(distManifestBytes);
		const notices = readFileSync(path.join(distRoot, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
		expect(notices).toContain('fflate@');
		expect(notices).toContain(readFileSync(path.join(repoRoot, 'node_modules/fflate/LICENSE'), 'utf8').trimEnd());
		expect(readFileSync(path.join(resourceRoot, 'THIRD-PARTY-NOTICES.txt'), 'utf8')).toBe(notices);
		expect(readFileSync(path.join(distRoot, 'zpet-tool-v2-MIT.txt'))).toEqual(
			readFileSync(path.join(repoRoot, 'ops/authoring/vendor/zpet-tool-v2/LICENSE')),
		);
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
			version: '0.3.4',
			sourceRepository: 'QZQ/z-pet-tool',
      sourceCommit: '75c165cd4e3f9dc0cca8a0af12117a233caa9737',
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
