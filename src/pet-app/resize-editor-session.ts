export type PetResizeEditorSessionState =
  "idle" | "opening" | "editing" | "applying" | "restoring";

export type PetResizeEditorTerminalKind = "apply" | "cancel";

export interface PetResizeEditorSession {
  readonly state: PetResizeEditorSessionState;
  isActive(): boolean;
  beginOpen(): boolean;
  markEditing(): boolean;
  beginTerminal(kind: PetResizeEditorTerminalKind): boolean;
  finish(): void;
}

export function createPetResizeEditorSession(): PetResizeEditorSession {
  let state: PetResizeEditorSessionState = "idle";
  let terminalKind: PetResizeEditorTerminalKind | null = null;

  return {
    get state() {
      return state;
    },
    isActive() {
      return state !== "idle";
    },
    beginOpen() {
      if (state !== "idle") {
        return false;
      }

      state = "opening";
      terminalKind = null;
      return true;
    },
    markEditing() {
      if (state !== "opening") {
        return false;
      }

      state = "editing";
      return true;
    },
    beginTerminal(kind) {
      if (state === "idle" || terminalKind !== null) {
        return false;
      }

      terminalKind = kind;
      state = kind === "apply" ? "applying" : "restoring";
      return true;
    },
    finish() {
      state = "idle";
      terminalKind = null;
    },
  };
}
