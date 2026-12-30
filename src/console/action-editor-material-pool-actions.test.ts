import { describe, expect, it } from "vitest";
import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import {
  cloneActionGroupMaterialPool,
  createInitialActionGroupMaterialPool,
  withActionGroupMaterialPoolResolvedSource,
  editActionGroupMaterial,
} from "./action-editor-material-pool-actions";
import type { PetActionGroupMaterialPool } from "../state/pet-preferences";

function createLegacyActionGroup(assetRef: PetActionEditorActionGroup["materialPool"]["coverMaterial"] extends infer T ? (T extends { assetRef: infer R } ? R : never) : never): PetActionEditorActionGroup {
  return {
    id: "rest-phone",
    slot: "rest-phone",
    materialPool: {
      actionGroupId: "rest-phone",
      coverMaterial: {
        id: "rest-phone:legacy-single",
        assetRef,
        src: "http://asset.localhost/imported/pkg/rest-phone.webp",
        enabled: true,
        isLegacySingleMaterial: true,
      },
      enabledMaterials: [],
      materials: [],
      usesLegacySingleMaterial: true,
    },
  } as unknown as PetActionEditorActionGroup;
}

describe("createInitialActionGroupMaterialPool", () => {
  it("seeds an imported suite slot appearance as the first pool material", () => {
    const pool = createInitialActionGroupMaterialPool(
      "rest-phone",
      createLegacyActionGroup(null),
      {
        assetRef: { type: "user", assetId: "user:imported/pkg/rest-phone" },
        src: "http://asset.localhost/imported/pkg/rest-phone.webp",
        label: "玩手机",
      },
    );

    expect(pool.coverAssetRef).toEqual({
      type: "user",
      assetId: "user:imported/pkg/rest-phone",
    });
    expect(pool.materialRefs).toHaveLength(1);
    expect(pool.materialRefs[0]).toMatchObject({
      enabled: true,
      label: "玩手机",
    });
    expect(
      (pool as PetActionGroupMaterialPool & { resolvedMaterialSources?: Record<string, string> })
        .resolvedMaterialSources?.["user:imported/pkg/rest-phone"],
    ).toBe("http://asset.localhost/imported/pkg/rest-phone.webp");
  });

  it("stays empty without a legacy ref or slot material", () => {
    const pool = createInitialActionGroupMaterialPool(
      "rest-phone",
      createLegacyActionGroup(null),
      null,
    );

    expect(pool.materialRefs).toHaveLength(0);
    expect(pool.coverAssetRef).toBeNull();
  });

  it("keeps the legacy material path for groups that own an asset ref", () => {
    const pool = createInitialActionGroupMaterialPool(
      "rest-phone",
      createLegacyActionGroup({ type: "user", assetId: "user:upload/a" }),
      {
        assetRef: { type: "user", assetId: "user:imported/pkg/rest-phone" },
        src: "http://asset.localhost/imported/pkg/rest-phone.webp",
      },
    );

    expect(pool.materialRefs[0]?.assetRef).toEqual({
      type: "user",
      assetId: "user:upload/a",
    });
  });
});

describe("withActionGroupMaterialPoolResolvedSource", () => {
  it("records the picker item src for immediate re-render resolution", () => {
    const pool: PetActionGroupMaterialPool = {
      actionGroupId: "rest-phone",
      coverAssetRef: null,
      materialRefs: [
        { assetRef: { type: "user", assetId: "user:imported/pkg/a" }, enabled: true },
      ],
    };

    const next = withActionGroupMaterialPoolResolvedSource(
      pool,
      { type: "user", assetId: "user:imported/pkg/a" },
      "http://asset.localhost/imported/pkg/a.webp",
    ) as PetActionGroupMaterialPool & { resolvedMaterialSources?: Record<string, string> };

    expect(next.resolvedMaterialSources?.["user:imported/pkg/a"]).toBe(
      "http://asset.localhost/imported/pkg/a.webp",
    );
    const cloned = cloneActionGroupMaterialPool(next) as typeof next;
    expect(cloned.resolvedMaterialSources).toEqual(next.resolvedMaterialSources);
    expect(cloned.resolvedMaterialSources).not.toBe(next.resolvedMaterialSources);
  });

  it("is a no-op without a src", () => {
    const pool: PetActionGroupMaterialPool = {
      actionGroupId: "rest-phone",
      coverAssetRef: null,
      materialRefs: [],
    };

    expect(withActionGroupMaterialPoolResolvedSource(pool, { type: "user", assetId: "x" }, undefined)).toBe(pool);
  });
});

describe("material replacement", () => {
  it("replaces only the addressed material while preserving its stable id and enabled state", () => {
    const pool: PetActionGroupMaterialPool = {
      actionGroupId: "rest-phone",
      coverMaterialId: "stable-a",
      coverAssetRef: { type: "user", assetId: "user:a" },
      materialRefs: [
        { materialId: "stable-a", assetRef: { type: "user", assetId: "user:a" }, enabled: false },
        { materialId: "stable-b", assetRef: { type: "user", assetId: "user:b" }, enabled: true },
      ],
    };
    const next = editActionGroupMaterial(pool, {
      actionGroupId: "rest-phone", materialId: "stable-a", assetRef: { type: "user", assetId: "user:a" },
    }, { assetRef: { type: "user", assetId: "user:c" }, label: "新代表图", src: "data:image/webp;base64,c" });
    expect(next.materialRefs).toEqual([
      { materialId: "stable-a", assetRef: { type: "user", assetId: "user:c" }, enabled: false, label: "新代表图" },
      { materialId: "stable-b", assetRef: { type: "user", assetId: "user:b" }, enabled: true },
    ]);
    expect(next.coverMaterialId).toBe("stable-a");
    expect(next.coverAssetRef).toEqual({ type: "user", assetId: "user:c" });
  });
});
