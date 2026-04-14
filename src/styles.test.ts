import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('styles', () => {
  it('styles the context menu like a compact macOS-style popup', () => {
    expect(styles).toMatch(/\.pet-context-menu\s*{[\s\S]*min-width:\s*148px;[\s\S]*padding:\s*5px;[\s\S]*backdrop-filter:\s*blur\(24px\)\s+saturate\(160%\);/);
    expect(styles).toMatch(/\.pet-context-menu__action\s*{[\s\S]*justify-content:\s*center;[\s\S]*min-height:\s*28px;[\s\S]*padding:\s*7px\s+16px;[\s\S]*text-align:\s*center;/);
    expect(styles).toMatch(/\.pet-context-menu__separator\s*{[\s\S]*height:\s*1px;[\s\S]*margin:\s*4px\s+7px;/);
  });

  it('keeps only subtle corner grips for resizing without a visible frame', () => {
    expect(styles).not.toMatch(/\.pet-resize-overlay\s*{[\s\S]*border:\s*1px\s+dashed/);
    expect(styles).toMatch(/\.pet-resize-handle\s*{[\s\S]*width:\s*22px;[\s\S]*height:\s*22px;[\s\S]*background-color:\s*transparent;[\s\S]*background-image:/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-left"\]\s*{[\s\S]*top:\s*6px;[\s\S]*left:\s*6px;[\s\S]*cursor:\s*nwse-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-right"\]\s*{[\s\S]*top:\s*6px;[\s\S]*right:\s*6px;[\s\S]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-left"\]\s*{[\s\S]*bottom:\s*6px;[\s\S]*left:\s*6px;[\s\S]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-right"\]\s*{[\s\S]*right:\s*6px;[\s\S]*bottom:\s*6px;[\s\S]*cursor:\s*nwse-resize;/);
  });

  it('keeps the resize action bar at a fixed content width without wrapping labels', () => {
    expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-action\s*{[\s\S]*flex:\s*0\s+0\s+auto;[\s\S]*white-space:\s*nowrap;/);
  });

  it('styles the separate console window with a split layout and asset cards', () => {
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*display:\s*grid;[\s\S]*grid-template-columns:\s*280px\s+minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/\.pet-console-slider-grid\s*{[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
    expect(styles).toMatch(/\.pet-console-asset-grid\s*{[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
    expect(styles).toMatch(/\.pet-console-button--primary\s*{[\s\S]*position:\s*relative;[\s\S]*overflow:\s*hidden;/);
  });

  it('keeps the console content scrollable inside the fixed window shell', () => {
    expect(styles).toMatch(/\.pet-console-shell\s*{[\s\S]*height:\s*100%;[\s\S]*overflow:\s*hidden;/);
    expect(styles).toMatch(/\.pet-console-sidebar\s*{[\s\S]*overflow:\s*auto;/);
    expect(styles).toMatch(/\.pet-console-main\s*{[\s\S]*min-height:\s*0;[\s\S]*overflow:\s*auto;/);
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
    expect(styles).toMatch(/\.pet-card__face\s*{[\s\S]*position:\s*absolute;[\s\S]*backface-visibility:\s*hidden;/);
    expect(styles).toMatch(/\.pet-card__face--idle\s*{[\s\S]*z-index:\s*2;/);
    expect(styles).toMatch(/\.pet-card__face--working\s*{[\s\S]*z-index:\s*1;/);
    expect(styles).toMatch(/\.pet-card__face--back\s*{[\s\S]*transform:\s*rotateY\(180deg\);/);
    expect(styles).not.toMatch(/\.pet-card__face--hidden\s*{/);
  });
});
