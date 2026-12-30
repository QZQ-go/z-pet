import type {
  PetInteractionHost,
  PetInteractionIdentity,
  PetInteractionResult,
  PetInteractionStatus,
  PetTouchPart,
} from "../shell/pet-interaction";

type Binding = PetInteractionIdentity & { actionGroupId: string; materialId: string };
export type PetInteractionObservation = ReturnType<typeof createObservation>;

/** The host issues one unused version at a time. Serialize only that lookup,
 * never a model request, and retire unreported plays at the source. */
export function createPetInteractionObserver(host: PetInteractionHost) {
  let previous = Promise.resolve<PetInteractionStatus | undefined>(undefined);
  let generation = 0;
  return {
    invalidate() { generation++; },
    open(binding: Binding) {
      const id = ++generation;
      const current = () => generation === id;
      previous = previous.then(() => current() ? host.status(binding.suiteId) : undefined).catch(() => undefined);
      return createObservation(host, binding, previous, current);
    },
  };
}

/** Hold the original host-issued version for the entire performance. No authored
 * text crosses this boundary. In particular an acknowledgement identifies a
 * displayed line, never the contents of a speculative or pending bubble. */
function createObservation(
  host: PetInteractionHost, binding: Binding, status: Promise<PetInteractionStatus | undefined>, current: () => boolean,
) {
  const { suiteId, playbackId, interactionId } = binding;
  const identity = { suiteId, playbackId, interactionId };
  let closed = false;
  let sent = false;
  let cancelled = false;
  let queue = Promise.resolve();

  // Activity progress and acknowledgements may be generated in the same paint.
  // Preserve their order without making the renderer await IPC or a model.
  function enqueue(send: () => Promise<void>) {
    queue = queue.then(send).catch(() => {});
  }

  return {
    async touch(touches: PetTouchPart[], total: number): Promise<PetInteractionResult> {
      const route = await status;
      if (closed || cancelled || !current() || route?.occupied) return { status: "ignored" };
      if (!route?.available || !route.version) return { status: "fallback" };
      sent = true;
      try {
        return await host.report({ ...binding, version: route.version, kind: "touch", touches, total });
      } catch {
        return { status: "fallback" };
      }
    },
    activity(clipId: string | undefined, atMs: number, completed = false) {
      if (closed) return;
      enqueue(async () => {
        const route = await status;
        if (cancelled || (!sent && !current()) || !route?.available || !route.version || route.occupied) return;
        sent = true;
        const response = await host.report({ ...binding, version: route.version, kind: "activity", clipId, atMs, completed });
        if (response.status === "ignored") cancelled = true;
      });
      if (completed) closed = true;
    },
    confirm(lineIndex?: number, cueIndex?: number) {
      if (closed) return;
      enqueue(async () => {
        if (sent && !cancelled) await host.confirm({ ...identity, lineIndex, cueIndex });
      });
    },
    expireAnswer() {
      // End model work immediately, keeping only the right to confirm a local
      // line if it actually appears. A pending status must not start a request.
      if (!sent) cancelled = true;
      else enqueue(() => host.cancel({ ...identity, fallback: true }));
    },
    cancel() {
      if (closed) return;
      closed = true;
      // No delayed status read may start observing a now obsolete playback.
      if (!sent) cancelled = true;
      enqueue(async () => {
        if (sent) await host.cancel(identity);
      });
    },
  };
}
