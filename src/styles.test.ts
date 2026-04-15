import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('styles', () => {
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
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
    expect(styles).toMatch(/\.pet-central-stage\s*{[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
    expect(styles).toMatch(/\.pet-subject-frame\s*{[^}]*position:\s*relative;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).not.toMatch(/\.pet-shell\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-stage\s*{[^}]*align-items:\s*flex-end;/);
    expect(styles).not.toMatch(/\.pet-shell:has\(\.pet-resize-overlay:not\(\[hidden\]\)\)\s*{[^}]*padding-bottom:\s*72px;/);
  });

  it('anchors the resize overlay and action bar to the centered subject frame', () => {
    expect(styles).toMatch(/\.pet-resize-overlay\s*{[^}]*inset:\s*0;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);[^}]*margin:\s*auto;[^}]*display:\s*grid;[^}]*place-items:\s*center;[^}]*overflow:\s*visible;[^}]*pointer-events:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-overlay\[data-visual-geometry-pending="true"\]\s+\.pet-visual-frame,\s*\.pet-resize-overlay\[data-visual-geometry-pending="true"\]\s+\.pet-resize-actions\s*{[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-actions\s*{[^}]*left:\s*calc\(\(var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\s*\/\s*2\);[^}]*top:\s*calc\(var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\s*\+\s*var\(--pet-resize-frame-padding\)\s*\+\s*18px\);[^}]*bottom:\s*auto;[^}]*transform:\s*translateX\(-50%\);[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*width:\s*max-content;[^}]*max-width:\s*none;[^}]*gap:\s*2px;[^}]*padding:\s*4px;[^}]*border:\s*1px\s+solid\s+var\(--pet-context-menu-border\);[^}]*border-radius:\s*12px;[^}]*background:\s*[\s\S]*var\(--pet-context-menu-fill\);[^}]*box-shadow:\s*var\(--pet-context-menu-shadow\);[^}]*backdrop-filter:\s*blur\(16px\)\s+saturate\(135%\);/);
  expect(styles).toMatch(/\.pet-resize-action\s*{[^}]*min-height:\s*28px;[^}]*padding:\s*4px\s+9px;[^}]*border-radius:\s*8px;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*13px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*white-space:\s*nowrap;/);
    expect(styles).toMatch(/\.pet-resize-action:hover\s*{[^}]*background:\s*var\(--pet-context-menu-hover-fill\);[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*border-color:\s*transparent;/);
    expect(styles).toMatch(/\.pet-resize-action:focus-visible\s*{[^}]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.08\);[^}]*border-color:\s*var\(--pet-context-menu-border-strong\);[^}]*box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(15,\s*23,\s*42,\s*0\.12\);/);
    expect(styles).toMatch(/\.pet-resize-scale-label\s*{[^}]*position:\s*static;[^}]*min-height:\s*28px;[^}]*transform:\s*none;[^}]*gap:\s*8px;[^}]*padding:\s*4px\s+6px\s+4px\s+9px;[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*color:\s*var\(--pet-context-menu-text\);[^}]*font-size:\s*13px;[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.2;[^}]*letter-spacing:\s*0;[^}]*pointer-events:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-scale-label::after\s*{[^}]*content:\s*'\|';[^}]*color:\s*rgba\(15,\s*23,\s*42,\s*0\.28\);/);
  });

  it('softens the corner resize handles to match the rounded frame', () => {
    expect(styles).toMatch(/\.pet-resize-handle\s*{[^}]*width:\s*14px;[^}]*height:\s*14px;[^}]*border:\s*1px\s+solid\s+rgba\(104,\s*81,\s*61,\s*0\.22\);[^}]*border-radius:\s*999px;/);
    expect(styles).toMatch(/\.pet-resize-handle\s*{[^}]*background:\s*[^;]*linear-gradient\(180deg,\s*rgba\(255,\s*255,\s*255,\s*0\.96\),\s*rgba\(235,\s*234,\s*229,\s*0\.92\)\);/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-left"\]\s*{[^}]*top:\s*-7px;[^}]*left:\s*-7px;[^}]*cursor:\s*nwse-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-right"\]\s*{[^}]*top:\s*-7px;[^}]*right:\s*-7px;[^}]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-left"\]\s*{[^}]*bottom:\s*-7px;[^}]*left:\s*-7px;[^}]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-right"\]\s*{[^}]*right:\s*-7px;[^}]*bottom:\s*-7px;[^}]*cursor:\s*nwse-resize;/);
  });

  it('expands the visual frame outward so it stays centered on the rendered image bounds', () => {
    expect(styles).toMatch(/--pet-resize-frame-padding:\s*10px;/);
    expect(styles).toMatch(/\.pet-visual-frame\s*{[^}]*position:\s*absolute;[^}]*left:\s*calc\(var\(--pet-visual-left-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-left-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*top:\s*calc\(var\(--pet-visual-top-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-top-ratio,[^)]+\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*right:\s*calc\(\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*-\s*var\(--pet-visual-right-px,\s*calc\(var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\)\s*\*\s*var\(--pet-visual-right-ratio,[^)]+\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*bottom:\s*calc\(\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*-\s*var\(--pet-visual-bottom-px,\s*calc\(var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\)\s*\*\s*var\(--pet-visual-bottom-ratio,[^)]+\)\)\)\)\s*-\s*var\(--pet-resize-frame-padding\)\);[^}]*border-radius:\s*20px;/);
    expect(styles).toMatch(/\.pet-visual-frame\s*{[^}]*box-shadow:\s*[^;]*inset\s+0\s+0\s+0\s+1\.5px\s+rgba\(104,\s*81,\s*61,\s*0\.34\),\s*0\s+0\s+0\s+1px\s+rgba\(255,\s*255,\s*255,\s*0\.58\),\s*0\s+12px\s+28px\s+rgba\(38,\s*37,\s*30,\s*0\.05\);/);
  });

  it('keeps the resize action bar at a fixed content width without wrapping labels', () => {
    expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-action\s*{[\s\S]*flex:\s*0\s+0\s+auto;[\s\S]*white-space:\s*nowrap;/);
    expect(styles).toMatch(/\.pet-resize-scale-label\s*{[\s\S]*white-space:\s*nowrap;/);
  });

  it('styles the console as a warm Cursor-inspired split workspace with a fixed left rail', () => {
    expect(styles).toMatch(/--pet-console-bg:\s*#f2f1ed;/);
    expect(styles).toMatch(/--pet-console-sidebar-bg:\s*#ebeae5;/);
    expect(styles).toMatch(/--pet-console-surface:\s*#e6e5e0;/);
    expect(styles).toMatch(/--pet-console-surface-strong:\s*#e1e0db;/);
    expect(styles).toMatch(/--pet-console-surface-soft:\s*#f7f7f4;/);
    expect(styles).toMatch(/--pet-console-border:\s*(?:oklab\(0\.263084\s+-0\.00230259\s+0\.0124794\s*\/\s*0\.1\)|rgba\(38,\s*37,\s*30,\s*0\.1\));/);
    expect(styles).toMatch(/--pet-console-border-strong:\s*rgba\(38,\s*37,\s*30,\s*0\.2\);/);
    expect(styles).toMatch(/--pet-console-text:\s*#26251e;/);
    expect(styles).toMatch(/--pet-console-muted:\s*rgba\(38,\s*37,\s*30,\s*0\.55\);/);
    expect(styles).toMatch(/--pet-console-subtle:\s*rgba\(38,\s*37,\s*30,\s*0\.6\);/);
    expect(styles).toMatch(/--pet-console-accent:\s*#f54e00;/);
    expect(styles).toMatch(/--pet-console-hover:\s*#cf2d56;/);
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*display:\s*grid;/);
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*grid-template-columns:\s*248px\s+minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*height:\s*100%;/);
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*overflow:\s*hidden;/);
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*background:\s*var\(--pet-console-bg\);/);
    expect(styles).toMatch(/\.pet-console-sidebar\s*{[\s\S]*position:\s*sticky;[\s\S]*top:\s*0;[\s\S]*height:\s*100%;[\s\S]*border-right:\s*1px\s+solid\s+var\(--pet-console-border\);[\s\S]*overflow:\s*auto;/);
    expect(styles).toMatch(/\.pet-console-main\s*{[\s\S]*min-height:\s*0;[\s\S]*overflow:\s*auto;/);
    expect(styles).toMatch(/\.pet-console-sidebar__title\s*{[\s\S]*font-size:\s*30px;[\s\S]*line-height:\s*1\.1;[\s\S]*letter-spacing:\s*-0\.03em;[\s\S]*font-weight:\s*500;/);
    expect(styles).toMatch(/\.pet-console-panel\s+h2\s*{[\s\S]*font-size:\s*34px;[\s\S]*line-height:\s*1\.12;[\s\S]*letter-spacing:\s*-0\.04em;[\s\S]*font-weight:\s*500;/);
  });

  it('defines warm pills, cards, and restrained overview entry treatments for the console home', () => {
    expect(styles).toMatch(/\.pet-console-nav\s*{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*column;[\s\S]*gap:\s*6px;/);
    expect(styles).toMatch(/\.pet-console-nav__action\s*{[\s\S]*display:\s*flex;[\s\S]*align-items:\s*center;[\s\S]*justify-content:\s*space-between;[\s\S]*min-height:\s*40px;[\s\S]*padding:\s*10px\s+12px;[\s\S]*border:\s*1px\s+solid\s+transparent;[\s\S]*border-radius:\s*9999px;[\s\S]*background:\s*transparent;[\s\S]*color:\s*var\(--pet-console-muted\);/);
    expect(styles).toMatch(/\.pet-console-nav__action\s+small\s*{[\s\S]*font-size:\s*11px;[\s\S]*font-weight:\s*500;[\s\S]*letter-spacing:\s*0\.12em;[\s\S]*text-transform:\s*uppercase;/);
    expect(styles).toMatch(/\.pet-console-nav__action:hover,[\s\S]*\.pet-console-nav__action:focus-visible\s*{[\s\S]*color:\s*var\(--pet-console-hover\);[\s\S]*border-color:\s*var\(--pet-console-border\);[\s\S]*background:\s*var\(--pet-console-surface\);/);
    expect(styles).toMatch(/\.pet-console-nav__action\[aria-current="page"\]\s*{[\s\S]*background:\s*var\(--pet-console-surface-strong\);[\s\S]*border-color:\s*var\(--pet-console-border\);[\s\S]*color:\s*var\(--pet-console-text\);/);
    expect(styles).toMatch(/\.pet-console-overview-grid\s*{[\s\S]*display:\s*grid;[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
    expect(styles).toMatch(/\.pet-console-overview-card\s*{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*column;[\s\S]*justify-content:\s*space-between;[\s\S]*min-height:\s*180px;[\s\S]*border:\s*1px\s+solid\s+var\(--pet-console-border\);[\s\S]*border-radius:\s*8px;[\s\S]*background:\s*var\(--pet-console-surface\);[\s\S]*color:\s*var\(--pet-console-text\);/);
    expect(styles).toMatch(/\.pet-console-overview-card:hover,[\s\S]*\.pet-console-overview-card:focus-visible\s*{[\s\S]*border-color:\s*var\(--pet-console-border-strong\);[\s\S]*box-shadow:\s*var\(--pet-console-shadow\);/);
    expect(styles).toMatch(/\.pet-console-overview-card__copy\s+h3\s*{[\s\S]*font-size:\s*22px;[\s\S]*line-height:\s*1\.2;[\s\S]*letter-spacing:\s*-0\.02em;[\s\S]*font-weight:\s*500;/);
    expect(styles).toMatch(/\.pet-console-button\s*{[\s\S]*min-height:\s*42px;[\s\S]*border-radius:\s*8px;[\s\S]*font-size:\s*14px;[\s\S]*font-weight:\s*500;/);
    expect(styles).toMatch(/\.pet-console-button:hover\s*{[\s\S]*color:\s*var\(--pet-console-hover\);[\s\S]*border-color:\s*var\(--pet-console-border\);/);
    expect(styles).toMatch(/\.pet-console-button--primary\s*{[\s\S]*position:\s*relative;[\s\S]*overflow:\s*hidden;[\s\S]*background:\s*var\(--pet-console-surface-strong\);[\s\S]*border-color:\s*var\(--pet-console-border\);/);
    expect(styles).toMatch(/\.pet-console-button--ghost\s*{[\s\S]*padding:\s*0\s+16px;[\s\S]*color:\s*var\(--pet-console-muted\);[\s\S]*background:\s*var\(--pet-console-bg\);[\s\S]*border-color:\s*var\(--pet-console-border\);/);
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
});
