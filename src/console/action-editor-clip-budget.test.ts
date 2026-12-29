import { afterEach, describe, expect, it, vi } from "vitest";
import { strFromU8, strToU8 } from "fflate";
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { buildInstalledUserAssetRegistry, resolveInstalledUserAssetPath } from "../asset-store/pet-installed-asset-store";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { exportActivePetSuitePackageArchive, importPetSuitePackageBundleWithResult } from "../state/pet-preferences-package-io";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { createPetSuiteClipPackageFixture } from "../suite/pet-suite-clip-package-fixture";
import { createPetSuitePackageBundleFromEntries } from "../suite/pet-suite-package-source";
import type { PetSuitePackageExportDriver } from "../suite/pet-suite-package-export";
import { ZPET_PACKAGE_LIMITS } from "../suite/pet-suite-package-format";
import {
  clipMaterials, saveClipDraft, selectMaterialClip, setMaterialClipEnabled, verifyClipDraftSources,
} from "./action-editor-clip-draft";

async function installed(extraPortraits = 0) {
  const entries = createPetSuiteClipPackageFixture();
  const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
  for (let i = 0; i < extraPortraits; i++) {
    const id = "still" + i;
    const path = "assets/" + id + ".webp";
    entries[path] = entries[manifest.assets.idle.path];
    manifest.assets[id] = { ...manifest.assets.idle, path };
    manifest.suite.galleryItems.push({ id, name: id, originalImageName: id, assetRef: { type: "package", assetId: id } });
  }
  entries["manifest.json"] = strToU8(JSON.stringify(manifest));
  let json = "";
  const files = new Map<string, Uint8Array>();
  const driver: AppDataAssetStoreDriver & PetSuitePackageExportDriver = {
    readIndexJson: async () => json,
    writeIndexJson: async value => { json = value; },
    writeAssetFile: async (path, bytes) => { files.set(path, bytes); return path; },
    deleteAssetFile: async path => { files.delete(path); },
    assetPathToSrc: path => "asset://localhost/" + path,
    readAssetBytes: async asset => files.get(resolveInstalledUserAssetPath(asset)!) ?? null,
  };
  const result = await importPetSuitePackageBundleWithResult(
    createDefaultPetPreferences(), createPetSuitePackageBundleFromEntries(entries)!, driver,
    { suiteId: "cat", createPackageInstanceId: () => "cat", precomputeTransparentBounds: async () => true },
  );
  if (result.status !== "imported") throw new Error("Fixture import failed");
  const { preferences } = result;
  const base = preferences.suiteLibrary.suites.find(suite => suite.id === "cat")!;
  const index = await loadAppDataAssetStoreIndex(driver);
  const target = { actionGroupId: "break", materialId: "hold-gift" };
  const draft = selectMaterialClip(base, target, { id: "ice", clip: getActiveSuite(preferences).clips!.ice });
  return { base, draft, preferences, index, driver, files, target };
}

afterEach(() => vi.unstubAllGlobals());

describe("clip save preflight", () => {
  it("refuses 114 assets plus 20 sheets, keeps the original shareable and accepts a shared smaller clip", async () => {
    const { preferences, base, draft, target, index, driver } = await installed(100);
    expect(index.assets).toHaveLength(114);
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/128/);
    expect(base.clips?.ice).toBeUndefined();
    expect(await exportActivePetSuitePackageArchive(preferences, driver, base.id)).not.toBeNull();
    const smaller = selectMaterialClip(draft, target, { id: "gift", clip: base.clips!.gift });
    const saved = saveClipDraft(preferences, base, smaller, index);
    expect(await exportActivePetSuitePackageArchive(saved, driver, base.id)).not.toBeNull();
    const stopped = setMaterialClipEnabled(base, "all-flips", false);
    expect(() => saveClipDraft(preferences, base, stopped, index)).not.toThrow();
    const detached = selectMaterialClip(base, { ...target, materialId: "open-gift" }, null);
    expect(() => saveClipDraft(preferences, base, detached, index)).not.toThrow();
  });

  it("allows exactly 128 assets and rejects excess bytes, unavailable pages or a missing idle ref", async () => {
    const { preferences, base, draft, index, driver } = await installed(94);
    const saved = saveClipDraft(preferences, base, draft, index);
    expect(await exportActivePetSuitePackageArchive(saved, driver, base.id)).not.toBeNull();
    const oversized = structuredClone(index);
    oversized.assets.slice(0, 8).forEach(asset => { asset.size = ZPET_PACKAGE_LIMITS.assetMaxBytes; });
    expect(() => saveClipDraft(preferences, base, draft, oversized)).toThrow(/64 MiB/);
    const missing = { ...index, assets: index.assets.filter(asset => !asset.assetId.endsWith("/gift-1")) };
    expect(() => saveClipDraft(preferences, base, draft, missing)).toThrow(/失效/);
    for (const candidate of [base, draft]) {
      delete candidate.appearanceRefs.idle;
      delete candidate.appearanceSources.idle;
      candidate.actionGroupsV2!.groups.find(group => group.id === "idle")!.visual.materialPool.materials = [];
    }
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/静息图/);
  });

  it("counts disabled bindings against the full contour budget", () => {
    const preferences = createDefaultPetPreferences();
    const base = getActiveSuite(preferences);
    const index = { version: 1 as const, assets: [{
      assetId: "user:imported/cat/sheet", mime: "image/webp" as const, size: 222,
      src: "asset://localhost/sheet.webp", source: "imported" as const,
    }] };
    const clip = {
      ...base.clips!.ice, width: 1200, height: 1100, frameCount: 90,
      pages: Array.from({ length: 15 }, () => ({ type: "user" as const, assetId: index.assets[0].assetId })),
    };
    const targets = clipMaterials(base);
    const source = structuredClone(base);
    source.id = "other";
    preferences.suiteLibrary.suites.push(source);
    let draft = base;
    for (const [i, target] of targets.slice(0, 5).entries()) {
      const id = "flip-" + i;
      source.clips![id] = { ...clip, alignment: { ...clip.alignment, centerX: 100 + i } };
      draft = selectMaterialClip(draft, target, { id, clip: source.clips![id] });
      draft = setMaterialClipEnabled(draft, target, false);
    }
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/轮廓/);
  });

  it("reads just the selected external sheets, including a broken last page", async () => {
    const { base, preferences, index, files } = await installed();
    const receiver = getActiveSuite(preferences);
    const draft = selectMaterialClip(receiver, {
      actionGroupId: "rest-popsicle", materialId: receiver.actionGroupsV2!.groups
        .find(group => group.id === "rest-popsicle")!.visual.materialPool.materials[0].id,
    }, { id: "gift", clip: base.clips!.gift });
    const registry = buildInstalledUserAssetRegistry(index);
    const fetch = vi.fn(async (src: string) => {
      const data = files.get(src.slice("asset://localhost/".length));
      return new Response(data ?? null, { status: data ? 200 : 404 });
    });
    vi.stubGlobal("fetch", fetch);
    const verify = () => verifyClipDraftSources(receiver, draft, index, registry, new AbortController().signal);
    await expect(verify()).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    files.delete(fetch.mock.calls[1][0].slice("asset://localhost/".length));
    await expect(verify()).rejects.toThrow(/失效/);
  });
});
