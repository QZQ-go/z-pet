import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./bootstrap/chat-transport-smoke-view.ts', import.meta.url), 'utf8');

describe('chat transport smoke view contract', () => {
	it('keeps its diagnostic surface on canonical theme tokens', () => {
		expect(source).not.toMatch(/style="[^"]*#[0-9a-fA-F]{3,8}\b/);
		expect(source).not.toMatch(/style="[^"]*rgba?\(/);
		expect(source).toContain('font: 13px/1.5 var(--pet-ui-font-mono)');
		expect(source).toContain('color: var(--pet-ui-content-primary)');
		expect(source).toContain('background: var(--pet-ui-bg)');
		expect(source).toContain('border: 1px solid var(--pet-ui-border-strong)');
		expect(source).toContain('background: var(--pet-ui-surface-raised)');
	});
});
