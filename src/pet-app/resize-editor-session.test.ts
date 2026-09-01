import { describe, expect, it } from "vitest";

import { createPetResizeEditorSession } from "./resize-editor-session";

describe("pet resize editor session", () => {
  it("allows one opening session and moves to editing", () => {
    const session = createPetResizeEditorSession();

    expect(session.state).toBe("idle");
    expect(session.beginOpen()).toBe(true);
    expect(session.state).toBe("opening");
    expect(session.beginOpen()).toBe(false);
    expect(session.markEditing()).toBe(true);
    expect(session.state).toBe("editing");
    expect(session.isActive()).toBe(true);
  });

  it("accepts apply only once and closes idempotently", () => {
    const session = createPetResizeEditorSession();
    session.beginOpen();
    session.markEditing();

    expect(session.beginTerminal("apply")).toBe(true);
    expect(session.state).toBe("applying");
    expect(session.beginTerminal("cancel")).toBe(false);
    expect(session.beginTerminal("apply")).toBe(false);

    session.finish();
    expect(session.state).toBe("idle");
    expect(session.beginOpen()).toBe(true);
  });

  it("moves cancel through restoring once", () => {
    const session = createPetResizeEditorSession();
    session.beginOpen();
    session.markEditing();

    expect(session.beginTerminal("cancel")).toBe(true);
    expect(session.state).toBe("restoring");
    expect(session.beginTerminal("cancel")).toBe(false);
    expect(session.beginTerminal("apply")).toBe(false);
  });

  it("rejects terminal events for an idle session", () => {
    const session = createPetResizeEditorSession();

    expect(session.beginTerminal("cancel")).toBe(false);
    expect(session.state).toBe("idle");
  });
});
