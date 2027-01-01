import { createPetActionLineBubble } from "../pet-action-line-bubble";
import type { PresentPetLine } from "./desktop-pet-interactions";
import type { SetReplyBubble } from "./reply-bubble-placement";

/** Only the action owns the clock. The passive surface never registers a
 * reply target, a speech pose lease, or a native pointer region. */
export function createDesktopPetLineSurface(setBubble: SetReplyBubble, doc = document): PresentPetLine {
  let active: HTMLElement | undefined;
  return (text, onPlaced, placement) => {
    const { element: bubble, measure, place, show } = createPetActionLineBubble(doc, text);
    let measured: { limit: number; size: ReturnType<typeof measure> } | undefined;
    active?.remove();
    active = bubble;
    doc.body.append(bubble);
    setBubble(bubble, {
      manual: placement && { placement, place },
      measure(limit) {
        // A native resize can echo several move events. Reproject the points
        // without remeasuring the same full sentence in the same workspace.
        if (!placement) return measure(limit);
        if (measured?.limit !== limit) measured = { limit, size: measure(limit) };
        return measured.size;
      },
      preferredWidth: () => undefined,
      play() {
        if (active !== bubble || bubble.dataset.petSpeech !== "waiting") return;
        onPlaced({
          reducedMotion: doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
          show(prefix) {
            if (active !== bubble || !bubble.isConnected || doc.hidden || bubble.style.visibility === "hidden") return false;
            show(prefix);
            return true;
          },
        });
      },
    });
    return () => {
      if (active !== bubble) return;
      active = undefined;
      bubble.remove();
      setBubble(null);
    };
  };
}
