import { describe, expect, it } from "vitest";
import { createConnectionApiKeyAuth, createConnectionCredentialStore } from "./connection-auth.mjs";

describe("connection-scoped Pi auth", () => {
  it("isolates credentials by provider and exposes no ambient fallback", async () => {
    const store = createConnectionCredentialStore("zpet-compatible", "private-key");
    expect(await store.read("zpet-compatible")).toEqual({ type: "api_key", key: "private-key" });
    expect(await store.read("other-provider")).toBeUndefined();
    expect(await store.list()).toEqual([{ providerId: "zpet-compatible", type: "api_key" }]);
    const auth = createConnectionApiKeyAuth();
    await expect(auth.resolve({ credential: await store.read("zpet-compatible"), signal: new AbortController().signal }))
      .resolves.toEqual({ auth: { apiKey: "private-key" }, source: "stored credential" });
    await expect(auth.resolve({ credential: undefined, signal: new AbortController().signal }))
      .resolves.toBeUndefined();
  });

  it("uses only the bounded internal placeholder for explicit keyless execution", async () => {
    const store = createConnectionCredentialStore("local", "");
    const auth = createConnectionApiKeyAuth({ allowKeyless: true });
    await expect(auth.resolve({ credential: await store.read("local"), signal: new AbortController().signal }))
      .resolves.toEqual({ auth: { apiKey: "zpet-keyless" }, source: "keyless connection" });
    expect(await store.list()).toEqual([]);
  });
});
