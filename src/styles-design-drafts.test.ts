import { describe, expect, it } from 'vitest';
import {
	styles,
	expectRuleContains,
	expectRuleOmits,
	expectNoRule,
} from './styles-contract-test-helper';

describe('design draft styles contract', () => {
	it('lets the search field styling vary per review draft and gives the third card the glass-plus-quiet hybrid treatment', () => {
			expectRuleContains('[data-design-draft-search-row]', [
				/padding:\s*var\(--pet-design-draft-search-padding\);/,
			/border:\s*var\(--pet-design-draft-search-border-width\)\s+solid\s+var\(--pet-design-draft-search-border\);/,
			/border-radius:\s*var\(--pet-design-draft-search-radius\);/,
		]);

		expectRuleContains('[data-design-draft="apple-quiet"]', [
			/--pet-design-draft-search-fill:\s*#fafafc;/,
			/--pet-design-draft-search-border:\s*rgba\(29,\s*29,\s*31,\s*0\.04\);/,
			/--pet-design-draft-search-border-width:\s*3px;/,
			/--pet-design-draft-search-radius:\s*11px;/,
		]);

		expectRuleContains('[data-design-draft="floating-glass-quiet-search"]', [
			/--pet-design-draft-panel-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.58\);/,
			/--pet-design-draft-panel-filter:\s*blur\(24px\)\s+saturate\(160%\);/,
			/--pet-design-draft-search-fill:\s*#fafafc;/,
			/--pet-design-draft-search-border:\s*rgba\(29,\s*29,\s*31,\s*0\.04\);/,
			/--pet-design-draft-search-border-width:\s*3px;/,
			/--pet-design-draft-search-radius:\s*11px;/,
		]);
	});

	it('styles the design-drafts page as a standalone review shell with a responsive comparison grid', () => {
		expectRuleContains('[data-design-drafts-root]', [
			/min-height:\s*100%;/,
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*32px;/,
			/padding:\s*32px;/,
			/background:\s*#f5f5f7;/,
			/color:\s*#1d1d1f;/,
		]);
		expectRuleContains('[data-design-drafts-header]', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*10px;/,
		]);
		expectRuleContains('[data-design-drafts-title]', [
			/margin:\s*0;/,
			/font-size:\s*40px;/,
			/font-weight:\s*600;/,
			/line-height:\s*1\.1;/,
		]);
		expectRuleContains('[data-design-drafts-copy]', [
			/max-width:\s*640px;/,
			/color:\s*rgba\(29,\s*29,\s*31,\s*0\.68\);/,
			/font-size:\s*17px;/,
			/line-height:\s*1\.47;/,
		]);
		expectRuleContains('[data-design-drafts-columns]', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(280px,\s*1fr\)\);/,
			/gap:\s*24px;/,
			/align-items:\s*start;/,
		]);
			expectRuleContains('[data-design-draft]', [
			/--pet-design-draft-panel-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.82\);/,
			/--pet-design-draft-panel-border:\s*rgba\(29,\s*29,\s*31,\s*0\.08\);/,
			/--pet-design-draft-grid-gap:\s*10px;/,
			/--pet-design-draft-selection-fill:\s*rgba\(29,\s*29,\s*31,\s*0\.05\);/,
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*18px;/,
			/padding:\s*20px;/,
			/border:\s*1px\s+solid\s+var\(--pet-design-draft-panel-border\);/,
			/border-radius:\s*24px;/,
			/background:\s*var\(--pet-design-draft-panel-fill\);/,
		]);
		expect(styles).not.toMatch(/\[data-design-drafts-root\]\s*>\s*header\s*\{/);
	});

	it('shares one picker styling contract across the draft panels while leaving search styling token-driven', () => {
		expectRuleContains('[data-design-draft-header]', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*6px;/,
		]);
		expectRuleContains('[data-design-draft-title]', [
			/margin:\s*0;/,
			/font-size:\s*28px;/,
			/font-weight:\s*600;/,
			/line-height:\s*1\.14;/,
		]);
		expectRuleContains('[data-design-draft-note]', [
			/margin:\s*0;/,
			/color:\s*rgba\(29,\s*29,\s*31,\s*0\.68\);/,
			/font-size:\s*13px;/,
		]);
		expectRuleContains('[data-design-draft-search-row]', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/padding:\s*var\(--pet-design-draft-search-padding\);/,
			/border:\s*var\(--pet-design-draft-search-border-width\)\s+solid\s+var\(--pet-design-draft-search-border\);/,
			/border-radius:\s*var\(--pet-design-draft-search-radius\);/,
			/background:\s*var\(--pet-design-draft-search-fill\);/,
		]);
		expectRuleContains('[data-design-draft-search-label]', [
			/width:\s*100%;/,
			/display:\s*grid;/,
			/gap:\s*4px;/,
		]);
		expectRuleContains('[data-design-draft-search-copy]', [
			/color:\s*rgba\(29,\s*29,\s*31,\s*0\.48\);/,
			/font-size:\s*11px;/,
			/font-weight:\s*600;/,
			/text-transform:\s*uppercase;/,
		]);
		expectRuleContains('[data-design-draft-search]', [
			/width:\s*100%;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/font-size:\s*14px;/,
			/color:\s*inherit;/,
		]);
		expectRuleContains('[data-design-draft-grid]', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
			/gap:\s*var\(--pet-design-draft-grid-gap\);/,
		]);
		expectRuleContains('[data-design-draft-thumbnail]', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*8px;/,
			/padding:\s*10px;/,
			/border:\s*1px\s+solid\s+var\(--pet-design-draft-card-border\);/,
			/border-radius:\s*18px;/,
			/background:\s*var\(--pet-design-draft-card-fill\);/,
		]);
		expectRuleContains('[data-design-draft-thumbnail-label]', [
			/margin:\s*0;/,
			/font-size:\s*12px;/,
			/font-weight:\s*500;/,
			/line-height:\s*1\.4;/,
		]);
		expectRuleContains('[data-design-draft-thumbnail-image]', [
			/display:\s*block;/,
			/width:\s*100%;/,
			/aspect-ratio:\s*1\s*\/\s*1;/,
			/border-radius:\s*14px;/,
			/background:\s*var\(--pet-design-draft-image-frame-fill\);/,
		]);
		expectRuleContains('[data-design-draft-item][data-selected="true"]', [
			/border-color:\s*var\(--pet-design-draft-selection-border\);/,
			/background:\s*var\(--pet-design-draft-selection-fill\);/,
			/box-shadow:\s*var\(--pet-design-draft-selection-shadow\);/,
		]);
		expectRuleContains('[data-design-draft-selected]', [
			/display:\s*grid;/,
			/gap:\s*10px;/,
			/padding:\s*14px;/,
			/border:\s*1px\s+solid\s+var\(--pet-design-draft-selected-border\);/,
			/border-radius:\s*18px;/,
			/background:\s*var\(--pet-design-draft-selected-fill\);/,
		]);
		expectRuleContains('[data-design-draft-selected-heading]', [
			/margin:\s*0;/,
			/font-size:\s*11px;/,
			/font-weight:\s*600;/,
			/text-transform:\s*uppercase;/,
		]);
		expectRuleContains('[data-design-draft-selected-label]', [
			/margin:\s*0;/,
			/font-size:\s*14px;/,
			/font-weight:\s*500;/,
			/line-height:\s*1\.4;/,
		]);
		expect(styles).not.toMatch(/\[data-design-draft\]\s*>\s*header\s*h2\s*\{/);
		expect(styles).not.toMatch(/\[data-design-draft-search-row\]\s+label\s*\{/);
		expect(styles).not.toMatch(/\[data-design-draft-search-row\]\s+span\s*\{/);
		expect(styles).not.toMatch(/\[data-design-draft-thumbnail\]\s+span\s*\{/);
		expect(styles).not.toMatch(/\[data-design-draft-selected\]\s+strong\s*\{/);
		expect(styles).not.toMatch(/\[data-design-draft-selected\]\s+span\s*\{/);
	});

	it('keeps Apple Quiet and the hybrid draft limited to intentional variant overrides', () => {
		expectRuleContains('[data-design-draft="apple-quiet"]', [
			/--pet-design-draft-search-fill:\s*#fafafc;/,
			/--pet-design-draft-search-border:\s*rgba\(29,\s*29,\s*31,\s*0\.04\);/,
			/--pet-design-draft-search-border-width:\s*3px;/,
			/--pet-design-draft-search-radius:\s*11px;/,
		]);
		expectRuleOmits('[data-design-draft="apple-quiet"]', [
			/display:\s*flex;/,
			/gap:\s*18px;/,
			/background:\s*var\(--pet-design-draft-panel-fill\);/,
		]);
		expectRuleContains('[data-design-draft="floating-glass"]', [
			/--pet-design-draft-panel-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.58\);/,
			/--pet-design-draft-panel-border:\s*rgba\(255,\s*255,\s*255,\s*0\.62\);/,
			/--pet-design-draft-panel-shadow:\s*0\s+20px\s+40px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/,
			/--pet-design-draft-panel-filter:\s*blur\(24px\)\s+saturate\(160%\);/,
			/--pet-design-draft-selection-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.84\);/,
		]);
		expectRuleOmits('[data-design-draft="floating-glass"]', [
			/display:\s*flex;/,
			/padding:\s*20px;/,
			/border-radius:\s*24px;/,
		]);
		expectRuleContains('[data-design-draft="floating-glass-quiet-search"]', [
			/--pet-design-draft-panel-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.58\);/,
			/--pet-design-draft-panel-filter:\s*blur\(24px\)\s+saturate\(160%\);/,
			/--pet-design-draft-search-fill:\s*#fafafc;/,
			/--pet-design-draft-search-border-width:\s*3px;/,
			/--pet-design-draft-card-border:\s*rgba\(255,\s*255,\s*255,\s*0\.5\);/,
			/--pet-design-draft-selection-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.84\);/,
		]);
		expectRuleOmits('[data-design-draft="floating-glass-quiet-search"]', [
			/display:\s*flex;/,
			/gap:\s*18px;/,
			/background:\s*var\(--pet-design-draft-panel-fill\);/,
		]);
		expectNoRule('[data-design-draft="soft-utility"]');
	});
});
