import { describe, expect, it } from 'vitest';
import {
	styles,
	expectRuleContains,
	expectNoRule,
} from './styles-contract-test-helper';

describe('pet surface styles contract', () => {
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
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*width:\s*var\(--pet-resize-canvas-frame-width,\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\);[^}]*height:\s*var\(--pet-resize-canvas-frame-height,\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\);/);
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*display:\s*grid;[^}]*place-items:\s*end\s+center;/);
    expect(styles).toMatch(/\.pet-stage\[data-pet-resize-layout-active="true"\]\s*{[^}]*align-self:\s*start;/);
    expect(styles).toMatch(/\.pet-central-stage\s*{[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
    expect(styles).toMatch(/\.pet-subject-frame\s*{[^}]*position:\s*relative;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).not.toMatch(/\.pet-shell\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-stage\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-shell:has\(\.pet-resize-overlay:not\(\[hidden\]\)\)\s*{[^}]*padding-bottom:\s*72px;/);
  });

  it('enables the 3D perspective stage only while a flip is in flight', () => {
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*perspective:\s*none;/);
    expect(styles).toMatch(/\.pet-stage:has\(\.pet-card--flipping\)\s*{[^}]*perspective:\s*1200px;/);
    expect(styles).not.toMatch(/\.pet-stage\[data-os="windows"\]:not\(:has\(\.pet-card--flipping\)\)/);
  });

	it('reserves reduced visual effects for the explicit low power profile only', () => {
		expectRuleContains(
			'.pet-stage[data-pet-performance-power-mode="low-power"][data-pet-visual-effects="reduced"] .pet-settings-panel',
			[
				/box-shadow:\s*0\s+8px\s+18px\s+rgba\(15,\s*23,\s*42,\s*0\.1\);/,
				/backdrop-filter:\s*blur\(6px\)\s+saturate\(110%\);/,
				/-webkit-backdrop-filter:\s*blur\(6px\)\s+saturate\(110%\);/,
			],
		);
		expect(styles).not.toMatch(/\.pet-stage\[data-os="windows"\]\s+\.pet-settings-panel\s*{[^}]*backdrop-filter:\s*blur\(6px\)/);
	});

	it('anchors the resize overlay and action bar to the centered subject frame', () => {
		expect(styles).toMatch(/\.pet-resize-overlay\s*{[^}]*inset:\s*0;[^}]*width:\s*var\(--pet-resize-canvas-frame-width,\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\);[^}]*height:\s*var\(--pet-resize-canvas-frame-height,\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\);[^}]*margin:\s*auto;[^}]*display:\s*grid;[^}]*place-items:\s*end\s+center;[^}]*overflow:\s*visible;[^}]*pointer-events:\s*none;/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-visual-geometry-pending="true"\]\s+\.pet-resize-actions\s*{[^}]*pointer-events:\s*none;/);
		expect(styles).not.toMatch(/\.pet-resize-overlay\[data-visual-geometry-unavailable="true"\]\s+\.pet-resize-actions\s*{[^}]*pointer-events:\s*none;/);
		expect(styles).toMatch(/\.pet-resize-actions\s*{[^}]*position:\s*absolute;[^}]*left:\s*calc\(var\(--pet-resize-preview-offset-x,\s*0px\)\s*\+\s*\(var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\s*\/\s*2\);[^}]*top:\s*calc\(var\(--pet-resize-preview-anchor-offset-y,\s*0px\)\s*\+\s*var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-resize-frame-padding\)\s*\+\s*18px\);[^}]*bottom:\s*auto;[^}]*transform:\s*translateX\(-50%\);[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*width:\s*max-content;[^}]*max-width:\s*calc\(100%\s*-\s*16px\);[^}]*gap:\s*2px;[^}]*padding:\s*4px;[^}]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[^}]*border-radius:\s*8px;[^}]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[^}]*box-shadow:\s*var\(--pet-context-menu-shadow\);[^}]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);[^}]*pointer-events:\s*auto;/);
		expect(styles).toMatch(/\.pet-resize-action\s*{[^}]*min-height:\s*24px;[^}]*padding:\s*3px\s+7px;[^}]*border-radius:\s*7px;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*12px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*white-space:\s*nowrap;/);
		expect(styles).toMatch(/\.pet-resize-action:hover\s*{[^}]*background:\s*var\(--pet-context-menu-hover-fill\);[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*border-color:\s*transparent;/);
		expect(styles).toMatch(/\.pet-resize-action:focus-visible\s*{[^}]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.08\);[^}]*border-color:\s*var\(--pet-context-menu-border-strong\);[^}]*box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/);
		expect(styles).toMatch(/\.pet-resize-scale-label\s*{[^}]*position:\s*static;[^}]*min-height:\s*24px;[^}]*transform:\s*none;[^}]*gap:\s*6px;[^}]*padding:\s*3px\s+5px\s+3px\s+7px;[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*12px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*pointer-events:\s*auto;[^}]*cursor:\s*text;/);
		expect(styles).toMatch(/\.pet-resize-scale-label::after\s*{[^}]*content:\s*'\|';[^}]*color:\s*rgba\(15,\s*23,\s*42,\s*0\.28\);/);
		expect(styles).toMatch(/\.pet-resize-scale-label__value\s*{[^}]*display:\s*inline-block;[^}]*min-width:\s*2\.75ch;[^}]*padding:\s*0;[^}]*outline:\s*0;[^}]*text-align:\s*right;/);
		expect(styles).toMatch(/\.pet-resize-scale-label\[data-editing\]\s+\.pet-resize-scale-label__value\s*{[^}]*min-width:\s*4ch;/);
		expect(styles).toMatch(/\.pet-resize-hit-test-debug\s*{[^}]*position:\s*absolute;[^}]*pointer-events:\s*none;/);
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
    expect(styles).toMatch(/\.pet-visual-frame\s*{[^}]*position:\s*absolute;[^}]*left:\s*calc\(var\(--pet-resize-preview-offset-x,\s*0px\)\s*\+\s*var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*top:\s*calc\(var\(--pet-resize-preview-anchor-offset-y,\s*0px\)\s*\+\s*var\(--pet-visual-top-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-top-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*right:\s*calc\(\(var\(--pet-resize-canvas-frame-width,\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\)\s*-\s*\(var\(--pet-resize-preview-offset-x,\s*0px\)\s*\+\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*bottom:\s*calc\(\(var\(--pet-resize-canvas-frame-height,\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\)\s*-\s*\(var\(--pet-resize-preview-anchor-offset-y,\s*0px\)\s*\+\s*var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*box-sizing:\s*border-box;[^}]*border:\s*1px\s+solid\s+var\(--pet-resize-frame-stroke\);[^}]*border-radius:\s*10px;[^}]*box-shadow:\s*[\s\S]*inset\s+0\s+0\s+0\s+1px\s+var\(--pet-resize-frame-highlight\),[\s\S]*0\s+12px\s+32px\s+rgba\(15,\s*23,\s*42,\s*0\.12\),[\s\S]*0\s+2px\s+8px\s+rgba\(15,\s*23,\s*42,\s*0\.08\);/);
  });

	it('keeps the resize action bar at a fixed content width without wrapping labels', () => {
    expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*calc\(100%\s*-\s*16px\);/);
    expect(styles).toMatch(/\.pet-resize-editor-controls\s*{[\s\S]*width:\s*fit-content;[\s\S]*max-width:\s*calc\(100%\s*-\s*24px\);[\s\S]*gap:\s*5px;[\s\S]*padding:\s*7px\s+8px\s+6px;[\s\S]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[\s\S]*border-radius:\s*8px;[\s\S]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[\s\S]*box-shadow:\s*var\(--pet-context-menu-shadow\);[\s\S]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/);
    expect(styles).toMatch(/\.pet-resize-editor-slider\s*{[\s\S]*width:\s*min\(190px,\s*100%\);[\s\S]*align-self:\s*center;[\s\S]*min-width:\s*0;[\s\S]*height:\s*18px;/);
    expect(styles).toMatch(/\.pet-resize-editor-toolbar\s*{[\s\S]*position:\s*static;[\s\S]*display:\s*flex;[\s\S]*align-items:\s*center;[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*100%;[\s\S]*gap:\s*2px;[\s\S]*padding:\s*0;[\s\S]*border:\s*0;[\s\S]*background:\s*transparent;[\s\S]*box-shadow:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-action\s*{[\s\S]*flex:\s*0\s+0\s+auto;[\s\S]*white-space:\s*nowrap;/);
    expect(styles).toMatch(/\.pet-resize-scale-label\s*{[\s\S]*white-space:\s*nowrap;/);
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

	it('drives base idle motion through the runtime idle driver instead of image-level infinite CSS', () => {
		expect(styles).not.toMatch(/\.pet-image\s*{[^}]*animation:\s*pet-breathe[^}]*pet-sway[^}]*infinite;/);
		expectRuleContains('.pet-stage[data-pet-idle-motion="active"]:not([data-pet-effect-presets]) .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame', [
			/transform:\s*var\(--pet-idle-transform,\s*translateY\(0\)\s+rotate\(0deg\)\s+scale\(1\)\);/,
		]);
		expectNoRule('.pet-stage[data-pet-idle-motion="active"]:not([data-pet-effect-presets]) .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-scale');
	});
});
