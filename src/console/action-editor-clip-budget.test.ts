import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  // Import the real clips once. The extra gallery entries exercise save and
  // export budgets, so populate their already-installed state directly.
  const idle = index.assets.find(asset => asset.assetId.endsWith("/idle"))!;
  const portraitBytes = files.get(resolveInstalledUserAssetPath(idle)!)!;
  for (let i = 0; i < extraPortraits; i++) {
    const id = "still" + i;
    const assetId = idle.assetId.replace(/idle$/, id);
    const asset = { ...idle, assetId, installedPath: undefined };
    const path = resolveInstalledUserAssetPath(asset)!;
    asset.src = driver.assetPathToSrc(path);
    files.set(path, portraitBytes);
    index.assets.push(asset);
    base.galleryItems.push({
      id, name: id, originalImageName: id + ".webp", src: asset.src, userImageName: "",
      assetRef: { type: "user", assetId },
    });
  }
  json = JSON.stringify(index);
  const target = { actionGroupId: "break", materialId: "hold-gift" };
  const draft = selectMaterialClip(base, target, { id: "ice", clip: getActiveSuite(preferences).clips!.ice });
  return { base, draft, preferences, index, driver, files, target };
}

afterEach(() => vi.unstubAllGlobals());

describe("clip save preflight", () => {
  it("saves and exports a clip above the former 128 asset limit", async () => {
    const { preferences, base, draft, index, driver } = await installed(120);
    const saved = saveClipDraft(preferences, base, draft, index);
    expect(await exportActivePetSuitePackageArchive(saved, driver, base.id)).not.toBeNull();
  });

  it.each([0, 1])("checks the 2048 asset limit with %i excess assets", async (excess) => {
    const clip = getActiveSuite(createDefaultPetPreferences()).clips!.ice;
    const { preferences, base, draft, target, index, driver } = await installed(
      ZPET_PACKAGE_LIMITS.assetMaxCount - 14 - clip.pages.length + excess,
    );
    expect(index.assets.length + clip.pages.length).toBe(2048 + excess);
    if (!excess) {
      const saved = saveClipDraft(preferences, base, draft, index);
      expect(await exportActivePetSuitePackageArchive(saved, driver, base.id)).not.toBeNull();
      return;
    }
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/2048/);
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

  it("allows exactly 512 MiB of assets and rejects one additional byte", async () => {
    const { preferences, base, target, index } = await installed(60);
    const draft = selectMaterialClip(base, target, { id: "gift", clip: base.clips!.gift });
    const { assetMaxBytes, totalAssetMaxBytes } = ZPET_PACKAGE_LIMITS;
    const fullAssets = index.assets.slice(0, 63);
    const [adjustment, ...remainingAssets] = index.assets.slice(63);
    fullAssets.forEach(asset => { asset.size = assetMaxBytes; });
    adjustment.size = totalAssetMaxBytes - 63 * assetMaxBytes
      - remainingAssets.reduce((sum, asset) => sum + asset.size, 0);
    expect(() => saveClipDraft(preferences, base, draft, index)).not.toThrow();
    adjustment.size++;
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/512 MiB/);
    adjustment.size -= 2;
    fullAssets[0].size++;
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/8 MiB/);
  });

  it("rejects unavailable pages or a missing idle ref", async () => {
    const { preferences, base, draft, index } = await installed();
    const missing = { ...index, assets: index.assets.filter(asset => !asset.assetId.endsWith("/gift-1")) };
    expect(() => saveClipDraft(preferences, base, draft, missing)).toThrow(/失效/);
    for (const candidate of [base, draft]) {
      delete candidate.appearanceRefs.idle;
      delete candidate.appearanceSources.idle;
      candidate.actionGroupsV2!.groups.find(group => group.id === "idle")!.visual.materialPool.materials = [];
    }
    expect(() => saveClipDraft(preferences, base, draft, index)).toThrow(/静息图/);
  });

  it("saves individually valid clips beyond the former cumulative contour budget", () => {
    const preferences = createEditablePetPreferences();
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
    expect(Object.values(draft.clips ?? {}).filter(clip => clip.width === 1200)).toHaveLength(5);
    expect(() => saveClipDraft(preferences, base, draft, index)).not.toThrow();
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
