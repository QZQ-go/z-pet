import { getBuiltinModelDataGeneratedAt, getBuiltinModels } from "@earendil-works/pi-ai/providers/all";

// The full provider registry is a build/development dependency only. Production
// catalog workers consume the bounded JSON snapshot emitted by build-runtime.
export function getBuiltinCatalogData(providerIds) {
  const providers = {};
  for (const providerId of providerIds) {
    providers[providerId] = getBuiltinModels(providerId)
      .filter((model) => model?.type === "chat")
      .map((model) => ({
        id: model.id,
        type: "chat",
        provider: model.provider,
        ...(model.name ? { name: model.name } : {}),
        ...(model.api ? { api: model.api } : {}),
        ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
        ...(model.maxTokens ? { maxTokens: model.maxTokens } : {}),
        ...(model.input ? { input: model.input } : {}),
        ...(model.compat?.supportsStrictMode !== undefined ? { compat: { supportsStrictMode: model.compat.supportsStrictMode } } : {}),
      }));
  }
  return { generatedAt: new Date(getBuiltinModelDataGeneratedAt()).toISOString(), providers };
}
