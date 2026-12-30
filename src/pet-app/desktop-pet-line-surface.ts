import type { PresentPetLine } from "./desktop-pet-interactions";
import type { SetReplyBubble } from "./reply-bubble-placement";

/** No reply target, speech pose lease or native pointer region. Positioning may
 * finish after a new pose, so acknowledge only the owner that actually appears. */
export function createDesktopPetLineSurface(setBubble: SetReplyBubble, doc = document): PresentPetLine {
  let active: HTMLElement | undefined;
  return (text, onDisplayed) => {
    const bubble = doc.createElement("div");
    bubble.className = "pet-reply-bubble-host pet-speech-bubble";
    bubble.dataset.petActionLine = "";
    bubble.setAttribute("role", "status");
    const content = doc.createElement("div");
    content.className = "pet-reply-bubble__open";
    const body = doc.createElement("span");
    body.className = "pet-reply-bubble__text";
    body.textContent = text;
    content.append(body);
    bubble.append(content);
    active?.remove();
    active = bubble;
    doc.body.append(bubble);
    setBubble(bubble, undefined, () => {
      if (active === bubble && bubble.isConnected && !doc.hidden) onDisplayed();
    });
    return () => {
      if (active !== bubble) return;
      active = undefined;
      bubble.remove();
      setBubble(null);
    };
  };
}
