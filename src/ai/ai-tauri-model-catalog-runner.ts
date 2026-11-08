import { invoke as tauriInvoke } from "@tauri-apps/api/core"
import type { AiApiFormat } from "./ai-model-routing"
import {
  toAiCatalogModel,
  type AiModelCatalogDto,
} from "./ai-model-catalog"
import type { AiServicePresetId } from "./ai-service-preset-catalog"

export const AI_TAURI_MODEL_CATALOG_COMMAND = "ai_get_model_catalog"

export type AiModelCatalogQuery = {
  providerId: string
  servicePresetId?: AiServicePresetId
  apiFormat?: AiApiFormat
  baseURL?: string
  modelId?: string
  cursor?: string
}

export type AiModelCatalogRunner = (query: AiModelCatalogQuery) => Promise<AiModelCatalogDto>
export type AiTauriModelCatalogInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

function normalizeCatalog(value: unknown): AiModelCatalogDto {
  if (!isRecord(value)
    || value.schemaVersion !== 1
    || typeof value.sdkVersion !== "string"
    || typeof value.catalogRevision !== "string"
    || typeof value.profileId !== "string"
    || typeof value.upstreamProviderId !== "string"
    || !Array.isArray(value.models)) {
    throw new Error("invalid-model-catalog")
  }
  const models = value.models.map(toAiCatalogModel).filter((model): model is NonNullable<typeof model> => Boolean(model))
  return {
    schemaVersion: 1,
    sdkVersion: value.sdkVersion,
    catalogRevision: value.catalogRevision,
    ...(typeof value.generatedAt === "string" ? { generatedAt: value.generatedAt } : {}),
    profileId: value.profileId,
    upstreamProviderId: value.upstreamProviderId,
    models,
    ...(isRecord(value.binding) ? { binding: value.binding as AiModelCatalogDto["binding"] } : {}),
    ...(typeof value.nextCursor === "string" ? { nextCursor: value.nextCursor } : {}),
  }
}

export function createTauriAiModelCatalogRunner(input: { invoke?: AiTauriModelCatalogInvoker } = {}): AiModelCatalogRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))
  return async (query) => normalizeCatalog(await invoke(AI_TAURI_MODEL_CATALOG_COMMAND, {
    providerId: query.providerId,
    ...(query.servicePresetId ? { servicePresetId: query.servicePresetId } : {}),
    ...(query.apiFormat ? { apiFormat: query.apiFormat } : {}),
    ...(query.baseURL ? { baseUrl: query.baseURL } : {}),
    ...(query.modelId ? { modelId: query.modelId } : {}),
    ...(query.cursor ? { cursor: query.cursor } : {}),
  }))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
