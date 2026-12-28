import { describe, expect, it, vi } from "vitest";
import type { PetRuntimeActionGroup, PetRuntimeActionGroupMaterial } from "./pet-runtime-contract";
import { createPetRuntimeMaterialSelector } from "./pet-runtime-material-selector";

function makeGroup(id: string, ...materials: PetRuntimeActionGroupMaterial[]): PetRuntimeActionGroup {
  return {
    id,
    slot: "expression",
    editable: { durationMs: 5_000, selectedAppliedActionId: null },
    materialPool: {
      actionGroupId: id,
      coverMaterial: null,
      materials,
      enabledMaterials: materials.filter((material) => material.enabled),
      usesLegacySingleMaterial: false,
    },
    summary: { selectedTemplateFailureReason: null, runtimeSelectedAppliedActionId: null },
  };
}

function makeMaterial(id: string, src: string | null = `/${id}.webp`, enabled = true): PetRuntimeActionGroupMaterial {
  return { id, src, enabled, isLegacySingleMaterial: false };
}

describe("pet runtime material selector", () => {
  it("visits each eligible material once and avoids repeating at the next round", () => {
    const select = createPetRuntimeMaterialSelector(vi.fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValue(0.99));
    const group = makeGroup("action", makeMaterial("a"), makeMaterial("b"), makeMaterial("c"),
      makeMaterial("disabled", "/disabled.webp", false), makeMaterial("unresolved", null));
    const drawn = Array.from({ length: 4 }, () => select(group)?.resolvedVisual?.assetKey);
    expect(drawn).toEqual(["b", "c", "a", "b"]);
    expect(group.resolvedVisual).toBeUndefined();
  });

  it("keeps preview draws and pinned material out of the desktop bag", () => {
    const random = vi.fn(() => 0.99);
    const desktop = createPetRuntimeMaterialSelector(random);
    const preview = createPetRuntimeMaterialSelector(() => 0);
    const group = makeGroup("action", makeMaterial("a"), makeMaterial("b"), makeMaterial("c"));

    expect(desktop(group)?.resolvedVisual?.assetKey).toBe("a");
    expect(preview(group)?.resolvedVisual?.assetKey).toBe("b");
    expect(desktop(group, "c")?.resolvedVisual).toEqual({
      src: "/c.webp", hitTestSrc: "/c.webp", assetKey: "c",
    });
    expect(desktop(group, "missing", "presence")?.resolvedVisual?.assetKey).toBe("b");
    expect(desktop(group)?.resolvedVisual?.assetKey).toBe("c");
    expect(random).toHaveBeenCalledTimes(2);
  });

  it("rejects unavailable pins without drawing or changing the next choice", () => {
    const random = vi.fn(() => 0.99);
    const select = createPetRuntimeMaterialSelector(random);
    const group = makeGroup("action", makeMaterial("a"), makeMaterial("b"),
      makeMaterial("disabled", "/a.webp", false), makeMaterial("unresolved", null));
    for (const id of ["missing", "disabled", "unresolved"]) {
      expect(select(group, id)).toBeNull();
      expect(select(group, id, "preview")).toBeNull();
    }
    expect(random).not.toHaveBeenCalled();
    expect(select(group)?.selection?.materialId).toBe("a");
  });

  it("keeps the selected binding with its own still even when another candidate uses the same image", () => {
    const select = createPetRuntimeMaterialSelector(() => 0.99);
    const a = { ...makeMaterial("a"), clipRef: { id: "stretch", enabled: true } };
    const b = { ...makeMaterial("b", a.src), clipRef: { id: "sleep", enabled: false } };
    const group = { ...makeGroup("g", a, b, makeMaterial("c")), suiteId: "suite" };
    expect(select(group, "a", "preview")).toMatchObject({
      resolvedVisual: { assetKey: "a", src: "/a.webp" },
      selection: {
        suiteId: "suite", actionGroupId: "g", materialId: "a", source: "preview",
        kind: "clip-candidate", clipRef: a.clipRef,
      },
    });
    expect(select(group, "b", "preview")).toMatchObject({
      resolvedVisual: { assetKey: "b", src: "/a.webp" },
      selection: { kind: "static", reason: "disabled", clipRef: b.clipRef },
    });
    expect(select(group, "c")?.selection).toMatchObject({ kind: "static", reason: "unbound" });
    expect(select(group, "a", "pet-click.head")?.selection).toMatchObject({
      kind: "static", reason: "source-not-eligible", source: "pet-click.head", clipRef: a.clipRef,
    });
    expect(select(group)?.selection?.materialId).toBe("a");
    expect(select({ ...group, suiteId: "copy" })?.selection).toMatchObject({
      suiteId: "copy", materialId: "a",
    });
  });

  it("restarts a changed pool and retains the previous material for the repeat check", () => {
    const select = createPetRuntimeMaterialSelector(() => 0.99);
    const group = makeGroup("action", makeMaterial("a"), makeMaterial("b"), makeMaterial("c"));
    expect(select(group)?.resolvedVisual?.assetKey).toBe("a");
    expect(select(group)?.resolvedVisual?.assetKey).toBe("b");

    const edited = makeGroup("action", makeMaterial("b"), makeMaterial("a"), makeMaterial("d"));
    expect(select(edited)?.resolvedVisual?.assetKey).toBe("a");
    expect(select(edited)?.resolvedVisual?.assetKey).toBe("b");
    expect(select(edited)?.resolvedVisual?.assetKey).toBe("d");
  });

  it("takes a newly bound clip from the current pool without restarting a round", () => {
    const random = vi.fn(() => 0.99);
    const select = createPetRuntimeMaterialSelector(random);
    const group = makeGroup("g", makeMaterial("a"), makeMaterial("b"), makeMaterial("c"));
    expect(select(group, undefined, "automatic")?.selection?.materialId).toBe("a");
    const clipRef = { id: "ice", enabled: true };
    const edited = makeGroup("g", makeMaterial("a"), { ...makeMaterial("b"), clipRef }, makeMaterial("c"));
    expect(select(edited, undefined, "automatic")?.selection).toMatchObject({
      kind: "clip-candidate", materialId: "b", clipRef,
    });
    expect(select(group, undefined, "immediate")?.selection?.materialId).toBe("c");
    expect(random).toHaveBeenCalledTimes(2);
  });

  it("leaves legacy and unavailable groups as supplied", () => {
    const random = vi.fn();
    const select = createPetRuntimeMaterialSelector(random);
    const legacy = makeGroup("legacy", makeMaterial("a"));
    legacy.materialPool.usesLegacySingleMaterial = true;
    legacy.resolvedVisual = { src: "/original.webp", hitTestSrc: "/original.webp", assetKey: "original" };
    const unavailable = makeGroup("unavailable", makeMaterial("missing", null));

    expect(select(legacy, "a")).toBe(legacy);
    expect(select(unavailable)).toBe(unavailable);
    expect(select(null)).toBeNull();
    expect(random).not.toHaveBeenCalled();
  });
});
