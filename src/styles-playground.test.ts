import { describe, expect, it } from 'vitest';
import {
	playgroundStyles,
	expectRuleContains,
} from './styles-contract-test-helper';

describe('playground styles contract', () => {
	it('keeps review content selectable and independently scrollable', () => {
		expectRuleContains('body[data-playground-selection="text"]', [
			/user-select:\s*text;/,
			/-webkit-user-select:\s*text;/,
		]);
		expectRuleContains('.pet-playground-nav', [
			/min-height:\s*0;/,
			/overflow:\s*auto;/,
		]);
		expectRuleContains('.pet-playground-stage', [
			/min-height:\s*0;/,
			/overflow:\s*auto;/,
		]);
		expect(playgroundStyles).toMatch(/@media\s*\(max-width:\s*1120px\)\s*{[\s\S]*?\.pet-playground-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
	});

	it('keeps the blueprint workspace fitted to the review stage', () => {
		expectRuleContains('.pet-playground-stage:has(> .pet-action-workflow)', [
			/grid-template-rows:\s*minmax\(0,\s*1fr\);/,
		]);
		expectRuleContains('.pet-playground-stage > .pet-action-workflow', [
			/align-self:\s*stretch;/,
			/min-height:\s*0;/,
		]);
	});

	it('keeps standalone workspaces clear of navigation and titlebar controls', () => {
		expectRuleContains('.pet-playground-shell[data-playground-frame="standalone"] .pet-playground-nav', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-playground-shell[data-playground-frame="standalone"] .pet-playground-stage', [
			/padding:\s*var\(--pet-playground-standalone-titlebar-height\)\s+0\s+0;/,
		]);
		expectRuleContains('.pet-playground-titlebar > .pet-shell-titlebar-drag-region', [
			/position:\s*absolute;/,
			/inset:\s*0;/,
			/pointer-events:\s*auto;/,
		]);
		expectRuleContains('.pet-playground-titlebar__back', [
			/pointer-events:\s*auto;/,
		]);
		expectRuleContains('.pet-playground-titlebar__slot', [
			/min-width:\s*0;/,
			/pointer-events:\s*auto;/,
		]);
	});
});
