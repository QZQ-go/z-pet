import { describe, expect, it } from 'vitest';
import {
	styles,
	consoleAssetsGalleryStyles,
	actionEditorStyles,
	uiPrimitivesStyles,
	expectRuleContainsFrom,
	expectRuleOmitsFrom,
	expectRuleContains,
	expectRuleOmits,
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
	    // ZP-2026-0097.5 第二批：工具条 / 筛选 / 元信息直接消费 canonical token，
	    // 不再持有 --pet-context-menu-* 或历史配色 alias；console 是本页 own
	    // namespace，页面几何命名（如 image-preview-inset 输入）保持合法。
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__toolbar', [
	      /padding:\s*8px\s+10px;/,
	      /border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-border\)\s+72%,\s*transparent\);/,
	      /border-radius:\s*10px;/,
	      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+68%,\s*transparent\);/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter', [
	      /display:\s*flex;/,
	      /align-items:\s*center;/,
	      /gap:\s*7px;/,
	      /color:\s*var\(--pet-ui-text-subtle\);/,
	      /font-family:\s*var\(--pet-ui-font-body\);/,
	      /font-size:\s*12px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter-select', [
	      /width:\s*auto;/,
	      /min-width:\s*128px;/,
	      /white-space:\s*nowrap;/,
	      /min-height:\s*var\(--pet-ui-select-menu-trigger-height,\s*30px\);/,
	      /padding:\s*0\s+26px\s+0\s+10px;/,
	      /border-color:\s*var\(--pet-ui-border\);/,
	      /border-radius:\s*7px;/,
	      /background-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+74%,\s*transparent\);/,
	      /background-size:\s*4px\s+4px,\s*4px\s+4px;/,
	      /color:\s*var\(--pet-ui-text\);/,
	      /font-size:\s*13px;/,
	      /box-shadow:\s*none;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__filter-select:hover,\n.pet-gallery-library__filter-select:focus-visible', [
	      /border-color:\s*var\(--pet-ui-border-strong\);/,
	      /background-color:\s*var\(--pet-ui-surface\);/,
	      /box-shadow:\s*0\s+0\s+0\s+2px\s+color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+9%,\s*transparent\);/,
	    ]);
	    // 摘要与分页固定在网格下方状态行：工具栏只留筛选控件，浏览状态不再
	    // 折回工具栏形成两行割裂。
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-library__footer', [
	      /display:\s*flex;/,
	      /align-items:\s*center;/,
	      /justify-content:\s*space-between;/,
	      /color:\s*var\(--pet-ui-text-subtle\);/,
	      /font-size:\s*12px;/,
	    ]);
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-library__meta');
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination', [
	      /gap:\s*4px;/,
	    ]);
	    // 分页按钮只保留页面几何密度；颜色 / hover / focus / disabled 状态回归共享按钮基线。
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination > .pet-ui-button', [
	      /--pet-ui-button-min-height:\s*30px;/,
	      /--pet-ui-button-padding:\s*0\s+8px;/,
	      /--pet-ui-button-radius:\s*8px;/,
	      /--pet-ui-button-font-size:\s*13px;/,
	    ]);
	    expectRuleOmitsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination > .pet-ui-button', [
	      /--pet-ui-button-(?:bg|color|border|hover|focus)/,
	      /(^|\n)\s*(?:color|background|border|box-shadow):/,
	    ]);
	    expect(consoleAssetsGalleryStyles).not.toMatch(
	      /\.pet-gallery-pagination > \.pet-ui-button:disabled\s*\{[^}]*(?:color|background|border|box-shadow):/,
	    );
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-pagination .pet-ui-pagination__status', [
	      /min-width:\s*62px;/,
	      /color:\s*var\(--pet-ui-text-subtle\);/,
	      /font-family:\s*var\(--pet-ui-font-body\);/,
	      /font-size:\s*13px;/,
	      /letter-spacing:\s*0;/,
	      /text-align:\s*center;/,
	    ]);
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-library__inspector');
	    // ZP-2026-0097.5 第二批死规则消亡：面板 selection / meta / feedback 与
	    // system-badge 已无 renderer 消费，不再保留页面规则。
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-panel__selection');
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-panel__meta');
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-feedback');
	    expectNoRuleIn(consoleAssetsGalleryStyles, '.pet-gallery-card__system-badge');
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
	    expectRuleContains('.pet-gallery-card__preview-button', [
	      /position:\s*absolute;/,
	      /justify-content:\s*center;/,
	      /box-sizing:\s*border-box;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__image', [
	      /object-fit:\s*contain;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge', [
	      /position:\s*absolute;/,
	      /left:\s*10px;/,
	      /cursor:\s*help;/,
	      /padding:\s*1px\s+7px;/,
	      /border:\s*0;/,
	      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+74%,\s*transparent\);/,
	      /font-size:\s*10px;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-hint', [
	      /position:\s*absolute;/,
	      /left:\s*10px;/,
	      /opacity:\s*0;/,
	      /pointer-events:\s*none;/,
	      /font-size:\s*11px;/,
	      /transition:\s*opacity\s+160ms\s+ease,\s*transform\s+160ms\s+ease;/,
	      /border:[^;]*var\(--pet-ui-border\);/,
	      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+92%,\s*transparent\);/,
	      /color:\s*var\(--pet-ui-text\);/,
	      /box-shadow:[^;]*var\(--pet-ui-shadow-[a-z]+\);/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge:hover + .pet-gallery-card__lock-hint', [
	      /opacity:\s*1;/,
	      /transform:\s*translateY\(0\);/,
	    ]);
	    expectRuleContains('.pet-gallery-card__lock-badge:focus-visible + .pet-gallery-card__lock-hint', [
	      /opacity:\s*1;/,
	      /transform:\s*translateY\(0\);/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu', [
	      /position:\s*absolute;/,
	    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-menu-trigger', [
	      /width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /border-color:\s*transparent;/,
	      /background:\s*transparent;/,
	      /backdrop-filter:\s*none;/,
	    ]);
	    // ZP-2026-0097.5 第二批：gallery / suite 菜单 adapter 退役，chrome 由共享
	    // pet-ui-menu 直接提供；本组只保留仍有 adapter 消费者的 action-editor 表面。
	    expectRuleContainsFrom(styles, '.pet-ui-menu', [
	      /min-width:\s*132px;/,
	      /padding:\s*4px;/,
	      /border-radius:\s*12px;/,
	    ]);
	    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-action-card__menu', [
	      /position:\s*absolute;/,
	      /top:\s*38px;/,
	      /right:\s*0;/,
	    ]);
	    expectRuleOmitsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu', [
	      /min-width:\s*132px;/,
	      /padding:\s*4px;/,
	      /border-radius:\s*12px;/,
	    ]);
	    // 菜单项迁 pet-ui-menu__item：disabled 光标与不透明度由共享基线负责，
	    // gallery / suite 页面不再借 pet-context-menu__action。
	    expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-menu__item:disabled', [
	      /cursor:\s*default;/,
	      /opacity:\s*var\(--pet-ui-disabled-opacity\);/,
	    ]);
	    expect(consoleAssetsGalleryStyles).not.toMatch(/pet-context-menu/);
	    // 基线 caption 规则需锚定行首：选择态新增了
	    // `.pet-gallery-card--locked .pet-gallery-card__caption` 状态规则。
	    expectRuleContains(/^\.pet-gallery-card__caption/m, [
	      /margin:\s*0;/,
	      /padding:\s*0\s+4px;/,
	      /color:\s*var\(--pet-ui-text-subtle\);/,
	      /font-family:\s*var\(--pet-ui-font-body\);/,
	      /overflow:\s*hidden;/,
	      /white-space:\s*nowrap;/,
	      /text-overflow:\s*ellipsis;/,
	      /text-align:\s*center;/,
	      /font-size:\s*12px;/,
	      /line-height:\s*1\.5;/,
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
		// ZP-2026-0097.5 第二批：窗口族直接消费 canonical token，不再声明局部
		// --pet-console-* alias；半透明表面用 surface-raised 混合随双主题翻转。
		expectRuleContains('.pet-gallery-preview-window', [
			/position:\s*fixed;/,
			/inset:\s*0;/,
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+320px;/,
			/gap:\s*24px;/,
			/padding:\s*24px;/,
			/box-sizing:\s*border-box;/,
			/background:\s*var\(--pet-ui-bg\);/,
			/color:\s*var\(--pet-ui-content-primary\);/,
		]);
		expectRuleOmits('.pet-gallery-preview-window', [
			/--pet-console-/,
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
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-raised\)\s+82%,\s*transparent\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-ui-border\);/,
		]);
		expectRuleContains('.pet-gallery-preview-window__viewport', [
			/display:\s*flex;/,
			/flex:\s*1;/,
			/min-height:\s*0;/,
			/overflow:\s*hidden;/,
		]);
		// stage 是图片 zoom 领域结构，不是共享控件：布局 / 裁切 / 光标与焦点轮廓
		// 留在页面，颜色全部走 canonical token。
		expectRuleContains('.pet-gallery-preview-window__stage', [
			/(^|\n)\s*display:\s*flex;/,
			/(^|\n)\s*align-items:\s*center;/,
			/(^|\n)\s*justify-content:\s*center;/,
			/min-width:\s*0;/,
			/min-height:\s*0;/,
			/flex:\s*1;/,
			/padding:\s*24px;/,
			/border-radius:\s*18px;/,
			/overflow:\s*hidden;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-raised\)\s+72%,\s*transparent\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-ui-border\);/,
			/cursor:\s*zoom-in;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__stage:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-outline\);/,
			/outline-offset:\s*-2px;/,
		]);
		// 图片 contain / zoom 领域行为保持：auto 尺寸、contain、中心变换原点、
		// 120ms transform 过渡与 zoomed 态禁用过渡。
		expectRuleContains('.pet-gallery-preview-window__image', [
			/(^|\n)\s*width:\s*auto;/,
			/(^|\n)\s*height:\s*auto;/,
			/(^|\n)\s*max-width:\s*100%;/,
			/(^|\n)\s*max-height:\s*100%;/,
			/(^|\n)\s*object-fit:\s*contain;/,
			/(^|\n)\s*object-position:\s*center;/,
			/transform-origin:\s*center;/,
			/transition:\s*transform\s+120ms\s+ease;/,
			/user-select:\s*none;/,
			/pointer-events:\s*none;/,
		]);
		expectRuleContains('.pet-gallery-preview-window__stage[data-gallery-preview-zoomed="true"] .pet-gallery-preview-window__image', [
			/transition:\s*none;/,
		]);
		// 命名输入接共享 pet-ui-text-input：边框 / 底色 / 文字与 focus 全部走共享
		// 外壳，页面只保留 36px 高、12px 圆角与 0 12px 内边距的详情窗口密度。
		expectRuleContains('.pet-gallery-preview-window__name-input', [
			/--pet-ui-control-min-height:\s*36px;/,
			/--pet-ui-control-radius:\s*12px;/,
			/padding:\s*0\s+12px;/,
		]);
		expectRuleOmits('.pet-gallery-preview-window__name-input', [
			/border/,
			/background/,
			/\bcolor:/,
			/box-shadow/,
			/outline/,
		]);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__name-input:focus(?:-visible)?\s*\{/);
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-text-input:focus-visible,\n.pet-ui-textarea:focus-visible,\n.pet-ui-select:focus-visible', [
			/outline:\s*var\(--pet-ui-focus-field-outline\);/,
			/outline-offset:\s*2px;/,
		]);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__stage\s*{[^}]*display:\s*grid;/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__stage\s*{[^}]*place-items:\s*center;/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__toolbar\s*\{/);
		expect(styles).not.toMatch(/\.pet-gallery-preview-window__close\s*\{/);
		// 旧页内 preview（非活 window）族 CSS 全删：根、backdrop、dialog、header、
		// viewport、stage、image、close 及其状态不再有任何页面规则。
		expect(styles).not.toMatch(/\.pet-gallery-preview(?!-window)[\w-]*\s*[,:{]/);
	});
});
