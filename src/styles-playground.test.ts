import { describe, expect, it } from 'vitest';
import {
	styles,
	playgroundStyles,
	playgroundUiGovernanceStyles,
	playgroundActionReviewStyles,
	expectRuleContainsFrom,
	expectNoRuleIn,
	expectRuleContains,
	expectRuleOmits,
	expectNoRule,
} from './styles-contract-test-helper';

describe('playground styles contract', () => {
	it('reserves the macOS traffic-light area for the immersive console blueprint', () => {
		expectRuleContains('#app[data-os="mac"] .pet-console-shell:has(.pet-console-workspace[data-console-workspace-mode="immersive"]) > .pet-console-compact-nav', [
			/padding-left:\s*84px;/,
		]);
	});

	it('keeps large playground demo namespaces in their own stylesheets', () => {
		expectNoRuleIn(playgroundStyles, '.pet-playground-ui-governance');
		expectNoRuleIn(playgroundStyles, '.pet-playground-action-review');
		expectRuleContainsFrom(playgroundUiGovernanceStyles, '.pet-playground-ui-governance', [
			/width:\s*min\(100%,\s*1320px\);/,
		]);
		expectRuleContainsFrom(playgroundActionReviewStyles, '.pet-playground-action-review', [
			/width:\s*min\(100%,\s*1600px\);/,
			/--pet-action-review-preview-window-width:\s*420px;/,
		]);
	});

	it('keeps the ui governance showcase readable in narrow playground windows', () => {
		expectRuleContains('.pet-playground-ui-governance__token-grid', [
			/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(180px,\s*1fr\)\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__type-grid', [
			/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(180px,\s*1fr\)\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__spec-strip', [
			/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(160px,\s*1fr\)\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__primitive-preview', [
			/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(240px,\s*1fr\)\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__console-preview', [
			/grid-template-columns:\s*minmax\(0,\s*1\.15fr\)\s+minmax\(300px,\s*0\.85fr\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__chat-preview', [
			/grid-template-columns:\s*minmax\(220px,\s*260px\)\s+minmax\(0,\s*1fr\);/,
			/min-height:\s*540px;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContains('.pet-playground-ui-governance__chat-preview .pet-chat-composer__route-select,\n.pet-playground-ui-governance__chat-preview .pet-chat-composer__route-chip', [
			/max-width:\s*max-content;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*1120px\)\s*{[\s\S]*?\.pet-playground-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*1120px\)\s*{[\s\S]*?\.pet-playground-stage\s*{[\s\S]*?padding:\s*24px;/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*1120px\)\s*{[\s\S]*?\.pet-playground-ui-governance__chat-preview\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
		expect(styles).toMatch(/@media\s*\(max-width:\s*1120px\)\s*{[\s\S]*?\.pet-playground-ui-governance__chat-workspace\s*{[\s\S]*?min-height:\s*540px;/);
	});

	it('keeps action-review card controls as a compact switcher grid', () => {
		expectRuleContains('.pet-playground-action-review__card-controls', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
			/justify-content:\s*stretch;/,
			/gap:\s*6px;/,
		]);
	});

	it('keeps the UI governance playground review surface readable', () => {
		expectRuleContains('.pet-playground-ui-governance', [
			/width:\s*min\(100%,\s*1320px\);/,
		]);
		expectRuleContains('.pet-playground-ui-governance__table', [
			/min-width:\s*960px;/,
			/border-collapse:\s*collapse;/,
		]);
		expectRuleContains('.pet-playground-ui-governance__grid', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1\.2fr\)\s+minmax\(280px,\s*0\.8fr\);/,
		]);
	});

	it('adds isolated playground selectors for the merged gallery detail demo surface', () => {
		expectRuleContains('.pet-playground-gallery-detail', [
			/width:\s*min\(100%,\s*1180px\);/,
			/gap:\s*24px;/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__layout', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1\.5fr\)\s*minmax\(320px,\s*380px\);/,
			/gap:\s*24px;/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__preview-pane', [
			/padding:\s*24px;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*24px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*88%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__preview-stage', [
			/cursor:\s*zoom-in;/,
			/overflow:\s*hidden;/,
			/border-radius:\s*20px;/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__inspector', [
			/padding:\s*28px\s+24px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*92%,\s*transparent\);/,
			/color:\s*var\(--pet-console-text\);/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__mode-action', [
			/min-height:\s*30px;/,
			/padding:\s*4px\s+10px;/,
			/border-radius:\s*8px;/,
		]);
		expectRuleContains('.pet-playground-gallery-detail__name-input', [
			/min-height:\s*36px;/,
			/padding:\s*0\s+12px;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
		]);
		expect(styles).not.toMatch(/\.pet-playground-gallery-detail[^\n]*pet-gallery-preview-window__/);
	});

	it('adds isolated playground selectors for both control-panel picker comparison demos', () => {
		expectRuleContains('.pet-playground-control-panel-demo', [
			/width:\s*min\(100%,\s*1180px\);/,
			/gap:\s*24px;/,
		]);
		expectRuleContains('.pet-playground-control-panel-demo__surface', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*24px;/,
			/padding:\s*32px;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*28px;/,
		]);
		expectRuleContains('.pet-playground-control-panel-demo__group-grid', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
			/gap:\s*16px;/,
		]);
		expectRuleContains('.pet-playground-control-panel-demo__picker-items', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(132px,\s*1fr\)\);/,
			/gap:\s*12px;/,
		]);
		expectRuleContains('[data-playground-control-picker-item-current="true"]', [
			/border-color:\s*var\(--pet-context-menu-border-strong\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*96%,\s*var\(--pet-context-menu-hover-fill\)\);/,
		]);
		expectRuleContains('[data-playground-control-picker-item-applied="true"]', [
			/border-color:\s*rgba\(0,\s*113,\s*227,\s*0\.16\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+rgba\(0,\s*113,\s*227,\s*0\.08\);/,
		]);
		expectRuleContains('.pet-playground-control-panel-demo--side-slide .pet-playground-control-panel-demo__detail-layout', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(320px,\s*360px\);/,
			/gap:\s*20px;/,
		]);
		expect(styles).not.toMatch(/\.pet-playground-control-panel-demo[^\n]*pet-action-editor-picker__/);
	});

	it('adds isolated playground selectors for the action-review demo only under action-review hooks', () => {
		expectRuleContains('.pet-playground-action-review', [
			/width:\s*min\(100%,\s*1600px\);/,
			/--pet-action-review-preview-window-width:\s*420px;/,
			/--pet-action-review-subject-height:\s*360px;/,
		]);
		expectNoRule('.pet-playground-action-review__applied');
		expectNoRule('.pet-playground-action-review__applied-grid');
		expectRuleContains('.pet-playground-action-review__layout', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(220px,\s*260px\);/,
			/gap:\s*20px;/,
		]);
		expectRuleContains('.pet-playground-action-review__compare-stack', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(260px,\s*0\.9fr\)\s+repeat\(2,\s*minmax\(280px,\s*1fr\)\);/,
			/gap:\s*14px;/,
		]);
		expectRuleContains('.pet-playground-action-review__compare-pane', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*14px;/,
			/padding:\s*16px;/,
			/border-radius:\s*18px;/,
		]);
		expectRuleContains('.pet-playground-action-review__canonical-pane,\n.pet-playground-action-review__compare-pane[data-action-development-console-pane="authoring-preview"],\n.pet-playground-action-review__runtime-pane', [
			/min-height:\s*100%;/,
		]);
		expectRuleContains('.pet-playground-action-review__preview-summary', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*6px;/,
			/padding-top:\s*8px;/,
		]);
		expectRuleContains('.pet-playground-action-review__card-semantics', [
			/display:\s*grid;/,
			/gap:\s*4px;/,
		]);
		expectRuleContains('.pet-playground-action-review__card-semantic', [
			/margin:\s*0;/,
			/color:\s*var\(--pet-console-muted\);/,
			/font-size:\s*12px;/,
			/line-height:\s*1\.5;/,
		]);
		expectRuleOmits('.pet-playground-action-review__card-semantic', [
			/border:/,
			/background:/,
			/backdrop-filter:/,
			/padding:/,
			/display:\s*flex;/,
			/gap:/,
		]);
		expectNoRule('.pet-playground-action-review__card-semantic-label');
		expectNoRule('.pet-playground-action-review__card-semantic-value');
		expectRuleContains('.pet-playground-action-review__detail-panel', [
			/display:\s*grid;/,
			/gap:\s*8px;/,
			/padding:\s*10px\s+12px;/,
			/border-top:\s*1px\s+solid\s+var\(--pet-context-menu-border\);/,
		]);
		expectNoRule('.pet-playground-action-review__detail-overlay');
		expectNoRule('.pet-playground-action-review__detail-sheet');
		expectRuleContains('.pet-playground-action-review__preview-stage', [
			/width:\s*min\(100%,\s*var\(--pet-action-review-preview-window-width\)\);/,
			/aspect-ratio:\s*3\s*\/\s*4;/,
			/height:\s*auto;/,
			/min-height:\s*0;/,
			/align-self:\s*center;/,
			/box-sizing:\s*border-box;/,
			/overflow:\s*hidden;/,
			/border-radius:\s*14px;/,
		]);
		expectRuleContains('.pet-playground-action-review__preview-status', [
			/width:\s*min\(100%,\s*var\(--pet-action-review-preview-window-width\)\);/,
			/align-self:\s*center;/,
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
		]);
		expectRuleContains('.pet-playground-action-review__runtime-stage.pet-stage', [
			/width:\s*min\(100%,\s*var\(--pet-action-review-preview-window-width\)\);/,
			/aspect-ratio:\s*3\s*\/\s*4;/,
			/height:\s*auto;/,
			/min-height:\s*0;/,
			/align-self:\s*center;/,
			/box-sizing:\s*border-box;/,
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/overflow:\s*hidden;/,
			/border-radius:\s*14px;/,
		]);
		expectRuleContains('.pet-playground-action-review__preview-frame', [
			/height:\s*min\(\s*var\(--pet-action-review-subject-height\),\s*calc\(100%\s*-\s*var\(--pet-action-review-motion-safe-inset\)\)\s*\);/,
			/max-height:\s*calc\(100%\s*-\s*var\(--pet-action-review-motion-safe-inset\)\);/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-playground-action-review__preview-image', [
			/width:\s*auto;/,
			/height:\s*100%;/,
			/max-width:\s*100%;/,
			/max-height:\s*100%;/,
		]);
		expectRuleContains(/\.pet-playground-action-review__runtime-stage \.pet-card__flip-layer,[\s\S]*?\.pet-playground-action-review__runtime-stage \.pet-motion-mask/, [
			/display:\s*grid;/,
			/place-items:\s*center;/,
		]);
		expectRuleContains('.pet-playground-action-review__runtime-image', [
			/width:\s*auto;/,
			/height:\s*min\(\s*var\(--pet-action-review-subject-height\),\s*calc\(100%\s*-\s*var\(--pet-action-review-motion-safe-inset\)\)\s*\);/,
			/max-width:\s*100%;/,
			/max-height:\s*calc\(100%\s*-\s*var\(--pet-action-review-motion-safe-inset\)\);/,
		]);
		expectRuleContains('.pet-playground-action-review__runtime-empty', [
			/width:\s*min\(100%,\s*var\(--pet-action-review-preview-window-width\)\);/,
			/aspect-ratio:\s*3\s*\/\s*4;/,
			/height:\s*auto;/,
			/min-height:\s*0;/,
			/align-self:\s*center;/,
			/box-sizing:\s*border-box;/,
			/display:\s*grid;/,
			/text-align:\s*center;/,
		]);
		expectRuleContains('.pet-playground-action-review__review-panel', [
			/gap:\s*12px;/,
		]);
		expectRuleContains('.pet-playground-action-review__group-select-wrap', [
			/display:\s*grid;/,
			/gap:\s*6px;/,
		]);
		expectRuleContains('.pet-playground-action-review__group-select', [
			/width:\s*100%;/,
			/min-height:\s*36px;/,
			/padding:\s*6px\s+12px;/,
			/border-radius:\s*8px;/,
		]);
		expectRuleContains('.pet-playground-action-review__card', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
			/gap:\s*8px;/,
			/padding:\s*10px\s+12px;/,
			/border-radius:\s*12px;/,
		]);
		expectRuleContains('.pet-playground-action-review__card[data-action-review-item-role="system-baseline"] .pet-playground-action-review__card-controls', [
			/grid-template-columns:\s*minmax\(0,\s*1fr\);/,
		]);
		expectRuleContains('.pet-playground-action-review__group-select', [
			/color:\s*var\(--pet-console-text\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*88%,\s*var\(--pet-console-surface\)\s*12%\);/,
			/border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);/,
		]);
		expect(styles).not.toMatch(/\[data-action-review-group-nav\]/);
		expectRuleContains('[data-action-review-preview-stage][data-effect-presets~="soft-opacity-breath"][data-playback-mode="loop"] .pet-playground-action-review__preview-image', [
			/animation:\s*pet-action-review-opacity-loop\s+2\.6s\s+ease-in-out\s+infinite;/,
		]);
		expectNoRule('.pet-playground-action-review__semantic-panel');
		expect(styles).not.toMatch(/\.pet-playground-action-review[^\n]*pet-action-editor-picker__/);
		expect(styles).not.toMatch(/\.pet-playground-action-review[^\n]*pet-gallery-preview-window__/);
	});

	it('styles the playground as a restrained light-surface demo shell', () => {
		expectRuleContains('body[data-playground-selection="text"]', [
			/user-select:\s*text;/,
			/-webkit-user-select:\s*text;/,
		]);

		expectRuleContains('.pet-playground-shell', [
			/display:\s*grid;/,
			/grid-template-columns:\s*280px\s+minmax\(0,\s*1fr\);/,
			/background:\s*#f5f5f7;/,
			/color:\s*#1d1d1f;/,
		]);

		expectRuleContains('.pet-playground-nav__action', [
			/min-height:\s*64px;/,
			/border-radius:\s*12px;/,
			/background:\s*#ffffff;/,
		]);

		expectRuleContains('.pet-playground-stage', [
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/padding:\s*40px;/,
		]);

		expect(styles).not.toMatch(/\.pet-playground-toolbar\s*\{/);
	});
});
