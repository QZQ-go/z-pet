import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	type PetActionEffectPreset,
	UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS,
} from './runtime/pet-motion-contract';
import { PET_ACTION_REVIEW_CANONICAL_ITEMS } from './playground/pet-playground-action-review-model';
import { readStylesheet } from './stylesheet-test-helper';

const styles = readStylesheet(new URL('./styles.css', import.meta.url));
const stylesEntrypoint = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const appShellStyles = readFileSync(new URL('./styles/app-shell.css', import.meta.url), 'utf8');
const uiPrimitivesStyles = readFileSync(new URL('./styles/ui-primitives.css', import.meta.url), 'utf8');
const uiPrimitiveAdaptersStyles = readFileSync(new URL('./styles/ui-primitive-adapters.css', import.meta.url), 'utf8');
const consoleStyles = readFileSync(new URL('./styles/console.css', import.meta.url), 'utf8');
const consoleControlsStyles = readFileSync(new URL('./styles/console-controls.css', import.meta.url), 'utf8');
const consoleAssetsGalleryStyles = readFileSync(new URL('./styles/console-assets-gallery.css', import.meta.url), 'utf8');
const actionEditorStyles = readFileSync(new URL('./styles/action-editor.css', import.meta.url), 'utf8');
const playgroundStyles = readFileSync(new URL('./styles/playground.css', import.meta.url), 'utf8');
const playgroundUiGovernanceStyles = readFileSync(new URL('./styles/playground-ui-governance.css', import.meta.url), 'utf8');
const playgroundActionReviewStyles = readFileSync(new URL('./styles/playground-action-review.css', import.meta.url), 'utf8');
const chatStyles = readFileSync(new URL('./styles/chat.css', import.meta.url), 'utf8');

const runtimeOnceActionPresets = Array.from(new Set(
	PET_ACTION_REVIEW_CANONICAL_ITEMS
		.filter((item) => item.runtimeRegistered && item.playbackType === 'once')
		.flatMap((item) => item.effectPresets),
));

const oncePresetCssContracts: Partial<Record<PetActionEffectPreset, {
	keyframesName: string;
	keyframesUntil: string;
	onceAnimation: RegExp;
	neutralProperties: Partial<Record<'transform' | 'rotate' | 'clip-path' | 'filter' | 'opacity', RegExp>>;
}>> = {
	'translate-y-bob': {
		keyframesName: 'pet-action-review-bob-once',
		keyframesUntil: '@keyframes pet-action-review-scale-loop',
		onceAnimation: /animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*}/ },
	},
	'scale-pulse': {
		keyframesName: 'pet-action-review-scale-once',
		keyframesUntil: '@keyframes pet-action-review-tilt-loop',
		onceAnimation: /animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*scale\(1\);[\s\S]*}/ },
	},
	'micro-tilt': {
		keyframesName: 'pet-action-review-tilt-once',
		keyframesUntil: '@keyframes pet-action-review-overshoot-loop',
		onceAnimation: /animation:\s*pet-action-review-tilt-once\s+900ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		neutralProperties: { transform: /100%\s*{[\s\S]*transform:\s*rotate\(0deg\);[\s\S]*}/ },
	},
	'overshoot-bounce': {
		keyframesName: 'pet-action-review-overshoot-once',
		keyframesUntil: '@keyframes pet-action-review-freeze-loop',
		onceAnimation: /animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*}/,
			rotate: /100%\s*{[\s\S]*rotate:\s*0deg;[\s\S]*}/,
		},
	},
	'freeze-then-release': {
		keyframesName: 'pet-action-review-freeze-once',
		keyframesUntil: '@keyframes pet-action-review-peek-loop',
		onceAnimation: /animation:\s*pet-action-review-freeze-once\s+1\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*}/,
			filter: /100%\s*{[\s\S]*filter:\s*saturate\(1\);[\s\S]*}/,
		},
	},
	'peek-hide-reveal': {
		keyframesName: 'pet-action-review-peek-once',
		keyframesUntil: '@keyframes pet-action-review-opacity-loop',
		onceAnimation: /animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			'clip-path': /100%\s*{[\s\S]*clip-path:\s*inset\(0\s+0\s+0\s+0\s+round\s+18px\);[\s\S]*}/,
			transform: /100%\s*{[\s\S]*transform:\s*translateX\(0\);[\s\S]*}/,
		},
	},
	'alert-pop': {
		keyframesName: 'pet-action-review-alert-once',
		keyframesUntil: '@keyframes pet-action-review-alert-halo',
		onceAnimation: /animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		neutralProperties: {
			transform: /100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*}/,
			rotate: /100%\s*{[\s\S]*rotate:\s*0deg;[\s\S]*}/,
		},
	},
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getRuleBlock(selector: string | RegExp): string {
	return getRuleBlockFrom(styles, selector);
}

function findRuleBlockContainingSelector(source: string, selector: string): string | undefined {
	const target = selector.trim();
	const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
	let match: RegExpExecArray | null;

	while ((match = rulePattern.exec(source)) !== null) {
		const selectors = match[1]
			.split(',')
			.map((part) => part.trim())
			.filter(Boolean);

		if (selectors.includes(target)) {
			return match[2] ?? '';
		}
	}

	return undefined;
}

function getRuleBlockFrom(source: string, selector: string | RegExp): string {
	const selectorSource = selector instanceof RegExp ? selector.source : escapeRegex(selector);
	const flags = selector instanceof RegExp ? selector.flags : '';
	const match = source.match(new RegExp(`${selectorSource}\\s*\\{([\\s\\S]*?)\\}`, flags));

	if (match) {
		return match[1] ?? '';
	}

	if (typeof selector === 'string') {
		const selectorParts = selector
			.split(',')
			.map((part) => part.trim())
			.filter(Boolean);
		const blocks = selectorParts.map((part) => findRuleBlockContainingSelector(source, part));

		if (blocks.every((block): block is string => block !== undefined)) {
			return blocks.join('\n');
		}
	}

	expect(match, `Expected CSS rule for ${String(selector)} in source`).not.toBeNull();

	return '';
}

function expectRuleContainsFrom(source: string, selector: string | RegExp, declarations: RegExp[]): void {
  const block = getRuleBlockFrom(source, selector);

  for (const declaration of declarations) {
    expect(block).toMatch(declaration);
  }
}

function expectRuleOmitsFrom(source: string, selector: string | RegExp, declarations: RegExp[]): void {
  const block = getRuleBlockFrom(source, selector);

  for (const declaration of declarations) {
    expect(block).not.toMatch(declaration);
  }
}

function expectNoRuleIn(source: string, selector: string | RegExp): void {
  const selectorSource = selector instanceof RegExp ? selector.source : escapeRegex(selector);
  const flags = selector instanceof RegExp ? selector.flags : '';

  expect(source).not.toMatch(new RegExp(`${selectorSource}\\s*\\{`, flags));
}

function expectRuleContains(selector: string | RegExp, declarations: RegExp[]): void {
  const block = getRuleBlock(selector);

  for (const declaration of declarations) {
    expect(block).toMatch(declaration);
  }
}

function expectRuleOmits(selector: string | RegExp, declarations: RegExp[]): void {
  const block = getRuleBlock(selector);

  for (const declaration of declarations) {
    expect(block).not.toMatch(declaration);
  }
}

function expectNoRule(selector: string | RegExp): void {
  const selectorSource = selector instanceof RegExp ? selector.source : escapeRegex(selector);
  const flags = selector instanceof RegExp ? selector.flags : '';

  expect(styles).not.toMatch(new RegExp(`${selectorSource}\\s*\\{`, flags));
}

function getKeyframesThroughNextBlock(keyframesName: string, nextKeyframesName: string): string {
	const match = styles.match(new RegExp(`@keyframes\\s+${escapeRegex(keyframesName)}\\s*{[\\s\\S]*?}\\s*${escapeRegex(nextKeyframesName)}`));

	expect(match, `Expected ${keyframesName} keyframes block`).not.toBeNull();

	return match?.[0] ?? '';
}

function parseCssDurationMs(value: string): number {
	const trimmed = value.trim();

	if (trimmed.endsWith('ms')) {
		return Number(trimmed.slice(0, -2));
	}

	if (trimmed.endsWith('s')) {
		return Number(trimmed.slice(0, -1)) * 1000;
	}

	throw new Error(`Unsupported CSS duration token: ${value}`);
}

function getAnimationDurationMs(animationPattern: RegExp): number {
	const match = styles.match(animationPattern);

	expect(match, `Expected CSS animation matching ${animationPattern}`).not.toBeNull();

	const durationMatch = match?.[0].match(/animation:\s*\S+\s+(\d+(?:\.\d+)?m?s)\s+/);

	expect(durationMatch, `Expected CSS animation duration in ${match?.[0] ?? ''}`).not.toBeNull();

	return parseCssDurationMs(durationMatch?.[1] ?? '0ms');
}

describe('styles', () => {
	it('loads shared UI layers before view styles and responsive overrides', () => {
		const importOrder = [
			'./styles/base.css',
			'./styles/tokens.css',
			'./styles/app-shell.css',
			'./styles/ui-primitives.css',
			'./styles/ui-primitive-adapters.css',
			'./styles/design-drafts.css',
			'./styles/console.css',
			'./styles/playground.css',
			'./styles/playground-ui-governance.css',
			'./styles/playground-action-review.css',
			'./styles/gallery-preview.css',
			'./styles/chat.css',
			'./styles/responsive.css',
			'./styles/motion-keyframes.css',
		].map((importPath) => stylesEntrypoint.indexOf(`@import "${importPath}";`));

		for (const index of importOrder) {
			expect(index).toBeGreaterThanOrEqual(0);
		}

		for (let i = 1; i < importOrder.length; i += 1) {
			expect(importOrder[i]).toBeGreaterThan(importOrder[i - 1]);
		}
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

	it('defines the Wave 1 shared UI token baseline', () => {
		expect(styles).toMatch(/--pet-ui-bg:\s*#f5f5f7;/);
		expect(styles).toMatch(/--pet-ui-sidebar-bg:\s*#fbfbfd;/);
		expect(styles).toMatch(/--pet-ui-surface:\s*#ffffff;/);
		expect(styles).toMatch(/--pet-ui-surface-strong:\s*#ededf2;/);
		expect(styles).toMatch(/--pet-ui-border:\s*rgba\(29,\s*29,\s*31,\s*0\.08\);/);
		expect(styles).toMatch(/--pet-ui-text:\s*#1d1d1f;/);
		expect(styles).toMatch(/--pet-ui-text-muted:\s*rgba\(29,\s*29,\s*31,\s*0\.68\);/);
		expect(styles).toMatch(/--pet-ui-text-subtle:\s*rgba\(29,\s*29,\s*31,\s*0\.48\);/);
		expect(styles).toMatch(/--pet-ui-accent:\s*#0071e3;/);
		expect(styles).toMatch(/--pet-ui-accent-hover:\s*#0066cc;/);
		expect(styles).toMatch(/--pet-ui-font-display:\s*"SF Pro Display",\s*"SF Pro Text",\s*-apple-system,\s*BlinkMacSystemFont,\s*sans-serif;/);
		expect(styles).toMatch(/--pet-ui-font-body:\s*"SF Pro Text",\s*-apple-system,\s*BlinkMacSystemFont,\s*sans-serif;/);
		expect(styles).toMatch(/--pet-ui-shell-sidebar-width:\s*220px;/);
		expect(styles).toMatch(/--pet-ui-shell-main-padding:\s*40px;/);
		expect(styles).toMatch(/--pet-ui-shell-chat-sidebar-open-width:\s*clamp\(236px,\s*24vw,\s*268px\);/);
		expect(styles).toMatch(/--pet-ui-shell-chat-sidebar-collapsed-width:\s*96px;/);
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
			/grid-template-columns:\s*var\(--pet-ui-shell-sidebar-width\)\s+minmax\(0,\s*1fr\);/,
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
			/overflow:\s*auto;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-console-main', [
			/padding:\s*var\(--pet-ui-shell-main-padding\);/,
			/gap:\s*var\(--pet-ui-shell-main-gap\);/,
			/overflow:\s*auto;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell', [
			/--pet-chat-sidebar-open-width:\s*var\(--pet-ui-shell-chat-sidebar-open-width\);/,
			/--pet-chat-sidebar-motion:\s*var\(--pet-ui-motion-sidebar\);/,
			/--pet-chat-titlebar-safe-top:\s*var\(--pet-ui-shell-titlebar-safe-top\);/,
			/width:\s*100%;/,
			/height:\s*100%;/,
			/min-height:\s*100%;/,
			/box-sizing:\s*border-box;/,
			/position:\s*relative;/,
			/grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)\s+var\(--pet-chat-companion-stage-width\);/,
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
		expectRuleContainsFrom(appShellStyles, '.pet-chat-workspace', [
			/grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
			/gap:\s*18px;/,
			/padding:\s*34px\s+40px\s+28px;/,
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
			/height:\s*32px;/,
		]);
		expectRuleContainsFrom(appShellStyles, '.pet-chat-shell > .pet-shell-titlebar-drag-region', [
			/right:\s*0;/,
			/left:\s*var\(--pet-chat-sidebar-width\);/,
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
			/--pet-ui-button-focus-shadow:\s*0\s+0\s+0\s+3px\s+rgba\(207,\s*45,\s*86,\s*0\.08\);/,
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
		expectRuleContainsFrom(uiPrimitivesStyles, '.pet-ui-compact-field', [
			/display:\s*grid;/,
			/gap:\s*var\(--pet-ui-compact-field-gap,\s*8px\);/,
			/color:\s*var\(--pet-ui-compact-field-color,\s*var\(--pet-ui-text-muted\)\);/,
			/font-size:\s*var\(--pet-ui-compact-field-font-size,\s*13px\);/,
			/font-weight:\s*var\(--pet-ui-compact-field-font-weight,\s*600\);/,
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
			/backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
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
			/border-color:\s*var\(--pet-context-menu-border,\s*var\(--pet-ui-border\)\);/,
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
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*padding:\s*0\s+12px;/);
		expect(chatStyles).not.toMatch(/\.pet-chat-history__row\s*{[^}]*border-radius:\s*8px;/);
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
		expectRuleOmitsFrom(consoleStyles, '.pet-ai-config-card', [
			/display:\s*grid;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*18px;/,
			/box-shadow:\s*0\s+1px\s+2px\s+rgba\(0,\s*0,\s*0,\s*0\.04\);/,
		]);
		expectRuleOmitsFrom(consoleStyles, '.pet-ai-service-preset-card', [
			/display:\s*grid;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*12px;/,
			/background:\s*var\(--pet-console-surface\);/,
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

	it('keeps pet-suite delete menus in the suite card action cluster', () => {
		expectRuleContainsFrom(consoleStyles, '.pet-console-suite-menu-trigger', [
			/position:\s*relative;/,
		]);
		expectRuleOmitsFrom(consoleStyles, '.pet-console-suite-menu-trigger', [
			/position:\s*absolute;/,
		]);
		expectRuleContains('.pet-console-suite-menu-wrap', [
			/position:\s*relative;/,
			/display:\s*inline-flex;/,
		]);
		expectRuleContainsFrom(consoleStyles, '.pet-console-suite-menu', [
			/position:\s*absolute;/,
			/top:\s*calc\(100%\s*\+\s*6px\);/,
			/right:\s*0;/,
			/z-index:\s*3;/,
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
		expectRuleOmitsFrom(consoleStyles, '.pet-console-suite-menu-trigger', [
			/width:\s*30px;/,
			/min-height:\s*30px;/,
			/backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
		]);
		expectRuleOmitsFrom(consoleStyles, '.pet-console-suite-menu', [
			/min-width:\s*132px;/,
			/padding:\s*4px;/,
			/border-radius:\s*12px;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/,
		]);
	});

	it('keeps pet-suite switch actions on one line inside suite cards', () => {
		expectRuleContains('.pet-console-suite-card__copy', [
			/flex:\s*1\s+1\s+auto;/,
			/min-width:\s*0;/,
		]);
		expectRuleContains('.pet-console-suite-card .pet-console-button:not(.pet-console-suite-menu-trigger)', [
			/flex:\s*0\s+0\s+auto;/,
			/min-width:\s*112px;/,
			/white-space:\s*nowrap;/,
		]);
		expectNoRule('.pet-console-suite-card .pet-console-button');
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
		expectRuleContains('.pet-action-editor-action-card__preview-stage', [
			/height:\s*250px;/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage.pet-stage', [
			/height:\s*250px;/,
			/min-height:\s*0;/,
		]);
		expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage .pet-card', [
			/min-height:\s*0;/,
		]);
	});

	it('lays out the custom action-group form with a compact preview rail beside parameters', () => {
		expectRuleContains('.pet-action-editor-create-group-page__body', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(200px,\s*260px\)\s+minmax\(0,\s*1fr\);/,
			/align-items:\s*start;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-column', [
			/display:\s*grid;/,
			/gap:\s*10px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__parameters', [
			/display:\s*grid;/,
			/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
			/align-items:\s*stretch;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__name-field', [
			/grid-column:\s*1\s*\/\s*-1;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__name-field .pet-console-field__title', [
			/font-size:\s*16px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__name-field input', [
			/font-size:\s*16px;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__parameters label[for="action-editor-create-group-duration"]', [
			/grid-column:\s*1\s*\/\s*-1;/,
		]);
		expectRuleContains('.pet-action-editor-create-group-page__preview-column .pet-action-editor-action-card__preview-stage', [
			/height:\s*240px;/,
		]);
		expect(styles).toMatch(/@media\s*\(max-width:\s*780px\)\s*{[\s\S]*\.pet-action-editor-create-group-page__parameters\s*{[\s\S]*grid-template-columns:\s*1fr;/);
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

	it('composes runtime sleepy-float through independent frame and image layers', () => {
		const bobLoopSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const bobOnceSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const opacityLoopSelector = '.pet-stage[data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image';
		const opacityOnceSelector = '.pet-stage[data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image';

		expectRuleContains(bobLoopSelector, [
			/animation:\s*pet-action-review-bob-loop\s+2\.8s\s+ease-in-out\s+infinite;/,
		]);
		expectRuleContains(bobOnceSelector, [
			/animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(opacityLoopSelector, [
			/animation:\s*pet-action-review-opacity-loop\s+2\.6s\s+ease-in-out\s+infinite;/,
		]);
		expectRuleContains(opacityOnceSelector, [
			/animation:\s*pet-action-review-opacity-once\s+1s\s+ease-in-out\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
	});

	it('keeps same-frame runtime presets on separate sublayers so current combinations compose', () => {
		const bobOnceSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const freezeOnceSelector = '.pet-stage[data-pet-effect-presets~="freeze-then-release"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-freeze';
		const alertOnceSelector = '.pet-stage[data-pet-effect-presets~="alert-pop"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-alert';

		expectRuleContains(bobOnceSelector, [
			/animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(freezeOnceSelector, [
			/animation:\s*pet-action-review-freeze-once\s+1\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(alertOnceSelector, [
			/animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
		expectNoRule('.pet-stage[data-pet-effect-presets~="freeze-then-release"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
		expectNoRule('.pet-stage[data-pet-effect-presets~="alert-pop"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
	});

	it('maps every runtime preset playback selector to its layer-owned target', () => {
		const cases = [
			{
				preset: 'translate-y-bob',
				target: '.pet-motion-frame-bob',
				loop: /animation:\s*pet-action-review-bob-loop\s+2\.8s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'scale-pulse',
				target: '.pet-motion-scale',
				loop: /animation:\s*pet-action-review-scale-loop\s+2\.2s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'micro-tilt',
				target: '.pet-motion-tilt',
				loop: /animation:\s*pet-action-review-tilt-loop\s+1\.8s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-tilt-once\s+900ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'overshoot-bounce',
				target: '.pet-motion-frame-overshoot',
				loop: /animation:\s*pet-action-review-overshoot-loop\s+1\.8s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'freeze-then-release',
				target: '.pet-motion-frame-freeze',
				loop: /animation:\s*pet-action-review-freeze-loop\s+2\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-freeze-once\s+1\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'peek-hide-reveal',
				target: '.pet-motion-mask',
				loop: /animation:\s*pet-action-review-peek-loop\s+1\.8s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'soft-opacity-breath',
				target: '.pet-image',
				loop: /animation:\s*pet-action-review-opacity-loop\s+2\.6s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-opacity-once\s+1s\s+ease-in-out\s+1\s+both;/,
			},
			{
				preset: 'alert-pop',
				target: '.pet-motion-frame-alert',
				loop: /animation:\s*pet-action-review-alert-loop\s+1\.3s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
			},
		];

		for (const { preset, target, loop, once } of cases) {
			expectRuleContains(`.pet-stage[data-pet-effect-presets~="${preset}"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] ${target}`, [loop]);
			expectRuleContains(`.pet-stage[data-pet-effect-presets~="${preset}"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] ${target}`, [once]);
		}
	});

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

  it('defines a centered safe-area layout contract for the stage and subject frame', () => {
    expect(styles).toMatch(/--pet-safe-inset:\s*72px;/);
    expect(styles).toMatch(/--pet-subject-base-width:\s*min\(calc\(100vw\s*-\s*var\(--pet-safe-inset\)\s*\*\s*2\),\s*320px\);/);
    expect(styles).toMatch(/--pet-subject-base-height:\s*min\(calc\(100vh\s*-\s*var\(--pet-safe-inset\)\s*\*\s*2\),\s*440px\);/);
    expect(styles).toMatch(/--pet-stage-width:\s*calc\(var\(--pet-subject-base-width\)\s*\*\s*var\(--pet-scale\)\);/);
    expect(styles).toMatch(/--pet-stage-height:\s*calc\(var\(--pet-subject-base-height\)\s*\*\s*var\(--pet-scale\)\);/);
    expect(styles).not.toMatch(/--pet-subject-base-width:\s*min\(88vw,\s*320px\);/);
    expect(styles).not.toMatch(/--pet-subject-base-height:\s*min\(92vh,\s*440px\);/);
    expect(styles).toMatch(/\.pet-shell\s*{[^}]*display:\s*grid;[^}]*place-items:\s*center;[^}]*padding:\s*var\(--pet-safe-inset\);[^}]*box-sizing:\s*border-box;/);
    expect(styles).toMatch(/\[data-pet-resize-layout-active="true"\]\s+\.pet-shell\s*{[^}]*align-items:\s*start;[^}]*justify-items:\s*center;/);
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
    expect(styles).toMatch(/\.pet-stage\[data-pet-resize-layout-active="true"\]\s*{[^}]*align-self:\s*start;/);
    expect(styles).toMatch(/\.pet-central-stage\s*{[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
    expect(styles).toMatch(/\.pet-subject-frame\s*{[^}]*position:\s*relative;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).not.toMatch(/\.pet-shell\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-stage\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-shell:has\(\.pet-resize-overlay:not\(\[hidden\]\)\)\s*{[^}]*padding-bottom:\s*72px;/);
  });

	it('anchors the resize overlay and action bar to the centered subject frame', () => {
		expect(styles).toMatch(/\.pet-resize-overlay\s*{[^}]*inset:\s*0;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);[^}]*margin:\s*auto;[^}]*display:\s*grid;[^}]*place-items:\s*center;[^}]*overflow:\s*visible;[^}]*pointer-events:\s*none;/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-visual-geometry-pending="true"\]\s+\.pet-resize-actions\s*{[^}]*pointer-events:\s*none;/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-visual-geometry-unavailable="true"\]\s+\.pet-resize-actions\s*{[^}]*pointer-events:\s*none;/);
		expect(styles).toMatch(/\.pet-resize-actions\s*{[^}]*left:\s*calc\(\(var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\s*\/\s*2\);[^}]*top:\s*calc\(var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-resize-frame-padding\)\s*\+\s*18px\);[^}]*bottom:\s*auto;[^}]*transform:\s*translateX\(-50%\);[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*width:\s*max-content;[^}]*max-width:\s*none;[^}]*gap:\s*2px;[^}]*padding:\s*4px;[^}]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[^}]*border-radius:\s*12px;[^}]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[^}]*box-shadow:\s*var\(--pet-context-menu-shadow\);[^}]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/);
		expect(styles).toMatch(/\.pet-resize-action\s*{[^}]*min-height:\s*28px;[^}]*padding:\s*4px\s+9px;[^}]*border-radius:\s*8px;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*13px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*white-space:\s*nowrap;/);
		expect(styles).toMatch(/\.pet-resize-action:hover\s*{[^}]*background:\s*var\(--pet-context-menu-hover-fill\);[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*border-color:\s*transparent;/);
		expect(styles).toMatch(/\.pet-resize-action:focus-visible\s*{[^}]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.08\);[^}]*border-color:\s*var\(--pet-context-menu-border-strong\);[^}]*box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/);
		expect(styles).toMatch(/\.pet-resize-scale-label\s*{[^}]*position:\s*static;[^}]*min-height:\s*28px;[^}]*transform:\s*none;[^}]*gap:\s*8px;[^}]*padding:\s*4px\s+6px\s+4px\s+9px;[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*13px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*pointer-events:\s*auto;[^}]*cursor:\s*text;/);
		expect(styles).toMatch(/\.pet-resize-scale-label::after\s*{[^}]*content:\s*'\|';[^}]*color:\s*rgba\(15,\s*23,\s*42,\s*0\.28\);/);
		expect(styles).toMatch(/\.pet-resize-scale-label__value\s*{[^}]*display:\s*inline-block;[^}]*min-width:\s*3ch;[^}]*padding:\s*0;[^}]*outline:\s*0;[^}]*text-align:\s*right;/);
		expect(styles).toMatch(/\.pet-resize-scale-label\[data-editing\]\s+\.pet-resize-scale-label__value\s*{[^}]*min-width:\s*4\.25ch;/);
	});

	it('animates the resize frame out from an explicit closing state', () => {
		expect(styles).toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-visual-frame\s*{[^}]*animation:\s*pet-resize-frame-exit\s+200ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/);
		expect(styles).toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-resize-handle\s*{[^}]*animation:\s*pet-resize-handle-exit\s+200ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/);
		expect(styles).toMatch(/@keyframes\s+pet-resize-frame-exit\s*{[\s\S]*opacity:\s*1;[\s\S]*transform:\s*scale\(1\);[\s\S]*opacity:\s*0;[\s\S]*transform:\s*scale\(1\.045\);[\s\S]*}/);
		expect(styles).toMatch(/@keyframes\s+pet-resize-handle-exit\s*{[\s\S]*opacity:\s*1;[\s\S]*transform:\s*scale\(1\);[\s\S]*opacity:\s*0;[\s\S]*transform:\s*scale\(1\.12\);[\s\S]*}/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-visual-frame\s*{[^}]*left:/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-visual-frame\s*{[^}]*top:/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-visual-frame\s*{[^}]*right:/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-resize-exit-closing="true"\]\s+\.pet-visual-frame\s*{[^}]*bottom:/);
	});

  it('renders the resize corners as square bracket handles', () => {
    expect(styles).toMatch(/--pet-resize-corner-stroke:\s*rgba\(255,\s*255,\s*255,\s*0\.94\);/);
    expect(styles).toMatch(/--pet-resize-corner-size:\s*clamp\(24px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*0\.09\),\s*38px\);/);
    expect(styles).toMatch(/--pet-resize-corner-thickness:\s*3px;/);
    expect(styles).toMatch(/\.pet-resize-handle\s*{[^}]*width:\s*var\(--pet-resize-corner-size\);[^}]*height:\s*var\(--pet-resize-corner-size\);[^}]*border:\s*0\s+solid\s+var\(--pet-resize-corner-stroke\);[^}]*border-radius:\s*2px;[^}]*background:\s*transparent;[^}]*filter:\s*[\s\S]*drop-shadow\(0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.68\)\)[\s\S]*drop-shadow\(0\s+1px\s+0\s+rgba\(15,\s*23,\s*42,\s*0\.32\)\)[\s\S]*drop-shadow\(0\s+5px\s+10px\s+rgba\(15,\s*23,\s*42,\s*0\.16\)\);/);
    expect(styles).not.toMatch(/\.pet-resize-handle::before/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-left"\]\s*{[^}]*top:\s*-1px;[^}]*left:\s*-1px;[^}]*border-top-width:\s*var\(--pet-resize-corner-thickness\);[^}]*border-left-width:\s*var\(--pet-resize-corner-thickness\);[^}]*transform-origin:\s*top\s+left;[^}]*cursor:\s*nwse-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-right"\]\s*{[^}]*top:\s*-1px;[^}]*right:\s*-1px;[^}]*border-top-width:\s*var\(--pet-resize-corner-thickness\);[^}]*border-right-width:\s*var\(--pet-resize-corner-thickness\);[^}]*transform-origin:\s*top\s+right;[^}]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-left"\]\s*{[^}]*bottom:\s*-1px;[^}]*left:\s*-1px;[^}]*border-bottom-width:\s*var\(--pet-resize-corner-thickness\);[^}]*border-left-width:\s*var\(--pet-resize-corner-thickness\);[^}]*transform-origin:\s*bottom\s+left;[^}]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-right"\]\s*{[^}]*right:\s*-1px;[^}]*bottom:\s*-1px;[^}]*border-right-width:\s*var\(--pet-resize-corner-thickness\);[^}]*border-bottom-width:\s*var\(--pet-resize-corner-thickness\);[^}]*transform-origin:\s*bottom\s+right;[^}]*cursor:\s*nwse-resize;/);
  });

  it('expands the visual frame outward so it stays centered on the rendered image bounds', () => {
    expect(styles).toMatch(/--pet-resize-frame-padding:\s*10px;/);
    expect(styles).toMatch(/--pet-resize-frame-stroke:\s*rgba\(15,\s*23,\s*42,\s*0\.16\);/);
    expect(styles).toMatch(/--pet-resize-frame-highlight:\s*rgba\(255,\s*255,\s*255,\s*0\.22\);/);
    expect(styles).toMatch(/\.pet-visual-frame\s*{[^}]*position:\s*absolute;[^}]*left:\s*calc\(var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*top:\s*calc\(var\(--pet-visual-top-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-top-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*right:\s*calc\(\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*-\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*bottom:\s*calc\(\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*-\s*var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*box-sizing:\s*border-box;[^}]*border:\s*1px\s+solid\s+var\(--pet-resize-frame-stroke\);[^}]*border-radius:\s*10px;[^}]*box-shadow:\s*[\s\S]*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-resize-frame-highlight\),[\s\S]*0\s+12px\s+32px\s+rgba\(15,\s*23,\s*42,\s*0\.12\),[\s\S]*0\s+2px\s+8px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/);
  });

  it('keeps the resize action bar at a fixed content width without wrapping labels', () => {
    expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-action\s*{[\s\S]*flex:\s*0\s+0\s+auto;[\s\S]*white-space:\s*nowrap;/);
    expect(styles).toMatch(/\.pet-resize-scale-label\s*{[\s\S]*white-space:\s*nowrap;/);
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
      /padding:\s*var\(--pet-ui-shell-main-padding\);/,
      /gap:\s*var\(--pet-ui-shell-main-gap\);/,
      /overflow:\s*auto;/,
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
		expect(styles).toMatch(/\.pet-console-panel--overview\s*{[^}]*flex:\s*1\s+1\s+auto;[^}]*min-height:\s*0;/);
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

  it('styles the chat window as a quiet Apple-like companion surface', () => {
    expectRuleContains('.pet-chat-shell', [
      /--pet-console-bg:\s*var\(--pet-ui-bg\);/,
      /--pet-console-surface:\s*var\(--pet-ui-surface\);/,
      /--pet-console-surface-strong:\s*var\(--pet-ui-surface-strong\);/,
      /--pet-console-border:\s*var\(--pet-ui-border\);/,
      /--pet-console-text:\s*var\(--pet-ui-text\);/,
      /--pet-console-muted:\s*var\(--pet-ui-text-muted\);/,
      /--pet-console-subtle:\s*var\(--pet-ui-text-subtle\);/,
      /--pet-console-accent:\s*var\(--pet-ui-accent\);/,
      /--pet-console-hover:\s*var\(--pet-ui-accent-hover\);/,
      /--pet-console-shadow:\s*var\(--pet-ui-shadow-soft\);/,
      /--pet-chat-sidebar-open-width:\s*var\(--pet-ui-shell-chat-sidebar-open-width\);/,
      /--pet-chat-sidebar-width:\s*var\(--pet-chat-sidebar-open-width\);/,
      /--pet-chat-companion-stage-width:\s*clamp\(260px,\s*24vw,\s*340px\);/,
      /--pet-chat-sidebar-motion:\s*var\(--pet-ui-motion-sidebar\);/,
      /--pet-chat-titlebar-safe-top:\s*var\(--pet-ui-shell-titlebar-safe-top\);/,
      /width:\s*100%;/,
      /height:\s*100%;/,
      /grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)\s+var\(--pet-chat-companion-stage-width\);/,
      /min-height:\s*100%;/,
      /padding:\s*0;/,
      /gap:\s*0;/,
      /overflow:\s*hidden;/,
      /background:\s*var\(--pet-console-bg\);/,
      /color:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"]', [
      /--pet-chat-sidebar-width:\s*var\(--pet-ui-shell-chat-sidebar-collapsed-width\);/,
    ]);
    expectRuleOmits('.pet-chat-shell', [
      /background-image:\s*radial-gradient/,
    ]);
    expectRuleContains('.pet-chat-history', [
      /position:\s*relative;/,
      /width:\s*var\(--pet-chat-sidebar-width\);/,
      /border-right:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-radius:\s*0;/,
      /background:\s*var\(--pet-console-sidebar-bg\);/,
      /box-shadow:\s*none;/,
      /backdrop-filter:\s*none;/,
      /transition:\s*width\s+var\(--pet-chat-sidebar-motion\),\s*border-color\s+var\(--pet-chat-sidebar-motion\),\s*background-color\s+var\(--pet-chat-sidebar-motion\);/,
    ]);
    expectRuleContains('.pet-chat-header', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
      /padding:\s*0;/,
      /border:\s*0;/,
      /border-radius:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-header__avatar', [
      /width:\s*38px;/,
      /height:\s*38px;/,
      /border-radius:\s*999px;/,
      /background:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('.pet-chat-header__summary', [
      /margin:\s*4px\s+0\s+0;/,
      /font-size:\s*13px;/,
      /line-height:\s*1\.35;/,
    ]);
    expectRuleContains('.pet-chat-workspace', [
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
      /gap:\s*18px;/,
      /padding:\s*34px\s+40px\s+28px;/,
      /background:\s*var\(--pet-console-bg\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage', [
      /display:\s*grid;/,
      /align-items:\s*end;/,
      /justify-items:\s*center;/,
      /border-left:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage .pet-stage--embedded', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /min-width:\s*0;/,
      /min-height:\s*420px;/,
      /align-items:\s*end;/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage .pet-subject-frame', [
      /width:\s*min\(100%,\s*var\(--pet-subject-frame-width\)\);/,
      /height:\s*min\(100%,\s*var\(--pet-subject-frame-height\)\);/,
      /min-width:\s*0;/,
      /max-width:\s*100%;/,
    ]);
    expectNoRule('.pet-chat-runtime-status');
    expectNoRule('.pet-chat-runtime-status__detail');
    expectRuleContains('.pet-chat-sidebar__top', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
      /min-height:\s*106px;/,
      /padding:\s*var\(--pet-chat-titlebar-safe-top\)\s+14px\s+12px;/,
    ]);
    expectRuleContains('.pet-chat-sidebar__actions', [
      /display:\s*grid;/,
      /border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-bottom:\s*1px\s+solid\s+var\(--pet-console-border\);/,
    ]);
    expectRuleContains('.pet-chat-history__section', [
      /display:\s*flex;/,
      /flex:\s*1\s+1\s+auto;/,
      /flex-direction:\s*column;/,
      /min-height:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-history__header', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /min-height:\s*18px;/,
      /padding:\s*0\s+8px;/,
    ]);
    expectNoRule('.pet-chat-history__eyebrow');
    expectRuleContains('.pet-chat-history__title', [
      /color:\s*var\(--pet-console-muted\);/,
      /font-size:\s*12px;/,
      /line-height:\s*1\.33;/,
      /font-weight:\s*600;/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-sidebar__action-label,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history__section,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history__search', [
      /visibility:\s*hidden;/,
      /opacity:\s*0;/,
      /transform:\s*translateX\(-8px\);/,
      /pointer-events:\s*none;/,
    ]);
    expect(styles).toMatch(/\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history__section,\s*\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history__search\s*{[\s\S]*?position:\s*absolute;/);
    expectRuleContainsFrom(styles, '.pet-ui-search-input', [
      /min-height:\s*var\(--pet-ui-search-input-min-height,\s*38px\);/,
      /border-radius:\s*var\(--pet-ui-search-input-radius,\s*var\(--pet-ui-radius-control\)\);/,
      /background:\s*var\(--pet-ui-search-input-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*82%,\s*var\(--pet-ui-surface-soft\)\s*18%\)\);/,
    ]);
    expectRuleContains(/}\s*\.pet-chat-history__search-summary/, [
      /padding:\s*0\s+2px;/,
    ]);
    expectRuleContains('.pet-chat-history__item', [
      /position:\s*relative;/,
      /display:\s*block;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-sidebar-row', [
      /grid-template-columns:\s*minmax\(0,\s*1fr\);/,
      /min-height:\s*var\(--pet-ui-sidebar-row-min-height,\s*38px\);/,
      /padding:\s*var\(--pet-ui-sidebar-row-padding,\s*0\s+12px\);/,
      /border-radius:\s*var\(--pet-ui-sidebar-row-radius,\s*var\(--pet-ui-radius-control\)\);/,
      /background:\s*var\(--pet-ui-sidebar-row-bg,\s*transparent\);/,
    ]);
    expectRuleContains('.pet-chat-history__row-copy', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-history__menu', [
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*148px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*88px\)\);/,
      /z-index:\s*48;/,
    ]);
    expectNoRule('.pet-chat-history__menu-trigger');
    expectNoRule('.pet-chat-history__row-side');
    expectNoRule('.pet-chat-history__row-preview');
    expectRuleContains('.pet-chat-history__row-copy strong', [
      /font-size:\s*13px;/,
      /line-height:\s*1\.3;/,
      /font-weight:\s*500;/,
    ]);
    expectRuleContains('.pet-chat-history__row::before', [
      /left:\s*0;/,
      /background:\s*var\(--pet-console-accent\);/,
      /opacity:\s*0;/,
    ]);
    expectNoRule('.pet-chat-context');
    expectNoRule('.pet-chat-suggestions');
    expectNoRule('.pet-chat-suggestion');
    expectNoRule('.pet-chat-suggestion:hover');
    expectRuleContains('.pet-chat-message--user .pet-chat-message__bubble', [
      /background:\s*var\(--pet-console-accent\);/,
      /color:\s*#fff;/,
    ]);
    expectRuleContains('.pet-chat-message__stack', [
      /display:\s*grid;/,
      /gap:\s*6px;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-message--error .pet-chat-message__bubble', [
      /border-color:\s*rgba\(207,\s*45,\s*86,\s*0\.18\);/,
      /background:\s*rgba\(207,\s*45,\s*86,\s*0\.08\);/,
    ]);
    expectRuleContains('.pet-chat-message__content', [
      /display:\s*grid;/,
      /gap:\s*8px;/,
    ]);
    expectRuleContains('.pet-chat-message__content h1,\n.pet-chat-message__content h2,\n.pet-chat-message__content h3,\n.pet-chat-message__content h4,\n.pet-chat-message__content h5,\n.pet-chat-message__content h6', [
      /font-size:\s*1em;/,
      /font-weight:\s*700;/,
    ]);
    expectRuleContains('.pet-chat-message__content a', [
      /color:\s*inherit;/,
      /text-decoration:\s*underline;/,
      /text-underline-offset:\s*3px;/,
    ]);
    expectRuleContains('.pet-chat-message__content table', [
      /display:\s*block;/,
      /max-width:\s*min\(560px,\s*68vw\);/,
      /overflow:\s*auto;/,
    ]);
    expectRuleContains('.pet-chat-message__content th,\n.pet-chat-message__content td', [
      /border:\s*1px\s+solid\s+color-mix\(in srgb,\s*currentColor\s+16%,\s*transparent\);/,
      /vertical-align:\s*top;/,
    ]);
    expectRuleContains('.pet-chat-code-block pre', [
      /max-width:\s*min\(560px,\s*68vw\);/,
      /overflow:\s*auto;/,
      /border-radius:\s*8px;/,
      /background:\s*#1d1d1f;/,
    ]);
    expectRuleContains('.pet-chat-message__actions', [
      /display:\s*inline-flex;/,
      /gap:\s*6px;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-message:hover .pet-chat-message__actions,\n.pet-chat-message:focus-within .pet-chat-message__actions', [
      /opacity:\s*1;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-pill-action', [
      /border-radius:\s*var\(--pet-ui-pill-action-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /font-size:\s*var\(--pet-ui-pill-action-font-size,\s*11px\);/,
      /font-weight:\s*var\(--pet-ui-pill-action-font-weight,\s*600\);/,
    ]);
    expectRuleContains('.pet-chat-message__branches', [
      /display:\s*inline-flex;/,
      /align-items:\s*center;/,
      /gap:\s*6px;/,
      /font-size:\s*11px;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button', [
      /width:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /height:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /border-radius:\s*var\(--pet-ui-branch-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /cursor:\s*pointer;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button:disabled', [
      /cursor:\s*default;/,
      /opacity:\s*0\.38;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-composer-surface', [
      /display:\s*grid;/,
      /border-radius:\s*var\(--pet-ui-composer-surface-radius,\s*24px\);/,
      /backdrop-filter:\s*blur\(18px\)\s+saturate\(140%\);/,
    ]);
    expectNoRule('.pet-chat-composer__surface:focus-within');
    expectRuleContainsFrom(styles, '.pet-ui-borderless-textarea:focus,\n.pet-ui-borderless-textarea:focus-visible', [
      /outline:\s*none;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-icon-button', [
      /width:\s*var\(--pet-ui-icon-button-size,\s*38px\);/,
      /height:\s*var\(--pet-ui-icon-button-size,\s*38px\);/,
      /border-radius:\s*var\(--pet-ui-icon-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__icon-button', [
      /--pet-ui-icon-button-size:\s*36px;/,
      /--pet-ui-icon-button-bg:\s*transparent;/,
      /--pet-ui-icon-button-hover-border:\s*transparent;/,
      /--pet-ui-icon-button-hover-shadow:\s*none;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__icon-button svg', [
      /display:\s*block;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-chip', [
      /--pet-ui-route-chip-max-width:\s*max-content;/,
      /--pet-ui-route-chip-bg:\s*transparent;/,
      /--pet-ui-route-chip-border:\s*transparent;/,
      /--pet-ui-route-chip-hover-border:\s*transparent;/,
      /--pet-ui-route-chip-hover-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-chip[aria-expanded="true"]', [
      /border-color:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-select', [
      /flex:\s*0\s+0\s+auto;/,
    ]);
    expectRuleContainsFrom(styles, /}\s*\.pet-chat-send/, [
      /--pet-ui-icon-button-bg:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
      /--pet-ui-icon-button-color:\s*#fff;/,
      /--pet-ui-icon-button-disabled-bg:\s*var\(--pet-console-surface-strong,\s*var\(--pet-ui-surface-strong\)\);/,
      /--pet-ui-icon-button-disabled-color:\s*var\(--pet-console-subtle,\s*var\(--pet-ui-text-subtle\)\);/,
    ]);
    expectRuleContains('.pet-chat-composer', [
      /min-height:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-composer__toolbar', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
    ]);
    expectNoRule('.pet-chat-composer__status');
    expectNoRule('.pet-chat-composer__status-dot');
    expectNoRule('.pet-chat-composer__mode');
    expectNoRule('.pet-chat-composer__mode-mark');
    expectNoRule('.pet-chat-composer__context');
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(220px,\s*32vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history\s*{[\s\S]*?width:\s*100%;[\s\S]*?max-height:\s*min\(320px,\s*42vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s*{[\s\S]*?min-height:\s*220px;[\s\S]*?border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-sidebar__top\s*{[\s\S]*?min-height:\s*86px;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history__list\s*{[\s\S]*?flex-direction:\s*row;[\s\S]*?overflow-x:\s*auto;[\s\S]*?overflow-y:\s*hidden;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history__item\s*{[\s\S]*?flex:\s*0\s+0\s+min\(228px,\s*76vw\);/);
    expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{[\s\S]*?\.pet-chat-history,[\s\S]*?\.pet-chat-history__search\s*{[\s\S]*?transition-duration:\s*1ms;/);
  });

	it('adds a compact traits detail layout with a live preview and aligned form controls', () => {
		expectRuleContains('.pet-console-traits-detail', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(280px,\s*0\.86fr\)\s+minmax\(420px,\s*1\.14fr\);/,
			/gap:\s*18px;/,
			/align-items:\s*start;/,
		]);
		expectRuleContains('.pet-console-traits-preview', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*18px;/,
			/border-radius:\s*20px;/,
			/background:[\s\S]*var\(--pet-console-surface\);/,
		]);
		expectRuleContains('.pet-console-traits-preview__stage', [
			/min-height:\s*390px;/,
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/overflow:\s*hidden;/,
		]);
		expectRuleContains('.pet-console-traits-preview__pet', [
			/width:\s*min\(74%,\s*250px\);/,
			/aspect-ratio:\s*320\s*\/\s*440;/,
		]);
		expectRuleContains('.pet-console-traits-summary', [
			/display:\s*grid;/,
			/gap:\s*8px;/,
		]);
		expectRuleContains('.pet-console-traits-summary__headline h3', [
			/font-size:\s*26px;/,
			/font-weight:\s*600;/,
		]);
		expectNoRule('.pet-console-traits-summary__preference');
		expectRuleContains('.pet-console-traits-inspector', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*14px;/,
			/border-radius:\s*20px;/,
		]);
		expectRuleContains('.pet-console-traits-inspector__header,\n.pet-console-traits-read__row', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(132px,\s*0\.42fr\)\s+minmax\(0,\s*1fr\);/,
		]);
		expectRuleContains('.pet-console-traits-read', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*10px;/,
		]);
		expectRuleContains('.pet-console-traits-read__value', [
			/white-space:\s*pre-wrap;/,
		]);
		expectRuleContains('.pet-console-traits-form[hidden],\n.pet-console-traits-read[hidden]', [
			/display:\s*none;/,
		]);
		expectRuleContains('.pet-console-traits-form', [
			/display:\s*flex;/,
			/flex-direction:\s*column;/,
			/gap:\s*10px;/,
		]);
		expectRuleContains('.pet-console-field--inline', [
			/display:\s*grid;/,
			/grid-template-columns:\s*minmax\(132px,\s*0\.42fr\)\s+minmax\(0,\s*1fr\);/,
			/padding:\s*14px\s+16px;/,
			/border-radius:\s*14px;/,
		]);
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
		expect(styles).toMatch(/\.pet-ui-text-input,\n\.pet-ui-select\s*\{[^}]*min-height:\s*48px;[^}]*padding:\s*0\s+14px;/);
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
		]);
		expectRuleContains('.pet-console-toast[data-tone="success"]', [
			/border-color:\s*rgba\(0,\s*113,\s*227,\s*0\.18\);/,
		]);
		expect(styles).not.toMatch(/\.pet-playground-action-review[^\n]*data-action-editor-runtime-preview/);
		expect(styles).not.toMatch(/\[data-action-review-preview-stage\][^\n]*pet-action-editor-action-card__/);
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

  it('adds summary-first, section-summary, and advanced-disclosure primitives for the current console markup', () => {
    expectRuleContains('.pet-console-summary-hero', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*10px;/,
      /padding-bottom:\s*8px;/,
    ]);
    expectRuleContains('.pet-console-summary-list', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /gap:\s*8px;/,
      /border-bottom:\s*0;/,
    ]);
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
      /padding:\s*18px\s+20px;/,
      /border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-radius:\s*18px;/,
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
      /background:\s*var\(--pet-ui-button-focus-bg,\s*rgba\(15,\s*23,\s*42,\s*0\.08\)\);/,
      /border-color:\s*var\(--pet-ui-button-focus-border,\s*var\(--pet-ui-border-strong\)\);/,
      /box-shadow:\s*var\(--pet-ui-button-focus-shadow,\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.12\)\);/,
    ]);
    expectRuleContains('.pet-ui-button--primary', [
      /--pet-ui-button-color:\s*#fff;/,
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

	it('adds runtime applied-action selectors on canonical motion layers without leaking playground hooks into the live pet stage', () => {
		expectRuleContains('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-overshoot', [
			/animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-tilt', [
			/animation:\s*pet-action-review-tilt-once\s+900ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="peek-hide-reveal"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-mask', [
			/animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="scale-pulse"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-scale', [
			/animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="peek-hide-reveal"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="scale-pulse"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card:not(.pet-card--flipping) .pet-card__flip-layer');
		expectNoRule('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card:not(.pet-card--flipping)');
		expect(styles).not.toMatch(/\.pet-stage[^\n]*pet-playground-action-review__/);
	});

	it('keeps applied-action compositing hints off the base pet image layer', () => {
		expect(styles).not.toMatch(/\.pet-stage\[data-pet-effect-presets\]\s+\.pet-image\s*{[\s\S]*will-change:/);
		expect(styles).toMatch(/\.pet-stage\[data-pet-effect-presets\]\s+\.pet-motion-scale,[\s\S]*\.pet-stage\[data-pet-effect-presets\]\s+\.pet-motion-mask\s*{[\s\S]*will-change:\s*transform,\s*opacity,\s*filter,\s*clip-path;/);
	});

	it('lets the live peek-once action settle back to a neutral end pose', () => {
		expect(styles).toMatch(/@keyframes\s+pet-action-review-peek-once\s*{[\s\S]*100%\s*{[\s\S]*clip-path:\s*inset\(0\s+0\s+0\s+0\s+round\s+18px\);[\s\S]*transform:\s*translateX\(0\);[\s\S]*}/);
	});

	it('verifies runtime once-action handoff metadata against CSS actionEditor poses', () => {
		expect(runtimeOnceActionPresets.length).toBeGreaterThan(0);

		for (const preset of runtimeOnceActionPresets) {
			const handoff = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].handoff;
			const cssContract = oncePresetCssContracts[preset];

			expect(handoff, `Expected ${preset} to declare semantic handoff metadata`).toBeDefined();
			expect(cssContract, `Expected ${preset} to declare CSS handoff adapter`).toBeDefined();

			if (!handoff || !cssContract) {
				continue;
			}

			const keyframes = getKeyframesThroughNextBlock(cssContract.keyframesName, cssContract.keyframesUntil);

			for (const property of handoff.ownsProperties) {
				const neutralExpectation = cssContract.neutralProperties[property];

				expect(neutralExpectation, `Expected ${preset} CSS adapter to declare neutral ${property}`).toBeDefined();

				if (!neutralExpectation) {
					continue;
				}

				expect(keyframes, `Expected ${preset} to neutralize ${property} at 100%`).toMatch(neutralExpectation);
			}
		}
	});

	it('keeps runtime once-action CSS animation durations within action durations', () => {
		const runtimeOnceActions = PET_ACTION_REVIEW_CANONICAL_ITEMS.filter(
			(item) => item.runtimeRegistered && item.role === 'action-template' && item.playbackType === 'once',
		);

		expect(runtimeOnceActions.length).toBeGreaterThan(0);

		for (const action of runtimeOnceActions) {
			for (const preset of action.effectPresets) {
				const cssContract = oncePresetCssContracts[preset];

				expect(cssContract, `Expected ${action.id}/${preset} to have a CSS duration contract`).toBeDefined();

				if (!cssContract) {
					continue;
				}

				const durationMs = getAnimationDurationMs(cssContract.onceAnimation);

				expect(durationMs).toBe(PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset]);
				expect(durationMs, `Expected ${preset} CSS once animation to fit inside ${action.id} duration`).toBeLessThanOrEqual(action.durationMs);
			}
		}
	});

	it('keeps runtime once actions off image-layer base animation presets', () => {
		for (const preset of UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS) {
			expect(runtimeOnceActionPresets).not.toContain(preset);
		}
	});

	it('lets the live tilt-once action settle back to a neutral end pose', () => {
		const tiltOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-tilt-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-overshoot-loop/,
		);

		expect(tiltOnceKeyframes, 'Expected tilt-once keyframes block').not.toBeNull();
		expect(tiltOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*rotate\(0deg\);[\s\S]*}/);
	});

	it('lets the live alert-once action settle without stacking extra rotation over base sway', () => {
		const alertOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-alert-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-alert-halo/,
		);

		expect(alertOnceKeyframes, 'Expected alert-once keyframes block').not.toBeNull();
		expect(alertOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*rotate:\s*0deg;/);
		expect(alertOnceKeyframes?.[0]).not.toMatch(/100%\s*{[\s\S]*rotate:\s*-1deg;/);
	});

	it('lets freeze-once settle before applied-action cleanup removes the motion layer', () => {
		const freezeOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-freeze-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-peek-loop/,
		);

		expect(freezeOnceKeyframes, 'Expected freeze-once keyframes block').not.toBeNull();
		expect(styles).not.toMatch(/pet-action-review-freeze-once\s+1\.2s\s+steps\(1,\s*end\)/);
		expect(freezeOnceKeyframes?.[0]).toMatch(/82%,\s*100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*filter:\s*saturate\(1\);[\s\S]*}/);
	});

	it('lets the live overshoot-once action settle without stacking extra rotation over base sway', () => {
		const overshootOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-overshoot-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-freeze-loop/,
		);

		expect(overshootOnceKeyframes, 'Expected overshoot-once keyframes block').not.toBeNull();
		expect(overshootOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*rotate:\s*0deg;/);
	});

  it('styles the gallery as a flat tiled library with lightweight overflow actions', () => {
	    expectRuleContains('.pet-gallery-panel__toolbar', [
	      /display:\s*flex;/,
	      /align-items:\s*flex-start;/,
	      /justify-content:\s*space-between;/,
	      /gap:\s*16px;/,
	    ]);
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
	      /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/,
	      /gap:\s*16px;/,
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
	      /--pet-gallery-card-header-safe:\s*36px;/,
	      /--pet-gallery-card-image-scale:\s*1\.12;/,
	      /aspect-ratio:\s*1\s*\/\s*1;/,
	      /overflow:\s*hidden;/,
	      /border-radius:\s*14px;/,
	    ]);
	    expectRuleContains('.pet-gallery-card__preview-button', [
	      /position:\s*absolute;/,
	      /inset:\s*var\(--pet-gallery-card-header-safe\)\s+0\s+0;/,
	      /align-items:\s*flex-end;/,
	      /justify-content:\s*center;/,
	      /padding:\s*0\s+0\s+4px;/,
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
	      /position:\s*absolute;/,
	      /top:\s*4px;/,
	      /right:\s*8px;/,
	    ]);
	    expectRuleContainsFrom(consoleAssetsGalleryStyles, '.pet-gallery-card__menu', [
	      /position:\s*absolute;/,
	      /top:\s*44px;/,
	      /right:\s*8px;/,
	    ]);
	    expectRuleContainsFrom(styles, '.pet-ui-menu-trigger,\n.pet-action-editor-action-card__menu-trigger,\n.pet-gallery-card__menu-trigger,\n.pet-console-suite-menu-trigger', [
	      /width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-width:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /min-height:\s*var\(--pet-ui-menu-trigger-size,\s*30px\);/,
	      /backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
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

	it('prevents WebKit selection and image dragging on the main pet surface', () => {
		expectRuleContains('body', [
			/user-select:\s*none;/,
			/-webkit-user-select:\s*none;/,
		]);
		expect(styles).toMatch(/\.pet-card\s*{[\s\S]*?user-select:\s*none;[\s\S]*?-webkit-user-select:\s*none;[\s\S]*?-webkit-user-drag:\s*none;/);
		expectRuleContains('.pet-image', [
			/user-select:\s*none;/,
			/-webkit-user-select:\s*none;/,
			/-webkit-user-drag:\s*none;/,
		]);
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

  it('keeps the divider calibration surface available from the traits preview menu', () => {
    expectRuleContains('.pet-console-traits-preview__menu-trigger', [
      /position:\s*absolute;/,
      /top:\s*10px;/,
      /right:\s*10px;/,
      /width:\s*38px;/,
      /min-width:\s*38px;/,
      /min-height:\s*36px;/,
      /border-color:\s*transparent;/,
      /box-shadow:\s*none;/,
      /backdrop-filter:\s*blur\(14px\)\s+saturate\(130%\);/,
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
      /border-radius:\s*12px;/,
      /box-shadow:\s*var\(--pet-context-menu-shadow\);/,
    ]);
    expectRuleContains('.pet-console-divider-editor', [
      /position:\s*absolute;/,
      /inset:\s*0;/,
      /display:\s*block;/,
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
      /border-radius:\s*9999px;/,
      /background:\s*rgba\(255,\s*255,\s*255,\s*0\.9\);/,
      /font-size:\s*11px;/,
      /text-transform:\s*uppercase;/,
    ]);
    expectNoRule('.pet-console-divider-readout');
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

  it('styles the actionEditor as flat action cards with right-side quiet tag metadata', () => {
		expectRuleContains('.pet-action-editor-list-controls', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/justify-content:\s*space-between;/,
			/gap:\s*16px;/,
			/padding:\s*12px;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*16px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*82%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__filters', [
			/display:\s*flex;/,
			/flex-wrap:\s*wrap;/,
			/gap:\s*8px;/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__filter[aria-pressed="true"]', [
			/background:\s*var\(--pet-console-surface-strong\);/,
			/color:\s*var\(--pet-console-text\);/,
			/border-color:\s*var\(--pet-console-border-strong\);/,
		]);
		expectRuleContains('.pet-action-editor-list-controls__meta', [
			/display:\s*flex;/,
			/align-items:\s*center;/,
			/gap:\s*12px;/,
			/color:\s*var\(--pet-console-subtle\);/,
			/font-size:\s*12px;/,
		]);
		expectRuleContains('.pet-action-editor-pagination', [
			/display:\s*inline-flex;/,
			/align-items:\s*center;/,
			/gap:\s*8px;/,
		]);
		expectRuleContains('.pet-action-editor-pagination__status', [
			/font-family:\s*var\(--pet-console-font-mono\);/,
			/font-size:\s*12px;/,
			/letter-spacing:\s*0\.06em;/,
		]);
		expectRuleContains('.pet-action-editor-action-card[hidden]', [
			/display:\s*none;/,
		]);
    expectRuleContains('.pet-action-editor-action-card-list', [
      /display:\s*grid;/,
      /gap:\s*16px;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-surface-card', [
      /display:\s*grid;/,
      /padding:\s*var\(--pet-ui-card-padding,\s*18px\);/,
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /border-radius:\s*var\(--pet-ui-card-radius,\s*var\(--pet-ui-radius-panel\)\);/,
      /background:\s*var\(--pet-ui-surface\);/,
    ]);
    expectRuleContainsFrom(actionEditorStyles, '.pet-action-editor-action-card', [
      /--pet-ui-card-gap:\s*14px;/,
    ]);
    expectRuleOmits('.pet-action-editor-action-card', [
      /box-shadow:\s*0\s+1px\s+2px\s+rgba\(0,\s*0,\s*0,\s*0\.04\);/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__header', [
      /display:\s*grid;/,
      /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
      /gap:\s*16px;/,
      /align-items:\s*start;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__meta-stack', [
      /display:\s*flex;/,
      /flex-direction:\s*column;/,
      /align-items:\s*flex-end;/,
      /gap:\s*8px;/,
      /min-width:\s*max-content;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__tag-row', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /flex-wrap:\s*wrap;/,
      /gap:\s*8px;/,
      /justify-content:\s*flex-end;/,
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
	    expectRuleContainsFrom(styles, '.pet-action-editor-action-card__tag-row .pet-ui-tag[data-action-editor-trigger-tag]', [
	      /--pet-ui-tag-bg:\s*color-mix\(in srgb,\s*var\(--pet-console-accent,\s*var\(--pet-ui-accent\)\)\s+12%,\s*var\(--pet-console-surface-strong,\s*var\(--pet-ui-surface-strong\)\)\);/,
	      /--pet-ui-tag-color:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
	      /--pet-ui-tag-letter-spacing:\s*0;/,
	      /--pet-ui-tag-text-transform:\s*none;/,
	    ]);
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
      /border-color:\s*rgba\(255,\s*255,\s*255,\s*0\.72\);/,
      /background:\s*rgba\(255,\s*255,\s*255,\s*0\.86\);/,
      /color:\s*var\(--pet-console-text\);/,
      /box-shadow:\s*0\s+8px\s+18px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/,
      /backdrop-filter:\s*blur\(18px\)\s+saturate\(150%\);/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > [data-action-editor-choose-library]', [
      /background:\s*rgba\(255,\s*255,\s*255,\s*0\.96\);/,
      /color:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('[data-action-editor-preview-actions] > [data-action="reset-action-editor-asset"]', [
      /background:\s*rgba\(255,\s*255,\s*255,\s*0\.78\);/,
      /color:\s*var\(--pet-console-muted\);/,
    ]);
    expectNoRule('.pet-action-editor-action-card__preview-shell:focus-within .pet-action-editor-action-card__preview-actions');
    expectRuleContains('.pet-action-editor-action-card__preview-shell:hover .pet-action-editor-action-card__preview-actions,\n.pet-action-editor-action-card__preview-shell:has(:focus-visible) .pet-action-editor-action-card__preview-actions', [
      /opacity:\s*1;/,
      /pointer-events:\s*auto;/,
      /transform:\s*translateY\(0\);/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__preview-stage', [
      /height:\s*250px;/,
      /min-height:\s*0;/,
      /display:\s*grid;/,
      /place-items:\s*center;/,
    ]);
    expectRuleContains('.pet-action-editor-action-card__runtime-preview-stage.pet-stage', [
      /width:\s*100%;/,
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
      /filter:\s*drop-shadow\(0\s+16px\s+22px\s+rgba\(15,\s*23,\s*42,\s*0\.1\)\);/,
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
    expectRuleContains('.pet-action-editor-action-card__toolbar', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /flex-wrap:\s*wrap;/,
      /gap:\s*8px;/,
    ]);
    expectNoRule('.pet-action-editor-action-card__hint');
	    expectRuleContains('.pet-action-editor-action-card__field-grid', [
	      /display:\s*grid;/,
	      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
	      /gap:\s*16px;/,
	    ]);
		    expectRuleContains('.pet-action-editor-action-card__trigger-rules', [
		      /display:\s*flex;/,
		      /flex-direction:\s*column;/,
		      /gap:\s*10px;/,
		    ]);
		    expectRuleContains('.pet-action-editor-action-card__trigger-rule', [
		      /display:\s*grid;/,
		      /grid-template-columns:\s*minmax\(0,\s*0\.82fr\)\s+minmax\(0,\s*1fr\);/,
		      /align-items:\s*center;/,
		      /gap:\s*10px;/,
		    ]);
		    expectRuleContains('.pet-action-editor-action-card__trigger-fixed-target', [
		      /min-height:\s*38px;/,
		      /display:\s*flex;/,
		      /align-items:\s*center;/,
		      /border-radius:\s*10px;/,
		    ]);
    expectRuleContains('.pet-console-asset-card__preview-wrap', [
      /padding:\s*12px;/,
    ]);
    expectRuleContains('.pet-console-asset-card__preview', [
      /height:\s*136px;/,
      /object-position:\s*center\s+bottom;/,
    ]);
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
			/border-color:\s*var\(--pet-context-menu-border-strong\);/,
			/box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/,
			/outline:\s*none;/,
		]);
		expectNoRule('.pet-action-editor-action-card__preview-trigger:hover .pet-action-editor-action-card__preview-overlay,\n.pet-action-editor-action-card__preview-trigger:focus-visible .pet-action-editor-action-card__preview-overlay');
		expectNoRule('.pet-action-editor-action-card__preview-stage .pet-playground-action-review__preview-frame');
		expectRuleContains('.pet-action-editor-action-card__select', [
			/width:\s*100%;/,
			/min-height:\s*38px;/,
			/padding:\s*0\s+12px;/,
			/border:\s*1px\s+solid\s+var\(--pet-console-border\);/,
			/border-radius:\s*10px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-console-surface\)\s*88%,\s*transparent\);/,
			/color:\s*var\(--pet-console-text\);/,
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
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*88%,\s*transparent\);/,
			/color:\s*var\(--pet-console-accent\);/,
		]);
		expectNoRule('.pet-action-editor-picker-page__back svg');
		expectRuleContains('[data-action-editor-picker]', [
			/display:\s*grid;/,
			/gap:\s*20px;/,
			/padding:\s*16px;/,
			/border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);/,
			/border-radius:\s*24px;/,
			/background:\s*[\s\S]*var\(--pet-context-menu-fill\);/,
			/backdrop-filter:\s*blur\(24px\)\s+saturate\(160%\);/,
		]);
		expect(styles).not.toMatch(/\[data-action-editor-picker-preview\]\s*\{/);
		expectRuleContains('.pet-action-editor-picker .pet-console-field', [
			/display:\s*flex;/,
			/flex-direction:\s*row;/,
			/align-items:\s*center;/,
			/gap:\s*10px;/,
			/width:\s*100%;/,
			/box-sizing:\s*border-box;/,
			/min-height:\s*44px;/,
			/padding:\s*0\s+14px;/,
			/border-radius:\s*14px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*90%,\s*transparent\);/,
		]);
		expectRuleContains('.pet-action-editor-picker__search-icon', [
			/flex:\s*0\s+0\s+auto;/,
			/width:\s*18px;/,
			/height:\s*18px;/,
			/color:\s*var\(--pet-console-subtle\);/,
		]);
		expectRuleContains('.pet-action-editor-picker [data-action-editor-picker-search]', [
			/flex:\s*1\s+1\s+auto;/,
			/min-width:\s*0;/,
			/min-height:\s*24px;/,
			/appearance:\s*none;/,
			/-webkit-appearance:\s*none;/,
			/padding:\s*0;/,
			/border:\s*0;/,
			/background:\s*transparent;/,
		]);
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
			/border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);/,
			/border-radius:\s*18px;/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*88%,\s*transparent\);/,
			/font-family:\s*var\(--pet-console-font-display\);/,
			/font-size:\s*13px;/,
			/font-weight:\s*500;/,
			/line-height:\s*1\.2;/,
			/cursor:\s*pointer;/,
			/backdrop-filter:\s*blur\(16px\)\s+saturate\(140%\);/,
		]);
		expectRuleContains('[data-action-editor-picker-item-current="true"]', [
			/border-color:\s*var\(--pet-context-menu-border-strong\);/,
			/background:\s*color-mix\(in srgb,\s*var\(--pet-context-menu-fill\)\s*96%,\s*var\(--pet-context-menu-hover-fill\)\);/,
			/box-shadow:\s*0\s+12px\s+28px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/,
		]);
			expectRuleContains('[data-action-editor-picker-item-applied="true"]', [
			/border-color:\s*rgba\(0,\s*113,\s*227,\s*0\.16\);/,
			/box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+rgba\(0,\s*113,\s*227,\s*0\.08\);/,
		]);
		expect(styles).not.toMatch(/\.pet-console-button[^{]*\[data-action-editor-picker-item\]\s*{/);
		expect(styles).not.toMatch(/\.pet-console-button--ghost[^{]*\[data-action-editor-picker-item\]\s*{/);
		expect(styles).toMatch(/\[data-action-editor-picker-item\]:hover,\s*\[data-action-editor-picker-item\]:focus-visible\s*\{[\s\S]*border-color:\s*var\(--pet-context-menu-border-strong\);[\s\S]*outline:\s*none;/);
	});

  it('uses a dedicated flip layer with transient card classes instead of mode-tied rotation', () => {
    expect(styles).toMatch(/\.pet-card--front-visible\s*{[\s\S]*--pet-card-flip-rotation:\s*0deg;/);
    expect(styles).toMatch(/\.pet-card--back-visible\s*{[\s\S]*--pet-card-flip-rotation:\s*180deg;/);
    expect(styles).toMatch(/\.pet-card__flip-layer\s*{[\s\S]*position:\s*relative;[\s\S]*width:\s*100%;[\s\S]*height:\s*100%;[\s\S]*transform-style:\s*preserve-3d;[\s\S]*transition:\s*transform\s+680ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\);/);
    expect(styles).toMatch(/\.pet-card__flip-layer\s*{[\s\S]*transform:\s*rotateY\(var\(--pet-card-flip-rotation,\s*0deg\)\);/);
    expect(styles).not.toMatch(/\.pet--working\s+\.pet-card__flip-layer\s*{[\s\S]*transform:\s*rotateY\(180deg\);/);
    expect(styles).not.toMatch(/\.pet--working\s+\.pet-card\s*{[\s\S]*transform:\s*rotateY\(180deg\);/);
  });

  it('keeps the front and back faces on the shared flip layer for every material switch', () => {
    expect(styles).toMatch(/\.pet-card__face\s*{[^}]*position:\s*absolute;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;[^}]*backface-visibility:\s*hidden;/);
    expect(styles).toMatch(/\.pet-card__face--idle\s*{[\s\S]*z-index:\s*2;/);
    expect(styles).toMatch(/\.pet-card__face--working\s*{[\s\S]*z-index:\s*1;/);
    expect(styles).toMatch(/\.pet-card__face--back\s*{[\s\S]*transform:\s*rotateY\(180deg\);/);
    expect(styles).toMatch(/\.pet-image\s*{[^}]*object-position:\s*center;[^}]*transform-origin:\s*center;/);
    expect(styles).not.toMatch(/\.pet-card__face\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-image\s*{[^}]*object-position:\s*center\s+bottom;/);
    expect(styles).not.toMatch(/\.pet-image\s*{[^}]*transform-origin:\s*center\s+bottom;/);
    expect(styles).not.toMatch(/\.pet-card__face--hidden\s*{/);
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
