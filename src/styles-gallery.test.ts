import { describe, expect, it } from 'vitest';
import {
	styles,
	consoleAssetsGalleryStyles,
	actionEditorStyles,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectRuleContains,
	expectNoRuleIn,
} from './styles-contract-test-helper';

describe('gallery styles contract', () => {
	it('styles the gallery as a flat tiled library with lightweight overflow actions', () => {
	    expectRuleContainsFrom(styles, '.pet-ui-list-toolbar', [
	      /display:\s*flex;/,
	      /align-items:\s*center;/,
	      /justify-content:\s*space-between;/,
	      /gap:\s*12px;/,
	      /border-radius:\s*8px;/,
	    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-pagination', [
	      /display:\s*inline-flex;/,
	      /align-items:\s*center;/,
	      /gap:\s*8px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library', [
	      /display:\s*grid;/,
	      /grid-template-columns:\s*minmax\(0,\s*1fr\);/,
	      /gap:\s*12px;/,
	      /min-width:\s*0;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__toolbar', [
	      /padding:\s*8px\s+10px;/,
	      /border-radius:\s*10px;/,
	      /background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*68%,\s*transparent\);/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter', [
	      /display:\s*flex;/,
	      /align-items:\s*center;/,
	      /gap:\s*7px;/,
	      /font-size:\s*12px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter-select', [
	      /width:\s*116px;/,
	      /min-height:\s*var\(--pet-ui-select-menu-trigger-height,\s*30px\);/,
	      /padding:\s*0\s+26px\s+0\s+10px;/,
	      /border-radius:\s*7px;/,
	      /background-color:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*74%,\s*transparent\);/,
	      /background-size:\s*4px\s+4px,\s*4px\s+4px;/,
	      /font-size:\s*13px;/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter-select:hover,\n.pet-gallery-library__filter-select:focus-visible', [
	      /border-color:\s*var\(--pet-console-border-strong\);/,
	      /background-color:\s*var\(--pet-console-surface\);/,
	      /box-shadow:\s*0\s+0\s+0\s+2px\s+color-mix\(in srgb,\s*var\(--pet-console-accent\)\s*9%,\s*transparent\);/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__meta', [
	      /gap:\s*10px;/,
	      /justify-content:\s*flex-end;/,
	      /color:\s*var\(--pet-console-subtle\);/,
	      /font-size:\s*13px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination', [
	      /gap:\s*4px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination > .pet-ui-button', [
	      /--pet-ui-button-min-height:\s*30px;/,
	      /--pet-ui-button-padding:\s*0\s+8px;/,
	      /--pet-ui-button-radius:\s*8px;/,
	      /--pet-ui-button-hover-bg:\s*color-mix\(in srgb,\s*var\(--pet-console-text\)\s*6%,\s*transparent\);/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination .pet-ui-pagination__status', [
	      /min-width:\s*62px;/,
	      /font-family:\s*var\(--pet-console-font-body\);/,
	      /font-size:\s*13px;/,
	      /letter-spacing:\s*0;/,
	      /text-align:\s*center;/,
	    ]);
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-library__inspector');
	    expectRuleContains('.pet-gallery-panel__selection', [
	      /padding-left:\s*10px;/,
	      /border-left:\s*1px\s+solid\s+var\(--pet-console-border\);/,
	      /color:\s*var\(--pet-console-subtle\);/,
	      /font-size:\s*12px;/,
	    ]);
	    expectRuleContains('.pet-gallery-panel__meta', [
	      /display:\s*flex;/,
	      /align-items:\s*center;/,
	      /gap:\s*8px;/,
	      /font-size:\s*12px;/,
	      /color:\s*var\(--pet-console-subtle\);/,
	    ]);
	    expectRuleContains('.pet-gallery-grid', [
	      /display:\s*grid;/,
	      /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(168px,\s*1fr\)\);/,
	      /gap:\s*16px\s+18px;/,
	    ]);
	    expectRuleContains('.pet-gallery-card', [
	      /position:\s*relative;/,
	      /display:\s*flex;/,
	      /flex-direction:\s*column;/,
	      /gap:\s*8px;/,
	      /min-width:\s*0;/,
	      /padding:\s*0;/,
	      /border:\s*0;/,
	      /border-radius:\s*0;/,
	      /background:\s*transparent;/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__preview', [
	      /position:\s*relative;/,
	      /--pet-gallery-card-header-safe:\s*32px;/,
	      /--pet-gallery-card-image-scale:\s*1\.22;/,
	      /aspect-ratio:\s*1\s*\/\s*1;/,
	      /overflow:\s*hidden;/,
	      /border-radius:\s*8px;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__preview-button', [
	      /position:\s*absolute;/,
	      /inset:\s*var\(--pet-gallery-card-header-safe\)\s+0\s+0;/,
	      /align-items:\s*flex-end;/,
	      /justify-content:\s*center;/,
	      /padding:\s*0\s+0\s+2px;/,
	      /box-sizing:\s*border-box;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__image', [
	      /height:\s*calc\(100%\s*\*\s*var\(--pet-gallery-card-image-scale\)\);/,
	      /max-height:\s*none;/,
	      /object-fit:\s*contain;/,
	      /object-position:\s*center\s+bottom;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__system-badge', [
	      /position:\s*absolute;/,
	      /top:\s*4px;/,
	      /left:\s*12px;/,
	      /min-height:\s*30px;/,
	      /padding:\s*0;/,
	      /border:\s*0;/,
	      /background:\s*transparent;/,
	      /font-size:\s*9px;/,
	      /backdrop-filter:\s*none;/,
	      /text-transform:\s*uppercase;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge', [
	      /position:\s*absolute;/,
	      /top:\s*4px;/,
	      /left:\s*12px;/,
	      /cursor:\s*help;/,
	      /min-height:\s*30px;/,
	      /padding:\s*0;/,
	      /border:\s*0;/,
	      /background:\s*transparent;/,
	      /font-size:\s*9px;/,
	      /backdrop-filter:\s*none;/,
	      /text-transform:\s*uppercase;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-hint', [
	      /position:\s*absolute;/,
	      /top:\s*32px;/,
	      /left:\s*12px;/,
	      /opacity:\s*0;/,
	      /pointer-events:\s*none;/,
	      /font-size:\s*11px;/,
	      /transition:\s*opacity\s+160ms\s+ease,\s*transform\s+160ms\s+ease;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge:hover + .pet-gallery-card__lock-hint', [
	      /opacity:\s*1;/,
	      /transform:\s*translateY\(0\);/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge:focus-visible + .pet-gallery-card__lock-hint', [
	      /opacity:\s*1;/,
	      /transform:\s*translateY\(0\);/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu-trigger', [
	      /--pet-ui-menu-trigger-size:\s*32px;/,
	      /position:\s*absolute;/,
	      /top:\s*3px;/,
	      /right:\s*6px;/,
	      /border-color:\s*transparent;/,
	      /background:\s*transparent;/,
	      /box-shadow:\s*none;/,
	      /backdrop-filter:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu-trigger:hover,\n.pet-gallery-card__menu-trigger:focus-visible,\n.pet-gallery-card__menu-trigger[aria-expanded="true"]', [
	      /border-color:\s*transparent;/,
	      /background:\s*color-mix\(in srgb,\s*var\(--pet-console-text\)\s*7%,\s*transparent\);/,
	      /box-shadow:\s*none;/,
	      /outline:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu', [
	      /position:\s*absolute;/,
	      /top:\s*38px;/,
	      /right:\s*6px;/,
	    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-menu-trigger,\n.pet-action-editor-action-card__menu-trigger,\n.pet-gallery-card__menu-trigger,\n.pet-console-suite-menu-trigger', [
	      /width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /border-color:\s*transparent;/,
	      /background:\s*transparent;/,
	      /backdrop-filter:\s*none;/,
	    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-menu,\n.pet-action-editor-action-card__menu,\n.pet-gallery-card__menu,\n.pet-console-suite-menu,\n.pet-chat-history__menu,\n.pet-chat-composer__route-menu', [
	      /min-width:\s*132px;/,
	      /padding:\s*4px;/,
	      /border-radius:\s*12px;/,
	    ]);
	    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-action-card__menu', [
	      /position:\s*absolute;/,
	      /top:\s*38px;/,
	      /right:\s*0;/,
	    ]);
	    expectRuleOmitsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu-trigger', [
	      /width:\s*30px;/,
	      /min-height:\s*30px;/,
	      /backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
	    ]);
	    expectRuleOmitsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu', [
	      /min-width:\s*132px;/,
	      /padding:\s*4px;/,
	      /border-radius:\s*12px;/,
	    ]);
	    expectRuleContains('.pet-context-menu__action:disabled', [
	      /cursor:\s*not-allowed;/,
	      /opacity:\s*0\.46;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__caption', [
	      /margin:\s*0;/,
	      /padding:\s*0\s+4px;/,
	      /color:\s*var\(--pet-console-subtle\);/,
	      /font-family:\s*var\(--pet-console-font-body\);/,
	      /overflow:\s*hidden;/,
	      /white-space:\s*nowrap;/,
	      /text-overflow:\s*ellipsis;/,
	      /text-align:\s*center;/,
	      /font-size:\s*12px;/,
	      /line-height:\s*1\.5;/,
	    ]);
	    expectRuleContains('.pet-gallery-feedback', [
	      /min-height:\s*18px;/,
	      /font-size:\s*12px;/,
	      /color:\s*var\(--pet-console-subtle\);/,
	    ]);
	    expect(styles).not.toMatch(/\.pet-gallery-panel__toolbar-summary\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-panel__toolbar-meta\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-card__preview-hint\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-card__preview:hover\s+\.pet-gallery-card__preview-hint/);
	    expect(styles).not.toMatch(/\.pet-gallery-card__meta\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-card__status\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-panel__actions\s*\{/);
	    expect(styles).not.toMatch(/\.pet-gallery-panel__content\s*\{/);
	  });

	it('styles the dedicated gallery detail window as a preview-left and inspector-right surface', () => {
		expectRuleContains('.pet-gallery-preview-window', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-surface:\s*var\(--pet-ui-surface\);/,
			/--pet-console-text:\s*var\(--pet-ui-text\);/,
			/--pet-console-accent:\s*var\(--pet-ui-accent\);/,
			/--pet-console-hover:\s*var\(--pet-ui-accent-hover\);/,
			/position:\s*fixed;/,
			/inset:\s*0;/,
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+320px;/,
			/gap:\s*24px;/,
			/padding:\s*24px;/,
			/box-sizing:\s*border-box;/,
			/background:\s*#f5f5f7;/,
		]);
		expect(styles).not.toMatch(/@media \(max-width: 780px\)[\s\S]*?\.pet-gallery-preview-window\s*\{[\s\S]*?grid-template-columns:\s*1fr;/);
		expectRuleContains('.pet-gallery-preview-window__preview-pane', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/min-width:\s*0;/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__inspector-pane', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*18px;/,
			/padding:\s*20px;/,
			/border-radius:\s*24px;/,
			/background:\s*rgba\(255,\s*255,\s*255,\s*0\.82\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+rgba\(29,\s*29,\s*31,\s*0\.08\);/,
		]);
		expectRuleContains('.pet-gallery-preview-window__viewport', [
			/display:\s*flex;/,
			/flex:\s*1;/,
			/min-height:\s*0;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__stage', [
			/(^|\n)\s*display:\s*flex;/,
			/(^|\n)\s*align-items:\s*center;/,
			/(^|\n)\s*justify-content:\s*center;/,
			/min-width:\s*0;/,
			/min-height:\s*0;/,
			/flex:\s*1;/,
			/padding:\s*24px;/,
			/border-radius:\s*18px;/,
			/background:\s*rgba\(255,\s*255,\s*255,\s*0\.72\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+rgba\(29,\s*29,\s*31,\s*0\.08\);/,
			/cursor:\s*zoom-in;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__image', [
			/(^|\n)\s*width:\s*auto;/,
			/(^|\n)\s*height:\s*auto;/,
			/(^|\n)\s*max-width:\s*100%;/,
			/(^|\n)\s*max-height:\s*100%;/,
			/(^|\n)\s*object-fit:\s*contain;/,
			/(^|\n)\s*object-position:\s*center;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__stage:focus-visible', [
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+rgba\(29,\s*29,\s*31,\s*0\.08\),\s*inset\s+0\s+0\s+0\s+3px\s+rgba\(0,\s*113,\s*227,\s*0\.16\);/,
		]);
		expectRuleContains('.pet-gallery-preview-window__name-input', [
			/width:\s*100%;/,
			/min-height:\s*36px;/,
			/padding:\s*0\s+12px;/,
			/border-radius:\s*12px;/,
			/border:\s*1px\s+solid\s+rgba\(29,\s*29,\s*31,\s*0\.12\);/,
		]);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__stage\s*{[^}]*display:\s*grid;/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__stage\s*{[^}]*place-items:\s*center;/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__toolbar\s*\{/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__close\s*\{/);
	});
});
