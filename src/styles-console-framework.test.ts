import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readSource(relativePath: string): string {
	return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

const appRendering = readSource('./console/app-rendering.ts');
const consoleCss = readSource('./styles/console.css');
const appShellCss = readSource('./styles/app-shell.css');

// Visual judgment lives in real-page review; these contracts protect shell behavior.
describe('console UI framework contract', () => {
	it('keeps real console workspace and scroll anchors wired into markup and CSS', () => {
		expect(appRendering).toContain('data-console-main-scroll');
		expect(appRendering).toContain('data-console-workspace="${sectionMeta.id}"');
		expect(appRendering).toContain('data-console-workspace-header');
		expect(appRendering).toContain('data-console-workspace-status');
		expect(appRendering).toContain('data-console-workspace-body');
		expect(appRendering).toContain('${panelMarkup}');
		expect(appShellCss).toMatch(/\.pet-console-main\s*{[\s\S]*?min-width:\s*0;[\s\S]*?overflow:\s*auto;/);
		expect(consoleCss).toMatch(/\.pet-console-workspace\s*{[\s\S]*?min-width:\s*0;/);
		expect(consoleCss).toMatch(/\.pet-console-workspace\s*>\s*\*\s*{[\s\S]*?min-width:\s*0;/);
	});
});
