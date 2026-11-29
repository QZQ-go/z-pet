import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import {
	type PetActionEffectPreset,
} from './runtime/pet-motion-contract';
import { getBuiltInPetActionTemplateEntries } from './runtime/pet-action-template-registry';
import { readStylesheet } from './stylesheet-test-helper';

export const styles = readStylesheet(new URL('./styles.css', import.meta.url));
export const stylesEntrypoint = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
export const appShellStyles = readFileSync(new URL('./styles/app-shell.css', import.meta.url), 'utf8');
export const uiPrimitivesStyles = readFileSync(new URL('./styles/ui-primitives.css', import.meta.url), 'utf8');
export const uiPrimitiveAdaptersStyles = readFileSync(new URL('./styles/ui-primitive-adapters.css', import.meta.url), 'utf8');
export const consoleStyles = readFileSync(new URL('./styles/console.css', import.meta.url), 'utf8');
export const consoleAiSettingsStyles = readFileSync(new URL('./styles/console-ai-settings.css', import.meta.url), 'utf8');
export const consoleControlsStyles = readFileSync(new URL('./styles/console-controls.css', import.meta.url), 'utf8');
export const consoleDividerStyles = readFileSync(new URL('./styles/console-divider.css', import.meta.url), 'utf8');
export const consoleAssistantSkillsStyles = readFileSync(new URL('./styles/console-assistant-skills.css', import.meta.url), 'utf8');
export const consoleTraitsStyles = readFileSync(new URL('./styles/console-traits.css', import.meta.url), 'utf8');
export const consoleSuiteStyles = readFileSync(new URL('./styles/console-suite.css', import.meta.url), 'utf8');
export const consoleResponsiveStyles = readFileSync(new URL('./styles/console-responsive.css', import.meta.url), 'utf8');
export const consoleAssetsGalleryStyles = readFileSync(new URL('./styles/console-assets-gallery.css', import.meta.url), 'utf8');
export const actionEditorStyles = [
	'./styles/action-editor.css',
	'./styles/action-editor-card.css',
	'./styles/action-editor-picker-page.css',
	'./styles/action-editor-create-group.css',
	'./styles/action-editor-picker.css',
	'./styles/action-editor-material-pool.css',
]
	.map((stylePath) => readFileSync(new URL(stylePath, import.meta.url), 'utf8'))
	.join('\n');
export const playgroundStyles = readFileSync(new URL('./styles/playground.css', import.meta.url), 'utf8');
export const labStyles = readFileSync(new URL('./styles/lab.css', import.meta.url), 'utf8');
export const playgroundUiGovernanceStyles = readFileSync(new URL('./styles/playground-ui-governance.css', import.meta.url), 'utf8');
export const chatStyles = readFileSync(new URL('./styles/chat.css', import.meta.url), 'utf8');
export const chatAssistantStyles = readFileSync(new URL('./styles/chat-assistant.css', import.meta.url), 'utf8');
export const chatStoryStyles = readFileSync(new URL('./styles/chat-story.css', import.meta.url), 'utf8');
export const windowChromeStyles = readFileSync(new URL('./styles/window-chrome.css', import.meta.url), 'utf8');
export const petReplyBubbleStyles = readFileSync(new URL('./styles/pet-reply-bubble.css', import.meta.url), 'utf8');
export const speechBubbleStyles = readFileSync(new URL('./styles/pet-speech-bubble.css', import.meta.url), 'utf8');
export const responsiveStyles = readFileSync(new URL('./styles/responsive.css', import.meta.url), 'utf8');

export const runtimeOnceActionPresets = Array.from(new Set(
	getBuiltInPetActionTemplateEntries()
		.filter((entry) => entry.runtimeRegistered && entry.definition.motion.playbackType === 'once')
		.flatMap((entry) => entry.definition.motion.effectPresets),
));

export const oncePresetCssContracts: Partial<Record<PetActionEffectPreset, {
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

export function getRuleBlock(selector: string | RegExp): string {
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

export function getRuleBlockFrom(source: string, selector: string | RegExp): string {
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

export function expectRuleContainsFrom(source: string, selector: string | RegExp, declarations: RegExp[]): void {
	const block = getRuleBlockFrom(source, selector);

	for (const declaration of declarations) {
	  expect(block).toMatch(declaration);
	}
}

export function expectRuleOmitsFrom(source: string, selector: string | RegExp, declarations: RegExp[]): void {
	const block = getRuleBlockFrom(source, selector);

	for (const declaration of declarations) {
	  expect(block).not.toMatch(declaration);
	}
}

export function expectNoRuleIn(source: string, selector: string | RegExp): void {
	const selectorSource = selector instanceof RegExp ? selector.source : escapeRegex(selector);
	const flags = selector instanceof RegExp ? selector.flags : '';

	expect(source).not.toMatch(new RegExp(`${selectorSource}\\s*\\{`, flags));
}

export function expectRuleContains(selector: string | RegExp, declarations: RegExp[]): void {
	const block = getRuleBlock(selector);

	for (const declaration of declarations) {
	  expect(block).toMatch(declaration);
	}
}

export function expectRuleOmits(selector: string | RegExp, declarations: RegExp[]): void {
	const block = getRuleBlock(selector);

	for (const declaration of declarations) {
	  expect(block).not.toMatch(declaration);
	}
}

export function expectNoRule(selector: string | RegExp): void {
	const selectorSource = selector instanceof RegExp ? selector.source : escapeRegex(selector);
	const flags = selector instanceof RegExp ? selector.flags : '';

	expect(styles).not.toMatch(new RegExp(`${selectorSource}\\s*\\{`, flags));
}

export function getKeyframesThroughNextBlock(keyframesName: string, nextKeyframesName: string): string {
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

export function getAnimationDurationMs(animationPattern: RegExp): number {
	const match = styles.match(animationPattern);

	expect(match, `Expected CSS animation matching ${animationPattern}`).not.toBeNull();

	const durationMatch = match?.[0].match(/animation:\s*\S+\s+(\d+(?:\.\d+)?m?s)\s+/);

	expect(durationMatch, `Expected CSS animation duration in ${match?.[0] ?? ''}`).not.toBeNull();

	return parseCssDurationMs(durationMatch?.[1] ?? '0ms');
}
