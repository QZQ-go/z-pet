import { getBuiltinModelDataGeneratedAt, getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import {
  CATALOG_OPERATION,
  CATALOG_PAGE_BYTES,
  CATALOG_PAGE_SIZE,
  CATALOG_SCHEMA_VERSION,
  catalogBindingSummary,
  createPiModelCatalog as createCatalogFromSource,
  listPiModelCatalogPage as listCatalogFromSource,
  toCatalogModel,
} from "./model-catalog-core.mjs";

export { CATALOG_OPERATION, CATALOG_PAGE_BYTES, CATALOG_PAGE_SIZE, CATALOG_SCHEMA_VERSION, catalogBindingSummary, toCatalogModel };

const generatedAt = getBuiltinModelDataGeneratedAt();
const sourceOptions = {
  getModels: (providerId) => getBuiltinModels(providerId),
  generatedAt,
};

export function createPiModelCatalog(input = {}, catalogData) {
  return createCatalogFromSource(input, optionsFor(catalogData));
}

export function listPiModelCatalogPage(input = {}, catalogData) {
  return listCatalogFromSource(input, optionsFor(catalogData));
}

function optionsFor(catalogData) {
  if (!catalogData || typeof catalogData !== "object" || !catalogData.providers) return sourceOptions;
  const parsedGeneratedAt = typeof catalogData.generatedAt === "string" ? Date.parse(catalogData.generatedAt) : undefined;
  return {
    generatedAt: Number.isFinite(parsedGeneratedAt) ? parsedGeneratedAt : undefined,
    getModels: (providerId) => catalogData.providers[providerId] ?? [],
  };
}
