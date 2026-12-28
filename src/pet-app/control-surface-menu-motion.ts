import type { PetContextControlsLayout } from './control-surface-menu';

/** Only the desktop discs move. Their layout and the pet's anchor stay fixed. */
export function createContextMenuMotion(buttons: HTMLButtonElement[]) {
  const motion = window.matchMedia?.('(prefers-reduced-motion: no-preference)');
  const enabled = () => motion?.matches && typeof buttons[0]?.animate === 'function';
  let animations: Animation[] = [];

  function cancel(): void {
    animations.forEach(animation => animation.cancel());
    animations = [];
  }

  function play(layout: PetContextControlsLayout, direction: 'in' | 'out') {
    if (!enabled()) {
      cancel();
      return;
    }

    const entering = direction === 'in';
    // Reverse an interrupted gesture from its painted frame, including
    // buttons still waiting for their turn in the opening sequence.
    const frames = animations.map((animation, index) => {
      if (animation.playState === 'finished' && !entering) return;
      const { transform, opacity } = getComputedStyle(buttons[index]);
      return { transform, opacity };
    });
    cancel();

    animations = buttons.map((button, index) => {
      const { from, order } = layout.offsets[index];
      const shift = `translate(${from.x}px, ${from.y}px)`;
      const expanded = { transform: 'none', opacity: 1 };
      const current = frames[index];
      if (!entering) {
        return button.animate([current ?? expanded, { transform: `${shift} scale(0.4)`, opacity: 0 }], {
          duration: 160, easing: 'ease-in', fill: 'forwards',
        });
      }
      // No hit area during the stagger delay. Start the visible pop at 30%.
      const opening = current ? [current, expanded] : [
        { transform: `${shift} scale(0)`, opacity: 0 },
        { transform: `${shift} scale(0.3)`, opacity: 0, offset: 0.01 },
        expanded,
      ];
      return button.animate(opening, {
        duration: 280, delay: current ? 0 : order * 22,
        easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)', fill: 'backwards',
      });
    });
    if (!entering) return Promise.allSettled(animations.map(animation => animation.finished));
  }

  // The feedback pose may finish loading mid-pop. Ease small corrections
  // independently of scale, but never slide a button across the pet.
  function reflow(previous: PetContextControlsLayout, next: PetContextControlsLayout) {
    if (!enabled() || !animations.some(animation => animation.playState === 'running')) return;
    buttons.forEach((button, index) => {
      const x = previous.position.x + previous.offsets[index].x - next.position.x - next.offsets[index].x;
      const y = previous.position.y + previous.offsets[index].y - next.position.y - next.offsets[index].y;
      if ((!x && !y) || Math.hypot(x, y) > next.buttonSize / 2) return;
      button.animate([{ translate: `${x}px ${y}px` }, { translate: 'none' }], { duration: 140, easing: 'ease-out' });
    });
  }

  return { enabled, play, cancel, reflow };
}
