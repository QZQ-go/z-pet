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
    expect(desktop(group, "missing")?.resolvedVisual?.assetKey).toBe("b");
    expect(desktop(group)?.resolvedVisual?.assetKey).toBe("c");
    expect(random).toHaveBeenCalledTimes(2);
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
