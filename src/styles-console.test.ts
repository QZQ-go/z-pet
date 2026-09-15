import { describe, expect, it } from 'vitest';
import {
	styles,
	uiPrimitiveAdaptersStyles,
	consoleSuiteStyles,
	actionEditorStyles,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectNoRuleIn,
	expectRuleContains,
	expectNoRule,
} from './styles-contract-test-helper';

describe('console styles contract', () => {
	it('keeps pet-suite delete menus in the suite card action cluster', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-menu-trigger', [
			/position:\s*relative;/,
		]);
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-suite-menu-trigger', [
			/position:\s*absolute;/,
		]);
		expectRuleContains('.pet-console-suite-menu-wrap', [
			/position:\s*relative;/,
			/display:\s*inline-flex;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-menu', [
			/position:\s*fixed;/,
			/top:\s*var\(--pet-console-suite-menu-top,\s*0\);/,
			/left:\s*var\(--pet-console-suite-menu-left,\s*0\);/,
			/z-index:\s*45;/,
			/max-width:\s*calc\(100vw\s*-\s*16px\);/,
		]);
		expectRuleContainsFrom(styles, '.pet-ui-menu-trigger,\n.pet-action-editor-action-card__menu-trigger,\n.pet-gallery-card__menu-trigger,\n.pet-console-suite-menu-trigger', [
			/width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
			/min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
		]);
		expectRuleContainsFrom(styles, '.pet-ui-menu,\n.pet-action-editor-action-card__menu,\n.pet-gallery-card__menu,\n.pet-console-suite-menu,\n.pet-chat-history__menu,\n.pet-chat-composer__route-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
		]);
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-suite-menu-trigger', [
			/width:\s*30px;/,
			/min-height:\s*30px;/,
			/backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
		]);
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-suite-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/,
		]);
	});

	it('keeps pet-suite gallery cards stable with bottom actions', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-list,\n.pet-console-suite-grid', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
			/gap:\s*12px;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card', [
			/--pet-ui-card-radius:\s*8px;/,
			/display:\s*grid;/,
			/grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__preview', [
			/width:\s*100%;/,
			/aspect-ratio:\s*4\s*\/\s*5;/,
			/border-radius:\s*8px;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__content', [
			/display:\s*grid;/,
			/align-content:\s*start;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__actions', [
			/display:\s*flex;/,
			/align-self:\s*end;/,
			/justify-content:\s*space-between;/,
			/min-height:\s*36px;/,
		]);
		expectRuleContains('.pet-console-suite-card .pet-console-button:not(.pet-console-suite-menu-trigger)', [
			/min-width:\s*96px;/,
			/white-space:\s*nowrap;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*960px\)\s*{[\s\S]*?\.pet-console-suite-list,\s*[\s\S]*?\.pet-console-suite-grid\s*{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*{[\s\S]*?\.pet-console-suite-list,\s*[\s\S]*?\.pet-console-suite-grid\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*340px\);[\s\S]*?justify-content:\s*center;/);
		expectNoRule('.pet-console-suite-card .pet-console-button');
	});

	it('stacks the pet-suite hero actions on compact console widths', () => {
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*?\.pet-console-suite-hero\s*{[\s\S]*?flex-direction:\s*column;[\s\S]*?align-items:\s*stretch;/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*?\.pet-console-suite-hero__actions\s*{[\s\S]*?width:\s*100%;[\s\S]*?justify-content:\s*flex-start;/);
	});

	it('stacks the traits preview and inspector before compact console fallback', () => {
		expect(styles).toMatch(/@media\s*\(max-width:\s*980px\)\s*{[\s\S]*?\.pet-console-traits-detail\s*{[\s\S]*?grid-template-columns:\s*1fr;/);
		expect(styles).not.toMatch(/\.pet-console-traits-inspector\s*\{[^}]*border-left:/);
	});

	it('keeps the hatch package review as a preview-left confirmation surface', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review-modal', [
			/--pet-ui-secondary-window-width:\s*min\(840px,\s*100%\);/,
			/--pet-ui-secondary-window-max-height:\s*min\(620px,\s*calc\(100vh\s*-\s*48px\)\);/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__body', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(220px,\s*0\.9fr\)\s+minmax\(260px,\s*1fr\);/,
			/gap:\s*14px;/,
			/align-items:\s*stretch;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__media', [
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/min-height:\s*300px;/,
			/border-radius:\s*8px;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__image', [
			/max-width:\s*92%;/,
			/max-height:\s*288px;/,
			/object-fit:\s*contain;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__meta', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
			/gap:\s*8px\s+12px;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__meta dd', [
			/overflow-wrap:\s*anywhere;/,
			/font-size:\s*13px;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*?\.pet-console-hatch-review__body\s*{[\s\S]*?grid-template-columns:\s*1fr;/);
	});

	it('styles the console as a quiet Apple-leaning settings surface', () => {
    expectRuleContains('.pet-console-shell', [
      /--pet-console-bg:\s*var\(--pet-ui-bg\);/,
      /--pet-console-sidebar-bg:\s*var\(--pet-ui-sidebar-bg\);/,
      /--pet-console-surface:\s*var\(--pet-ui-surface\);/,
      /--pet-console-surface-strong:\s*var\(--pet-ui-surface-strong\);/,
      /--pet-console-surface-soft:\s*var\(--pet-ui-surface-soft\);/,
      /--pet-console-border:\s*var\(--pet-ui-border\);/,
      /--pet-console-border-strong:\s*var\(--pet-ui-border-strong\);/,
      /--pet-console-text:\s*var\(--pet-ui-text\);/,
      /--pet-console-muted:\s*var\(--pet-ui-text-muted\);/,
      /--pet-console-subtle:\s*var\(--pet-ui-text-subtle\);/,
      /--pet-console-accent:\s*var\(--pet-ui-accent\);/,
      /--pet-console-hover:\s*var\(--pet-ui-accent-hover\);/,
      /--pet-console-shadow:\s*var\(--pet-ui-shadow-soft\);/,
      /width:\s*100%;/,
      /grid-template-columns:\s*var\(--pet-ui-shell-sidebar-width\)\s+minmax\(0,\s*1fr\);/,
      /background:\s*var\(--pet-console-bg\);/,
      /color:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('[data-console-markup-host]', [
      /display:\s*flex;/,
      /width:\s*100%;/,
      /height:\s*100%;/,
      /min-height:\s*0;/,
    ]);
    expectRuleContains('[data-console-toast-host]', [
      /position:\s*fixed;/,
      /inset:\s*0;/,
      /pointer-events:\s*none;/,
      /z-index:\s*40;/,
    ]);
    expectRuleContains('.pet-console-sidebar', [
      /position:\s*sticky;/,
      /border-right:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /background:\s*var\(--pet-console-sidebar-bg\);/,
      /overflow:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-nav__action', [
      /position:\s*relative;/,
      /justify-content:\s*flex-start;/,
      /min-height:\s*30px;/,
      /padding:\s*4px\s+10px\s+4px\s+16px;/,
      /border-radius:\s*8px;/,
      /background:\s*transparent;/,
      /font-size:\s*13px;/,
      /font-weight:\s*500;/,
      /line-height:\s*1\.2;/,
      /letter-spacing:\s*0;/,
    ]);
    expectRuleContains('.pet-console-nav__action:hover,\n.pet-console-nav__action:focus-visible', [
      /color:\s*var\(--pet-console-text\);/,
      /border-color:\s*var\(--pet-context-menu-border\);/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*84%,\s*transparent\);/,
      /box-shadow:\s*none;/,
      /outline:\s*none;/,
    ]);
     expectRuleContains('.pet-console-nav__action[aria-current="page"]', [
      /border-color:\s*transparent;/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*84%,\s*var\(--pet-console-surface-soft\)\s*16%\);/,
      /color:\s*var\(--pet-console-text\);/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContains('.pet-console-nav__action::before', [
      /content:\s*"";/,
      /position:\s*absolute;/,
      /top:\s*6px;/,
      /bottom:\s*6px;/,
      /left:\s*8px;/,
      /width:\s*3px;/,
      /border-radius:\s*999px;/,
      /background:\s*var\(--pet-console-text\);/,
      /opacity:\s*0;/,
    ]);
    expectRuleContains('.pet-console-nav__action[aria-current="page"]::before', [
      /opacity:\s*1;/,
    ]);
    expectRuleContains('.pet-console-main', [
      /min-width:\s*0;/,
      /padding:\s*var\(--pet-ui-shell-main-padding\);/,
      /gap:\s*var\(--pet-ui-shell-main-gap\);/,
      /overflow:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-compact-nav', [
      /display:\s*none;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-workspace', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*12px;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-workspace > *', [
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-workspace__header', [
      /display:\s*flex;/,
      /align-items:\s*flex-start;/,
      /justify-content:\s*space-between;/,
      /gap:\s*12px;/,
    ]);
    expectRuleContains('.pet-console-workspace__status--empty', [
      /display:\s*none;/,
    ]);
    expectRuleContains('.pet-console-workspace__body', [
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-floating-action', [
      /box-sizing:\s*border-box;/,
      /width:\s*44px;/,
      /height:\s*44px;/,
      /min-width:\s*44px;/,
      /opacity:\s*0\.62;/,
      /transition:[\s\S]*opacity\s+140ms\s+ease,/,
    ]);
    expectRuleContains('.pet-console-floating-action:hover,\n.pet-console-floating-action:focus-visible,\n.pet-console-floating-action:focus-within', [
      /opacity:\s*1;/,
    ]);
    expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*{[\s\S]*?\.pet-console-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*{[\s\S]*?\.pet-console-sidebar\s*{[\s\S]*?display:\s*none;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*{[\s\S]*?\.pet-console-compact-nav\s*{[\s\S]*?display:\s*flex;/);
		expect(styles).not.toMatch(/\.pet-console-shell--overview\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-shell--overview\s+\.pet-console-sidebar\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-shell--overview\s+\.pet-console-nav\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-shell--overview\s+\.pet-console-main\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-shell--overview\s+\.pet-console-panel--overview\s*\{/);
		expectRuleContains('.pet-console-panel', [
			/padding:\s*0;/,
			/border:\s*0;/,
      /border-radius:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
		]);
		expect(styles).not.toMatch(/\.pet-console-panel--overview\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-panel--overview\s+\.pet-console-summary-list\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-panel--overview\s+\.pet-console-summary-row\s*\{/);
		expect(styles).not.toMatch(/--pet-console-accent:\s*#f54e00;/);
    expect(styles).not.toMatch(/--pet-console-demo-highlight:/);
    expect(styles).not.toMatch(/\.pet-console-shell\s*{[^}]*grid-template-columns:\s*248px\s+minmax\(0,\s*1fr\);/);
    expectRuleContains('.pet-action-editor-action-card__description', [
			/overflow:\s*hidden;/,
			/text-overflow:\s*ellipsis;/,
			/white-space:\s*nowrap;/,
		]);
		expectNoRule('.pet-action-editor-action-card__rule-summary');
  });

	it('groups the traits inspector into advanced-style blocks with aligned form controls', () => {
		expectNoRule('.pet-console-traits-object');
		expectNoRule('.pet-console-traits-status p');
		expectRuleContains('.pet-console-traits-detail', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(320px,\s*0\.92fr\)\s+minmax\(380px,\s*1\.08fr\);/,
			/gap:\s*16px;/,
			/align-items:\s*start;/,
		]);
		expectRuleContains('.pet-console-traits-preview', [
			/display:\s*grid;/,
			/gap:\s*8px;/,
			/justify-items:\s*center;/,
			/align-content:\s*start;/,
			/min-height:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/box-shadow:\s*none;/,
			/--pet-console-stage-frame-width:\s*min\(100%,\s*560px,\s*calc\(\(100vh\s*-\s*220px\)\s*\*\s*7\s*\/\s*8\)\);/,
			/--pet-console-stage-frame-max-height:\s*min\(640px,\s*calc\(100vh\s*-\s*220px\)\);/,
		]);
		expectRuleContains('.pet-console-traits-preview__header', [
			/width:\s*var\(--pet-console-stage-frame-width\);/,
		]);
		expectRuleContains('.pet-console-traits-preview__pet', [
			/display:\s*grid;/,
			/place-items:\s*center;/,
		]);
		expectNoRule('.pet-console-traits-summary');
		expectNoRule('.pet-console-traits-summary__headline');
		expectNoRule('.pet-console-traits-status');
		expectNoRule('.pet-console-traits-summary__preference');
		expectRuleContains('.pet-console-traits-inspector', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*14px;/,
			/padding:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
		]);
		expectNoRule('.pet-console-traits-inspector__header');
		expectNoRule('.pet-console-traits-inspector__identity');
		expectNoRule('.pet-console-traits-inspector__identity-text');
		expectNoRule('.pet-console-traits-inspector__identity-name');
		expectNoRule('.pet-console-traits-inspector__identity-summary');
		expectNoRule('.pet-console-traits-inspector__identity-kicker');
		expectNoRule('.pet-console-traits-inspector__actions');
		expectNoRule('.pet-console-traits-inspector__copy');
		expectNoRule('.pet-console-traits-read__meta');
		expectNoRule('.pet-console-traits-actions__label');
		expectRuleContains('.pet-console-traits-read,\n.pet-console-traits-form', [
			/display:\s*grid;/,
			/grid-area:\s*1\s+\/\s+1;/,
			/gap:\s*16px;/,
			/align-content:\s*start;/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-group', [
			/display:\s*grid;/,
			/gap:\s*8px;/,
			/min-width:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-group__header', [
			/display:\s*grid;/,
			/gap:\s*3px;/,
			/padding:\s*0\s+2px;/,
		]);
		expectRuleContains('.pet-console-traits-group__eyebrow', [
			/color:\s*var\(--pet-console-accent\);/,
			/font-size:\s*10px;/,
			/font-weight:\s*700;/,
			/letter-spacing:\s*0\.14em;/,
			/text-transform:\s*uppercase;/,
		]);
		expectRuleContains('.pet-console-traits-group .pet-console-traits-group__header h2', [
			/font-size:\s*13px;/,
			/font-weight:\s*650;/,
			/line-height:\s*1\.25;/,
		]);
		expectRuleContains('.pet-console-traits-block', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/overflow:\s*hidden;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*8px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*86%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(96px,\s*0\.24fr\)\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*start;/,
			/padding:\s*10px\s+14px;/,
			/background:\s*transparent;/,
			/min-height:\s*var\(--pet-console-traits-row-min-height,\s*36px\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row + .pet-console-traits-read__row', [
			/border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row--avatar,\n.pet-console-traits-read__row--name,\n.pet-console-traits-name-field,\n.pet-console-traits-avatar-field', [
			/align-items:\s*center;/,
		]);
		expectRuleContains('.pet-console-traits-read__value', [
			/white-space:\s*pre-wrap;/,
		]);
		expectRuleContains('.pet-console-traits-read__value--strong', [
			/color:\s*var\(--pet-console-text\);/,
			/font-weight:\s*500;/,
		]);
		expectRuleContains('.pet-console-traits-avatar-value', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/min-width:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-read__row--identity', [
			/--pet-console-traits-row-clamp:\s*2;/,
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*2\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row--soul', [
			/--pet-console-traits-row-clamp:\s*4;/,
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*4\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row--memory', [
			/--pet-console-traits-row-clamp:\s*3;/,
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*3\);/,
		]);
		expect(styles).not.toMatch(/\.pet-console-traits-read__row--(?:soul|memory)\s*\{[^}]*flex:/);
		expectRuleContains('.pet-console-traits-read__row--block .pet-console-traits-read__value', [
			/overflow:\s*hidden;/,
			/display:\s*-webkit-box;/,
			/-webkit-box-orient:\s*vertical;/,
			/-webkit-line-clamp:\s*var\(--pet-console-traits-row-clamp,\s*3\);/,
			/white-space:\s*normal;/,
		]);
		expectNoRule('.pet-console-traits-read__value--clamped::after');
		expectRuleContains('.pet-console-traits-read__row:not(.pet-console-traits-read__row--block) .pet-console-traits-read__value', [
			/text-overflow:\s*ellipsis;/,
			/white-space:\s*nowrap;/,
		]);
		expect(styles).not.toMatch(/\.pet-console-traits-read__row:not\(\.pet-console-traits-read__row--block\)\s+\.pet-console-traits-read__value\s*\{[^}]*text-align:\s*right;/);
		expectRuleContains('.pet-console-traits-inspector[data-traits-mode="read"] .pet-console-traits-form,\n.pet-console-traits-inspector[data-traits-mode="edit"] .pet-console-traits-read', [
			/display:\s*none;/,
			/opacity:\s*0;/,
			/pointer-events:\s*none;/,
			/visibility:\s*hidden;/,
		]);
		expectRuleContains('.pet-console-traits-inspector[data-traits-mode="read"] .pet-console-traits-read,\n.pet-console-traits-inspector[data-traits-mode="edit"] .pet-console-traits-form', [
			/display:\s*grid;/,
			/opacity:\s*1;/,
			/pointer-events:\s*auto;/,
			/visibility:\s*visible;/,
		]);
		expectRuleContains('.pet-console-field--inline', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(96px,\s*0\.24fr\)\s+minmax\(0,\s*1fr\);/,
			/min-height:\s*var\(--pet-console-traits-row-min-height,\s*36px\);/,
			/padding:\s*10px\s+14px;/,
			/border:\s*0;/,
			/border-radius:\s*0;/,
			/background:\s*transparent;/,
		]);
		expectRuleContains('.pet-console-field--inline + .pet-console-field--inline', [
			/border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/,
		]);
		expectRuleContains('.pet-console-traits-inspector[data-traits-mode="read"] [data-traits-avatar-controls],\n[data-traits-copy-persona][aria-hidden="true"]', [
			/opacity:\s*0;/,
			/pointer-events:\s*none;/,
			/visibility:\s*hidden;/,
		]);
		expectRuleContains('.pet-console-traits-inspector[data-traits-mode="read"] [data-traits-avatar-controls]', [
			/width:\s*0;/,
			/max-width:\s*0;/,
			/max-height:\s*0;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContains('.pet-console-traits-name-input', [
			/border-color:\s*transparent;/,
			/border-radius:\s*8px;/,
			/background:\s*transparent;/,
			/--pet-ui-control-font-size:\s*13px;/,
			/font-weight:\s*500;/,
		]);
		expectRuleContains('.pet-console-traits-name-input:focus-visible', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-console-text\)\s*24%,\s*var\(--pet-console-border\)\);/,
			/outline:\s*2px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-console-text\)\s*10%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor', [
			/display:\s*grid;/,
			/grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*center;/,
			/gap:\s*10px;/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor__controls', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-start;/,
			/flex-wrap:\s*wrap;/,
		]);
		expectRuleContains('.pet-console-traits-actions', [
			/display:\s*flex;/,
			/grid-column:\s*1\s*\/\s*-1;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-end;/,
			/min-height:\s*30px;/,
		]);
		expectRuleContains('.pet-console-traits-actions__controls', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-end;/,
			/gap:\s*8px;/,
		]);
		expectRuleContains('.pet-console-traits-actions .pet-console-button', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*4px\s+10px;/,
			/--pet-ui-button-radius:\s*8px;/,
			/--pet-ui-button-font-size:\s*13px;/,
			/box-sizing:\s*border-box;/,
		]);
		expectRuleContains('.pet-console-traits-actions [data-traits-mode-action="done"]', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*4px\s+10px;/,
			/--pet-ui-button-radius:\s*8px;/,
			/--pet-ui-button-font-size:\s*13px;/,
			/box-sizing:\s*border-box;/,
			/--pet-ui-button-bg:\s*color-mix\(in srgb,\s*var\(--pet-console-text\)\s*88%,\s*transparent\);/,
			/--pet-ui-button-hover-bg:\s*var\(--pet-console-text\);/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor__controls .pet-console-button', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*4px\s+10px;/,
			/--pet-ui-button-radius:\s*8px;/,
			/--pet-ui-button-font-size:\s*13px;/,
			/box-sizing:\s*border-box;/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor__controls input[type="file"]', [
			/position:\s*absolute;/,
			/inset:\s*0;/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/opacity:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor__status:empty', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-console-traits-form .pet-console-textarea', [
			/border-color:\s*transparent;/,
			/border-radius:\s*8px;/,
			/background:\s*transparent;/,
			/font-size:\s*13px;/,
			/line-height:\s*1\.5;/,
		]);
		expectRuleContains('.pet-console-traits-field--identity', [
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*2\);/,
		]);
		expectRuleContains('.pet-console-traits-field--soul', [
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*4\);/,
		]);
		expectRuleContains('.pet-console-traits-field--memory', [
			/--pet-console-traits-row-min-height:\s*calc\(10px\s*\*\s*2\s*\+\s*13px\s*\*\s*1\.5\s*\*\s*3\);/,
		]);
		expectNoRule('.pet-console-traits-form .pet-console-field--textarea:nth-of-type(2)');
		expectRuleContains('.pet-console-traits-form .pet-console-textarea.pet-console-textarea--large', [
			/--pet-console-traits-editor-min-height:\s*98px;/,
		]);
		expect(styles).not.toMatch(/(^|\n)\.pet-console-field--inline\s+\.pet-console-textarea--large\s*\{/);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-panel .pet-console-field--inline .pet-console-textarea--large', [
			/min-height:\s*188px;/,
		]);
		expectRuleContains('.pet-console-traits-form .pet-console-textarea:focus-visible', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-console-text\)\s*22%,\s*var\(--pet-console-border\)\);/,
			/outline:\s*2px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-console-text\)\s*9%,\s*transparent\);/,
		]);
		expect(styles).not.toMatch(/\.pet-console-traits-form\s+\.pet-console-field--textarea:nth-of-type\([123]\)\s*\{/);
		expectRuleContains('.pet-ui-text-input,\n.pet-ui-textarea,\n.pet-ui-select', [
			/box-sizing:\s*border-box;/,
			/width:\s*100%;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*var\(--pet-ui-control-radius,\s*14px\);/,
			/color:\s*var\(--pet-ui-text\);/,
			/appearance:\s*none;/,
			/font-family:\s*var\(--pet-ui-font-body\);/,
			/font-size:\s*var\(--pet-ui-control-font-size,\s*14px\);/,
			/line-height:\s*1\.35;/,
		]);
		expectRuleContains('.pet-chat-dialog__input', [
			/border:\s*1px\s+solid\s+var\(--pet-console-border,\s*var\(--pet-ui-border\)\);/,
			/color:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
		]);
		expectRuleContains('.pet-ui-textarea', [
			/resize:\s*vertical;/,
			/min-height:\s*140px;/,
		]);
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-textarea');
		expectRuleContains('.pet-ui-text-input:focus-visible,\n.pet-ui-textarea:focus-visible,\n.pet-ui-select:focus-visible', [
			/outline:\s*2px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s*72%,\s*white\s*28%\);/,
			/outline-offset:\s*2px;/,
		]);
	});

	it('keeps the AI settings form controls visually aligned', () => {
		expectRuleContains('.pet-console-slider-grid[data-ai-settings-form]', [
			/align-items:\s*stretch;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(320px,\s*1fr\)\);/,
			/gap:\s*16px;/,
		]);
		expectRuleContains('.pet-console-slider-grid[data-ai-settings-form] .pet-console-field', [
			/gap:\s*10px;/,
			/min-height:\s*156px;/,
			/padding:\s*20px\s+22px;/,
		]);
		expectRuleContains('.pet-console-slider-grid[data-ai-settings-form] .pet-console-field__title', [
			/font-family:\s*var\(--pet-console-font-display\);/,
			/font-size:\s*15px;/,
			/font-weight:\s*600;/,
			/line-height:\s*1\.3;/,
			/letter-spacing:\s*0;/,
		]);
		expectRuleContains('.pet-console-slider-grid[data-ai-settings-form] .pet-console-field__hint', [
			/font-size:\s*12px;/,
			/line-height:\s*1\.5;/,
		]);
		expect(styles).toMatch(/\.pet-ui-text-input,\n\.pet-ui-select\s*\{[^}]*min-height:\s*var\(--pet-ui-control-min-height,\s*48px\);[^}]*padding:\s*0\s+14px;/);
		expect(styles).toMatch(/\.pet-ui-select\s*\{[^}]*padding-right:\s*38px;/);
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-text-input,\n.pet-console-select');
	});

	it('adds a quiet console toast stack for control panel feedback', () => {
		expectRuleContains('.pet-ui-toast-region', [
			/position:\s*absolute;/,
			/top:\s*24px;/,
			/right:\s*24px;/,
			/width:\s*min\(320px,\s*calc\(100%\s*-\s*48px\)\);/,
		]);
		expectRuleContains('.pet-ui-toast', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*16px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*92%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-console-toast', [
			/border:\s*1px\s+solid\s+var\(--pet-console-border,\s*var\(--pet-ui-border\)\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface,\s*var\(--pet-ui-surface\)\)\s*92%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-console-toast__eyebrow', [
			/color:\s*var\(--pet-console-subtle,\s*var\(--pet-ui-text-subtle\)\);/,
		]);
		expectRuleContains('.pet-console-toast__action', [
			/border:\s*1px\s+solid\s+var\(--pet-console-border,\s*var\(--pet-ui-border\)\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface-strong,\s*var\(--pet-ui-surface-strong\)\)\s*56%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-console-toast__action:hover', [
			/border-color:\s*var\(--pet-console-border-strong,\s*var\(--pet-ui-border-strong\)\);/,
			/background:\s*var\(--pet-console-surface-strong,\s*var\(--pet-ui-surface-strong\)\);/,
		]);
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-toast[data-tone="success"]');
		expect(styles).not.toMatch(/\.pet-playground-action-review[^\n]*data-action-editor-runtime-preview/);
		expect(styles).not.toMatch(/\[data-action-review-preview-stage\][^\n]*pet-action-editor-action-card__/);
	});

	it('keeps console pet stages visually unified across object and authoring surfaces', () => {
		expectRuleContains('.pet-console-pet-stage-frame', [
			/--pet-console-stage-frame-width:\s*min\(100%,\s*560px,\s*calc\(\(100vh\s*-\s*220px\)\s*\*\s*7\s*\/\s*8\)\);/,
			/--pet-console-stage-subject-width:\s*min\(62%,\s*274px\);/,
			/aspect-ratio:\s*7\s*\/\s*8;/,
			/border-radius:\s*10px;/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-console-border\);/,
		]);
		expectRuleContains('.pet-console-pet-stage-frame[data-console-pet-stage-frame="authoring-compact"],\n.pet-action-editor-action-card__preview-stage[data-console-pet-stage-frame="authoring-compact"]', [
			/--pet-console-stage-frame-width:\s*100%;/,
			/--pet-console-stage-subject-width:\s*min\(70%,\s*220px\);/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-advanced-layout/, [
			/grid-template-columns:\s*minmax\(320px,\s*0\.92fr\)\s+minmax\(380px,\s*1\.08fr\);/,
			/gap:\s*14px;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-advanced-stage\s+\.pet-action-editor-material-preview__stage-shell/, [
			/--pet-console-stage-frame-width:\s*min\(100%,\s*560px,\s*calc\(\(100vh\s*-\s*220px\)\s*\*\s*7\s*\/\s*8\)\);/,
			/--pet-console-stage-frame-max-height:\s*min\(640px,\s*calc\(100vh\s*-\s*220px\)\);/,
			/justify-self:\s*center;/,
			/border-radius:\s*10px;/,
		]);
		expectRuleContains('.pet-console-pet-stage-frame > .pet-console-pet-preview-stage,\n.pet-console-pet-stage-frame > .pet-action-editor-action-card__preview-stage,\n.pet-console-pet-preview-stage[data-console-pet-stage-variant="authoring-main"],\n.pet-console-pet-preview-stage[data-console-pet-stage-variant="object-detail"]', [
			/width:\s*var\(--pet-console-stage-subject-width\);/,
			/aspect-ratio:\s*var\(--pet-console-stage-subject-ratio\);/,
		]);
		expectRuleContains('.pet-console-pet-stage-frame > .pet-action-editor-action-card__preview-stage > .pet-action-editor-action-card__runtime-preview-stage.pet-stage', [
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*0;/,
			/aspect-ratio:\s*var\(--pet-console-stage-subject-ratio\);/,
		]);
	});

	it('uses the Leading rail state as the default console nav selection and removes compare-mode styles', () => {
		expect(styles).not.toMatch(/\.pet-console-shell--demo\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-main--demo\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-grid\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-card\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-card__header\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-card__title\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-card__copy\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-demo-card__preview\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-sidebar--demo\s*\{/);
		expect(styles).not.toMatch(/\.pet-console-nav--demo-rail/);
		expect(styles).not.toMatch(/\.pet-console-nav--demo-inset/);
	});

	it('adds shared summary-row, section-summary, and advanced-disclosure primitives for the current console markup', () => {
    expect(styles).not.toMatch(/\.pet-console-summary-hero\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-summary-list\s*\{/);
    expectRuleContains('.pet-console-summary-row', [
      /align-items:\s*center;/,
      /justify-content:\s*space-between;/,
      /gap:\s*16px;/,
      /padding:\s*10px\s+12px;/,
      /border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);/,
      /border-radius:\s*10px;/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*88%,\s*transparent\);/,
      /backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
    ]);
    expectRuleContains('.pet-console-summary-row__copy', [
      /flex:\s*1\s+1\s+auto;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-summary-row__meta', [
      /flex:\s*0\s+1\s+auto;/,
      /max-width:\s*min\(42%,\s*420px\);/,
      /overflow:\s*hidden;/,
      /text-overflow:\s*ellipsis;/,
      /white-space:\s*nowrap;/,
    ]);
    expectRuleContains('.pet-console-summary-row:hover,\n.pet-console-summary-row:focus-visible', [
      /color:\s*var\(--pet-console-text\);/,
      /border-color:\s*var\(--pet-context-menu-border-strong\);/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*96%,\s*var\(--pet-context-menu-hover-fill\)\);/,
      /box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/,
      /outline:\s*none;/,
    ]);
    expectRuleContains('.pet-console-section__summary', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*12px;/,
      /padding:\s*12px\s+14px;/,
      /border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-radius:\s*8px;/,
    ]);
    expectRuleContains('.pet-console-advanced-workspace', [
      /display:\s*grid;/,
      /gap:\s*20px;/,
      /padding-top:\s*4px;/,
      /width:\s*min\(100%,\s*920px\);/,
    ]);
    expectRuleContains('.pet-console-advanced-group', [
      /grid-template-columns:\s*minmax\(112px,\s*0\.22fr\)\s+minmax\(0,\s*1fr\);/,
      /align-items:\s*start;/,
      /gap:\s*20px;/,
    ]);
    expectRuleContains('.pet-console-advanced-group__eyebrow', [
      /color:\s*var\(--pet-console-accent\);/,
      /font-size:\s*10px;/,
      /letter-spacing:\s*0\.14em;/,
      /text-transform:\s*uppercase;/,
    ]);
    expectRuleContains('.pet-console-advanced-group .pet-console-advanced-group__header h2', [
      /font-size:\s*13px;/,
      /font-weight:\s*650;/,
      /line-height:\s*1\.25;/,
    ]);
    expectRuleContains('.pet-console-advanced-block', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /overflow:\s*hidden;/,
      /border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-radius:\s*8px;/,
    ]);
    expectRuleContains('.pet-console-advanced-row', [
      /display:\s*grid;/,
      /grid-template-columns:\s*minmax\(180px,\s*1fr\)\s+auto;/,
      /gap:\s*16px;/,
      /min-height:\s*56px;/,
      /border-radius:\s*0;/,
    ]);
    expectRuleContains('.pet-console-shortcut-cluster', [
      /display:\s*flex;/,
      /justify-content:\s*flex-end;/,
      /flex-wrap:\s*wrap;/,
      /gap:\s*8px;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-shortcut-key', [
      /display:\s*inline-flex;/,
      /align-items:\s*center;/,
      /min-height:\s*32px;/,
    ]);
    expectRuleContains('.pet-console-shortcut-key kbd', [
      /border-radius:\s*6px;/,
      /background:\s*var\(--pet-console-surface\);/,
      /font-size:\s*11px;/,
      /white-space:\s*nowrap;/,
    ]);
    expectRuleContains('details[data-console-advanced]', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*12px;/,
      /padding-top:\s*4px;/,
    ]);
    expectRuleContains(/details\[data-console-advanced\]\s*>\s*summary/, [
      /cursor:\s*pointer;/,
      /font-size:\s*14px;/,
      /font-weight:\s*600;/,
    ]);
    expectRuleContains('.pet-console-panel[data-console-panel-tone="advanced"]', [
      /color:\s*var\(--pet-console-text\);/,
    ]);
    expect(styles).not.toMatch(/\.pet-console-overview-grid\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-overview-card\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-overview-card__copy\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-nav__action\s+small\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-panel__header\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-sidebar__highlight\s*\{/);
  });

	it('keeps the divider calibration surface available from the traits preview menu', () => {
    expectRuleContains('.pet-console-traits-preview__menu-trigger', [
      /position:\s*absolute;/,
      /top:\s*10px;/,
      /right:\s*10px;/,
      /width:\s*38px;/,
      /min-width:\s*38px;/,
      /min-height:\s*36px;/,
      /border-color:\s*transparent;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
      /backdrop-filter:\s*none;/,
    ]);
    expectRuleContains('.pet-console-traits-preview__menu-trigger[hidden]', [
      /display:\s*none;/,
    ]);
    expectRuleContains('.pet-console-traits-preview__menu', [
      /position:\s*absolute;/,
      /top:\s*54px;/,
      /right:\s*10px;/,
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /min-width:\s*148px;/,
      /padding:\s*5px;/,
      /border-radius:\s*8px;/,
      /box-shadow:\s*var\(--pet-context-menu-shadow\);/,
    ]);
    expectRuleContains('.pet-console-divider-editor', [
      /position:\s*absolute;/,
      /inset:\s*0;/,
      /display:\s*block;/,
      /border-radius:\s*8px;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-console-divider-editor[hidden]', [
      /display:\s*none;/,
    ]);
    expectRuleContains('.pet-console-divider-editor__toolbar', [
      /position:\s*absolute;/,
      /right:\s*12px;/,
      /bottom:\s*12px;/,
      /display:\s*flex;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-divider-editor .pet-console-divider-preview', [
      /position:\s*absolute;/,
      /inset:\s*0;/,
      /display:\s*block;/,
      /isolation:\s*isolate;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-console-divider-editor__toolbar .pet-console-divider-preview__help', [
      /position:\s*static;/,
      /width:\s*28px;/,
      /height:\s*28px;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__help', [
      /position:\s*absolute;/,
      /top:\s*12px;/,
      /right:\s*12px;/,
      /display:\s*inline-grid;/,
      /place-items:\s*center;/,
      /cursor:\s*help;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__help svg', [
      /display:\s*block;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__tooltip', [
      /position:\s*absolute;/,
      /top:\s*42px;/,
      /right:\s*12px;/,
      /border-radius:\s*8px;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains(/\.pet-console-divider-preview__help:hover\s\+\s\.pet-console-divider-preview__tooltip,[\s\S]*?\.pet-console-divider-preview__help:focus-visible\s\+\s\.pet-console-divider-preview__tooltip/, [
      /opacity:\s*1;/,
      /transform:\s*translateY\(0\);/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line', [
      /top:\s*calc\(var\(--divider-percent\)\s*\*\s*1%\);/,
      /border-top:\s*1px\s+solid\s+rgba\(29,\s*29,\s*31,\s*0\.48\);/,
      /cursor:\s*ns-resize;/,
      /touch-action:\s*none;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line::before', [
      /height:\s*20px;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line:focus-visible', [
      /outline:\s*2px\s+solid\s+var\(--pet-console-accent\);/,
    ]);
    expectRuleContains('.pet-console-divider-preview__copy', [
      /border-radius:\s*var\(--pet-ui-radius-pill\);/,
      /background:\s*rgba\(255,\s*255,\s*255,\s*0\.9\);/,
      /font-size:\s*11px;/,
      /text-transform:\s*uppercase;/,
    ]);
    expectNoRule('.pet-console-divider-readout');
  });
});
