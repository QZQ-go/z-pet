import { describe, expect, it } from 'vitest';
import {
	styles,
	appShellStyles,
	uiPrimitivesStyles,
	uiPrimitiveAdaptersStyles,
	consoleStyles,
	consoleAiSettingsStyles,
	consoleControlsStyles,
	chatStyles,
	labStyles,
	getRuleBlockFrom,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectNoRuleIn,
	expectRuleContains,
} from './styles-contract-test-helper';
import { PET_CONSOLE_UI_CLASSES } from './console/ui-classes';

describe('shared UI styles contract', () => {
	it('defines the Wave 1 shared UI token baseline', () => {
		expect(styles).toMatch(/--pet-ui-bg:\s*#f6f6f3;/);
		expect(styles).toMatch(/--pet-ui-sidebar-bg:\s*#fbfbf8;/);
		expect(styles).toMatch(/--pet-ui-surface:\s*#ffffff;/);
		expect(styles).toMatch(/--pet-ui-surface-strong:\s*#eeeee9;/);
		expect(styles).toMatch(/--pet-ui-surface-soft:\s*#f0f0ec;/);
		expect(styles).toMatch(/--pet-ui-border:\s*rgba\(36,\s*36,\s*33,\s*0\.09\);/);
		expect(styles).toMatch(/--pet-ui-text:\s*#242421;/);
		expect(styles).toMatch(/--pet-ui-text-muted:\s*rgba\(36,\s*36,\s*33,\s*0\.66\);/);
		expect(styles).toMatch(/--pet-ui-text-subtle:\s*rgba\(36,\s*36,\s*33,\s*0\.46\);/);
		expect(styles).toMatch(/--pet-ui-accent:\s*#1fa99a;/);
		expect(styles).toMatch(/--pet-ui-accent-hover:\s*#168c81;/);
		expect(styles).toMatch(/--pet-ui-danger:\s*#9f4b43;/);
		expect(styles).toMatch(/--pet-ui-danger-hover:\s*#873d37;/);
		expect(styles).toMatch(/--pet-ui-font-display:\s*"SF Pro Display",\s*"SF Pro Text",\s*-apple-system,\s*BlinkMacSystemFont,\s*sans-serif;/);
		expect(styles).toMatch(/--pet-ui-font-body:\s*"SF Pro Text",\s*-apple-system,\s*BlinkMacSystemFont,\s*sans-serif;/);
		expect(styles).toMatch(/--pet-ui-shell-sidebar-width:\s*220px;/);
		expect(styles).toMatch(/--pet-ui-shell-main-padding:\s*40px;/);
		expect(styles).toMatch(/--pet-ui-shell-chat-sidebar-open-width:\s*clamp\(252px,\s*26vw,\s*276px\);/);
		expect(styles).toMatch(/--pet-ui-shell-chat-sidebar-collapsed-width:\s*0px;/);
		expect(styles).toMatch(/--pet-ui-shell-titlebar-safe-top:\s*54px;/);
		expect(styles).toMatch(/--pet-ui-radius-control:\s*8px;/);
		expect(styles).toMatch(/--pet-ui-motion-fast:\s*140ms\s+ease;/);
	});

	it('defines the Wave 2A shared app shell contract in app-shell.css', () => {
		expectRuleContainsFrom(appShellStyles, '.pet-console-shell', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-sidebar-bg:\s*var\(--pet-ui-sidebar-bg\);/,
			/--pet-console-surface:\s*var\(--pet-ui-surface\);/,
			/--pet-console-accent:\s*var\(--pet-ui-accent\);/,
			/--pet-console-font-display:\s*var\(--pet-ui-font-display\);/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*100%;/,
			/box-sizing:\s*border-box;/,
			/position:\s*relative;/,
			/display:\s*grid;/,
			/grid-template-columns:\s*var\(--pet-console-navigation-width\)\s+minmax\(0,\s*1fr\);/,
			/overflow:\s*hidden;/,
			/background:\s*var\(--pet-console-bg\);/,
			/color:\s*var\(--pet-console-text\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-sidebar', [
			/position:\s*sticky;/,
			/height:\s*100%;/,
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/border-right:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/background:\s*var\(--pet-console-sidebar-bg\);/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-main', [
			/padding:\s*var\(--pet-ui-shell-main-padding\);/,
			/gap:\s*var\(--pet-ui-shell-main-gap\);/,
			/overflow:\s*auto;/,
			/scrollbar-width:\s*none;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-main::-webkit-scrollbar', [
			/width:\s*0;/,
			/height:\s*0;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell', [
			/--pet-chat-sidebar-open-width:\s*var\(--pet-ui-shell-chat-sidebar-open-width\);/,
			/--pet-chat-sidebar-motion:\s*var\(--pet-ui-motion-sidebar\);/,
			/--pet-chat-titlebar-safe-top:\s*var\(--pet-ui-shell-titlebar-safe-top\);/,
			/--pet-chat-titlebar-toolbar-left:\s*84px;/,
			/--pet-chat-titlebar-control-size:\s*24px;/,
			/--pet-chat-titlebar-icon-size:\s*18px;/,
			/--pet-chat-titlebar-control-center-y:\s*16px;/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*100%;/,
			/box-sizing:\s*border-box;/,
			/position:\s*relative;/,
			/grid-template-columns:\s*auto\s+var\(--pet-chat-sidebar-resizer-width\)\s+minmax\(0,\s*1fr\)\s+var\(--pet-chat-companion-stage-width\);/,
			/overflow:\s*hidden;/,
			/background:\s*var\(--pet-console-bg\);/,
			/color:\s*var\(--pet-console-text\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-sidebar-collapsed="true"]', [
			/--pet-chat-sidebar-width:\s*var\(--pet-ui-shell-chat-sidebar-collapsed-width\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-history', [
			/width:\s*var\(--pet-chat-sidebar-width\);/,
			/border-right:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/background:\s*var\(--pet-console-sidebar-bg\);/,
			/transition:\s*width\s+var\(--pet-chat-sidebar-motion\),\s*border-color\s+var\(--pet-chat-sidebar-motion\),\s*background-color\s+var\(--pet-chat-sidebar-motion\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history', [
			/border-right-width:\s*0;/,
			/border-right-color:\s*transparent;/,
			/background:\s*transparent;/,
			/pointer-events:\s*none;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-workspace', [
			/grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
			/gap:\s*12px;/,
			/padding:\s*28px\s+32px\s+20px;/,
			/background:\s*var\(--pet-console-bg\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-shell > .pet-shell-titlebar-drag-region,\n.pet-chat-shell > .pet-shell-titlebar-drag-region,\n.pet-lab-shell > .pet-shell-titlebar-drag-region', [
			/position:\s*absolute;/,
			/top:\s*0;/,
			/left:\s*0;/,
			/height:\s*var\(--pet-ui-shell-titlebar-safe-top\);/,
			/z-index:\s*2;/,
			/pointer-events:\s*auto;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-shell > .pet-shell-titlebar-drag-region', [
			/right:\s*0;/,
			/height:\s*44px;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell > .pet-shell-titlebar-drag-region', [
			/right:\s*0;/,
			/left:\s*0;/,
		]);
		expectRuleContainsFrom(appShellStyles, /}\s*\.pet-lab-shell > \.pet-shell-titlebar-drag-region/, [
			/right:\s*0;/,
			/height:\s*32px;/,
		]);
		expectNoRuleIn(consoleStyles, '.pet-console-shell');
		expect(chatStyles).not.toMatch(/\.pet-chat-shell\s*{[^}]*--pet-console-bg:\s*var\(--pet-ui-bg\);/);
		expect(chatStyles).not.toMatch(/\.pet-chat-shell\s*{[^}]*grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\);/);
		expect(chatStyles).not.toMatch(/\.pet-chat-history\s*{[^}]*display:\s*flex;/);
		expect(chatStyles).not.toMatch(/\.pet-chat-workspace\s*{[^}]*grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/);
	});

	it('defines the Wave 2B shared primitive contract in ui-primitives.css', () => {
		expect(uiPrimitivesStyles).not.toMatch(/\.pet-(?:console|chat|ai|action|gallery)-/);
		expect(uiPrimitivesStyles).not.toMatch(/--pet-(?:console|chat|lab)-/);
		expect(uiPrimitivesStyles).not.toMatch(/--pet-context-menu-/);
		expect(uiPrimitivesStyles).not.toMatch(/--pet-menu-/);

		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button', [
			/display:\s*inline-flex;/,
			/min-height:\s*var\(--pet-ui-button-min-height,\s*30px\);/,
			/border-radius:\s*var\(--pet-ui-button-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/font-family:\s*var\(--pet-ui-font-display\);/,
			/transition:[\s\S]*box-shadow\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--primary', [
			/--pet-ui-button-bg:\s*var\(--pet-ui-accent\);/,
			/--pet-ui-button-hover-bg:\s*var\(--pet-ui-accent-hover\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--danger', [
			/--pet-ui-button-color:\s*var\(--pet-ui-danger\);/,
			/--pet-ui-button-border:\s*var\(--pet-ui-danger-border\);/,
			/--pet-ui-button-hover-color:\s*var\(--pet-ui-danger-hover\);/,
			/--pet-ui-button-focus-shadow:\s*0\s+0\s+0\s+3px\s+color-mix\(in srgb,\s*var\(--pet-ui-danger\)\s+10%,\s*transparent\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button', [
			/display:\s*inline-grid;/,
			/width:\s*var\(--pet-ui-icon-button-size,\s*38px\);/,
			/border-radius:\s*var\(--pet-ui-icon-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
			/transition:[\s\S]*transform\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button:disabled', [
			/border-color:\s*var\(--pet-ui-icon-button-disabled-border,\s*var\(--pet-ui-icon-button-border,\s*transparent\)\);/,
			/background:\s*var\(--pet-ui-icon-button-disabled-bg,\s*var\(--pet-ui-icon-button-bg,\s*transparent\)\);/,
			/color:\s*var\(--pet-ui-icon-button-disabled-color,\s*var\(--pet-ui-icon-button-color,\s*var\(--pet-ui-text-muted\)\)\);/,
			/transform:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-action', [
			/display:\s*flex;/,
			/min-height:\s*var\(--pet-ui-sidebar-action-min-height,\s*40px\);/,
			/padding:\s*var\(--pet-ui-sidebar-action-padding,\s*0\s+10px\);/,
			/border-radius:\s*var\(--pet-ui-sidebar-action-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/transition:[\s\S]*box-shadow\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
			/min-height:\s*var\(--pet-ui-sidebar-row-min-height,\s*38px\);/,
			/border-radius:\s*var\(--pet-ui-sidebar-row-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/transition:[\s\S]*box-shadow\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-search-input', [
			/box-sizing:\s*border-box;/,
			/width:\s*100%;/,
			/min-height:\s*var\(--pet-ui-search-input-min-height,\s*38px\);/,
			/border-radius:\s*var\(--pet-ui-search-input-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/background:\s*var\(--pet-ui-search-input-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*82%,\s*var\(--pet-ui-surface-soft\)\s*18%\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-compact-empty', [
			/margin:\s*0;/,
			/padding:\s*var\(--pet-ui-compact-empty-padding,\s*12px\);/,
			/border:\s*1px\s+dashed\s+var\(--pet-ui-compact-empty-border,\s*var\(--pet-ui-border-strong\)\);/,
			/border-radius:\s*var\(--pet-ui-compact-empty-radius,\s*10px\);/,
			/background:\s*var\(--pet-ui-compact-empty-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*72%,\s*transparent\)\);/,
			/line-height:\s*var\(--pet-ui-compact-empty-line-height,\s*1\.4\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-composer-surface', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-composer-surface-gap,\s*10px\);/,
			/padding:\s*var\(--pet-ui-composer-surface-padding,\s*16px\s+16px\s+12px\);/,
			/border-radius:\s*var\(--pet-ui-composer-surface-radius,\s*24px\);/,
			/backdrop-filter:\s*blur\(18px\)\s+saturate\(140%\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-borderless-textarea', [
			/box-sizing:\s*border-box;/,
			/min-height:\s*var\(--pet-ui-borderless-textarea-min-height,\s*78px\);/,
			/max-height:\s*var\(--pet-ui-borderless-textarea-max-height,\s*168px\);/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/line-height:\s*var\(--pet-ui-borderless-textarea-line-height,\s*1\.45\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-route-chip', [
			/display:\s*inline-flex;/,
			/min-height:\s*var\(--pet-ui-route-chip-min-height,\s*34px\);/,
			/max-width:\s*var\(--pet-ui-route-chip-max-width,\s*134px\);/,
			/text-overflow:\s*ellipsis;/,
			/transition:[\s\S]*box-shadow\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-pill-action', [
			/min-height:\s*var\(--pet-ui-pill-action-min-height,\s*26px\);/,
			/padding:\s*var\(--pet-ui-pill-action-padding,\s*0\s+9px\);/,
			/border-radius:\s*var\(--pet-ui-pill-action-radius,\s*var\(--pet-ui-radius-pill\)\);/,
			/font-size:\s*var\(--pet-ui-pill-action-font-size,\s*11px\);/,
			/transition:[\s\S]*box-shadow\s+var\(--pet-ui-motion-fast\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-branch-button', [
			/display:\s*inline-grid;/,
			/width:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
			/height:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
			/border-radius:\s*var\(--pet-ui-branch-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
			/font-size:\s*var\(--pet-ui-branch-button-font-size,\s*14px\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-field', [
			/display:\s*flex;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*var\(--pet-ui-radius-panel\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-text-input,\n.pet-ui-textarea,\n.pet-ui-select', [
			/box-sizing:\s*border-box;/,
			/width:\s*100%;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-soft\)\s*72%,\s*white\s*28%\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--compact', [
			/--pet-ui-select-menu-trigger-height:\s*30px;/,
			/--pet-ui-select-menu-option-height:\s*28px;/,
			/--pet-ui-select-menu-font-size:\s*13px;/,
			/--pet-ui-select-menu-trigger-radius:\s*7px;/,
			/--pet-ui-select-menu-list-radius:\s*8px;/,
			/--pet-ui-select-menu-trigger-x-padding:\s*10px;/,
			/--pet-ui-select-menu-caret-height:\s*4px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--compact .pet-ui-select-menu__trigger', [
			/border-color:\s*var\(--pet-ui-border\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*74%,\s*transparent\);/,
			/box-shadow:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu__trigger:hover,\n.pet-ui-select-menu__trigger:focus-visible,\n.pet-ui-select-menu__trigger[aria-expanded="true"]', [
			/border-color:\s*var\(--pet-ui-border-strong\);/,
			/background:\s*var\(--pet-ui-surface\);/,
			/box-shadow:\s*0\s+0\s+0\s+2px\s+color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s*9%,\s*transparent\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-compact-field', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-compact-field-gap,\s*8px\);/,
			/color:\s*var\(--pet-ui-compact-field-color,\s*var\(--pet-ui-text-muted\)\);/,
			/font-size:\s*var\(--pet-ui-compact-field-font-size,\s*13px\);/,
			/font-weight:\s*var\(--pet-ui-compact-field-font-weight,\s*600\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-list-row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
			/min-height:\s*var\(--pet-ui-list-row-min-height,\s*38px\);/,
			/border-radius:\s*var\(--pet-ui-list-row-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/background:\s*var\(--pet-ui-list-row-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*76%,\s*transparent\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-list-row__title', [
			/text-overflow:\s*ellipsis;/,
			/white-space:\s*nowrap;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-status-strip', [
			/display:\s*flex;/,
			/justify-content:\s*space-between;/,
			/min-height:\s*var\(--pet-ui-status-strip-min-height,\s*38px\);/,
			/border-radius:\s*var\(--pet-ui-status-strip-radius,\s*var\(--pet-ui-radius-control\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-disclosure', [
			/border:\s*1px\s+solid\s+var\(--pet-ui-disclosure-border,\s*var\(--pet-ui-border\)\);/,
			/border-radius:\s*var\(--pet-ui-disclosure-radius,\s*var\(--pet-ui-radius-control\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-disclosure__summary', [
			/display:\s*flex;/,
			/min-height:\s*var\(--pet-ui-disclosure-summary-min-height,\s*38px\);/,
			/cursor:\s*pointer;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-segmented-control', [
			/display:\s*inline-flex;/,
			/border-radius:\s*var\(--pet-ui-segmented-control-radius,\s*var\(--pet-ui-radius-control\)\);/,
			/background:\s*var\(--pet-ui-segmented-control-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-strong\)\s*62%,\s*transparent\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-modal', [
			/position:\s*fixed;/,
			/display:\s*grid;/,
			/place-items:\s*center;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog', [
			/width:\s*min\(420px,\s*100%\);/,
			/border-radius:\s*22px;/,
			/box-shadow:\s*0\s+24px\s+60px\s+rgba\(0,\s*0,\s*0,\s*0\.22\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window', [
			/gap:\s*0;/,
			/width:\s*var\(--pet-ui-secondary-window-width,\s*min\(920px,\s*100%\)\);/,
			/max-height:\s*var\(--pet-ui-secondary-window-max-height,\s*min\(860px,\s*calc\(100vh\s*-\s*48px\)\)\);/,
			/padding:\s*0;/,
			/overflow:\s*hidden;/,
			/border-radius:\s*var\(--pet-ui-secondary-window-radius,\s*20px\);/,
			/background:\s*var\(--pet-ui-secondary-window-bg,\s*var\(--pet-ui-bg\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window__header,\n.pet-ui-secondary-window__footer', [
			/display:\s*flex;/,
			/justify-content:\s*space-between;/,
			/padding:\s*var\(--pet-ui-secondary-window-bar-padding,\s*16px\s+18px\);/,
			/border-bottom:\s*1px\s+solid\s+var\(--pet-ui-secondary-window-divider,\s*var\(--pet-ui-border\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window__body', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-secondary-window-body-gap,\s*22px\);/,
			/padding:\s*var\(--pet-ui-secondary-window-body-padding,\s*24px\s+28px\s+28px\);/,
			/overflow:\s*auto;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog__title', [
			/margin:\s*0;/,
			/color:\s*var\(--pet-ui-text\);/,
			/font-family:\s*var\(--pet-ui-font-display\);/,
			/font-size:\s*var\(--pet-ui-dialog-title-font-size,\s*24px\);/,
			/letter-spacing:\s*-0\.03em;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog__body', [
			/margin:\s*0;/,
			/color:\s*var\(--pet-ui-text-muted\);/,
			/font-size:\s*var\(--pet-ui-dialog-body-font-size,\s*14px\);/,
			/line-height:\s*1\.55;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
			/backdrop-filter:\s*blur\(18px\)\s+saturate\(145%\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-surface-card', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-card-gap,\s*14px\);/,
			/padding:\s*var\(--pet-ui-card-padding,\s*18px\);/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*var\(--pet-ui-card-radius,\s*var\(--pet-ui-radius-panel\)\);/,
			/background:\s*var\(--pet-ui-surface\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu-trigger', [
			/width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
			/min-width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
			/min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
			/border-color:\s*transparent;/,
			/background:\s*transparent;/,
			/backdrop-filter:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu-trigger:hover,\n.pet-ui-menu-trigger:focus-visible,\n.pet-ui-menu-trigger[aria-expanded="true"]', [
			/border-color:\s*transparent;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*7%,\s*transparent\);/,
			/outline:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu-trigger:focus-visible', [
			/box-shadow:\s*0\s+0\s+0\s+2px\s+color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s*14%,\s*transparent\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-tag', [
			/display:\s*inline-flex;/,
			/padding:\s*3px\s+8px;/,
			/border-radius:\s*var\(--pet-ui-radius-pill\);/,
			/text-transform:\s*var\(--pet-ui-tag-text-transform,\s*uppercase\);/,
		]);
	});

	it('defines the ZP-2026-0097.2 shared button variants and density contexts', () => {
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--compact', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*0\s+10px;/,
			/--pet-ui-button-font-size:\s*12px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--header-pill', [
			/--pet-ui-button-min-height:\s*32px;/,
			/--pet-ui-button-padding:\s*5px\s+12px;/,
			/--pet-ui-button-radius:\s*999px;/,
			/--pet-ui-button-font-size:\s*13px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--ghost-danger', [
			/--pet-ui-button-color:\s*var\(--pet-ui-danger\);/,
			/--pet-ui-button-bg:\s*transparent;/,
			/--pet-ui-button-border:\s*transparent;/,
			/--pet-ui-button-hover-color:\s*var\(--pet-ui-danger-hover\);/,
			/--pet-ui-button-hover-bg:\s*var\(--pet-ui-danger-soft\);/,
			/--pet-ui-button-focus-bg:\s*var\(--pet-ui-danger-soft\);/,
			/--pet-ui-button-focus-border:\s*var\(--pet-ui-danger-border-strong\);/,
			/--pet-ui-button-focus-shadow:\s*0\s+0\s+0\s+3px\s*color-mix\(in srgb,\s*var\(--pet-ui-danger\)\s+10%,\s*transparent\);/,
		]);
		expect(getRuleBlockFrom(uiPrimitivesStyles, '.pet-ui-button--ghost-danger')).not.toMatch(/context-menu|--pet-console-|--pet-chat-/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-compact-controls', [
			/--pet-ui-control-min-height:\s*34px;/,
			/--pet-ui-control-radius:\s*7px;/,
			/--pet-ui-control-font-size:\s*13px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window--compact', [
			/--pet-ui-secondary-window-width:\s*min\(720px,\s*100%\);/,
			/--pet-ui-secondary-window-radius:\s*10px;/,
			/--pet-ui-secondary-window-body-padding:\s*16px;/,
			/--pet-ui-secondary-window-body-gap:\s*12px;/,
			/--pet-ui-secondary-window-bar-padding:\s*14px\s+16px;/,
			/--pet-ui-secondary-window-bar-gap:\s*8px;/,
			/--pet-ui-secondary-window-title-size:\s*18px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog__header', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*space-between;/,
			/gap:\s*var\(--pet-ui-dialog-header-gap,\s*12px\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog__footer', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-end;/,
			/flex-wrap:\s*wrap;/,
			/gap:\s*var\(--pet-ui-dialog-footer-gap,\s*10px\);/,
		]);
	});

	it('defines the ZP-2026-0097.2 menu item and field feedback baselines in the shared layer only', () => {
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item', [
			/display:\s*flex;/,
			/justify-content:\s*flex-start;/,
			/min-height:\s*var\(--pet-ui-menu-item-min-height,\s*28px\);/,
			/padding:\s*var\(--pet-ui-menu-item-padding,\s*4px\s+9px\);/,
			/border-radius:\s*var\(--pet-ui-menu-item-radius,\s*8px\);/,
			/color:\s*var\(--pet-ui-menu-item-color,\s*var\(--pet-ui-text\)\);/,
			/text-align:\s*left;/,
			/cursor:\s*pointer;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:hover', [
			/background:\s*var\(--pet-ui-menu-item-hover-bg,\s*var\(--pet-ui-surface-strong\)\);/,
			/color:\s*var\(--pet-ui-menu-item-hover-color,\s*var\(--pet-ui-text\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:focus-visible', [
			/background:\s*var\(--pet-ui-menu-item-focus-bg,\s*var\(--pet-ui-surface-strong\)\);/,
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*-2px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item--danger', [
			/--pet-ui-menu-item-color:\s*var\(--pet-ui-danger\);/,
			/--pet-ui-menu-item-hover-color:\s*var\(--pet-ui-danger-hover\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-field-feedback', [
			/margin:\s*0;/,
			/color:\s*var\(--pet-ui-field-feedback-color,\s*var\(--pet-ui-text-muted\)\);/,
			/font-family:\s*var\(--pet-ui-font-body\);/,
			/font-size:\s*var\(--pet-ui-field-feedback-font-size,\s*12px\);/,
			/line-height:\s*var\(--pet-ui-field-feedback-line-height,\s*1\.35\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-field-feedback--danger', [
			/--pet-ui-field-feedback-color:\s*var\(--pet-ui-danger\);/,
		]);
	});

	it('keeps shared primitive state and scrim fallbacks on semantic tokens instead of raw slate', () => {
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-modal__scrim', [
			/background:\s*var\(--pet-ui-modal-scrim-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*18%,\s*transparent\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window-modal__scrim', [
			/background:\s*var\(--pet-ui-secondary-window-scrim-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*28%,\s*transparent\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast', [
			/box-shadow:\s*0\s+18px\s+36px\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*12%,\s*transparent\);/,
		]);
		expect(uiPrimitivesStyles).not.toMatch(/rgba\(\s*15,\s*23,\s*42/);
		expect(uiPrimitivesStyles).not.toMatch(/rgba\(\s*29,\s*29,\s*31/);
		expect(uiPrimitivesStyles).not.toMatch(/\.pet-(?:console|chat|ai|action|gallery)-/);
		expect(uiPrimitivesStyles).not.toMatch(/--pet-(?:console|chat|lab)-/);
		expect(uiPrimitivesStyles).not.toMatch(/--pet-context-menu-/);
	});

	it('exposes ZP-2026-0097.2 shared variants through console ui-classes without breaking existing strings', () => {
		expect(PET_CONSOLE_UI_CLASSES.buttonCompact).toBe('pet-ui-button pet-ui-button--compact pet-console-button');
		expect(PET_CONSOLE_UI_CLASSES.buttonHeaderPill).toBe('pet-ui-button pet-ui-button--header-pill pet-console-button');
		expect(PET_CONSOLE_UI_CLASSES.compactControls).toBe('pet-ui-compact-controls');
		expect(PET_CONSOLE_UI_CLASSES.dialogHeader).toBe('pet-ui-dialog__header');
		expect(PET_CONSOLE_UI_CLASSES.dialogFooter).toBe('pet-ui-dialog__footer');
		expect(PET_CONSOLE_UI_CLASSES.menuItem).toBe('pet-ui-menu__item');
		expect(PET_CONSOLE_UI_CLASSES.menuItemDanger).toBe('pet-ui-menu__item pet-ui-menu__item--danger');
		expect(PET_CONSOLE_UI_CLASSES.fieldFeedback).toBe('pet-ui-field-feedback');
		expect(PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger).toBe('pet-ui-field-feedback pet-ui-field-feedback--danger');
		expect(PET_CONSOLE_UI_CLASSES.secondaryWindowCompact).toBe('pet-ui-dialog pet-ui-secondary-window pet-ui-secondary-window--compact');
		expect(PET_CONSOLE_UI_CLASSES.buttonGhostDanger).toContain('pet-ui-button--ghost-danger');
		expect(PET_CONSOLE_UI_CLASSES.buttonGhostDanger).toContain('pet-ui-button--ghost pet-ui-button--danger');
		expect(PET_CONSOLE_UI_CLASSES.buttonGhostDanger).toContain('pet-console-button--ghost pet-console-button--subtle-danger');
		expect(PET_CONSOLE_UI_CLASSES.secondaryWindow).toBe('pet-ui-dialog pet-ui-secondary-window');
		expect(PET_CONSOLE_UI_CLASSES.button).toBe('pet-ui-button pet-console-button');
	});

	it('keeps business adapters thin where real DOM carries shared primitive classes', () => {
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-button,\n.pet-chat-history__load-more');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-field');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-text-input,\n.pet-console-textarea,\n.pet-console-select');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-asset-card,\n.pet-action-editor-action-card,\n.pet-console-suite-card,\n.pet-ai-config-card,\n.pet-ai-service-preset-card');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-toast-region');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-toast-list');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-sidebar__collapse,\n.pet-chat-history__new,\n.pet-chat-composer__icon-button,\n.pet-chat-send');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-sidebar__action');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-history__row');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-history__search input');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-history__empty');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-composer__surface');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-input');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-composer__route-chip');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-code-block__copy,\n.pet-chat-message__action');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-message__branch');
		expectRuleContainsFrom(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__button', [
			/--pet-ui-button-min-height:\s*36px;/,
			/--pet-ui-button-radius:\s*var\(--pet-ui-radius-pill\);/,
			/--pet-ui-button-focus-shadow:\s*var\(--pet-ui-focus-ring\);/,
		]);
		expectRuleContainsFrom(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__copy h3', [
			/font-size:\s*var\(--pet-ui-dialog-title-font-size,\s*24px\);/,
			/letter-spacing:\s*-0\.03em;/,
		]);
		expectRuleContainsFrom(uiPrimitiveAdaptersStyles, '.pet-action-editor-action-card__menu-trigger,\n.pet-gallery-card__menu-trigger,\n.pet-console-suite-menu-trigger', [
			/color:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitiveAdaptersStyles, '.pet-action-editor-action-card__menu,\n.pet-gallery-card__menu,\n.pet-console-suite-menu,\n.pet-chat-history__menu,\n.pet-chat-composer__route-menu', [
			/border:\s*1px\s+solid\s+var\(--pet-context-menu-border,\s*var\(--pet-ui-border\)\);/,
			/box-shadow:\s*var\(--pet-context-menu-shadow,\s*var\(--pet-ui-shadow-card\)\);/,
		]);
		expectNoRuleIn(consoleControlsStyles, '.pet-console-button');
		expectNoRuleIn(consoleStyles, /^\.pet-console-field$/);
		expectNoRuleIn(consoleStyles, '.pet-console-suite-delete-modal');
		expectNoRuleIn(chatStyles, '.pet-chat-dialog');
		expectNoRuleIn(consoleControlsStyles, '.pet-console-asset-card');
		expectNoRuleIn(consoleStyles, '.pet-action-editor-action-card');
		expectRuleOmitsFrom(chatStyles, '.pet-chat-history__new', [
			/display:\s*inline-grid;/,
			/border-radius:\s*999px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*94%,\s*var\(--pet-console-surface-soft\)\s*6%\);/,
		]);
		expectRuleOmitsFrom(chatStyles, '.pet-chat-composer__route-chip', [
			/display:\s*inline-flex;/,
			/min-height:\s*34px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface-strong\)\s*72%,\s*transparent\);/,
		]);
		expectRuleOmitsFrom(chatStyles, '.pet-chat-composer__icon-button', [
			/display:\s*inline-grid;/,
			/border:\s*1px\s+solid\s+transparent;/,
			/transition:\s*border-color\s+140ms\s+ease/,
		]);
		expectRuleOmitsFrom(chatStyles, '.pet-chat-sidebar__action', [
			/display:\s*flex;/,
			/border:\s*1px\s+solid\s+transparent;/,
			/background:\s*transparent;/,
			/transition:\s*border-color\s+140ms\s+ease/,
		]);
		expectNoRuleIn(chatStyles, '.pet-chat-sidebar__action:hover:not(:disabled),\n.pet-chat-sidebar__action:focus-visible,\n.pet-chat-sidebar__action[aria-expanded="true"]');
		expectNoRuleIn(chatStyles, '.pet-chat-history__search input');
		expectNoRuleIn(chatStyles, '.pet-chat-history__search input:focus,\n.pet-chat-history__search input:focus-visible');
		expectNoRuleIn(chatStyles, '.pet-chat-history__empty');
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*\n\s{2}padding:\s*[^;]+;/);
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*\n\s{2}border-radius:\s*[^;]+;/);
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*transition:\s*border-color\s+140ms\s+ease/);
		expectNoRuleIn(chatStyles, '.pet-chat-history__row:hover,\n.pet-chat-history__row:focus-visible');
		expectNoRuleIn(chatStyles, '.pet-chat-composer__surface');
		expectNoRuleIn(chatStyles, '.pet-chat-input');
		expectNoRuleIn(chatStyles, '.pet-chat-input::placeholder');
		expectNoRuleIn(chatStyles, '.pet-chat-input:focus,\n.pet-chat-input:focus-visible');
		expectNoRuleIn(chatStyles, '.pet-chat-composer__icon-button:disabled');
		expectNoRuleIn(chatStyles, '.pet-chat-send:disabled');
		expectNoRuleIn(chatStyles, '.pet-chat-dialog__field');
		expectNoRuleIn(chatStyles, '.pet-chat-dialog__copy h3');
		expectNoRuleIn(chatStyles, '.pet-chat-dialog__copy p:not(.pet-chat-dialog__eyebrow)');
		expectNoRuleIn(chatStyles, '.pet-chat-code-block__copy,\n.pet-chat-message__action');
		expectNoRuleIn(chatStyles, '.pet-chat-message__branch');
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-config-card', [
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*18px;/,
			/box-shadow:\s*0\s+1px\s+2px\s+rgba\(0,\s*0,\s*0,\s*0\.04\);/,
		]);
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-service-preset-card', [
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*12px;/,
			/background:\s*var\(--pet-console-surface\);/,
		]);
		expectRuleContainsFrom(consoleAiSettingsStyles, '.pet-ai-config-card .pet-ai-config-model-select-menu', [
			/width:\s*100%;/,
		]);
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-config-card .pet-ai-config-model-select-menu', [
			/--pet-ui-select-menu-trigger-height:/,
			/--pet-ui-select-menu-trigger-radius:/,
			/--pet-ui-select-menu-list-radius:/,
		]);
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-config-card .pet-ui-select-menu__trigger');
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-config-card .pet-ui-select-menu__trigger:hover,\n.pet-ai-config-card .pet-ui-select-menu__trigger:focus-visible,\n.pet-ai-config-card .pet-ui-select-menu__trigger[aria-expanded="true"]');
	});

	it('keeps legacy page tokens as aliases to the shared UI baseline', () => {
		expectRuleContains('.pet-console-shell', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-surface:\s*var\(--pet-ui-surface\);/,
			/--pet-console-accent:\s*var\(--pet-ui-accent\);/,
			/--pet-console-font-display:\s*var\(--pet-ui-font-display\);/,
		]);
		expectRuleContains('.pet-chat-shell', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-surface-strong:\s*var\(--pet-ui-surface-strong\);/,
			/--pet-console-hover:\s*var\(--pet-ui-accent-hover\);/,
		]);
		expectRuleContains('.pet-lab-shell', [
			/--pet-lab-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-lab-border:\s*var\(--pet-ui-border\);/,
			/--pet-lab-font-body:\s*var\(--pet-ui-font-body\);/,
		]);
		expectRuleContains('.pet-playground-shell', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-font-mono:\s*var\(--pet-ui-font-mono\);/,
		]);
		expectRuleContains('.pet-gallery-preview-window', [
			/--pet-console-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-console-accent:\s*var\(--pet-ui-accent\);/,
		]);
	});

	it('keeps the lab sidebar navigation aligned with the console selected-page treatment', () => {
		expectRuleContainsFrom(labStyles, '.pet-lab-nav a', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-start;/,
			/padding:\s*4px\s+10px\s+4px\s+16px;/,
			/border-radius:\s*8px;/,
			/letter-spacing:\s*0;/,
			/text-align:\s*left;/,
		]);
		expectRuleContainsFrom(labStyles, '.pet-lab-nav a[aria-current="page"]', [
			/border-color:\s*transparent;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-lab-surface\)\s+84%,\s*var\(--pet-lab-surface-soft\)\s+16%\);/,
			/color:\s*var\(--pet-lab-text\);/,
			/box-shadow:\s*none;/,
		]);
	});

	it('styles the context menu as a compact translucent native-like surface', () => {
    expect(styles).toMatch(/--pet-context-menu-fill:\s*rgba\(255,\s*255,\s*255,\s*0\.78\);/);
    expect(styles).toMatch(/--pet-context-menu-border:\s*rgba\(15,\s*23,\s*42,\s*0\.1\);/);
    expect(styles).toMatch(/--pet-context-menu-shadow:\s*0\s+10px\s+24px\s+rgba\(15,\s*23,\s*42,\s*0\.14\),\s*0\s+2px\s+8px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/);
    expect(styles).toMatch(/\.pet-context-menu\s*{[\s\S]*min-width:\s*156px;[\s\S]*padding:\s*4px;[\s\S]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[\s\S]*border-radius:\s*12px;[\s\S]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[\s\S]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/);
    expect(styles).toMatch(/\.pet-context-menu__group\s*{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*column;[\s\S]*gap:\s*0;/);
    expect(styles).toMatch(/\.pet-context-menu__action\s*{[\s\S]*justify-content:\s*flex-start;[\s\S]*min-height:\s*28px;[\s\S]*padding:\s*4px\s+9px;[\s\S]*font-size:\s*13px;[\s\S]*font-weight:\s*500;[\s\S]*line-height:\s*1\.2;[\s\S]*letter-spacing:\s*0;[\s\S]*text-align:\s*left;/);
    expect(styles).toMatch(/\.pet-context-menu__action:hover\s*{[\s\S]*background:\s*var\(--pet-context-menu-hover-fill\);[\s\S]*border-color:\s*transparent;/);
    expect(styles).toMatch(/\.pet-context-menu__action:focus-visible\s*{[\s\S]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.08\);[\s\S]*border-color:\s*var\(--pet-context-menu-border-strong\);[\s\S]*box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/);
    expect(styles).toMatch(/\.pet-context-menu__separator\s*{[\s\S]*height:\s*1px;[\s\S]*margin:\s*3px\s+6px;[\s\S]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.08\);/);
  });

	it('pulls console action buttons toward the existing menu button language', () => {
		expectRuleContains('.pet-ui-button', [
			/position:\s*relative;/,
			/overflow:\s*hidden;/,
		]);
    expectRuleContains('.pet-ui-button:hover', [
      /color:\s*var\(--pet-ui-button-hover-color,\s*var\(--pet-ui-text\)\);/,
      /background:\s*var\(--pet-ui-button-hover-bg,\s*var\(--pet-ui-surface-strong\)\);/,
      /border-color:\s*var\(--pet-ui-button-hover-border,\s*transparent\);/,
      /box-shadow:\s*var\(--pet-ui-button-hover-shadow,\s*none\);/,
    ]);
    expectRuleContains('.pet-ui-button:focus-visible', [
      /outline:\s*none;/,
      /background:\s*var\(--pet-ui-button-focus-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*8%,\s*transparent\)\);/,
      /border-color:\s*var\(--pet-ui-button-focus-border,\s*var\(--pet-ui-border-strong\)\);/,
      /box-shadow:\s*var\(--pet-ui-button-focus-shadow,\s*0\s+0\s+0\s+1px\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*12%,\s*transparent\)\);/,
    ]);
    expectRuleContains('.pet-ui-button--primary', [
      /--pet-ui-button-color:\s*var\(--pet-ui-on-action\);/,
      /--pet-ui-button-bg:\s*var\(--pet-ui-accent\);/,
      /--pet-ui-button-border:\s*transparent;/,
    ]);
    expectRuleContains('.pet-console-button--primary', [
      /--pet-ui-button-bg:\s*var\(--pet-console-accent,\s*var\(--pet-ui-accent\)\);/,
    ]);
    expectRuleContains('.pet-chat-dialog__button--primary', [
      /--pet-ui-button-bg:\s*var\(--pet-console-accent,\s*var\(--pet-ui-accent\)\);/,
      /--pet-ui-button-hover-bg:\s*var\(--pet-console-hover,\s*var\(--pet-ui-accent-hover\)\);/,
    ]);
    expectRuleContains('.pet-console-button--ghost', [
      /--pet-ui-button-color:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
      /--pet-ui-button-bg:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill,\s*var\(--pet-ui-surface\)\)\s*88%,\s*var\(--pet-console-surface,\s*var\(--pet-ui-surface\)\)\s*12%\);/,
      /--pet-ui-button-border:\s*var\(--pet-context-menu-border,\s*var\(--pet-ui-border\)\);/,
    ]);
  });
});
