import type { PresentPetLine } from "./desktop-pet-interactions";
import type { SetReplyBubble } from "./reply-bubble-placement";

/** Reserve a full line without putting undisplayed text in the live region. */
function measureLine(bubble: HTMLElement, text: string, limit: number) {
  const probe = bubble.cloneNode(true) as HTMLElement;
  probe.removeAttribute("data-pet-action-line");
  probe.removeAttribute("role");
  probe.removeAttribute("aria-label");
  probe.setAttribute("aria-hidden", "true");
  probe.inert = true;
  probe.style.visibility = "hidden";
  probe.style.animation = "none";
  probe.style.setProperty("--pet-reply-max-width", Math.floor(limit) + "px");
  probe.querySelector(".pet-reply-bubble__text")!.textContent = text;
  bubble.ownerDocument.body.append(probe);
  try {
    // WebKit rounds offsetWidth down for some pairs of ellipses. A fraction
    // of a pixel lost here would wrap the last glyph outside the reserved row.
    const { width, height } = probe.getBoundingClientRect();
    return { width: Math.ceil(width), height: Math.ceil(height) };
  } finally {
    probe.remove();
  }
}

/** Only the action owns the clock. The passive surface never registers a
 * reply target, a speech pose lease, or a native pointer region. */
export function createDesktopPetLineSurface(setBubble: SetReplyBubble, doc = document): PresentPetLine {
  let active: HTMLElement | undefined;
  return (text, onPlaced) => {
    const bubble = doc.createElement("div");
    bubble.className = "pet-reply-bubble-host pet-speech-bubble";
    bubble.dataset.petActionLine = "";
    bubble.dataset.petSpeech = "waiting";
    bubble.setAttribute("role", "status");
    bubble.setAttribute("aria-atomic", "true");
    const content = doc.createElement("div");
    content.className = "pet-reply-bubble__open";
    content.setAttribute("aria-hidden", "true");
    const body = doc.createElement("span");
    body.className = "pet-reply-bubble__text";
    content.append(body);
    bubble.append(content);
    active?.remove();
    active = bubble;
    doc.body.append(bubble);
    setBubble(bubble, {
      measure: limit => measureLine(bubble, text, limit),
      preferredWidth: () => undefined,
      play() {
        if (active !== bubble || bubble.dataset.petSpeech !== "waiting") return;
        onPlaced({
          reducedMotion: doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
          show(prefix) {
            if (active !== bubble || !bubble.isConnected || doc.hidden || bubble.style.visibility === "hidden") return false;
            body.textContent = prefix;
            if (bubble.dataset.petSpeech === "waiting") {
              bubble.dataset.petSpeech = "speaking";
              bubble.setAttribute("aria-label", text);
            }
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
