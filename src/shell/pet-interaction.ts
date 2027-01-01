import { listen } from "@tauri-apps/api/event";
import { getAllWindows } from "@tauri-apps/api/window";
import { isTauriRuntime } from "./runtime-environment";
import { invokeTauriCommand } from "./tauri-command-policy";

/** The host resolves the active companion, saved route and all authored text. */
export interface PetInteractionStatus {
  available: boolean;
  occupied?: boolean;
  reason?: string;
  providerName?: string;
  modelName?: string;
  modelSource?: "companion" | "model-pool";
  version?: string;
}

export interface PetInteractionIdentity {
  suiteId: string;
  interactionId: string;
  playbackId: number;
}

export type PetTouchPart = "head" | "body";

export type PetInteractionReport = PetInteractionIdentity & {
  version: string;
  actionGroupId: string;
  materialId: string;
} & (
  | { kind: "touch"; touches: PetTouchPart[]; total: number }
  | { kind: "activity"; clipId?: string; atMs: number; completed?: boolean }
);

export type PetInteractionResult =
  | { status: "reply"; text: string }
  | { status: "silent" | "fallback" | "ignored" | "recorded" };

export interface PetInteractionHost {
  status(suiteId: string): Promise<PetInteractionStatus>;
  report(request: PetInteractionReport): Promise<PetInteractionResult>;
  confirm(request: PetInteractionIdentity & { lineIndex?: number; cueIndex?: number }): Promise<void>;
  cancel(request: PetInteractionIdentity & { fallback?: true }): Promise<void>;
}

export const petInteractionHost: PetInteractionHost = {
  status(suiteId) {
    if (!isTauriRuntime()) return Promise.resolve({ available: false, reason: "unsupported-platform" });
    return invokeTauriCommand("pet_interaction_status", { request: { suiteId } });
  },
  report: request => invokeTauriCommand("pet_interaction_report", { request }),
  confirm: request => invokeTauriCommand("pet_interaction_confirm", { request }),
  cancel: request => invokeTauriCommand("pet_interaction_cancel", { request }),
};

/** A visibility notification only invalidates the old answer. Read the actual
 * windows so a delayed hide cannot release a newer input surface. */
export function trackPetInteractionOccupancy(onChange: (occupied: boolean) => void): () => void {
  if (!isTauriRuntime()) return () => {};
  let revision = 0;
  let disposed = false;
  async function refresh() {
    if (disposed) return;
    const current = ++revision;
    // Drop pending candidates immediately, including the 450 ms touch run.
    onChange(true);
    const windows = await getAllWindows().catch(() => []);
    const inputs = windows.filter(window => window.label === "pet-chat" || window.label === "pet-quick-input");
    const visible = await Promise.all(inputs.map(window => window.isVisible().catch(() => false)));
    if (!disposed && current === revision) onChange(visible.some(Boolean));
  }
  const subscription = listen("z-pet://interaction/interrupt", refresh).catch(() => undefined);
  void subscription.then(refresh);
  return () => {
    disposed = true;
    void subscription.then(unlisten => unlisten?.());
  };
}
