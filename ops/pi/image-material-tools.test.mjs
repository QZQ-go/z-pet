import { describe, expect, it } from "vitest";
import { imageMaterialTools, validateImageMaterialArguments, validateImageMaterialResult } from "./image-material-tools.mjs";

const sourceUrl = "https://fixture.example/page";
const requestedUrl = "https://fixture.example/image.png";
const hash = "a".repeat(64);
const imported = {
  ok: true, code: "imported", artifactPath: `authoring/inputs/web-${hash}.png`,
  provenancePath: `authoring/provenance/web-${hash}.png.json`, bytes: 143, width: 8, height: 6,
  sha256: hash, mediaType: "image/png", provenance: { kind: "web-image", requestedUrl, finalUrl: requestedUrl, sourceUrl },
};
const cropArguments = { path: imported.artifactPath, expectedHash: hash, x: 1, y: 2, width: 3, height: 2 };
const cropped = {
  ok: true, code: "cropped", artifactPath: `authoring/inputs/crop-${hash}.png`,
  provenancePath: `authoring/provenance/crop-${hash}.png.json`, bytes: 102, width: 3, height: 2,
  sha256: hash, mediaType: "image/png", provenance: {
    kind: "local-crop", sourcePath: imported.artifactPath, sourceReceipt: imported.provenancePath,
    sourceSha256: hash, region: { x: 1, y: 2, width: 3, height: 2 },
  },
};

describe("image material tool contracts", () => {
  it("passes the schema-validated public import and local crop arguments to the native bridge", () => {
    const calls = [];
    const [imageImport, imageCrop] = imageMaterialTools((name, args, signal) => calls.push({ name, args, signal }));
    const signal = new AbortController().signal;
    imageImport.execute("first", { url: requestedUrl, sourceUrl }, signal);
    imageCrop.execute("second", cropArguments, signal);
    expect(calls).toEqual([
      { name: "image_import", args: { url: requestedUrl, sourceUrl }, signal },
      { name: "image_crop", args: cropArguments, signal },
    ]);
    for (const args of [{ ...cropArguments, width: 0 }, { ...cropArguments, format: "svg" }, { ...cropArguments, output: "image.png" }]) {
      expect(() => validateImageMaterialArguments("image_crop", args)).toThrow("invalid-arguments");
    }
  });

  it("accepts workspace receipts and preserves a host-reported authorization failure", () => {
    expect(validateImageMaterialResult("image_import", imported)).toEqual(imported);
    expect(validateImageMaterialResult("image_crop", cropped)).toEqual(cropped);
    const denied = { ok: false, code: "permission-denied" };
    expect(validateImageMaterialResult("image_import", denied)).toEqual(denied);
    for (const value of [
      { ...imported, provenancePath: "authoring/provenance/unknown.json" },
      { ...imported, mediaType: "image/webp" },
      { ...imported, provenance: { ...imported.provenance, sourceUrl: "file:///private/art.png" } },
      { ...imported, pixels: "base64-data" },
    ]) {
      expect(() => validateImageMaterialResult("image_import", value)).toThrow("invalid-tool-result");
    }
    expect(() => validateImageMaterialResult("image_crop", { ...cropped, width: 4 })).toThrow("invalid-tool-result");
  });
});
