import { describe, expect, it } from 'vitest';
import * as csstree from 'css-tree';
import {
	styles,
	appShellStyles,
	uiPrimitivesStyles,
	uiPrimitiveAdaptersStyles,
	consoleStyles,
	consoleAiSettingsStyles,
	consoleControlsStyles,
	consoleResponsiveStyles,
	chatStyles,
	labStyles,
	playgroundStyles,
	getRuleBlockFrom,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectNoRuleIn,
	expectRuleContains,
	expectRuleOmits,
	expectNoRule,
} from './styles-contract-test-helper';
import { PET_CONSOLE_UI_CLASSES } from './console/ui-classes';

// css-tree 遍历共享层，按规则拆出每个独立选择器的规范化文本（逗号组展开）。
function listSharedPrimitiveSelectors(): string[] {
	const ast = csstree.parse(uiPrimitivesStyles, { parseValue: false });
	const selectors: string[] = [];
	csstree.walk(ast, {
		visit: 'Rule',
		enter: (node: csstree.Rule) => {
			const prelude = node.prelude;
			if (prelude.type !== 'SelectorList') return;
			prelude.children.forEach((selectorNode: csstree.CssNode) => {
				selectors.push(csstree.generate(selectorNode));
			});
		},
	});
	return selectors;
}

describe('shared UI styles contract', () => {
	it('defines the Wave 1 shared UI token baseline', () => {
		expect(styles).toMatch(/--pet-ui-bg:\s*#f5f6f7;/);
		expect(styles).toMatch(/--pet-ui-sidebar-bg:\s*#fafbfb;/);
		expect(styles).toMatch(/--pet-ui-surface:\s*#ffffff;/);
		expect(styles).toMatch(/--pet-ui-surface-strong:\s*#eceef0;/);
		expect(styles).toMatch(/--pet-ui-surface-soft:\s*#f1f2f3;/);
		expect(styles).toMatch(/--pet-ui-border:\s*rgba\(35,\s*38,\s*42,\s*0\.09\);/);
		expect(styles).toMatch(/--pet-ui-text:\s*#24262a;/);
		expect(styles).toMatch(/--pet-ui-text-muted:\s*rgba\(36,\s*38,\s*42,\s*0\.66\);/);
		expect(styles).toMatch(/--pet-ui-text-subtle:\s*rgba\(36,\s*38,\s*42,\s*0\.46\);/);
		expect(styles).toMatch(/--pet-ui-accent:\s*#177d73;/);
		expect(styles).toMatch(/--pet-ui-accent-hover:\s*#126f66;/);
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
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*100%;/,
			/box-sizing:\s*border-box;/,
			/position:\s*relative;/,
			/display:\s*grid;/,
			/grid-template-columns:\s*var\(--pet-console-navigation-width\)\s+minmax\(0,\s*1fr\);/,
			/overflow:\s*hidden;/,
			/background:\s*var\(--pet-ui-bg\);/,
			/color:\s*var\(--pet-ui-text\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-sidebar', [
			/position:\s*sticky;/,
			/height:\s*100%;/,
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/border-right:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*var\(--pet-ui-sidebar-bg\);/,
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
			/background:\s*var\(--pet-ui-bg\);/,
			/color:\s*var\(--pet-ui-text\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-sidebar-collapsed="true"]', [
			/--pet-chat-sidebar-width:\s*var\(--pet-ui-shell-chat-sidebar-collapsed-width\);/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-history', [
			/width:\s*var\(--pet-chat-sidebar-width\);/,
			/border-right:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*var\(--pet-ui-sidebar-bg\);/,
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
			/background:\s*var\(--pet-ui-bg\);/,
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
		expect(chatStyles).not.toMatch(/\.pet-chat-shell\s*{[^}]*--pet-ui-bg:\s*var\(--pet-ui-bg\);/);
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
			/--pet-ui-button-color:\s*var\(--pet-ui-on-action\);/,
			/--pet-ui-button-bg:\s*var\(--pet-ui-action-primary\);/,
			/--pet-ui-button-hover-bg:\s*var\(--pet-ui-action-primary-hover\);/,
			/--pet-ui-button-pressed-bg:\s*var\(--pet-ui-action-pressed\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--danger', [
			/--pet-ui-button-color:\s*var\(--pet-ui-status-danger\);/,
			/--pet-ui-button-border:\s*var\(--pet-ui-status-danger-border\);/,
			/--pet-ui-button-hover-color:\s*var\(--pet-ui-status-danger-hover\);/,
			/--pet-ui-button-focus-shadow:\s*0\s+0\s+0\s+3px\s+color-mix\(in srgb,\s*var\(--pet-ui-status-danger\)\s+10%,\s*transparent\);/,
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
			/background:\s*var\(--pet-ui-search-input-bg,\s*var\(--pet-ui-field-bg\)\);/,
		]);
		// ZP-2026-0133 Slice 2：共享搜索图标槽——外壳相对定位 + 放大镜绝对居中 +
		// 输入左侧留出图标位，几何全部走 --pet-ui-search-field-* 变量。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-search-field', [
			/position:\s*relative;/,
			/display:\s*flex;/,
			/align-items:\s*center;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-search-field__icon', [
			/position:\s*absolute;/,
			/top:\s*50%;/,
			/left:\s*var\(--pet-ui-search-field-icon-left,\s*12px\);/,
			/width:\s*var\(--pet-ui-search-field-icon-size,\s*15px\);/,
			/height:\s*var\(--pet-ui-search-field-icon-size,\s*15px\);/,
			/color:\s*var\(--pet-ui-search-field-icon-color,\s*var\(--pet-ui-text-subtle\)\);/,
			/pointer-events:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-search-field .pet-ui-search-input', [
			/padding-left:\s*var\(--pet-ui-search-field-input-padding-left,\s*34px\);/,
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
			// 原生 resize 拖柄会画在输入区右下角；消费方改为随内容自增高。
			/resize:\s*none;/,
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
			/background:\s*var\(--pet-ui-surface\);/,
			/box-shadow:\s*var\(--pet-ui-shadow-surface\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-text-input,\n.pet-ui-textarea,\n.pet-ui-select', [
			/box-sizing:\s*border-box;/,
			/width:\s*100%;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*var\(--pet-ui-field-bg\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--compact', [
			/--pet-ui-select-menu-trigger-height:\s*30px;/,
			/--pet-ui-select-menu-option-height:\s*28px;/,
			/--pet-ui-select-menu-font-size:\s*13px;/,
			/--pet-ui-select-menu-trigger-radius:\s*7px;/,
			/--pet-ui-select-menu-list-radius:\s*8px;/,
			/--pet-ui-select-menu-trigger-x-padding:\s*10px;/,
			/--pet-ui-select-menu-caret-height:\s*4px;/,
			/--pet-ui-select-menu-caret-width:\s*4px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button--danger', [
			/--pet-ui-icon-button-color:\s*var\(--pet-ui-danger\);/,
			/--pet-ui-icon-button-hover-color:\s*var\(--pet-ui-danger\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--quiet .pet-ui-select-menu__trigger', [
			/gap:\s*5px;/,
			/width:\s*auto;/,
			/padding:\s*3px\s+6px;/,
			/border-color:\s*transparent;/,
			/background:\s*transparent;/,
			/box-shadow:\s*none;/,
		]);
		// quiet chip 闭合态不显示 select caret，避免行内状态控件出现多余下拉标识。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--quiet .pet-ui-select-menu__trigger::after', [
			/display:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--quiet .pet-ui-select-menu__trigger:focus-visible', [
			/background:\s*var\(--pet-ui-surface-soft\);/,
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*-1px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--compact .pet-ui-select-menu__trigger', [
			/border-color:\s*var\(--pet-ui-border\);/,
			/box-shadow:\s*none;/,
		]);
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-select-menu--compact .pet-ui-select-menu__trigger', [
			/background/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu__trigger:hover:not(:disabled),\n.pet-ui-select-menu__trigger:active:not(:disabled),\n.pet-ui-select-menu__trigger:focus-visible,\n.pet-ui-select-menu__trigger[aria-expanded="true"]', [
			/border-color:\s*var\(--pet-ui-border-strong\);/,
			/box-shadow:\s*var\(--pet-ui-focus-ring\);/,
		]);
		// field 家族契约：select trigger 交互态不铺底色，与 text input / search input 的 hover 一致。
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-select-menu__trigger:hover:not(:disabled),\n.pet-ui-select-menu__trigger:active:not(:disabled),\n.pet-ui-select-menu__trigger:focus-visible,\n.pet-ui-select-menu__trigger[aria-expanded="true"]', [
			/background/,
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
		// 概览 / 详情键值行（description list）：AI 连接概览、套组详情共用，
		// 标签列 + 值列 + 行间 hairline，760px 窄窗口折成单列堆叠。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-description-list', [
			/display:\s*grid;/,
			/margin:\s*0;/,
			/padding:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-description-list div', [
			/grid-template-columns:\s*minmax\(110px,\s*0\.36fr\)\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*baseline;/,
			/padding:\s*10px\s+0;/,
			/border-bottom:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		]);
		// dt / dd 的公共声明在合并选择器块；各自的颜色与字号用独立块锚定，
		// 避免规则检索命中合并块而漏掉专属声明。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-description-list dt,\n.pet-ui-description-list dd', [
			/margin:\s*0;/,
			/overflow-wrap:\s*anywhere;/,
			/line-height:\s*1\.45;/,
		]);
		expect(uiPrimitivesStyles).toMatch(
			/\.pet-ui-description-list dt\s*\{[^{}]*color:\s*var\(--pet-ui-content-secondary\);[^{}]*font-size:\s*12px;/,
		);
		expect(uiPrimitivesStyles).toMatch(
			/\.pet-ui-description-list dd\s*\{[^{}]*color:\s*var\(--pet-ui-content-primary\);[^{}]*font-family:\s*var\(--pet-ui-font-display\);[^{}]*font-size:\s*13px;[^{}]*font-weight:\s*600;/,
		);
		expect(uiPrimitivesStyles).toMatch(
			/@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.pet-ui-description-list div\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/,
		);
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
			/border:\s*1px\s+solid\s+var\(--pet-ui-overlay-border\);/,
			/background:\s*var\(--pet-ui-dialog-surface\);/,
			/border-radius:\s*22px;/,
			/box-shadow:\s*var\(--pet-ui-shadow-dialog\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window', [
			/gap:\s*0;/,
			/width:\s*var\(--pet-ui-secondary-window-width,\s*min\(920px,\s*100%\)\);/,
			/max-height:\s*var\(--pet-ui-secondary-window-max-height,\s*min\(860px,\s*calc\(100vh\s*-\s*48px\)\)\);/,
			/padding:\s*0;/,
			/overflow:\s*hidden;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-secondary-window-border,\s*var\(--pet-ui-overlay-border\)\);/,
			/box-shadow:\s*var\(--pet-ui-secondary-window-shadow,\s*var\(--pet-ui-shadow-secondary-window\)\);/,
			/border-radius:\s*var\(--pet-ui-secondary-window-radius,\s*20px\);/,
			/background:\s*var\(--pet-ui-secondary-window-bg,\s*var\(--pet-ui-bg\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window__header,\n.pet-ui-secondary-window__footer', [
			/display:\s*flex;/,
			/justify-content:\s*space-between;/,
			/gap:\s*var\(--pet-ui-secondary-window-bar-gap,\s*16px\);/,
			/padding:\s*var\(--pet-ui-secondary-window-bar-padding,\s*16px\s+18px\);/,
			/border-bottom:\s*1px\s+solid\s+var\(--pet-ui-secondary-window-divider,\s*var\(--pet-ui-border\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window__body', [
			/display:\s*grid;/,
			/min-height:\s*0;/,
			/min-width:\s*0;/,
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
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu-trigger:hover:not(:disabled),\n.pet-ui-menu-trigger:focus-visible,\n.pet-ui-menu-trigger[aria-expanded="true"]', [
			/border-color:\s*transparent;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*7%,\s*transparent\);/,
		]);
		// 菜单触发器自身不写 outline: none，键盘焦点轮廓由基础 .pet-ui-button:focus-visible 提供。
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-menu-trigger:hover:not(:disabled),\n.pet-ui-menu-trigger:focus-visible,\n.pet-ui-menu-trigger[aria-expanded="true"]', [
			/outline:/,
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
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-standard-actions', [
			/--pet-ui-button-min-height:\s*32px;/,
			/--pet-ui-button-padding:\s*0\s+12px;/,
			/--pet-ui-button-font-size:\s*13px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--header-pill', [
			/--pet-ui-button-min-height:\s*32px;/,
			/--pet-ui-button-padding:\s*5px\s+12px;/,
			/--pet-ui-button-radius:\s*var\(--pet-ui-radius-pill\);/,
			/--pet-ui-button-font-size:\s*13px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button--ghost-danger', [
			/--pet-ui-button-color:\s*var\(--pet-ui-status-danger\);/,
			/--pet-ui-button-bg:\s*transparent;/,
			/--pet-ui-button-border:\s*transparent;/,
			/--pet-ui-button-hover-color:\s*var\(--pet-ui-status-danger-hover\);/,
			/--pet-ui-button-hover-bg:\s*var\(--pet-ui-status-danger-soft\);/,
			/--pet-ui-button-focus-bg:\s*var\(--pet-ui-status-danger-soft\);/,
			/--pet-ui-button-focus-border:\s*var\(--pet-ui-status-danger-border-strong\);/,
			/--pet-ui-button-focus-shadow:\s*0\s+0\s+0\s+3px\s+color-mix\(in srgb,\s*var\(--pet-ui-status-danger\)\s+10%,\s*transparent\);/,
		]);
		expect(getRuleBlockFrom(uiPrimitivesStyles, '.pet-ui-button--ghost-danger')).not.toMatch(/context-menu|--pet-console-|--pet-chat-/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-compact-controls', [
			/--pet-ui-control-min-height:\s*34px;/,
			/--pet-ui-control-radius:\s*7px;/,
			/--pet-ui-control-font-size:\s*13px;/,
			/--pet-ui-search-input-min-height:\s*34px;/,
			/--pet-ui-search-input-radius:\s*7px;/,
			/--pet-ui-search-input-font-size:\s*13px;/,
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

	it('defines the shared disabled / pressed / busy / link-action state contract on canonical tokens (ZP-2026-0097.3)', () => {
		// 文字级链接动作：外壳 / hover / focus 全部在共享层消费语义 token。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-link-action', [
			/padding:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/color:\s*var\(--pet-ui-content-secondary\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-link-action:hover:not(:disabled),\n.pet-ui-link-action:focus-visible', [
			/color:\s*var\(--pet-ui-action-primary-hover\);/,
			/text-decoration:\s*underline;/,
		]);
		expect(uiPrimitivesStyles).toMatch(/\.pet-ui-link-action:focus-visible\s*\{[^{}]*outline:\s*var\(--pet-ui-focus-outline\);[^{}]*outline-offset:\s*2px;/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-link-action:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		// 禁用不吃 hover：button hover 选择器必须带 :not(:disabled) 与 aria-disabled 守卫，
		// 守卫包在 :where 里零权重（选择器形态回归见下方 :where 测试）。
		expect(uiPrimitivesStyles).toMatch(/\.pet-ui-button:hover:where\(:not\(:disabled\):not\(\[aria-disabled="true"\]\)\)/);
		expect(uiPrimitivesStyles).not.toMatch(/\.pet-ui-button:hover\s*(?:,|\{)/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button:disabled,\n.pet-ui-button[aria-disabled="true"]', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
			/box-shadow:\s*none;/,
		]);
		// busy 只改光标语义，不伪造加载动画。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button[aria-busy="true"]', [
			/cursor:\s*progress;/,
		]);
		// pressed / active 走共享 selected / pressed 语义。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button[aria-pressed="true"]', [
			/background:\s*var\(--pet-ui-action-selected-bg\);/,
			/color:\s*var\(--pet-ui-action-selected-text\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-button:active:where(:not(:disabled):not([aria-disabled="true"]))', [
			/background:\s*var\(--pet-ui-button-pressed-bg,\s*var\(--pet-ui-button-hover-bg,\s*var\(--pet-ui-action-quiet-hover\)\)\);/,
			/color:\s*var\(--pet-ui-button-hover-color,\s*var\(--pet-ui-text\)\);/,
		]);
		// ghost 展开态的禁用守卫同样并入 :where，不抬高该状态自身的特异性。
		expect(uiPrimitivesStyles).toMatch(
			/\.pet-ui-button--ghost:where\(\[aria-haspopup="menu"\]\[aria-expanded="true"\]:not\(:disabled\):not\(\[aria-disabled="true"\]\)\)/,
		);
		// quiet 控件族（icon / sidebar action / row / route / pill / branch / 二级窗口关闭）：
		// hover 与 pressed 共用同一中性 quiet 处理，选择器必须带 :not(:disabled) 守卫。
		const guardedQuietActionGroups = [
			'.pet-ui-icon-button:hover:not(:disabled),\n.pet-ui-icon-button:active:not(:disabled),\n.pet-ui-icon-button:focus-visible',
			'.pet-ui-sidebar-action:hover:not(:disabled),\n.pet-ui-sidebar-action:active:not(:disabled),\n.pet-ui-sidebar-action:focus-visible,\n.pet-ui-sidebar-action[aria-expanded="true"]',
			'.pet-ui-sidebar-row:hover:not(:disabled),\n.pet-ui-sidebar-row:active:not(:disabled),\n.pet-ui-sidebar-row:focus-visible',
			'.pet-ui-route-chip:hover:not(:disabled),\n.pet-ui-route-chip:active:not(:disabled),\n.pet-ui-route-chip:focus-visible',
			'.pet-ui-pill-action:hover:not(:disabled),\n.pet-ui-pill-action:active:not(:disabled),\n.pet-ui-pill-action:focus-visible',
			'.pet-ui-branch-button:hover:not(:disabled),\n.pet-ui-branch-button:active:not(:disabled),\n.pet-ui-branch-button:focus-visible',
			'.pet-ui-secondary-window__close:hover:not(:disabled),\n.pet-ui-secondary-window__close:active:not(:disabled),\n.pet-ui-secondary-window__close:focus-visible',
		];
		for (const selector of guardedQuietActionGroups) {
			expectRuleContainsFrom(uiPrimitivesStyles, selector, [
				/background:/,
			]);
		}
		for (const primitive of [
			'.pet-ui-icon-button',
			'.pet-ui-sidebar-action',
			'.pet-ui-sidebar-row',
			'.pet-ui-route-chip',
			'.pet-ui-pill-action',
			'.pet-ui-branch-button',
			'.pet-ui-menu__item',
			'.pet-ui-menu-trigger',
		]) {
			expect(uiPrimitivesStyles, `${primitive} hover/active must stay guarded`).not.toMatch(
				new RegExp(`${primitive.replace(/\./g, '\\.')}:(?:hover|active)\\s*(?:,|\\{)`),
			);
		}
		// 禁用统一吃共享 token。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-action:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-route-chip:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-pill-action:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-branch-button:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		// 消息复制 pill 真实携带 aria-busy：busy 只改光标语义，不伪造加载动画。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-pill-action[aria-busy="true"]', [
			/cursor:\s*progress;/,
		]);
		// sidebar action / row 并入 icon / route / pill / branch 的键盘焦点轮廓组，不再 outline: none。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-action:focus-visible:not(:disabled)', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*2px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-row:focus-visible:not(:disabled)', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*2px;/,
		]);
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-action:hover:not(:disabled),\n.pet-ui-sidebar-action:active:not(:disabled),\n.pet-ui-sidebar-action:focus-visible,\n.pet-ui-sidebar-action[aria-expanded="true"]', [
			/outline:\s*none;/,
		]);
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-row:hover:not(:disabled),\n.pet-ui-sidebar-row:active:not(:disabled),\n.pet-ui-sidebar-row:focus-visible', [
			/outline:\s*none;/,
		]);
		// disclosure 摘要 / 分段控件 / 下拉选项无禁用消费者，pressed 不带守卫也不加 :disabled 抽象。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-disclosure__summary:hover,\n.pet-ui-disclosure__summary:active', [
			/background:\s*var\(--pet-ui-action-quiet-hover\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-disclosure__summary:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*-2px;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-segmented-control__item:hover,\n.pet-ui-segmented-control__item:active,\n.pet-ui-segmented-control__item:focus-visible', [
			/color:\s*var\(--pet-ui-text\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-select-menu__option:hover,\n.pet-ui-select-menu__option:active,\n.pet-ui-select-menu__option:focus-visible', [
			/background:\s*var\(--pet-ui-action-quiet-hover\);/,
		]);
		// compact select trigger 的 hover 同样带 :not(:disabled) 守卫。
		expect(uiPrimitivesStyles).not.toMatch(/\.pet-ui-select-menu__trigger:hover\s*(?:,|\{)/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-text-input:disabled,\n.pet-ui-textarea:disabled,\n.pet-ui-select:disabled,\n.pet-ui-select-menu__trigger:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
		// 二级窗口滚动契约：header / footer 不压缩，body 承担滚动。
		expect(uiPrimitivesStyles).toMatch(/\.pet-ui-secondary-window__header,\s*\n\s*\.pet-ui-secondary-window__footer\s*\{[^{}]*flex-shrink:\s*0;[^{}]*\}/);
		expect(uiPrimitivesStyles).toMatch(/\.pet-ui-secondary-window__close:focus-visible\s*\{[^{}]*outline:\s*var\(--pet-ui-focus-outline\);[^{}]*outline-offset:\s*2px;/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window__close:disabled', [
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
			/cursor:\s*default;/,
		]);
	});

	it('keeps generic button state guards inside :where so shared variant states keep cascade priority (ZP-2026-0097.2)', () => {
		// CSS 规定 :where 参数整体零权重：守卫不抬高通用 hover/active，menu-trigger 自身
		// hover 才能盖过通用 hover。严格数组断言锁定唯一选择器形态（守卫必须在 :where 内）；
		// computed 结果由主 Agent 浏览器验证，这里不做伪全规格特异性数学。
		const selectors = listSharedPrimitiveSelectors();
		expect(selectors.filter((selector) => selector.startsWith('.pet-ui-button:hover'))).toEqual([
			'.pet-ui-button:hover:where(:not(:disabled):not([aria-disabled="true"]))',
		]);
		expect(selectors.filter((selector) => selector.startsWith('.pet-ui-button:active'))).toEqual([
			'.pet-ui-button:active:where(:not(:disabled):not([aria-disabled="true"]))',
		]);
		expect(selectors.filter((selector) => selector.startsWith('.pet-ui-button--ghost:where('))).toEqual([
			'.pet-ui-button--ghost:where([aria-haspopup="menu"][aria-expanded="true"]:not(:disabled):not([aria-disabled="true"]))',
		]);
		expect(selectors).toContain('.pet-ui-menu-trigger:hover:not(:disabled)');
	});

	it('keeps the shared primitives layer free of raw color values after stripping comments', () => {
		const sharedPrimitiveDeclarations = uiPrimitivesStyles.replace(/\/\*[\s\S]*?\*\//g, '');
		expect(sharedPrimitiveDeclarations).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		expect(sharedPrimitiveDeclarations).not.toMatch(/rgba?\(/);
		expect(sharedPrimitiveDeclarations).not.toMatch(/hsla?\(/);
		// 色彩关键字同样算 raw：white-space 等属性名不计入。
		expect(sharedPrimitiveDeclarations).not.toMatch(/(?<![\w-])white(?![\w-])/);
		expect(sharedPrimitiveDeclarations).not.toMatch(/(?<![\w-])black(?![\w-])/);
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
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:hover:not(:disabled),\n.pet-ui-menu__item:active:not(:disabled)', [
			/background:\s*var\(--pet-ui-menu-item-hover-bg,\s*var\(--pet-ui-action-quiet-hover\)\);/,
			/color:\s*var\(--pet-ui-menu-item-hover-color,\s*var\(--pet-ui-text\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:focus-visible', [
			/background:\s*var\(--pet-ui-menu-item-focus-bg,\s*var\(--pet-ui-action-quiet-hover\)\);/,
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*-2px;/,
		]);
		// 禁用菜单项：共享 token 不透明度；hover 已被守卫挡住，不再需要显式回退规则。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:disabled', [
			/cursor:\s*default;/,
			/opacity:\s*var\(--pet-ui-disabled-opacity\);/,
		]);
		expectNoRuleIn(uiPrimitivesStyles, '.pet-ui-menu__item:disabled:hover');
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item--danger', [
			/--pet-ui-menu-item-color:\s*var\(--pet-ui-danger\);/,
			/--pet-ui-menu-item-hover-color:\s*var\(--pet-ui-danger-hover\);/,
			/--pet-ui-menu-item-focus-color:\s*var\(--pet-ui-danger-hover\);/,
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
			/background:\s*var\(--pet-ui-modal-scrim-bg,\s*var\(--pet-ui-scrim\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-secondary-window-modal__scrim', [
			/background:\s*var\(--pet-ui-secondary-window-scrim-bg,\s*var\(--pet-ui-scrim-strong\)\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast', [
			/box-shadow:\s*var\(--pet-ui-shadow-toast\);/,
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
		expect(PET_CONSOLE_UI_CLASSES.searchField).toBe('pet-ui-search-field');
		expect(PET_CONSOLE_UI_CLASSES.searchFieldIcon).toBe('pet-ui-search-field__icon');
		expect(PET_CONSOLE_UI_CLASSES.searchInput).toBe('pet-ui-search-input');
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

	it('exposes ZP-2026-0097.3 ghost combinations for compact row actions and header pills', () => {
		expect(PET_CONSOLE_UI_CLASSES.buttonGhostCompact).toBe(
			'pet-ui-button pet-ui-button--ghost pet-ui-button--compact pet-console-button pet-console-button--ghost',
		);
		expect(PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill).toBe(
			'pet-ui-button pet-ui-button--ghost pet-ui-button--header-pill pet-console-button pet-console-button--ghost',
		);
	});

	it('defines the ZP-2026-0097.2/.3 settings composition and reclaims page duplicates without visual reflow', () => {
		// 分组：两列 96px 标题 + 内容；窄 960px 折成单列并去掉标题顶部偏移。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-group', [
			/display:\s*grid;/,
			/grid-template-columns:\s*var\(--pet-ui-settings-group-label-width,\s*96px\)\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*start;/,
			/gap:\s*var\(--pet-ui-settings-group-gap,\s*16px\);/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-group__header', [
			/min-width:\s*0;/,
			/padding-top:\s*var\(--pet-ui-settings-group-header-offset,\s*16px\);/,
		]);
		// 非标题子节点固定内容列：一个组多个块（诊断组异常提示揭示）时不会被折回 96px 标题列。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-group > :not(.pet-ui-settings-group__header)', [
			/grid-column:\s*2;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-group .pet-ui-settings-group__header h2', [
			/margin:\s*0;/,
			/color:\s*var\(--pet-ui-text\);/,
			/font-family:\s*var\(--pet-ui-font-display\);/,
			/font-size:\s*13px;/,
			/font-weight:\s*650;/,
			/line-height:\s*1\.25;/,
		]);
		// 组标题必须以 (0,2,1) 特异性稳定压过页面面板级 h2 规则（24px 页面标题），避免 13px 分组标题被顶掉。
		expectRuleContainsFrom(consoleStyles, '.pet-console-panel h2', [
			/font-size:\s*24px;/,
		]);
		expect(uiPrimitivesStyles).toMatch(
			/@media\s*\(max-width:\s*960px\)\s*\{[\s\S]*?\.pet-ui-settings-group\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?gap:\s*var\(--pet-ui-settings-group-narrow-gap,\s*8px\);[\s\S]*?\.pet-ui-settings-group__header\s*\{[\s\S]*?padding-top:\s*0;[\s\S]*?\.pet-ui-settings-group > :not\(\.pet-ui-settings-group__header\)\s*\{[\s\S]*?grid-column:\s*1;/,
		);
		// 块：hairline 轻表面。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-block', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/min-width:\s*0;/,
			/overflow:\s*hidden;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*var\(--pet-ui-settings-block-radius,\s*8px\);/,
			/background:\s*var\(--pet-ui-settings-block-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+86%,\s*transparent\)\);/,
		]);
		// 行：两列 grid + 分隔线 + copy/actions 默认。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(var\(--pet-ui-settings-row-copy-min-width,\s*180px\),\s*1fr\)\s+auto;/,
			/align-items:\s*center;/,
			/gap:\s*var\(--pet-ui-settings-row-gap,\s*16px\);/,
			/min-width:\s*0;/,
			/min-height:\s*var\(--pet-ui-settings-row-min-height,\s*48px\);/,
			/padding:\s*var\(--pet-ui-settings-row-padding,\s*10px\s+16px\);/,
			/border:\s*0;/,
			/border-radius:\s*0;/,
			/background:\s*transparent;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row + .pet-ui-settings-row', [
			/border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row__copy', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-settings-row-copy-gap,\s*3px\);/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row__copy strong', [
			/color:\s*var\(--pet-ui-text\);/,
			/font-family:\s*var\(--pet-ui-font-display\);/,
			/font-size:\s*13px;/,
			/font-weight:\s*600;/,
			/line-height:\s*1\.25;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row__copy span', [
			/color:\s*var\(--pet-ui-text-muted\);/,
			/font-size:\s*12px;/,
			/line-height:\s*1\.4;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row__actions', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-end;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row__actions > .pet-ui-button', [
			/white-space:\s*nowrap;/,
		]);
		// 独立设置行变体：AI 高级行保留原两列 grid、16px 内边距与整体 8px 圆角，不并入分组块。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-settings-row--standalone', [
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(var\(--pet-ui-settings-row-standalone-control-min-width,\s*220px\),\s*0\.8fr\);/,
			/min-height:\s*0;/,
			/padding:\s*var\(--pet-ui-settings-row-standalone-padding,\s*16px\);/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*var\(--pet-ui-settings-row-standalone-radius,\s*8px\);/,
			/background:\s*var\(--pet-ui-settings-row-standalone-bg,\s*var\(--pet-ui-surface\)\);/,
		]);
		// 页面收回：console.css 不再重复定义分组 / 块 / 行 / copy / actions 基线。
		for (const selector of [
			'.pet-console-advanced-group',
			'.pet-console-advanced-group__header',
			'.pet-console-advanced-group .pet-console-advanced-group__header h2',
			'.pet-console-advanced-block',
			'.pet-console-advanced-row',
			'.pet-console-advanced-row + .pet-console-advanced-row',
			'.pet-console-advanced-row__copy',
			'.pet-console-advanced-row__copy strong',
			'.pet-console-advanced-row__copy span',
			'.pet-console-advanced-row__actions',
			'.pet-console-advanced-row__actions > .pet-console-button',
		]) {
			expectNoRuleIn(consoleStyles, selector);
		}
		// 分组窄窗口折叠改由组合层承接；行级 420px 折叠仍属页面响应式（业务 class 保留在 DOM 上）。
		expect(consoleResponsiveStyles).not.toMatch(/\.pet-console-advanced-group\s*\{/);
		expect(consoleResponsiveStyles).not.toMatch(/\.pet-console-advanced-group__header\s*\{/);
		expect(consoleResponsiveStyles).toMatch(
			/@media\s*\(max-width:\s*420px\)\s*\{[\s\S]*?\.pet-console-advanced-row\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?gap:\s*8px;/,
		);
		// AI 页只保留响应式列覆盖与 copy 排版，行外壳声明不再重复。
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-advanced-setting-row', [
			/display:\s*grid;/,
			/align-items:/,
			/(?:^|\n)\s*padding:/,
			/border:\s*1px\s+solid/,
			/background:/,
			/border-radius:/,
		]);
	});

	it('consumes shared compact density from real AI / backup / legacy surfaces instead of page token copies (ZP-2026-0097.3)', () => {
		// AI workspace：34/7/13 控件密度由 renderer 输出的 pet-ui-compact-controls 承接，
		// 页面不再在 workspace 作用域复制 control 变量，也不再保留无消费者的 focus-ring token。
		expect(consoleAiSettingsStyles).not.toMatch(/--pet-ui-control-min-height/);
		expect(consoleAiSettingsStyles).not.toMatch(/--pet-ai-focus-ring/);
		expect(consoleAiSettingsStyles).not.toMatch(/--pet-ai-danger-focus-ring/);
		expect(consoleAiSettingsStyles).not.toMatch(/--pet-ai-accent-soft:/);
		expect(consoleAiSettingsStyles).not.toMatch(/rgba\(31,\s*169,\s*154/);
		// 首启复用模型添加流程，不保留已退役的独立落地页样式。
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-first-run');
		// 连接卡行内操作密度改用 pet-ui-button--compact，页面只保留换行行为。
		expectRuleContainsFrom(consoleAiSettingsStyles, '.pet-ai-config-card__actions > .pet-console-button', [
			/white-space:\s*nowrap;/,
		]);
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-config-card__actions > .pet-console-button', [
			/--pet-ui-button-min-height:/,
			/--pet-ui-button-padding:/,
			/--pet-ui-button-font-size:/,
		]);
		// AI 二级窗口接入 pet-ui-secondary-window--compact：页面不再复制窗口密度、
		// scrim、divider、footer 底色，也不再引用 context-menu token。
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-config-dialog');
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-config-modal__scrim');
		expect(consoleAiSettingsStyles).not.toMatch(/--pet-context-menu-/);
		expectRuleContainsFrom(consoleAiSettingsStyles, '.pet-ai-config-modal', [
			/z-index:\s*42;/,
		]);
		expectRuleOmitsFrom(consoleAiSettingsStyles, '.pet-ai-config-modal', [
			/--pet-ui-secondary-window-/,
			/--pet-ui-modal-scrim-bg:/,
		]);
		// 备份 / 旧设置二级窗口只保留各自宽度；紧凑窗口与控件密度由具名 class 承接，
		// 32px 按钮密度由共享 pet-ui-standard-actions 上下文承接，页面不再复制 button token。
		expectRuleContainsFrom(styles, '.pet-backup-dialog', [
			/--pet-ui-secondary-window-width:\s*min\(520px,\s*100%\);/,
		]);
		expectRuleOmitsFrom(styles, '.pet-backup-dialog', [
			/--pet-ui-secondary-window-radius:/,
			/--pet-ui-secondary-window-title-size:/,
			/--pet-ui-secondary-window-body-padding:/,
			/--pet-ui-secondary-window-body-gap:/,
			/--pet-ui-secondary-window-bar-padding:/,
			/--pet-ui-control-min-height:/,
			/--pet-ui-control-radius:/,
			/--pet-ui-button-min-height:/,
			/--pet-ui-button-padding:/,
			/--pet-ui-button-font-size:/,
		]);
		expectRuleContainsFrom(styles, '.pet-legacy-recovery-dialog', [
			/--pet-ui-secondary-window-width:\s*min\(560px,\s*100%\);/,
		]);
		expectRuleOmitsFrom(styles, '.pet-legacy-recovery-dialog', [
			/--pet-ui-secondary-window-radius:/,
			/--pet-ui-secondary-window-title-size:/,
			/--pet-ui-secondary-window-body-padding:/,
			/--pet-ui-secondary-window-body-gap:/,
			/--pet-ui-secondary-window-bar-padding:/,
			/--pet-ui-control-min-height:/,
			/--pet-ui-control-radius:/,
			/--pet-ui-button-min-height:/,
			/--pet-ui-button-padding:/,
			/--pet-ui-button-font-size:/,
		]);
	});

	it('removes AI modal/scrim/menu adapters whose DOM now carries shared primitive classes (ZP-2026-0097.3)', () => {
		// renderer 已输出 pet-ui-modal / pet-ui-secondary-window-modal / pet-ui-menu，
		// AI modal / scrim / menu 的完整复制声明从 adapter 层删除；其余 adapter 保留真实消费者。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-ai-config-modal');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-ai-config-modal__scrim');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-ai-config-menu');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-ai-config-menu-trigger');
		// AI tag 的死 adapter（pet-ai-config-card__meta / service-preset 标签）随 DOM 改用共享默认值一并删除。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-ai-config-card__meta .pet-ui-tag,\n.pet-ai-service-preset-card__models .pet-ui-tag');
		// suite-delete modal / scrim / dialog adapter（ZP-2026-0097.5 第二批）退役：DOM 已携带
		// pet-ui-modal / pet-ui-modal__scrim / pet-ui-dialog，外壳与 footer 按钮密度全部由
		// 共享层提供（见下方 suite / gallery 退役测试）。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-suite-delete-modal');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-suite-delete-scrim');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-suite-delete-dialog');
	});

	it('defines the ZP-2026-0097.5 chat chrome variants on canonical tokens in the shared layer', () => {
		// solid 图标操作：深底白字走独立 action-solid 族，hover 同族、pressed 更深；
		// 禁用态显式吃 surface-hover / content-disabled，不吃 quiet 默认回退。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button--solid', [
			/--pet-ui-icon-button-bg:\s*var\(--pet-ui-action-solid\);/,
			/--pet-ui-icon-button-color:\s*var\(--pet-ui-on-action\);/,
			/--pet-ui-icon-button-hover-bg:\s*var\(--pet-ui-action-solid-hover\);/,
			/--pet-ui-icon-button-hover-color:\s*var\(--pet-ui-on-action\);/,
			/--pet-ui-icon-button-hover-border:\s*transparent;/,
			/--pet-ui-icon-button-disabled-bg:\s*var\(--pet-ui-surface-hover\);/,
			/--pet-ui-icon-button-disabled-color:\s*var\(--pet-ui-content-disabled\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button--solid:active:not(:disabled)', [
			/background:\s*var\(--pet-ui-action-solid-pressed\);/,
		]);
		// quiet 图标操作：低权重文字 + 7% 中性 hover，不带边框与投影。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-icon-button--quiet', [
			/--pet-ui-icon-button-color:\s*var\(--pet-ui-content-low\);/,
			/--pet-ui-icon-button-hover-bg:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+7%,\s*transparent\);/,
			/--pet-ui-icon-button-hover-color:\s*var\(--pet-ui-content-primary\);/,
		]);
		// 历史 / 会话搜索行的 quiet 当前态：6.5% 中性底，selected 语义不走 accent 底。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-sidebar-row--quiet', [
			/--pet-ui-sidebar-row-current-bg:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+6\.5%,\s*transparent\);/,
		]);
		// route chip quiet：承接原 chat route chip 视觉变量（透明底 / 透明边界 / muted 文字 /
		// surface-hover hover），全部改写为 canonical token；展开态独立成规则。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-route-chip--quiet', [
			/--pet-ui-route-chip-bg:\s*transparent;/,
			/--pet-ui-route-chip-border:\s*transparent;/,
			/--pet-ui-route-chip-color:\s*var\(--pet-ui-content-secondary\);/,
			/--pet-ui-route-chip-hover-bg:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-hover\)\s+68%,\s*transparent\);/,
			/--pet-ui-route-chip-hover-border:\s*transparent;/,
			/--pet-ui-route-chip-hover-color:\s*var\(--pet-ui-content-primary\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-route-chip--quiet[aria-expanded="true"]', [
			/border-color:\s*transparent;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-hover\)\s+76%,\s*transparent\);/,
			/color:\s*var\(--pet-ui-content-primary\);/,
			/box-shadow:\s*none;/,
		]);
		// composer subtle：轻量 hairline 阴影复用 shadow-surface token。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-composer-surface--subtle', [
			/--pet-ui-composer-surface-shadow:\s*var\(--pet-ui-shadow-surface\);/,
		]);
		// dialog actions comfortable：36px 胶囊 + 0 14px + 600 字重。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-dialog__actions--comfortable', [
			/--pet-ui-button-min-height:\s*36px;/,
			/--pet-ui-button-padding:\s*0\s+14px;/,
			/--pet-ui-button-radius:\s*var\(--pet-ui-radius-pill\);/,
			/--pet-ui-button-font-weight:\s*600;/,
		]);
		// quiet textarea：inset 72% 底 + accent 45% focus 边、raised 底与 focus-ring。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-textarea--quiet', [
			/border-color:\s*transparent;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-inset\)\s+72%,\s*transparent\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-textarea--quiet:focus', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+45%,\s*transparent\);/,
			/background:\s*var\(--pet-ui-surface-raised\);/,
			/box-shadow:\s*var\(--pet-ui-focus-ring\);/,
		]);
		// radio 菜单选中态：selected-bg / selected-text 语义；hover 与 focus 仍由共享
		// quiet-hover / focus 基线独立提供，不并入选中规则。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item[aria-checked="true"]', [
			/background:\s*var\(--pet-ui-action-selected-bg\);/,
			/color:\s*var\(--pet-ui-action-selected-text\);/,
		]);
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-menu__item[aria-checked="true"]', [
			/--pet-ui-menu-item-hover-bg/,
			/--pet-ui-menu-item-focus-bg/,
		]);
	});

	it('keeps toast children pure shared pet-ui-toast__* and the announcer in the shared layer (ZP-2026-0097.5)', () => {
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast__copy', [
			/display:\s*grid;/,
			/gap:\s*4px;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast__actions', [
			/display:\s*flex;/,
			/gap:\s*8px;/,
			/align-items:\s*center;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast__eyebrow', [
			/color:\s*var\(--pet-ui-content-low\);/,
			/text-transform:\s*uppercase;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast__title', [
			/color:\s*var\(--pet-ui-content-primary\);/,
			/font-size:\s*15px;/,
		]);
		// __message 与 eyebrow/title 共用一条 margin 归零规则；正文颜色在专属规则里断言。
		expect(uiPrimitivesStyles).toMatch(
			/\.pet-ui-toast__message\s*\{[^{}]*color:\s*var\(--pet-ui-content-secondary\);[^{}]*font-family:\s*var\(--pet-ui-font-body\);[^{}]*font-size:\s*12px;/,
		);
		// action / dismiss 只写按钮几何变量：颜色、hover、focus 状态全部由共享按钮基线负责。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast__dismiss,\n.pet-ui-toast__action', [
			/--pet-ui-button-min-height:\s*24px;/,
			/--pet-ui-button-radius:\s*6px;/,
			/--pet-ui-button-font-size:\s*12px;/,
		]);
		expectRuleOmitsFrom(uiPrimitivesStyles, '.pet-ui-toast__dismiss,\n.pet-ui-toast__action', [
			/--pet-ui-button-(?:bg|color|border|hover|focus)/,
			/(^|\n)\s*(?:color|background|border|box-shadow|outline):/,
		]);
		// dismiss / action 的专属规则与共享几何组同名前缀，用块级正则锁定各自 padding / 字重。
		expect(uiPrimitivesStyles).toMatch(/\.pet-ui-toast__dismiss\s*\{[^{}]*--pet-ui-button-padding:\s*0;/);
		expect(uiPrimitivesStyles).toMatch(
			/\.pet-ui-toast__action\s*\{[^{}]*--pet-ui-button-padding:\s*0\s+8px;[^{}]*--pet-ui-button-font-weight:\s*600;/,
		);
		// announcer 纯共享：sr-only 裁剪，不再由 console-toast adapter 复制。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-toast-region__announcer', [
			/position:\s*absolute;/,
			/width:\s*1px;/,
			/height:\s*1px;/,
			/overflow:\s*hidden;/,
			/clip:\s*rect\(0,\s*0,\s*0,\s*0\);/,
			/white-space:\s*nowrap;/,
			/border:\s*0;/,
		]);
	});

	it('retires chat chrome adapters whose DOM now carries shared primitives (ZP-2026-0097.5)', () => {
		// adapter 层不再保留任何 pet-chat-* 外壳：dialog / scrim / 输入 / 菜单全族退役。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__scrim');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__input');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-history__menu');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-composer__route-menu');
		// 共享替代契约：菜单 chrome 由 pet-ui-menu 基线提供，聊天页只保留定位。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
		]);
		expectRuleContainsFrom(chatStyles, '.pet-chat-history__menu', [
			/position:\s*fixed;/,
			/z-index:\s*48;/,
		]);
		expectRuleOmitsFrom(chatStyles, '.pet-chat-history__menu', [
			/background/,
			/border/,
			/box-shadow/,
		]);
		// 重命名 / 删除 dialog 输入外壳由共享 pet-ui-text-input 提供，页面只留历史几何。
		expectRuleContainsFrom(chatStyles, '[data-chat-rename-dialog] .pet-ui-text-input', [
			/--pet-ui-control-radius:\s*14px;/,
			/--pet-ui-control-font-size:\s*15px;/,
			/min-height:\s*46px;/,
		]);
		expectRuleOmitsFrom(chatStyles, '[data-chat-rename-dialog] .pet-ui-text-input', [
			/background/,
			/border:\s/,
			/\bcolor:/,
			/box-shadow/,
		]);
	});

	it('retires suite / gallery menu adapters and lifts suite card selection states into shared variants (ZP-2026-0097.5)', () => {
		// suite-delete 全族与 suite-menu / gallery-card menu（含 trigger）adapter 退役：
		// DOM 已携带 pet-ui-modal / pet-ui-dialog / pet-ui-menu，外壳不再复制。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-suite-menu');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-suite-menu-trigger');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-gallery-card__menu');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-gallery-card__menu-trigger');
		// 共享替代契约：确认窗口 modal / scrim 外壳、菜单 chrome 与 footer 按钮密度。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-modal', [
			/position:\s*fixed;/,
			/place-items:\s*center;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-modal__scrim', [
			/position:\s*absolute;/,
			/backdrop-filter:\s*blur\(18px\)\s+saturate\(145%\);/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
		]);
		// 套组卡选中 / 焦点环与选中 tag 提升为共享变体，全部消费 canonical token；
		// 页面不再复制 accent 混色的选中外壳。这里只锁 ownership / state
		// （selectable 默认无卡投影、选中态 accent 边界 + 双层 accent 环 / 光晕、
		// 非选中 focus-within accent 边界、selected tag 走 selected 语义），
		// 不锁定页面历史混色数字，具体数值由主 Agent 浏览器验收。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-surface-card--selectable', [
			/--pet-ui-card-shadow:\s*none;/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-surface-card--selectable[aria-current="true"]', [
			/border-color:[^;}]*var\(--pet-ui-accent\)/,
			/box-shadow:[^;}]*color-mix\(in srgb,\s*var\(--pet-ui-accent\)[^;}]*color-mix\(in srgb,\s*var\(--pet-ui-accent\)/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-surface-card--selectable:not([aria-current="true"]):focus-within', [
			/border-color:[^;}]*var\(--pet-ui-accent\)/,
		]);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-tag--selected', [
			/--pet-ui-tag-bg:\s*var\(--pet-ui-action-selected-bg\);/,
			/--pet-ui-tag-color:\s*var\(--pet-ui-action-selected-text\);/,
		]);
	});

	it('lifts field range / output baselines into the shared layer and retires the console adapters (ZP-2026-0097.5 批次 B)', () => {
		// range 只给 canonical accent，不自绘 track / thumb；聊天舞台等自绘滑杆仍是领域 owner。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-field input[type="range"]', [
			/width:\s*100%;/,
			/accent-color:\s*var\(--pet-ui-accent\);/,
		]);
		expect(uiPrimitivesStyles).not.toMatch(/slider-runnable-track|-moz-range-/);
		// output 基线：shared content / mono、tabular 数字与 12px，不引入 raw 色。
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-field output', [
			/color:\s*var\(--pet-ui-content-secondary\);/,
			/font-family:\s*var\(--pet-ui-font-mono\);/,
			/font-size:\s*12px;/,
			/font-variant-numeric:\s*tabular-nums;/,
		]);
		// adapter 退役：console field range / output 与 compact textarea 不再回到 adapter 层，
		// 当前 adapter 已无业务消费者；闭合白名单由 styles.test.ts 锁定为空。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-field input[type="range"]');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-field output');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-textarea--compact');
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
		// ZP-2026-0097.5：chat dialog 按钮 / 标题 adapter 退役，36px 胶囊密度与标题排印
		// 迁到共享 pet-ui-dialog__actions--comfortable 与 pet-ui-dialog__title（见下方变体测试）。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__button');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__copy h3');
		// ZP-2026-0097.5 第二批：action-editor 菜单容器与触发入口已直接接入
		// shared menu / trigger；adapter 不再保留菜单外壳。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-action-editor-action-card__menu-trigger');
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-action-editor-action-card__menu');
		expectNoRuleIn(consoleControlsStyles, '.pet-console-button');
		expectNoRuleIn(consoleStyles, /^\.pet-console-field$/);
		expectNoRuleIn(consoleStyles, '.pet-console-suite-delete-modal');
		expectNoRuleIn(chatStyles, '.pet-chat-dialog');
		expectNoRuleIn(consoleControlsStyles, '.pet-console-asset-card');
		expectNoRuleIn(consoleStyles, '.pet-action-editor-action-card');
		// chat history __new / __load-more 入口已随 .5 迁移删除：不再有页面规则可省略。
		expectNoRuleIn(chatStyles, '.pet-chat-history__new');
		expectNoRuleIn(chatStyles, '.pet-chat-history__load-more');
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

	it('keeps the lab shell tokens as the last legacy page aliases', () => {
		// ZP-2026-0097.5 批次 L：app-shell 的 --pet-console-* 视觉 alias 已终局删除，
		// 控制台 / 聊天外壳直连 canonical token；lab 壳 alias 是当前仅存的旧页面转发层。
		expectRuleContains('.pet-lab-shell', [
			/--pet-lab-bg:\s*var\(--pet-ui-bg\);/,
			/--pet-lab-border:\s*var\(--pet-ui-border\);/,
			/--pet-lab-font-body:\s*var\(--pet-ui-font-body\);/,
		]);
		// ZP-2026-0097 批次 G3：playground 壳的 --pet-console-* 视觉兼容 shim 退役：
		// 外壳规则不再声明 console alias，整张 sheet 也不再出现任何 --pet-console-* 消费；
		// 唯一原视觉 alias 消费（窄宽度导航 border-bottom）直接使用 canonical border token。
		expectRuleOmitsFrom(playgroundStyles, '.pet-playground-shell', [
			/--pet-console-/,
		]);
		expect(playgroundStyles).not.toMatch(/--pet-console-/);
		expect(playgroundStyles).toMatch(
			/@media\s*\(max-width:\s*1120px\)\s*\{[\s\S]*?\.pet-playground-nav\s*\{[\s\S]*?border-bottom:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		);
		// gallery-preview 窗口（ZP-2026-0097.5 第二批）不再自带局部 console alias：
		// 窗口族直接消费 canonical token（styles-gallery 测试锁定映射与几何回归）。
		expectRuleOmits('.pet-gallery-preview-window', [
			/--pet-console-/,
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

	it('keeps Lab status and preview surfaces on canonical theme tokens (ZP-2026-0097 review)', () => {
		expect(labStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
		expectRuleContainsFrom(labStyles, '.pet-lab-persona-preview__frame', [
			/color-mix\(in srgb,\s*var\(--pet-ui-content-primary\)\s+3%,\s*transparent\)/,
			/color-mix\(in srgb,\s*var\(--pet-lab-surface-soft\)\s+76%,\s*var\(--pet-ui-surface-raised\)\s+24%\)/,
		]);
		expect(labStyles).toMatch(/\.pet-lab-task__error\s*\{\s*color:\s*var\(--pet-ui-status-danger\);/);
		expectRuleContainsFrom(labStyles, '.pet-lab-task__message--success', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-status-success\)\s+34%,\s*var\(--pet-lab-border\)\);/,
			/color:\s*var\(--pet-ui-status-success\);/,
		]);
		expectRuleContainsFrom(labStyles, '.pet-lab-step__index', [
			/color:\s*var\(--pet-ui-on-action\);/,
		]);
	});

	it('styles the context menu as a compact translucent native-like surface', () => {
    // ZP-2026-0097.5 批次 D：领域变量映射 canonical --pet-ui-*，light/dark 自动跟随。
    expect(styles).toMatch(/--pet-context-menu-fill:\s*color-mix\(in srgb, var\(--pet-ui-surface\)\s+78%,\s*transparent\);/);
    expect(styles).toMatch(/--pet-context-menu-border:\s*var\(--pet-ui-border\);/);
    expect(styles).toMatch(/--pet-context-menu-shadow:\s*var\(--pet-ui-shadow-soft\),\s*var\(--pet-ui-shadow-tooltip\);/);
    expect(styles).toMatch(/\.pet-context-menu\s*{[\s\S]*min-width:\s*156px;[\s\S]*padding:\s*4px;[\s\S]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[\s\S]*border-radius:\s*12px;[\s\S]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[\s\S]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/);
    expect(styles).toMatch(/\.pet-context-menu__group\s*{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*column;[\s\S]*gap:\s*0;/);
    expect(styles).toMatch(/\.pet-context-menu__action\s*{[\s\S]*justify-content:\s*flex-start;[\s\S]*min-height:\s*28px;[\s\S]*padding:\s*4px\s+9px;[\s\S]*font-size:\s*13px;[\s\S]*font-weight:\s*500;[\s\S]*line-height:\s*1\.2;[\s\S]*letter-spacing:\s*0;[\s\S]*text-align:\s*left;/);
    expect(styles).toMatch(/\.pet-context-menu__action:hover\s*{[\s\S]*background:\s*var\(--pet-context-menu-hover-fill\);[\s\S]*border-color:\s*transparent;/);
    expect(styles).toMatch(/\.pet-context-menu__action:focus-visible\s*{[\s\S]*background:\s*var\(--pet-ui-focus-quiet-bg\);[\s\S]*border-color:\s*var\(--pet-context-menu-border-strong\);[\s\S]*box-shadow:\s*var\(--pet-ui-focus-quiet-ring\);/);
    expect(styles).toMatch(/\.pet-context-menu__separator\s*{[\s\S]*height:\s*1px;[\s\S]*margin:\s*3px\s+6px;[\s\S]*background:\s*var\(--pet-ui-border\);/);
  });

	it('keeps shared button interaction states guarded and retires console primary/ghost/danger adapters', () => {
		expectRuleContains('.pet-ui-button', [
			/position:\s*relative;/,
			/overflow:\s*hidden;/,
		]);
		// hover 必须带 :not(:disabled) / aria-disabled 守卫（:where 归零）：禁用按钮不吃 hover。
		expectRuleContains('.pet-ui-button:hover:where(:not(:disabled):not([aria-disabled="true"]))', [
			/color:\s*var\(--pet-ui-button-hover-color,\s*var\(--pet-ui-text\)\);/,
			/background:\s*var\(--pet-ui-button-hover-bg,\s*var\(--pet-ui-action-quiet-hover\)\);/,
			/border-color:\s*var\(--pet-ui-button-hover-border,\s*transparent\);/,
			/box-shadow:\s*var\(--pet-ui-button-hover-shadow,\s*none\);/,
		]);
		expect(styles).not.toMatch(/\.pet-ui-button:hover\s*(?:,|\{)/);
		// 焦点是真实 outline，不再只靠 box-shadow 模拟。
		expectRuleContains('.pet-ui-button:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*2px;/,
			/background:\s*var\(--pet-ui-button-focus-bg,\s*var\(--pet-ui-focus-quiet-bg\)\);/,
			/border-color:\s*var\(--pet-ui-button-focus-border,\s*var\(--pet-ui-border-strong\)\);/,
			/box-shadow:\s*var\(--pet-ui-button-focus-shadow,\s*var\(--pet-ui-focus-quiet-ring\)\);/,
		]);
    expectRuleContains('.pet-ui-button--primary', [
      /--pet-ui-button-color:\s*var\(--pet-ui-on-action\);/,
      /--pet-ui-button-bg:\s*var\(--pet-ui-action-primary\);/,
      /--pet-ui-button-border:\s*transparent;/,
    ]);
		// chat dialog primary adapter（ZP-2026-0097.5）退役：主操作底色直接由共享
		// pet-ui-button--primary 消费 canonical action token，不再经页面 alias。
		expectNoRule('.pet-chat-dialog__button--primary');
		expectNoRule('.pet-chat-dialog__button--danger');
		// console primary / ghost / subtle-danger adapter 已退役：共享变体直接消费 canonical token。
		expectNoRule('.pet-console-button--primary');
		expectNoRule('.pet-console-button--ghost');
		expectNoRule('.pet-console-button--subtle-danger');
  });
});
