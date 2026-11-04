import { describe, expect, it } from 'vitest';
import {
	styles,
	actionEditorStyles,
	uiPrimitivesStyles,
	uiPrimitiveAdaptersStyles,
	expectRuleContainsFrom,
	expectNoRuleIn,
	expectRuleContains,
	expectRuleOmits,
	expectRuleOmitsFrom,
	expectNoRule,
	responsiveStyles,
} from './styles-contract-test-helper';

function selectorSpecificity(selector: string): [number, number, number] {
	const idCount = (selector.match(/#[\w-]+/g) ?? []).length;
	const classAttributePseudoCount = (selector.match(/(\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+)/g) ?? []).length;
	const typeCount = selector
		.replace(/#[\w-]+/g, ' ')
		.replace(/(\.[\w-]+|\[[^\]]+\]|:{1,2}[\w-]+)/g, ' ')
		.split(/[\s>+~]+/)
		.filter((part) => part.trim().length > 0 && part.trim() !== '*')
		.length;

	return [idCount, classAttributePseudoCount, typeCount];
}

function expectSelectorToOutrank(selector: string, overriddenSelector: string): void {
	const actual = selectorSpecificity(selector);
	const overridden = selectorSpecificity(overriddenSelector);
	const outranks =
		actual[0] > overridden[0] ||
		(actual[0] === overridden[0] && actual[1] > overridden[1]) ||
		(actual[0] === overridden[0] && actual[1] === overridden[1] && actual[2] > overridden[2]);

	expect(outranks).toBe(true);
}

describe('action editor styles contract', () => {
	it('centers actionEditor action-card preview media instead of bottom-anchoring the character', () => {
		expectRuleContains('.pet-action-editor-action-card__preview-stage .pet-action-editor-action-card__preview', [
			/object-position:\s*center;/,
		]);
		expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-action-editor-action-card__preview', [
			/object-position:\s*center;/,
		]);
		expectRuleOmits('.pet-action-editor-action-card__preview-stage .pet-action-editor-action-card__preview', [
			/object-position:\s*center\s+bottom;/,
		]);
		expectRuleOmits('.pet-action-editor-action-card__runtime-preview-stage .pet-action-editor-action-card__preview', [
			/object-position:\s*center\s+bottom;/,
		]);
	});

	it('keeps actionEditor action-card preview stages compact instead of inheriting the full pet stage height', () => {
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__preview-stage/, [
			/height:\s*250px;/,
			/min-height:\s*0;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__runtime-preview-stage\.pet-stage/, [
			/height:\s*250px;/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card', [
			/min-height:\s*0;/,
		]);
	});

	it('lays out the custom action-group form with a unified stage beside parameters', () => {
		expectRuleContains('.pet-action-editor-create-group-page__body', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(320px,\s*0\.92fr\)\s+minmax\(380px,\s*1\.08fr\);/,
			/align-items:\s*start;/,
			/gap:\s*16px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-column', [
			/display:\s*grid;/,
			/gap:\s*8px;/,
			/--pet-console-stage-frame-width:\s*min\(100%,\s*560px,\s*calc\(\(100vh\s*-\s*220px\)\s*\*\s*7\s*\/\s*8\)\);/,
			/--pet-console-stage-frame-max-height:\s*min\(640px,\s*calc\(100vh\s*-\s*220px\)\);/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-header', [
			/width:\s*var\(--pet-console-stage-frame-width\);/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-controls', [
			/display:\s*flex;/,
			/justify-content:\s*space-between;/,
			/flex-wrap:\s*wrap;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-actions', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/flex:\s*0\s+0\s+auto;/,
			/gap:\s*6px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-actions > .pet-ui-button', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*0\s+clamp\(6px,\s*1vw,\s*10px\);/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-actions-divider', [
			/width:\s*1px;/,
			/height:\s*16px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__menu-trigger', [
			/position:\s*absolute;/,
			/top:\s*10px;/,
			/right:\s*10px;/,
			/z-index:\s*5;/,
			/width:\s*38px;/,
			/min-height:\s*36px;/,
		]);
		expectRuleOmits('.pet-action-editor-create-group-page__menu-trigger', [
			/(?:border-color|background|color|box-shadow|backdrop-filter):/,
		]);
		for (const state of [':hover', ':focus-visible', '[aria-expanded="true"]']) {
			expectNoRule(`.pet-action-editor-create-group-page__menu-trigger${state}`);
		}
		expectRuleContains('.pet-action-editor-create-group-page__menu', [
			/position:\s*absolute;/,
			/top:\s*54px;/,
			/right:\s*10px;/,
			/z-index:\s*6;/,
			/min-width:\s*156px;/,
		]);
		// 右栏是一张实心 inspector 白卡（2026-11-03）：块间不再有灰缝；
		// 2026-11-04 起卡片用 border-strong 描边 + shadow-surface 抬升，与灰页分出层级。
		// 卡内共享控件（下拉 / 输入框 / 按钮）的外壳只允许共享层定义，页面侧不得
		// 覆盖 border / box-shadow / color（styles.test.ts page-control-restyle 门禁）。
		expectRuleContains('.pet-action-editor-create-group-page__parameters', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
			/align-content:\s*start;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border-strong\);/,
			/border-radius:\s*8px;/,
			/background:\s*var\(--pet-ui-surface\);/,
			/box-shadow:\s*var\(--pet-ui-shadow-surface\);/,
		]);
		// 2026-10-24 缺陷修复：卡片不得用 overflow 裁掉行内共享选择菜单的弹层。
		expectRuleOmits('.pet-action-editor-create-group-page__parameters', [/\boverflow\s*:/]);
		expectRuleContains('.pet-action-editor-create-group-page__inspector-header', [
			/display:\s*flex;/,
			/align-items:\s*end;/,
			/justify-content:\s*space-between;/,
			/gap:\s*12px;/,
		]);
		// 分组标题只保留中文短标题，不再配英文 eyebrow（2026-11-03 页面对齐高级页标题模式）；
		// 收进 inspector 卡后标题是静音小标签。
		expectNoRule('.pet-action-editor-create-group-page__group-eyebrow');
		expectRuleContains('.pet-action-editor-create-group-page__group-header h2', [
			/color:\s*var\(--pet-ui-text-muted\);/,
			/font-size:\s*12px;/,
			/font-weight:\s*600;/,
		]);
		expectNoRule('.pet-action-editor-create-group-page__block');
		expectRuleContains('.pet-action-editor-create-group-page__field', [
			/padding:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
			/box-shadow:\s*none;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__template-editor-grid .pet-action-editor-create-group-page__field[hidden]', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__field--row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(96px,\s*0\.24fr\)\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*center;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__field--row + .pet-action-editor-create-group-page__field--row', [
			/border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__field--row .pet-console-field__title', [
			/font-size:\s*13px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__name-field input', [
			/min-height:\s*32px;/,
			/--pet-ui-control-font-size:\s*13px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__select-menu', [
			/--pet-ui-select-menu-trigger-height:\s*30px;/,
			/--pet-ui-select-menu-font-size:\s*13px;/,
			/--pet-ui-select-menu-trigger-radius:\s*7px;/,
		]);
		// 行内选择器位于主滚动域内，下方空间不足时由 JS 切换向上展开。
		expectRuleContains('.pet-action-editor-create-group-page__select-menu.is-opening-up .pet-ui-select-menu__list', [
			/top:\s*auto;/,
			/bottom:\s*calc\(100%\s*\+\s*4px\);/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__duration-control input[type="range"]', [
			/width:\s*100%;/,
			/min-width:\s*0;/,
			/margin:\s*0;/,
		]);
		// ZP-2026-0097.5 批次 B：output 颜色 / mono / 12px 由共享 .pet-ui-field output
		// 基线提供，页面只保留领域几何与 tabular 数字。
		expectRuleContains('.pet-action-editor-create-group-page__duration-control output', [
			/flex:\s*0\s+0\s+auto;/,
			/min-width:\s*4ch;/,
			/font-variant-numeric:\s*tabular-nums;/,
			/line-height:\s*1\.3;/,
			/text-align:\s*right;/,
		]);
		expectRuleOmits('.pet-action-editor-create-group-page__duration-control output', [
			/\bcolor:/,
			/(?<![\w-])font-size:/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-create-group-page__stage .pet-action-editor-action-card__preview-stage > .pet-action-editor-action-card__preview', [
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*0;/,
			/object-fit:\s*contain;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*\.pet-action-editor-create-group-page__field--row\s*{[\s\S]*grid-template-columns:\s*1fr;/);
	});

	it('does not pace actionEditor once previews with CSS infinite cadence keyframes', () => {
		expectNoRule(/\.pet-action-editor-action-card__runtime-preview-stage\[data-action-editor-preview-loop-cadence="perceptible-once"\]/);
		expect(styles).not.toContain('pet-action-editor-preview-bob-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-scale-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-tilt-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-overshoot-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-freeze-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-peek-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-opacity-once-cadence');
		expect(styles).not.toContain('pet-action-editor-preview-alert-once-cadence');
	});

	it('styles the actionEditor as compact material gallery rows with visible add tiles', () => {
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-workspace', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
			/align-items:\s*start;/,
			/gap:\s*12px;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-workspace__main', [
			/display:\s*grid;/,
			/gap:\s*10px;/,
			/min-width:\s*0;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-advanced-toolbar__select-menu', [
			/width:\s*min\(320px,\s*48vw\);/,
		]);
		expectNoRuleIn(actionEditorStyles, '.pet-action-editor-inspector');
		expectRuleContains('.pet-action-editor-list-controls', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*space-between;/,
			/gap:\s*12px;/,
			/padding:\s*8px\s+10px;/,
			/border:\s*1px\s+solid\s+color-mix\(in srgb,\s*var\(--pet-ui-border\)\s*72%,\s*transparent\);/,
			/border-radius:\s*8px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*68%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__filter', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/gap:\s*7px;/,
			/font-size:\s*12px;/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__filter-select', [
			/width:\s*116px;/,
			/border-radius:\s*7px;/,
			/font-size:\s*13px;/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__meta', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/gap:\s*10px;/,
			/color:\s*var\(--pet-ui-text-subtle\);/,
			/font-size:\s*13px;/,
		]);
		expectRuleContains('.pet-action-editor-pagination', [
			/display:\s*inline-flex;/,
			/align-items:\s*center;/,
			/gap:\s*4px;/,
		]);
		// ZP-2026-0097.5 批次 C：分页按钮只保留几何密度；颜色、hover / focus、
		// shadow 与 disabled 态回归共享按钮基线，不逐页重绘。
		expectRuleContains('.pet-action-editor-pagination > .pet-ui-button', [
			/--pet-ui-button-min-height:\s*30px;/,
			/--pet-ui-button-padding:\s*0\s+8px;/,
			/--pet-ui-button-radius:\s*7px;/,
			/--pet-ui-button-font-size:\s*13px;/,
		]);
		expectRuleOmits('.pet-action-editor-pagination > .pet-ui-button', [
			/--pet-ui-button-(?:bg|color|border|hover|focus)/,
			/(^|\n)\s*(?:color|background|border|box-shadow):/,
		]);
		expect(actionEditorStyles).not.toMatch(
			/\.pet-action-editor-pagination > \.pet-ui-button:disabled\s*\{[^}]*(?:color|background|border|box-shadow|opacity):/,
		);
		expectRuleContains('.pet-action-editor-pagination__status', [
			/font-family:\s*var\(--pet-ui-font-body\);/,
			/font-size:\s*13px;/,
			/letter-spacing:\s*0;/,
		]);
		expectRuleContains('.pet-action-editor-action-card[hidden]', [
			/display:\s*none;/,
		]);
    expectRuleContains('.pet-action-editor-action-card-list', [
      /display:\s*grid;/,
      /gap:\s*8px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-preview/, [
      /display:\s*grid;/,
      /grid-template-columns:\s*minmax\(220px,\s*320px\)\s+minmax\(0,\s*1fr\);/,
      /gap:\s*12px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-preview__stage-shell/, [
      /--pet-console-stage-frame-width:\s*min\(100%,\s*300px\);/,
      /justify-self:\s*start;/,
      /width:\s*min\(100%,\s*300px\);/,
      /aspect-ratio:\s*3\s*\/\s*4;/,
      /min-height:\s*0;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview__stage-shell .pet-action-editor-action-card__preview-stage,\n.pet-action-editor-material-preview__stage-shell .pet-action-editor-action-card__runtime-preview-stage.pet-stage', [
      /height:\s*100%;/,
      /aspect-ratio:\s*3\s*\/\s*4;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview__stage-shell > .pet-action-editor-action-card__preview-stage[data-console-pet-stage-frame="authoring-main"],\n.pet-action-editor-material-preview__stage-shell > .pet-action-editor-action-card__runtime-preview-stage.pet-stage[data-console-pet-stage-frame="authoring-main"],\n.pet-action-editor-material-preview__stage-shell > .pet-action-editor-action-card__runtime-preview-stage.pet-stage[data-console-pet-stage-variant="authoring-main"]', [
      /width:\s*var\(--pet-console-stage-subject-width\);/,
      /height:\s*auto;/,
      /aspect-ratio:\s*var\(--pet-console-stage-subject-ratio\);/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-preview__rail/, [
      /--pet-action-editor-preview-tile-size:\s*max\(176px,\s*calc\(\(100%\s*-\s*28px\)\s*\/\s*3\)\);/,
      /display:\s*flex;/,
      /align-items:\s*flex-start;/,
      /gap:\s*14px;/,
      /overflow-x:\s*auto;/,
      /overflow-y:\s*hidden;/,
      /padding:\s*0\s+1px\s+5px;/,
      /overscroll-behavior-inline:\s*contain;/,
      /scrollbar-width:\s*thin;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-material-preview__empty,\n.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__material-tile,\n.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__add-tile,\n.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__empty', [
      /flex:\s*0\s+0\s+var\(--pet-action-editor-preview-tile-size\);/,
      /width:\s*var\(--pet-action-editor-preview-tile-size\);/,
      /min-height:\s*230px;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectSelectorToOutrank(
      '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__material-tile',
      '.pet-action-editor-gallery-row--materials .pet-action-editor-gallery-row__material-tile',
    );
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__material-tile > .pet-action-editor-gallery-row__material-preview-button', [
      /grid-template-rows:\s*minmax\(0,\s*1fr\)\s+auto;/,
      /height:\s*100%;/,
      /padding:\s*0;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__add-tile,\n.pet-action-editor-material-preview .pet-action-editor-material-preview__rail > .pet-action-editor-gallery-row__empty', [
      /min-height:\s*230px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail .pet-action-editor-gallery-row__material-thumb', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /padding:\s*8px;/,
      /box-sizing:\s*border-box;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail .pet-action-editor-gallery-row__material-thumb img', [
      /display:\s*block;/,
      /width:\s*100%;/,
      /height:\s*100%;/,
      /object-fit:\s*contain;/,
      /object-position:\s*center;/,
      /transform:\s*none;/,
      /transform-origin:\s*center\s+center;/,
    ]);
    expectRuleOmitsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail .pet-action-editor-gallery-row__material-thumb img', [
      /padding:\s*8px;/,
      /object-position:\s*center\s+bottom;/,
    ]);
    expectRuleContainsFrom(responsiveStyles, '.pet-action-editor-material-preview__stage-shell', [
      /justify-self:\s*center;/,
      /width:\s*min\(100%,\s*280px\);/,
      /min-height:\s*0;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row', [
      /display:\s*grid;/,
      /grid-template-columns:\s*minmax\(220px,\s*0\.95fr\)\s+minmax\(220px,\s*1\.35fr\)\s+minmax\(184px,\s*max-content\);/,
      /align-items:\s*center;/,
      /gap:\s*12px;/,
      /padding:\s*10px\s+12px;/,
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /border-radius:\s*8px;/,
    ]);
    // 2026-10-24 缺陷修复：行卡不得用 overflow 裁掉行内 ⋯ 菜单弹层。
    expectRuleOmits('.pet-action-editor-gallery-row', [/\boverflow\s*:/]);
    expectRuleContains('.pet-action-editor-gallery-row--materials', [
      /grid-template-columns:\s*minmax\(180px,\s*1fr\)\s+minmax\(120px,\s*0\.42fr\)\s+auto;/,
      /align-items:\s*center;/,
      /gap:\s*10px;/,
      /padding:\s*8px\s+10px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced', [
      /grid-template-columns:\s*minmax\(210px,\s*0\.62fr\)\s+minmax\(0,\s*1\.8fr\)\s+minmax\(118px,\s*max-content\);/,
      /grid-template-areas:\s*"info controls actions"\s*"pool controls actions";/,
      /align-items:\s*start;/,
      /column-gap:\s*16px;/,
      /row-gap:\s*6px;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row__info', [
      /display:\s*grid;/,
      /gap:\s*7px;/,
      /min-width:\s*0;/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row__materials', [
      /display:\s*flex;/,
      /align-items:\s*stretch;/,
      /gap:\s*8px;/,
      /inline-size:\s*100%;/,
      /min-width:\s*0;/,
      /max-width:\s*100%;/,
      /overflow-x:\s*auto;/,
      /overflow-y:\s*hidden;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row__actions', [
      /display:\s*flex;/,
      /justify-content:\s*flex-end;/,
      /flex-wrap:\s*wrap;/,
      /min-width:\s*0;/,
      /max-width:\s*232px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-gallery-row__actions', [
      /grid-area:\s*actions;/,
      /flex-direction:\s*column;/,
      /flex-wrap:\s*nowrap;/,
      /justify-content:\s*flex-start;/,
      /max-width:\s*none;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row__material-tile,\n.pet-action-editor-gallery-row__add-tile,\n.pet-action-editor-gallery-row__empty', [
      /flex:\s*0\s+0\s+86px;/,
      /width:\s*86px;/,
      /min-height:\s*112px;/,
      /border-radius:\s*8px;/,
    ]);
    expectRuleContains('.pet-action-editor-gallery-row__add-tile', [
      /display:\s*grid;/,
      /place-items:\s*center;/,
      /color:\s*var\(--pet-ui-accent\);/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-action-card', [
      /--pet-ui-card-gap:\s*14px;/,
    ]);
    expectRuleOmits('.pet-action-editor-action-card', [
      /box-shadow:\s*0\s+1px\s+2px\s+rgba\(0,\s*0,\s*0,\s*0\.04\);/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__tag-row', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /flex-wrap:\s*wrap;/,
      /gap:\s*8px;/,
      /justify-content:\s*flex-start;/,
      /min-width:\s*0;/,
    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-tag', [
	      /display:\s*inline-flex;/,
      /align-items:\s*center;/,
      /justify-content:\s*center;/,
      /padding:\s*3px\s+8px;/,
      /border-radius:\s*var\(--pet-ui-radius-pill\);/,
      /background:\s*var\(--pet-ui-tag-bg,\s*var\(--pet-ui-surface-strong\)\);/,
      /color:\s*var\(--pet-ui-tag-color,\s*var\(--pet-ui-text-subtle\)\);/,
      /font-size:\s*11px;/,
      /letter-spacing:\s*var\(--pet-ui-tag-letter-spacing,\s*0\.16em\);/,
	      /text-transform:\s*var\(--pet-ui-tag-text-transform,\s*uppercase\);/,
	    ]);
	    // ZP-2026-0097 review convergence：action tag 领域变体已回到共享 primitive。
	    expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-tag--action-editor-state', [
	      /--pet-ui-tag-bg:\s*var\(--pet-ui-surface-strong\);/,
	      /--pet-ui-tag-color:\s*var\(--pet-ui-text-subtle\);/,
	      /font-family:\s*var\(--pet-ui-font-display\);/,
	    ]);
	    expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-tag--action-editor-trigger', [
	      /--pet-ui-tag-bg:\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+12%,\s*var\(--pet-ui-surface-strong\)\);/,
	      /--pet-ui-tag-color:\s*var\(--pet-ui-text\);/,
	      /--pet-ui-tag-letter-spacing:\s*0;/,
	      /--pet-ui-tag-text-transform:\s*none;/,
	    ]);
	    expect(uiPrimitiveAdaptersStyles.trim()).toBe('/* ZP-2026-0097.5 后 adapter 不再持有业务视觉；领域 tag 变体由共享 primitive 声明。 */');
    expectNoRuleIn(actionEditorStyles, /\.pet-action-editor-action-card__tag-row\s+\[data-action-editor-state-tag\]/);
    expectNoRuleIn(actionEditorStyles, /\.pet-action-editor-action-card__tag-row\s+\[data-action-editor-trigger-tag\]/);
    expectNoRule('.pet-action-editor-action-card__state-meta');
    [
      '.pet-action-editor-state-group-list',
      '.pet-action-editor-state-group-entry',
      '.pet-action-editor-state-group-entry__copy',
      '.pet-action-editor-state-group-entry__head',
      '.pet-action-editor-state-group-entry__description',
      '.pet-action-editor-state-group-entry__meta',
      '.pet-action-editor-state-group-detail',
      '.pet-action-editor-state-group-detail__header',
      '.pet-action-editor-state-group-detail__back',
      '.pet-action-editor-action-group-list',
      '.pet-action-editor-action-group',
      '.pet-action-editor-action-group > summary',
      '.pet-action-editor-action-group__summary-copy',
      '.pet-action-editor-action-group__summary-meta',
      '.pet-action-editor-action-group__body',
      '.pet-action-editor-action-group__preview-wrap',
      '.pet-action-editor-action-group__preview-trigger',
      '.pet-action-editor-action-group__preview-overlay',
      '.pet-action-editor-action-group__preview-stage',
      '.pet-action-editor-action-group__preview',
      '.pet-action-editor-action-group__controls',
      '.pet-action-editor-action-group__toolbar',
      '.pet-action-editor-action-group__hint',
      '.pet-action-editor-action-group__field-grid',
      '.pet-action-editor-action-group__select',
    ].forEach((selector) => {
      expectNoRule(selector);
    });
  });

	it('keeps actionEditor action-card previews and controls aligned to the flat card body contract', () => {
    expectRuleContains('.pet-action-editor-action-card__body', [
      /display:\s*grid;/,
      /grid-template-columns:\s*minmax\(180px,\s*220px\)\s+minmax\(0,\s*1fr\);/,
      /align-items:\s*start;/,
      /gap:\s*16px;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-column', [
      /display:\s*grid;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-shell', [
      /position:\s*relative;/,
      /display:\s*grid;/,
      /overflow:\s*hidden;/,
      /border-radius:\s*18px;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-wrap', [
      /align-self:\s*start;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-actions', [
      /position:\s*absolute;/,
      /left:\s*12px;/,
      /right:\s*12px;/,
      /bottom:\s*12px;/,
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /justify-content:\s*center;/,
      /flex-wrap:\s*wrap;/,
      /gap:\s*8px;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
      /transform:\s*translateY\(6px\);/,
      /transition:\s*opacity\s+140ms\s+ease,\s*transform\s+140ms\s+ease;/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > button', [
      /border-color:\s*var\(--pet-ui-overlay-border\);/,
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+86%,\s*transparent\);/,
      /color:\s*var\(--pet-ui-text\);/,
      /box-shadow:\s*var\(--pet-ui-shadow-toast\);/,
      /backdrop-filter:\s*blur\(18px\)\s+saturate\(150%\);/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > [data-action-editor-choose-library]', [
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+96%,\s*transparent\);/,
      /color:\s*var\(--pet-ui-text\);/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > [data-action="reset-action-editor-asset"]', [
      /background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+78%,\s*transparent\);/,
      /color:\s*var\(--pet-ui-text-muted\);/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > button:hover,\n[data-action-editor-preview-actions] > button:focus-visible', [
      /border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+86%,\s*transparent\);/,
      /background:\s*var\(--pet-ui-surface\);/,
    ]);
    expectNoRule('.pet-action-editor-action-card__preview-shell:focus-within .pet-action-editor-action-card__preview-actions');
    expectRuleContains('.pet-action-editor-action-card__preview-shell:hover .pet-action-editor-action-card__preview-actions,\n.pet-action-editor-action-card__preview-shell:has(:focus-visible) .pet-action-editor-action-card__preview-actions', [
      /opacity:\s*1;/,
      /pointer-events:\s*auto;/,
      /transform:\s*translateY\(0\);/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__preview-stage/, [
      /--pet-console-stage-frame-width:\s*100%;/,
      /height:\s*250px;/,
      /min-height:\s*0;/,
      /display:\s*grid;/,
      /place-items:\s*center;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__runtime-preview-stage\.pet-stage/, [
      /--pet-console-stage-frame-width:\s*100%;/,
      /height:\s*250px;/,
      /min-height:\s*0;/,
      /display:\s*grid;/,
      /place-items:\s*center;/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /min-height:\s*0;/,
      /border:\s*0;/,
      /background:\s*transparent;/,
      /cursor:\s*default;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card__flip-layer', [
      /display:\s*block;/,
      /width:\s*100%;/,
      /height:\s*100%;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card__face', [
      /width:\s*100%;/,
      /height:\s*100%;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-motion-frame', [
      /width:\s*100%;/,
      /height:\s*100%;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-action-editor-action-card__preview', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /object-position:\s*center;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview', [
      /min-height:\s*180px;/,
      /max-width:\s*none;/,
      /filter:\s*drop-shadow\(var\(--pet-ui-shadow-toast\)\);/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-stage .pet-action-editor-action-card__preview', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /min-height:\s*0;/,
      /object-position:\s*center;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__controls', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*14px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__controls', [
      /grid-area:\s*controls;/,
      /display:\s*grid;/,
      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
      /align-items:\s*start;/,
      /column-gap:\s*22px;/,
      /row-gap:\s*12px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__trigger-field', [
      /grid-column:\s*1\s*\/\s*-1;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__controls > .pet-console-field', [
      /padding:\s*0;/,
      /border:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__controls > .pet-console-field:not(:last-child)', [
      /padding-bottom:\s*0;/,
      /border-bottom:\s*0;/,
    ]);
    // ZP-2026-0097 批次 A：action-card __toolbar 无 renderer 消费（标签行由
    // __tag-row 承接），action-editor-card.css 规则与 adapter 内的 toolbar
    // selector 部分一并删除，负断言锁定其不再回流。
    expectNoRule('.pet-action-editor-action-card__toolbar');
    expectNoRuleIn(uiPrimitiveAdaptersStyles, '.pet-action-editor-action-card__toolbar .pet-ui-tag');
    // ZP-2026-0097 批次 C：[data-action-editor-manage-materials] 是共享 menu
    // item（pet-ui-menu__item），不消费 button vars；无效的 button 视觉变量块
    // 已删除，负断言锁定不再回流，菜单宽度 / 几何仍由 menu-wrap 规则提供。
    expectNoRule('.pet-action-editor-gallery-row--advanced [data-action-editor-manage-materials]');
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__menu-wrap', [
      /width:\s*100%;/,
    ]);
    expectNoRule('.pet-action-editor-action-card__hint');
    expectRuleContains('.pet-action-editor-action-card__field-grid', [
      /display:\s*grid;/,
      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
      /gap:\s*16px;/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__trigger-rules/, [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*10px;/,
    ]);
		    expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-action-card__trigger-rule/, [
		      /display:\s*grid;/,
		      /grid-template-columns:\s*minmax\(0,\s*0\.82fr\)\s+minmax\(0,\s*1fr\);/,
		      /align-items:\s*center;/,
		      /gap:\s*10px;/,
		    ]);
    expectRuleContainsFrom(
      actionEditorStyles,
      '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__trigger-fixed-target',
      [
        /min-height:\s*34px;/,
        /border-radius:\s*8px;/,
        /font-size:\s*13px;/,
      ],
    );
    // ZP-2026-0108 Wave D：advanced 行的选择器几何改由共享菜单变量承接。
    expectRuleContainsFrom(
      actionEditorStyles,
      '.pet-action-editor-gallery-row--advanced .pet-action-editor-select-menu',
      [
        /--pet-ui-select-menu-trigger-height:\s*34px;/,
        /--pet-ui-select-menu-trigger-radius:\s*8px;/,
      ],
    );
    // ZP-2026-0133 Slice 4：advanced 上下文同样不再重声明 select 底色，
    // 底色回到共享 .pet-ui-select 的 --pet-ui-field-bg，负断言锁定不再回流。
    expectRuleOmitsFrom(
      actionEditorStyles,
      '.pet-action-editor-gallery-row--advanced .pet-action-editor-action-card__trigger-fixed-target',
      [
        /background:/,
      ],
    );
    expectRuleOmitsFrom(
      actionEditorStyles,
      '.pet-action-editor-gallery-row--advanced .pet-action-editor-select-menu',
      [
        /background:/,
      ],
    );
    expectRuleContains('.pet-console-asset-card__preview-wrap', [
      /padding:\s*12px;/,
    ]);
    expectRuleContains('.pet-console-asset-card__preview', [
      /height:\s*136px;/,
      /object-position:\s*center\s+bottom;/,
    ]);
  });

	it('keeps actionEditor material thumbnails fully contained instead of bottom-cropping tall assets', () => {
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-gallery-row__material-thumb\s*/, [
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/padding:\s*6px;/,
			/box-sizing:\s*border-box;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-gallery-row__material-thumb img\s*/, [
			/display:\s*block;/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/object-fit:\s*contain;/,
			/object-position:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail .pet-action-editor-gallery-row__material-tile--image-only .pet-action-editor-gallery-row__material-thumb', [
			/width:\s*100%;/,
			/height:\s*100%;/,
			/padding:\s*6px;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-preview .pet-action-editor-material-preview__rail .pet-action-editor-gallery-row__material-tile--image-only .pet-action-editor-gallery-row__material-thumb img', [
			/width:\s*100%;/,
			/height:\s*auto;/,
			/aspect-ratio:\s*1\s*\/\s*1;/,
			/object-fit:\s*contain;/,
			/object-position:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-picker__item-image', [
			/object-fit:\s*contain;/,
			/object-position:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-pool__thumb', [
			/width:\s*100%;/,
			/height:\s*260px;/,
			/padding:\s*10px;/,
			/box-sizing:\s*border-box;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-pool__thumb img', [
			/position:\s*absolute;/,
			/inset:\s*10px;/,
			/width:\s*calc\(100%\s*-\s*20px\);/,
			/height:\s*calc\(100%\s*-\s*20px\);/,
			/object-fit:\s*contain;/,
			/object-position:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-material-pool__catalog-item img', [
			/object-fit:\s*contain;/,
			/object-position:\s*center;/,
		]);
		expectRuleOmitsFrom(actionEditorStyles, '.pet-action-editor-gallery-row__material-thumb img', [
			/object-position:\s*center\s+bottom;/,
		]);
		expectRuleOmitsFrom(actionEditorStyles, '.pet-action-editor-picker__item-image', [
			/object-position:\s*center\s+bottom;/,
		]);
		expectRuleOmitsFrom(actionEditorStyles, '.pet-action-editor-material-pool__thumb img', [
			/object-position:\s*center\s+bottom;/,
		]);
		expectRuleOmitsFrom(actionEditorStyles, '.pet-action-editor-material-pool__catalog-item img', [
			/object-position:\s*center\s+bottom;/,
		]);
	});

	it('lays out the actionEditor material pool as suite-style media cards with narrow fallbacks', () => {
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__list\s*/, [
			/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__item\s*/, [
			/grid-template-rows:\s*auto\s+auto\s+auto;/,
			/overflow:\s*hidden;/,
			/padding:\s*0;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__item-copy\s*/, [
			/text-align:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__item-actions\s*/, [
			/justify-content:\s*center;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__preview\s*/, [
			/position:\s*fixed;/,
			/z-index:\s*45;/,
		]);
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-material-pool__preview\[hidden\]\s*/, [
			/display:\s*none;/,
		]);
		expect(actionEditorStyles).toMatch(
			/@media\s*\(max-width:\s*960px\)\s*{\s*\.pet-action-editor-material-pool__list\s*{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);\s*}\s*}/,
		);
		expect(actionEditorStyles).toMatch(
			/@media\s*\(max-width:\s*760px\)\s*{\s*\.pet-action-editor-material-pool__list\s*{\s*grid-template-columns:\s*minmax\(0,\s*340px\);\s*justify-content:\s*center;\s*}\s*}/,
		);
	});

	it('adds a low-noise preview trigger shell and select contract for flat actionEditor action cards', () => {
		expectRuleContains('.pet-action-editor-action-card__preview-trigger', [
			/position:\s*relative;/,
			/display:\s*block;/,
			/width:\s*100%;/,
			/padding:\s*0;/,
			/border:\s*1px\s+solid\s+transparent;/,
			/border-radius:\s*18px;/,
			/background:\s*transparent;/,
			/cursor:\s*pointer;/,
			/overflow:\s*hidden;/,
			/transition:\s*border-color\s+140ms\s+ease,\s*box-shadow\s+140ms\s+ease;/,
		]);
		expectNoRule('.pet-action-editor-action-card__preview-overlay');
		expectRuleContains('.pet-action-editor-action-card__preview-trigger:hover,\n.pet-action-editor-action-card__preview-trigger:focus-visible', [
			/border-color:\s*var\(--pet-ui-border-strong\);/,
			/box-shadow:\s*0\s+0\s+0\s+1px\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s*8%,\s*transparent\);/,
			/outline:\s*none;/,
		]);
		expectNoRule('.pet-action-editor-action-card__preview-trigger:hover .pet-action-editor-action-card__preview-overlay,\n.pet-action-editor-action-card__preview-trigger:focus-visible .pet-action-editor-action-card__preview-overlay');
		expectNoRule('.pet-action-editor-action-card__preview-stage .pet-playground-action-review__preview-frame');
		expectRuleContains('.pet-action-editor-select-field', [
			/position:\s*relative;/,
			/min-width:\s*0;/,
		]);
		// ZP-2026-0108 Wave D：卡片内选择器改为「隐藏原生代理 + 共享紧凑菜单」，
		// 几何由共享菜单变量承接，页面层不再重声明 select 底色 / 边框 / 排印。
		expectRuleContainsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-select-menu/, [
			/--pet-ui-select-menu-trigger-height:\s*38px;/,
			/--pet-ui-select-menu-trigger-radius:\s*10px;/,
			/--pet-ui-select-menu-trigger-x-padding:\s*12px;/,
			/--pet-ui-select-menu-font-size:\s*13px;/,
		]);
		expectRuleOmitsFrom(actionEditorStyles, /(?:^|\n)\.pet-action-editor-select-menu/, [
			/background:/,
			/border:/,
		]);
		expectNoRule('.pet-action-editor-action-card__select');
		// 批次 E：材料菜单入口保留领域 26px 几何与过渡，但 motion 直接消费 canonical token。
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-gallery-row__material-menu-trigger', [
			/--pet-ui-menu-trigger-size:\s*26px;/,
			/transition:\s*opacity\s+var\(--pet-ui-motion-fast\),\s*background\s+var\(--pet-ui-motion-fast\),\s*border-color\s+var\(--pet-ui-motion-fast\);/,
		]);
	});

	it('applies the Floating Glass shell and Quiet Search row contract to the embedded actionEditor picker', () => {
		expectRuleContains('.pet-action-editor-picker-page', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*20px;/,
			/max-width:\s*min\(960px,\s*100%\);/,
		]);
		expectRuleContains('.pet-action-editor-picker-page__back', [
			/flex:\s*0\s+0\s+auto;/,
			/min-height:\s*34px;/,
			/padding:\s*0\s+12px;/,
		]);
		expectRuleContains('.pet-action-editor-detail-page__layout', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(260px,\s*0\.72fr\);/,
			/align-items:\s*start;/,
			/gap:\s*16px;/,
			/min-width:\s*0;/,
		]);
		expectRuleContains('.pet-action-editor-detail-page__layout--materials-only', [
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.pet-action-editor-detail-page__layout\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
		// 外壳颜色（背景 / 边框 / 文字）由共享 .pet-ui-button 变体提供，页面层只定几何。
		expectRuleOmits('.pet-action-editor-picker-page__back', [
			/\bbackground(?:-color)?:/,
			/\bborder(?:-color)?:/,
			/\bcolor:/,
		]);
		expectNoRule('.pet-action-editor-picker-page__back svg');
		expectRuleContains('[data-action-editor-picker]', [
			/display:\s*grid;/,
			/gap:\s*20px;/,
			/padding:\s*16px;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*24px;/,
			/background:\s*var\(--pet-ui-overlay-surface\);/,
			/backdrop-filter:\s*blur\(24px\)\s+saturate\(160%\);/,
		]);
		expect(styles).not.toMatch(/\[data-action-editor-picker-preview\]\s*\{/);
		// ZP-2026-0133 Slice 2：选图搜索壳收敛为共享 pet-ui-search-field + pet-ui-search-input，
		// 页面只保留 44px / 14px 密度与图标位变量，底色随共享 field-bg（白）。
		expectRuleContains('.pet-action-editor-picker .pet-ui-search-field', [
			/--pet-ui-search-input-min-height:\s*44px;/,
			/--pet-ui-search-input-padding:\s*0\s+14px;/,
			/--pet-ui-search-input-radius:\s*14px;/,
			/--pet-ui-search-input-font-size:\s*14px;/,
			/--pet-ui-search-field-icon-left:\s*14px;/,
			/--pet-ui-search-field-icon-size:\s*18px;/,
			/--pet-ui-search-field-input-padding-left:\s*42px;/,
		]);
		expectNoRule('.pet-action-editor-picker .pet-console-field');
		expectNoRule('.pet-action-editor-picker__search-icon');
		expectNoRule('.pet-action-editor-picker [data-action-editor-picker-search]');
		expectRuleContains('.pet-action-editor-picker [data-action-editor-picker-feedback]:empty', [
			/display:\s*none;/,
		]);
		expect(styles).not.toMatch(/\.pet-action-editor-picker\s+\.pet-console-field__header\s*\{/);
		expect(styles).not.toMatch(/\.pet-action-editor-picker\s+\.pet-console-field__title\s*\{/);
		expectRuleContains('.pet-action-editor-picker__grid', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(132px,\s*1fr\)\);/,
			/gap:\s*12px;/,
		]);
		expectRuleContains('[data-action-editor-picker-item]', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*10px;/,
			/padding:\s*10px;/,
			/border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
			/border-radius:\s*18px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*88%,\s*transparent\);/,
			/font-family:\s*var\(--pet-ui-font-display\);/,
			/font-size:\s*13px;/,
			/font-weight:\s*500;/,
			/line-height:\s*1\.2;/,
			/cursor:\s*pointer;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(140%\);/,
		]);
		expectRuleContains('[data-action-editor-picker-item-current="true"]', [
			/border-color:\s*var\(--pet-ui-border-strong\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*96%,\s*var\(--pet-ui-surface-strong\)\);/,
			/box-shadow:\s*var\(--pet-ui-shadow-card\);/,
		]);
		// ZP-2026-0097.5 批次 C：picker 图片底不再使用 Apple Blue / 白色 / 浅灰
		// raw 色，accent 光晕与浅色玻璃底改为 semantic token / color-mix 派生。
		expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-picker__item-image', [
			/radial-gradient\(circle at top,\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s+10%,\s*transparent\),\s*transparent\s+72%\)/,
			/linear-gradient\(180deg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s+92%,\s*transparent\),\s*color-mix\(in srgb,\s*var\(--pet-ui-surface-soft\)\s+86%,\s*transparent\)\)/,
		]);
			expectRuleContains('[data-action-editor-picker-item-applied="true"]', [
			/border-color:\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s*16%,\s*transparent\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s*color-mix\(in srgb,\s*var\(--pet-ui-accent\)\s*8%,\s*transparent\);/,
		]);
		expect(styles).not.toMatch(/\.pet-console-button[^{]*\[data-action-editor-picker-item\]\s*{/);
		expect(styles).not.toMatch(/\.pet-console-button--ghost[^{]*\[data-action-editor-picker-item\]\s*{/);
		expect(styles).toMatch(/\[data-action-editor-picker-item\]:hover,\s*\[data-action-editor-picker-item\]:focus-visible\s*\{[\s\S]*border-color:\s*var\(--pet-ui-border-strong\);[\s\S]*outline:\s*none;/);
	});
});
