import { afterEach, describe, expect, it, vi } from "vitest";
import { createPetSuiteClipPackageFixture } from "../suite/pet-suite-clip-package-fixture";
import { createPetSuitePackageBundleFromEntries } from "../suite/pet-suite-package-source";
import { importPetSuitePackageBundleWithResult } from "../state/pet-preferences-package-io";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getActiveSuite, setActiveSuiteInPreferences } from "../state/pet-preferences-service-state";
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { buildInstalledUserAssetRegistry } from "../asset-store/pet-installed-asset-store";
import { resolveClip } from "../runtime/pet-clip-resolver";
import { createPetRuntimeProjectionFromPreferences } from "./runtime-projection";
import { createPetRuntimeMaterialSelector } from "../runtime/pet-runtime-material-selector";

async function installPixelCat() {
  const bundle = createPetSuitePackageBundleFromEntries(createPetSuiteClipPackageFixture())!;
  let index: string | null = null;
  const assets = new Map<string, Uint8Array>();
  const driver: AppDataAssetStoreDriver = {
    async readIndexJson() { return index; },
    async writeIndexJson(value) { index = value; },
    async writeAssetFile(path, bytes) { assets.set(path, bytes); return path; },
    async deleteAssetFile(path) { assets.delete(path); },
    assetPathToSrc(path) { return "asset://local/" + path; },
  };
  const result = await importPetSuitePackageBundleWithResult(createDefaultPetPreferences(), bundle, driver, {
    createPackageInstanceId: () => "pixel-cat", precomputeTransparentBounds: async () => false,
  });
  if (result.status !== "imported") throw new Error(JSON.stringify(result));
  const preferences = setActiveSuiteInPreferences(result.preferences, result.importedSuiteId);
  const registry = buildInstalledUserAssetRegistry(await loadAppDataAssetStoreIndex(driver));
  vi.stubGlobal("fetch", async (src: string) => {
    const bytes = assets.get(src.replace("asset://local/", ""));
    return bytes ? new Response(bytes) : new Response(null, {status: 404});
  });
  const project = () => createPetRuntimeProjectionFromPreferences(preferences, {installedAssetRegistry: registry});
  const projection = structuredClone(project());
  const group = projection.runtimeFreeActivityActionGroups.find(g => g.id === "break")!;
  const pin = (id: string) => {
    const candidate = createPetRuntimeMaterialSelector(() => { throw new Error("Unexpected draw"); })(group, id, "preview")?.selection;
    if (candidate?.kind !== "clip-candidate") throw new Error("Clip missing: " + id);
    return candidate;
  };
  return {preferences, registry, projection, project, pin, group, source: projection.clipSource!, signal: new AbortController().signal};
}

afterEach(() => vi.unstubAllGlobals());

describe("installed clip sources", () => {
  it("installs the v4 cat, resolves the right still, and reads 49 / 7 real frames and non-aligned masks", async () => {
    const {projection, group, source, signal, pin} = await installPixelCat();
    expect(projection.triggerBindings["pet-click.body"]?.actionGroupId).toBe("break");
    expect(projection.triggerBindings["scheduler.free-activity"]?.poolActionGroupIds).toEqual(["break"]);
    const materials = group.materialPool.enabledMaterials;
    expect(materials.map(m => m.id)).toEqual(["yawn", "open-gift", "hold-gift"]);
    expect(materials[1].src).toBe(materials[2].src);
    expect(materials[1].src).not.toBe(source.idleSrc);
    expect(materials[2].clipRef).toBeUndefined();
    for (const [id, count, pages] of [["yawn", 49, 9], ["open-gift", 7, 2]] as const) {
      const resolved = await resolveClip(source, pin(id), source.revision, signal);
      if (!resolved.ok) throw new Error(resolved.reason);
      expect(resolved.description).toMatchObject({frameCount: count, pageCount: pages, width: 13, height: 15});
      for (let i = 0; i < pages; i++) {
        const { image, masks } = await resolved.description.decodePage(i, signal);
        expect(masks.length).toBe(Math.min(6, count - i * 6) * 25);
        expect(image).toMatchObject({width: 39, height: 30});
        image.close();
      }
    }
  });

  it("uses the installed idle digest only to choose a flip clip's entry", async () => {
    const {preferences, project, pin, source, signal} = await installPixelCat();
    const clips = getActiveSuite(preferences).clips!;
    clips.gift.entryIdleSha256 = clips.yawn.idleSha256;
    const matching = project().clipSource!;
    expect(matching.revision).not.toBe(source.revision);
    const gift = pin("open-gift");
    expect(await resolveClip(matching, gift, matching.revision, signal)).toMatchObject({
      ok: true, entryIdleMatch: true, description: {kind: "flip"},
    });
    for (const idleSrc of [matching.clips[0].pages[0].src, "asset://local/missing"]) {
      const changed = {...matching, idleSrc};
      expect(await resolveClip(changed, gift, changed.revision, signal)).toMatchObject({
        ok: true, entryIdleMatch: false, description: {kind: "flip"},
      });
    }
  });

  it("keeps the clip on a stalled optional idle read but respects a cancelled playback", async () => {
    const {preferences, project, pin} = await installPixelCat();
    const clips = getActiveSuite(preferences).clips!;
    clips.gift.entryIdleSha256 = clips.yawn.idleSha256;
    const source = project().clipSource!;
    vi.stubGlobal("fetch", (_src: string, {signal}: {signal: AbortSignal}) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {once: true});
    }));
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const resolve = () => resolveClip(source, pin("open-gift"), source.revision, controller.signal);
      const stalled = resolve();
      await vi.advanceTimersByTimeAsync(500);
      await expect(stalled).resolves.toMatchObject({ok: true, entryIdleMatch: false});
      const cancelled = resolve();
      controller.abort();
      await expect(cancelled).resolves.toEqual({ok: false, reason: "stale"});
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("verifies ownership, idle pose, enabled binding and frozen page identity", async () => {
    const {preferences, registry, project, pin, source, signal} = await installPixelCat();
    const gift = pin("open-gift");
    // The body click is bound to this free-activity group. Even its idle
    // clip stays exclusive to the scheduler and explicit previews.
    const clicked = { ...pin("yawn"), source: "pet-click.body" as const };
    expect(await resolveClip(source, clicked, source.revision, signal)).toEqual({ok: false, reason: "stale"});
    for (const override of [
      {suiteId: "other"}, {actionGroupId: "other"}, {materialId: "hold-gift"}, {clipRef: {id: "yawn", enabled: true}},
    ]) {
      expect(await resolveClip(source, {...gift, ...override}, source.revision, signal)).toEqual({ok: false, reason: "stale"});
    }
    expect(await resolveClip(source, gift, "old", signal)).toEqual({ok: false, reason: "stale"});
    expect(project().clipSource?.revision).toBe(source.revision);
    const ref = getActiveSuite(preferences).clips!.gift.pages[0];
    const original = registry[ref.assetId];
    registry[ref.assetId] = {...original, src: "asset://local/unavailable"};
    const changed = project().clipSource!;
    expect(changed.revision).not.toBe(source.revision);
    const resolved = await resolveClip(source, gift, source.revision, signal);
    if (!resolved.ok) throw new Error(resolved.reason);
    expect((await resolved.description.readPage(0, signal)).size).toBeGreaterThan(0);
    delete registry[ref.assetId];
    const missing = project().clipSource!;
    expect(await resolveClip(missing, gift, missing.revision, signal)).toEqual({ok: false, reason: "missing"});
    const originalIdle = preferences.appearanceSources.idle;
    preferences.appearanceSources.idle = original.src;
    const mismatch = project().clipSource!;
    expect(await resolveClip(mismatch, pin("yawn"), mismatch.revision, signal)).toEqual({ok: false, reason: "idle-mismatch"});
    preferences.appearanceSources.idle = originalIdle;
    const restored = project().clipSource!;
    expect(await resolveClip(restored, pin("yawn"), restored.revision, signal)).toMatchObject({ok: true});
  });
});
