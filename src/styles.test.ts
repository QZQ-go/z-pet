import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('styles', () => {
  it('centers context menu labels with balanced spacing', () => {
    expect(styles).toMatch(/\.pet-context-menu\s*{[\s\S]*flex-direction:\s*column;[\s\S]*min-width:\s*124px;[\s\S]*padding:\s*6px;[\s\S]*gap:\s*2px;/);
    expect(styles).toMatch(/\.pet-context-menu__action\s*{[\s\S]*width:\s*100%;[\s\S]*justify-content:\s*center;[\s\S]*padding:\s*8px\s+14px;[\s\S]*text-align:\s*center;/);
  });

  it('positions square resize handles at all four overlay corners', () => {
    expect(styles).toMatch(/\.pet-resize-handle\s*{[\s\S]*border-radius:\s*4px;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-left"\]\s*{[\s\S]*top:\s*8px;[\s\S]*left:\s*8px;[\s\S]*cursor:\s*nwse-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="top-right"\]\s*{[\s\S]*top:\s*8px;[\s\S]*right:\s*8px;[\s\S]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-left"\]\s*{[\s\S]*bottom:\s*8px;[\s\S]*left:\s*8px;[\s\S]*cursor:\s*nesw-resize;/);
    expect(styles).toMatch(/\.pet-resize-handle\[data-resize-corner="bottom-right"\]\s*{[\s\S]*right:\s*8px;[\s\S]*bottom:\s*8px;[\s\S]*cursor:\s*nwse-resize;/);
  });

  it('keeps the resize action bar at a fixed content width without wrapping labels', () => {
    expect(styles).toMatch(/\.pet-resize-actions\s*{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*none;/);
    expect(styles).toMatch(/\.pet-resize-action\s*{[\s\S]*flex:\s*0\s+0\s+auto;[\s\S]*white-space:\s*nowrap;/);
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
