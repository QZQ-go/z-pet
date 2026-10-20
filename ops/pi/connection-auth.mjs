/**
 * Build the short-lived credential boundary for one z-pet connection.
 *
 * Pi's Models API is provider-scoped, while z-pet credentials are
 * connection-scoped. Keeping the store and resolver here makes chat,
 * auth-status, and future operations use the same no-ambient-credentials
 * contract without persisting anything in the worker.
 */
export function createConnectionCredentialStore(providerId, apiKey) {
  const credential = typeof apiKey === "string" && apiKey.length > 0
    ? { type: "api_key", key: apiKey }
    : undefined;
  const matches = (candidate) => candidate === providerId;
  const check = (options) => options?.signal?.throwIfAborted();
  return {
    read(candidate, options = {}) {
      check(options);
      return Promise.resolve(matches(candidate) ? credential : undefined);
    },
    list(options = {}) {
      check(options);
      return Promise.resolve(credential ? [{ providerId, type: "api_key" }] : []);
    },
    async modify(candidate, fn, options = {}) {
      check(options);
      const current = matches(candidate) ? credential : undefined;
      const next = await fn(current);
      check(options);
      return next ?? current;
    },
    async delete(_candidate, options = {}) {
      check(options);
    },
  };
}

export function createConnectionApiKeyAuth({ allowKeyless = false } = {}) {
  return {
    name: "Connection API key",
    resolve: async ({ credential, signal }) => {
      signal.throwIfAborted();
      if (credential?.key) return { auth: { apiKey: credential.key }, source: "stored credential" };
      if (allowKeyless) return { auth: { apiKey: "zpet-keyless" }, source: "keyless connection" };
      return undefined;
    },
  };
}
