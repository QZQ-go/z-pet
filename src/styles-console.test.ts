import { describe, expect, it } from 'vitest';
import {
	styles,
	uiPrimitiveAdaptersStyles,
	consoleSuiteStyles,
	consoleAiSettingsStyles,
	consoleResponsiveStyles,
	consoleAssistantSkillsStyles,
	actionEditorStyles,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectNoRuleIn,
	expectRuleContains,
	expectRuleOmits,
	expectNoRule,
} from './styles-contract-test-helper';

describe('console styles contract', () => {
	it('keeps action template list items keyboard-visible and quiet under reduced motion', () => {
		expectRuleContains('.console-action-templates__item:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*2px;/,
			/box-shadow:\s*var\(--pet-ui-focus-quiet-ring\);/,
		]);
		expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.console-action-templates__item\s*\{[\s\S]*?transition-duration:\s*0\.001ms\s*!important;/);
	});

	it('keeps model overview tools on shared icon-button variants', () => {
		expectRuleContainsFrom(consoleAiSettingsStyles, '.pet-ai-model-tool', [
			/width:\s*30px;/,
			/height:\s*30px;/,
			/flex:\s*0\s+0\s+30px;/,
		]);
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-model-tool--danger');
	});

	// 2026-10-24 缺陷修复：AI 侧三个选择菜单都要有上翻规则，否则 fitSelectMenuWithinContainer
	// 只限高、不上翻，短窗口下末项会落在视口外。
	it('provides upward popup rules for the ai select menus that wire the shared fit', () => {
		expectRuleContainsFrom(consoleAiSettingsStyles, '.pet-ai-config-form-select-menu.is-opening-up .pet-ui-select-menu__list,\n.pet-ai-config-model-select-menu.is-opening-up .pet-ui-select-menu__list,\n.pet-ai-model-filter-menu.is-opening-up .pet-ui-select-menu__list', [
			/top:\s*auto;/,
			/bottom:\s*calc\(100%\s*\+\s*4px\);/,
		]);
	});

	it('leaves header text action colors and states to shared buttons', () => {
		expectRuleOmitsFrom(styles, '.pet-console-workspace-actions__button,\n.pet-console-workspace-actions__trigger--text', [
			/\bbackground(?:-color)?:/,
			/\bcolor:/,
			/\bborder(?:-color)?:/,
			/\bbox-shadow:/,
		]);
		for (const selector of [
			'.pet-console-workspace-actions__button',
			'.pet-console-workspace-actions__trigger',
			'.pet-console-workspace-actions__trigger--text',
		]) {
			for (const state of [':hover', ':focus-visible', '[aria-expanded="true"]']) {
				expectNoRule(`${selector}${state}`);
			}
		}
	});

	it('keeps pet-suite menus within the viewport', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-menu', [
			/position:\s*fixed;/,
			/top:\s*0;/,
			/left:\s*0;/,
			/z-index:\s*45;/,
			/max-width:\s*calc\(100vw\s*-\s*16px\);/,
		]);
		// ZP-2026-0097.5 第二批：suite / gallery 菜单与触发入口 adapter 退役，
		// chrome 由共享 pet-ui-menu / pet-ui-menu-trigger 直接提供
		// （styles-shared-ui、styles-gallery 测试锁定退役）；触发入口几何只剩
		// 共享 menu-trigger 与 console.css 的 pet-console-image-preview__menu-trigger。
		expectRuleContainsFrom(styles, '.pet-ui-menu-trigger', [
			/width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
			/min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
		]);
		expectRuleContainsFrom(styles, '.pet-ui-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
		]);
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-suite-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/,
			/\bcolor:/,
			/\bbackground:/,
			/\bbox-shadow:/,
			/\bborder:/,
		]);
	});

	it('keeps pet-suite gallery cards stable with bottom actions', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-list', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
			/gap:\s*16px;/,
			/width:\s*min\(100%,\s*1080px\);/,
			/align-items:\s*start;/,
		]);
		// ZP-2026-0097.5 第二批：旧 suite-grid selector 已无 renderer，只保留
		// 实际渲染的 suite-list；卡片当前态 / focus-within 外壳交给共享
		// pet-ui-surface-card--selectable（styles-shared-ui 测试锁定变体）。
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-grid');
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card', [
			/--pet-ui-card-radius:\s*8px;/,
			/display:\s*grid;/,
			/grid-template-rows:\s*auto\s+1fr\s+auto;/,
			/overflow:\s*hidden;/,
		]);
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-card[data-suite-active="true"]');
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-card:not([data-suite-active="true"]):focus-within');
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__preview', [
			/width:\s*100%;/,
			/height:\s*clamp\(220px,\s*21vw,\s*280px\);/,
			/box-shadow:\s*none;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__content', [
			/display:\s*grid;/,
			/align-content:\s*start;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__title-row h3', [
			/white-space:\s*nowrap;/,
			/text-align:\s*left;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-details-modal[hidden]', [
			/display:\s*none;/,
		]);
		// 套组详情接入共享 dialog 骨架 + pet-ui-description-list：页面 class 只保留
		// 视口高度约束与滚动，宽度 / padding / 网格与 header / footer 不再自造。
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-details-dialog', [
			/max-height:\s*calc\(100dvh\s*-\s*48px\);/,
			/overflow-y:\s*auto;/,
		]);
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-suite-details-dialog', [
			/width:/,
			/padding:/,
		]);
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-details-dialog__header');
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-details-dialog__grid');
		expectNoRuleIn(consoleSuiteStyles, '.pet-console-suite-details-dialog__footer');
		// description list 基线在共享层（styles-shared-ui 锁定契约）；AI 页旧
		// overview-list 与无消费者的 pet-ai-diagnostic-* 死样式一并退役。
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-overview-list');
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-diagnostic-list');
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-diagnostic-dialog');
		expectNoRuleIn(consoleAiSettingsStyles, '.pet-ai-diagnostic-modal[hidden]');
		expect(consoleResponsiveStyles).not.toMatch(/\.pet-ai-overview-list\s/);
		expect(consoleResponsiveStyles).not.toMatch(/\.pet-ai-diagnostic-list\s/);
		// ZP-2026-0097.5 第二批：删除确认窗口 modal / scrim / dialog 外壳与
		// footer 密度全部由共享 pet-ui-modal / pet-ui-dialog /
		// pet-ui-dialog__actions--comfortable 提供，页面不再复制任何声明。
		expect(consoleSuiteStyles).not.toMatch(/\.pet-console-suite-delete-/);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-suite-card__actions', [
			/display:\s*grid;/,
			/align-self:\s*end;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
			/min-height:\s*40px;/,
		]);
		expectRuleContains('.pet-console-suite-card .pet-console-button:not(.pet-console-suite-menu-trigger)', [
			/min-width:\s*96px;/,
			/white-space:\s*nowrap;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*960px\)\s*{[\s\S]*?\.pet-console-suite-list,\s*[\s\S]*?\.pet-console-suite-grid\s*{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*{[\s\S]*?\.pet-console-suite-list,\s*[\s\S]*?\.pet-console-suite-grid\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*340px\);[\s\S]*?justify-content:\s*center;/);
		expectNoRule('.pet-console-suite-card .pet-console-button');
		// ZP-2026-0097.5 第二批：suite hero / hero actions 无 renderer，删除确认
		// footer 已迁共享 pet-ui-dialog__actions--comfortable（自带换行），
		// 窄窗口不再需要页面级 hero 折叠规则。
		expectNoRule('.pet-console-suite-hero');
		expectNoRule('.pet-console-suite-hero__actions');
	});
	it('keeps the traits panel single-column with the preview stage retired', () => {
		// ZP-2026-0140：属性页只留 inspector，两栏 grid 与常驻预览舞台退役。
		expectNoRule('.pet-console-traits-detail');
		expectNoRule('.pet-console-traits-preview');
		expect(styles).not.toMatch(/\.pet-console-traits-inspector\s*\{[^}]*border-left:/);
	});

	it('keeps the hatch package review as a preview-left confirmation surface', () => {
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review-modal', [
			/--pet-ui-secondary-window-width:\s*min\(840px,\s*100%\);/,
			/--pet-ui-secondary-window-max-height:\s*min\(620px,\s*calc\(100vh\s*-\s*48px\)\);/,
		]);
		// ZP-2026-0097.5 第二批：窗口底色 / 分隔线 / footer 底色重绘退役，面板
		// 外观直接由共享 pet-ui-secondary-window 基线提供。
		expectRuleOmitsFrom(consoleSuiteStyles, '.pet-console-hatch-review-modal', [
			/--pet-ui-secondary-window-bg:/,
			/--pet-ui-secondary-window-divider:/,
			/--pet-ui-secondary-window-footer-bg:/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__body', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(220px,\s*0\.9fr\)\s+minmax\(260px,\s*1fr\);/,
			/gap:\s*14px;/,
			/align-items:\s*stretch;/,
			/min-height:\s*0;/,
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
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__persona', [
			/display:\s*grid;/,
			/border:\s*1px\s*solid\s*var\(--pet-ui-border\);/,
			/border-radius:\s*10px;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__disclosure-body', [
			/max-height:\s*min\(280px,\s*34vh\);/,
			/overflow:\s*auto;/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__persona-toggle input', [
			/accent-color:\s*var\(--pet-ui-accent\);/,
		]);
		expectRuleContainsFrom(consoleSuiteStyles, '.pet-console-hatch-review__persona-soul dd', [
			/white-space:\s*pre-line;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*?\.pet-console-hatch-review__body\s*{[\s\S]*?grid-template-columns:\s*1fr;/);
	});

	it('keeps the console shell and scroll regions usable', () => {
    // ZP-2026-0097.5 批次 L：--pet-console-* 视觉 alias 已终局删除，
    // shell 颜色 / 字体直连 --pet-ui-*，前缀只剩几何 token。
    expectRuleContains('.pet-console-shell', [
      /width:\s*100%;/,
      /grid-template-columns:\s*var\(--pet-console-navigation-width\)\s+minmax\(0,\s*1fr\);/,
      /background:\s*var\(--pet-ui-bg\);/,
      /color:\s*var\(--pet-ui-text\);/,
      /font-family:\s*var\(--pet-ui-font-body\);/,
    ]);
    expectRuleOmits('.pet-console-shell', [
      /--pet-console-(?:bg|sidebar-bg|surface|border|text|accent|hover|shadow|font-)/,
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
      /border-right:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /background:\s*var\(--pet-ui-sidebar-bg\);/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-console-main', [
      /min-width:\s*0;/,
      /padding:\s*var\(--pet-ui-shell-main-padding\);/,
      /gap:\s*var\(--pet-ui-shell-main-gap\);/,
      /overflow:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-workspace', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-workspace > *', [
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-console-workspace__header', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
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
      /background:\s*color-mix\(in srgb, var\(--pet-ui-surface\) 92%, transparent\);/,
      /color:\s*var\(--pet-ui-accent-hover\);/,
      /box-shadow:[\s\S]*0 0 16px color-mix\(in srgb, var\(--pet-ui-accent\) 26%, transparent\);/,
      /opacity:\s*1;/,
    ]);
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

	it('covers the scroll gap above the sticky AI page header', () => {
		// sticky 页头只盖住自身盒子，滚动容器顶部还有 12–40px padding；不补一层同色遮罩时，
		// 滚动中的卡片会露到页头上方并被页头横切（2026-10-22 实机评审确认）。
		expectRuleContainsFrom(consoleAiSettingsStyles, '[data-console-workspace="ai"] > .pet-console-workspace__header', [
			/position:\s*sticky;/,
			/top:\s*0;/,
			/background:\s*var\(--pet-ui-bg\);/,
		]);
		expectRuleContainsFrom(consoleAiSettingsStyles, '[data-console-workspace="ai"] > .pet-console-workspace__header::before', [
			/content:\s*"";/,
			/position:\s*absolute;/,
			/bottom:\s*100%;/,
			/background:\s*var\(--pet-ui-bg\);/,
		]);
		// 滚动后页头补底边与渐隐，把滑过页头的卡片行读成“压到页头下面”，
		// 而不是与页头的「添加模型」叠成重复按钮。
		expectRuleContainsFrom(consoleAiSettingsStyles, '[data-console-main-scroll][data-console-main-scrolled="true"] > [data-console-workspace="ai"] > .pet-console-workspace__header', [
			/box-shadow:\s*0\s+1px\s+0\s+var\(--pet-ui-border\);/,
		]);
		expectRuleContainsFrom(consoleAiSettingsStyles, '[data-console-main-scroll][data-console-main-scrolled="true"] > [data-console-workspace="ai"] > .pet-console-workspace__header::after', [
			/content:\s*"";/,
			/top:\s*calc\(100%\s*\+\s*1px\);/,
			/background:\s*linear-gradient\(var\(--pet-ui-bg\),\s*transparent\);/,
			/pointer-events:\s*none;/,
		]);
	});

	it('groups the traits inspector into field-level inline editors with aligned form controls', () => {
		expectNoRule('.pet-console-traits-object');
		expectNoRule('.pet-console-traits-status p');
		// ZP-2026-0140：预览舞台与其两栏结构退役，属性页只保留 inspector 分组。
		expectNoRule('.pet-console-traits-detail');
		expectNoRule('.pet-console-traits-preview');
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
		expectRuleContains('.pet-console-traits-fields', [
			/display:\s*grid;/,
			/gap:\s*16px;/,
			/align-content:\s*start;/,
			/min-width:\s*0;/,
			/min-height:\s*0;/,
		]);
		expect(styles).not.toMatch(/\.pet-console-traits-read\s*,\s*\.pet-console-traits-form\s*\{/);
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
			/color:\s*var\(--pet-ui-accent\);/,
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
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*8px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*86%,\s*transparent\);/,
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
			/border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		]);
		expectRuleContains('.pet-console-traits-read__row--avatar,\n.pet-console-traits-read__row--name,\n.pet-console-traits-name-field,\n.pet-console-traits-avatar-field', [
			/align-items:\s*center;/,
		]);
		expectRuleContains('.pet-console-traits-field__read', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
			/min-width:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/color:\s*inherit;/,
			/font:\s*inherit;/,
			/text-align:\s*left;/,
		]);
		expectRuleContains('.pet-console-traits-field__read:hover', [
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-soft\)/,
		]);
		expectRuleContains('.pet-console-traits-field__read:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
		]);
		expectRuleContains('.pet-console-traits-field__edit-hint', [
			/color:\s*var\(--pet-ui-text-muted\);/,
			/opacity:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-field__read:hover .pet-console-traits-field__edit-hint,\n.pet-console-traits-field__read:focus-visible .pet-console-traits-field__edit-hint', [
			/opacity:\s*1;/,
		]);
		expectRuleContains('.pet-console-traits-field__editor', [
			/display:\s*grid;/,
			/min-width:\s*0;/,
		]);
		expectRuleContains('.pet-console-traits-read__value', [
			/white-space:\s*pre-wrap;/,
		]);
		expectRuleContains('.pet-console-traits-read__value--strong', [
			/color:\s*var\(--pet-ui-text\);/,
			/font-weight:\s*500;/,
		]);
		expectRuleContains('.pet-console-traits-read__value--empty', [
			/color:\s*var\(--pet-ui-accent\);/,
		]);
		expectNoRule('.pet-console-traits-avatar-value');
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
		expectRuleContains('.pet-console-traits-panel [data-traits-field-read][hidden],\n.pet-console-traits-panel [data-traits-field-editor][hidden]', [
			/display:\s*none;/,
		]);
		expect(styles).not.toMatch(/\.pet-console-traits-inspector\[data-traits-mode="(?:read|edit)"\]/);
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
			/border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		]);
		expectNoRule('.pet-console-traits-inspector[data-traits-mode="read"] [data-traits-avatar-controls]');
		expectRuleContains('.pet-console-traits-name-input', [
			/border-color:\s*transparent;/,
			/border-radius:\s*8px;/,
			/background:\s*transparent;/,
			/--pet-ui-control-font-size:\s*13px;/,
			/font-weight:\s*500;/,
		]);
		expectRuleContains('.pet-console-traits-name-input:focus-visible', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*24%,\s*var\(--pet-ui-border\)\);/,
			/outline:\s*2px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*10%,\s*transparent\);/,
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
		expectRuleContains('.pet-console-traits-save-status', [
			/display:\s*flex;/,
			/color:\s*var\(--pet-ui-text-muted\);/,
		]);
		expectRuleContains('.pet-console-traits-save-status:empty', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-console-traits-save-status[data-state="saved"]', [
			/color:\s*var\(--pet-ui-accent\);/,
		]);
		expectRuleContains('.pet-console-traits-save-status[data-state="invalid"],\n.pet-console-traits-save-status[data-state="error"]', [
			/color:\s*var\(--pet-ui-danger\);/,
		]);
		expectRuleContains('.pet-console-workspace-actions', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*flex-end;/,
			/--pet-ui-menu-trigger-size:\s*32px;/,
		]);
		// 胶囊密度由 pet-ui-button--header-pill 承接，页头容器只保留菜单入口尺寸与排列。
		expectRuleOmitsFrom(styles, '.pet-console-workspace-actions', [
			/--pet-ui-button-min-height:/,
			/--pet-ui-button-padding:/,
			/--pet-ui-button-radius:/,
			/--pet-ui-button-font-size:/,
		]);
		expectNoRule('.pet-console-traits-actions__controls');
		expectNoRule('.pet-console-traits-actions .pet-console-button');
		expectNoRule('.pet-console-traits-actions [data-traits-mode-action="done"]');
		expectRuleContains('.pet-console-traits-avatar-editor__controls .pet-console-button', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*4px\s+10px;/,
			/--pet-ui-button-radius:\s*8px;/,
			/--pet-ui-button-font-size:\s*13px;/,
			/box-sizing:\s*border-box;/,
		]);
		expectRuleContains('.pet-console-traits-avatar-editor__status:empty', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-console-traits-form .pet-console-field__hint', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-console-traits-form [data-traits-editing="true"] .pet-console-field__hint', [
			/display:\s*block;/,
		]);
		// ZP-2026-0097.5 批次 B：traits textarea 外壳 / hover / focus / placeholder 由共享
		// pet-ui-textarea--quiet 提供，页面只保留领域几何（min/max height、padding、紧凑密度）与 resize。
		expectRuleContains('.pet-console-traits-form .pet-console-textarea', [
			/min-height:\s*var\(--pet-console-traits-editor-min-height,\s*66px\);/,
			/max-height:\s*240px;/,
			/padding:\s*8px\s*10px;/,
			/--pet-ui-control-radius:\s*8px;/,
			/--pet-ui-control-font-size:\s*13px;/,
			/line-height:\s*1\.5;/,
			/resize:\s*vertical;/,
		]);
		expectRuleOmitsFrom(styles, '.pet-console-traits-form .pet-console-textarea', [
			/\bcolor:/,
			/\bbackground(?:-color)?:/,
			/\bborder-color:/,
			/\bborder-radius:/,
			/(?<![\w-])font-size:/,
			/\boutline:/,
		]);
		expectNoRule('.pet-console-traits-form .pet-console-textarea:hover');
		expectNoRule('.pet-console-traits-form .pet-console-textarea:focus-visible');
		expectNoRule('.pet-console-traits-form .pet-console-textarea::placeholder');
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
		expectRuleContains('.pet-console-traits-form .pet-console-textarea.pet-console-traits-textarea--compact', [
			/--pet-console-traits-editor-min-height:\s*66px;/,
		]);
		expectRuleContains('.pet-console-traits-form .pet-console-textarea.pet-console-traits-textarea--large', [
			/--pet-console-traits-editor-min-height:\s*98px;/,
		]);
		// ZP-2026-0097.5 批次 B：旧 pet-console-textarea--* 兼容 class 全仓退役，
		// renderer 改用 traits 域尺寸 class + 共享 quiet 变体（traits-panel 测试锁定 DOM）。
		expect(styles).not.toMatch(/pet-console-textarea--compact/);
		expect(styles).not.toMatch(/pet-console-textarea--large/);
		// ZP-2026-0097.5 第二批：pet-console-suite-panel 已无 renderer，配套
		// textarea 尺寸规则随之删除。
		expect(consoleSuiteStyles).not.toMatch(/pet-console-suite-panel/);
		expect(styles).not.toMatch(/\.pet-console-traits-form\s+\.pet-console-field--textarea:nth-of-type\([123]\)\s*\{/);
		expectRuleContains('.pet-console-traits-block > .pet-console-traits-examples', [
			/border:\s*0;/,
			/border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*transparent;/,
		]);
		expectRuleContains('.pet-console-traits-examples__body,\n.pet-console-traits-examples__read,\n.pet-console-traits-examples__editor', [
			/display:\s*grid;/,
		]);
		expect(styles).toMatch(/\.pet-console-traits-examples__read,\s*\.pet-console-traits-examples__editor\s*\{[^}]*min-width:\s*0;/);
		expectRuleContains('.pet-console-traits-examples__add-empty', [
			/justify-self:\s*start;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*\{[\s\S]*?\.pet-console-field--inline\s*\{[^}]*grid-template-columns:\s*1fr;/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*\{[\s\S]*?\.pet-console-traits-read__row\s*\{[^}]*grid-template-columns:\s*1fr;/);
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
		// ZP-2026-0097.5：chat dialog 输入 adapter 退役，外壳由共享 pet-ui-text-input
		// 提供；页面仅保留历史控件几何（styles-shared-ui 测试锁定 14px/15px/46px 契约）。
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-chat-dialog__input');
		expectRuleContains('.pet-ui-textarea', [
			/resize:\s*vertical;/,
			/min-height:\s*140px;/,
		]);
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-textarea');
		expectRuleContains('.pet-ui-text-input:focus-visible,\n.pet-ui-textarea:focus-visible,\n.pet-ui-select:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-field-outline\);/,
			/outline-offset:\s*2px;/,
		]);
	});

	it('keeps the AI settings form controls visually aligned', () => {
		// ZP-2026-0097 批次 A：.pet-console-slider-grid 家族全仓无 renderer 消费
		//（AI 配置表单直接使用 pet-ui-* 控件），console.css / responsive.css 的
		// 死声明与正向断言一并删除，负断言锁定其不再回流。
		expect(styles).not.toMatch(/\.pet-console-slider-grid/);
		expect(styles).toMatch(/\.pet-ui-text-input,\n\.pet-ui-select\s*\{[^}]*min-height:\s*var\(--pet-ui-control-min-height,\s*48px\);[^}]*padding:\s*0\s+14px;/);
		expect(styles).toMatch(/\.pet-ui-select\s*\{[^}]*padding-right:\s*38px;/);
		expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-console-text-input,\n.pet-console-select');
	});

	it('serves the console toast stack from the shared pet-ui-toast shell only (ZP-2026-0097.5)', () => {
		expectRuleContains('.pet-ui-toast-region', [
			/position:\s*absolute;/,
			/top:\s*24px;/,
			/right:\s*24px;/,
			/width:\s*min\(320px,\s*calc\(100%\s*-\s*48px\)\);/,
		]);
		expectRuleContains('.pet-ui-toast', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
			/border:\s*1px\s+solid\s*var\(--pet-ui-border\);/,
			/border-radius:\s*16px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*92%,\s*transparent\);/,
		]);
		// console-toast 外壳 / 子元素 adapter 已退役：renderer 携带 pet-ui-toast__*，
		// 文案层级与 action / dismiss 按钮几何由共享子元素契约提供
		// （styles-shared-ui 测试锁定 pet-ui-toast__* 与 announcer）。
		expectNoRule('.pet-console-toast');
		expectNoRule('.pet-console-toast__copy');
		expectNoRule('.pet-console-toast__eyebrow');
		expectNoRule('.pet-console-toast__title');
		expectNoRule('.pet-console-toast__message');
		expectNoRule('.pet-console-toast__actions');
		expectNoRule('.pet-console-toast__action');
		expectNoRule('.pet-console-toast__action:hover');
		expectNoRule('.pet-console-toast__dismiss');
		expectNoRule('.pet-console-toast-region__announcer');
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
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-ui-border\);/,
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

	it('adds shared summary-row and section-summary primitives for the current console markup', () => {
    expect(styles).not.toMatch(/\.pet-console-summary-hero\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-summary-list\s*\{/);
    expectRuleContains('.pet-console-summary-row', [
      /align-items:\s*center;/,
      /justify-content:\s*space-between;/,
      /gap:\s*16px;/,
      /padding:\s*10px\s+12px;/,
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /border-radius:\s*10px;/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*88%,\s*transparent\);/,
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
      /color:\s*var\(--pet-ui-text\);/,
      /border-color:\s*var\(--pet-ui-border-strong\);/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*92%,\s*var\(--pet-ui-surface-strong\)\);/,
      /box-shadow:\s*0\s+0\s+0\s+1px\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*8%,\s*transparent\);/,
      /outline:\s*none;/,
    ]);
    expectRuleContains('.pet-console-section__summary', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*12px;/,
      /padding:\s*12px\s+14px;/,
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /border-radius:\s*8px;/,
    ]);
    // ZP-2026-0097 批次 A：details[data-console-advanced] / summary / p 家族全仓
    // 无 TS renderer 消费（高级页由 pet-ui-settings-* 组合与 data-console-panel-tone
    // 承接），console-controls.css 死样式删除，正向断言翻转为负断言。
    expect(styles).not.toMatch(/details\[data-console-advanced\]/);
    expectRuleContains('.pet-console-panel[data-console-panel-tone="advanced"]', [
      /color:\s*var\(--pet-ui-text\);/,
    ]);
    expect(styles).not.toMatch(/\.pet-console-overview-grid\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-overview-card\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-overview-card__copy\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-nav__action\s+small\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-panel__header\s*\{/);
    expect(styles).not.toMatch(/\.pet-console-sidebar__highlight\s*\{/);
  });

	it('keeps the divider calibration surface in a compact secondary window', () => {
    // ZP-2026-0140：入口在高级页设置行，参照区落在共享二级窗口里。
    expectRuleContains('.pet-console-divider-editor', [
      /display:\s*grid;/,
      /justify-items:\s*center;/,
      /gap:\s*12px;/,
    ]);
    expectRuleContains('.pet-console-divider-window', [
      /--pet-ui-secondary-window-width:\s*min\(440px,\s*100%\);/,
    ]);
    expectRuleContains('.pet-console-divider-preview', [
      /position:\s*relative;/,
      /width:\s*min\(100%,\s*224px,\s*calc\(40vh\s*\*\s*7\s*\/\s*8\)\);/,
      /aspect-ratio:\s*7\s*\/\s*8;/,
      /overflow:\s*hidden;/,
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /background:\s*var\(--pet-ui-surface-media-stage\);/,
    ]);
    // 参照盒不带 border / padding：拖拽换算与 --divider-percent 共用同一参照。
    expectRuleContains('.pet-console-divider-preview__frame', [
      /position:\s*absolute;/,
      /inset:\s*0;/,
      /overflow:\s*hidden;/,
      /isolation:\s*isolate;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__image', [
      /position:\s*absolute;/,
      /object-fit:\s*contain;/,
      /object-position:\s*center\s+bottom;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line', [
      /top:\s*calc\(var\(--divider-percent\)\s*\*\s*1%\);/,
      /border-top:\s*1px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+48%,\s*transparent\);/,
      /cursor:\s*ns-resize;/,
      /touch-action:\s*none;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line::before', [
      /height:\s*20px;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__line:focus-visible', [
      /outline:\s*2px\s+solid\s+var\(--pet-ui-accent\);/,
    ]);
    expectRuleContains('.pet-console-divider-preview__copy', [
      /border-radius:\s*var\(--pet-ui-radius-pill\);/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+90%,\s*transparent\);/,
      /box-shadow:\s*var\(--pet-ui-shadow-floating\);/,
      /font-size:\s*11px;/,
    ]);
    expectRuleContains('.pet-console-divider-preview__hint', [
      /max-width:\s*300px;/,
      /color:\s*var\(--pet-ui-text-subtle\);/,
      /text-align:\s*center;/,
    ]);
    // 旧形态退役：属性页舞台覆盖层、⋯ 菜单定位与悬浮帮助提示。
    expectNoRule('.pet-console-divider-grid');
    expectNoRule('.pet-console-divider-editor__toolbar');
    expectNoRule('.pet-console-divider-preview__help');
    expectNoRule('.pet-console-divider-preview__tooltip');
    expectNoRule('.pet-console-divider-editor .pet-console-divider-preview');
    expectNoRule('.pet-console-divider-readout');
  });

	it('consumes canonical ui tokens directly on the assistant skills surface', () => {
		// ZP-2026-0097.5 批次 C：assistant-skills 的 --pet-console-* 配色 / 字体
		// alias 逐项替换为 --pet-ui-* canonical / semantic token，页面不再经
		// console 外壳 alias 取色。
		expect(consoleAssistantSkillsStyles).not.toMatch(/--pet-console-/);
		expectRuleContainsFrom(consoleAssistantSkillsStyles, '.pet-assistant-skills__lead-copy', [
			/color:\s*var\(--pet-ui-content-secondary\);/,
		]);
		expectRuleContainsFrom(consoleAssistantSkillsStyles, '.pet-assistant-skills__settings-block,\n.pet-assistant-skills__skill-list', [
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/background:\s*var\(--pet-ui-surface-raised\);/,
		]);
		expectRuleContainsFrom(consoleAssistantSkillsStyles, '.pet-assistant-skills__status', [
			/background:\s*var\(--pet-ui-surface-inset\);/,
			/color:\s*var\(--pet-ui-content-low\);/,
		]);
		expectRuleContainsFrom(consoleAssistantSkillsStyles, '.pet-assistant-skills__setting-row.is-enabled .pet-assistant-skills__status', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+24%,\s*var\(--pet-ui-border\)\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+10%,\s*var\(--pet-ui-surface-raised\)\);/,
			/color:\s*var\(--pet-ui-accent-hover\);/,
		]);
		expectRuleContainsFrom(consoleAssistantSkillsStyles, '.pet-assistant-skills__status-copy strong', [
			/font-family:\s*var\(--pet-ui-font-display\);/,
		]);
	});
});
