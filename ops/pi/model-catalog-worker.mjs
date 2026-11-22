import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG_OPERATION, listPiModelCatalogPage } from "./model-catalog-core.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";
import { CATALOG_PROTOCOL_VERSION } from "./protocol-versions.mjs";

export { CATALOG_PROTOCOL_VERSION };
export const CATALOG_READY_FRAME = {
  version: CATALOG_PROTOCOL_VERSION,
  event: { type: "ready", sdk: PI_SDK_VERSION, node: process.versions.node },
};

const API_FORMATS = new Set([
  "openai-responses",
  "openai-chat-completions",
  "anthropic-messages",
  "gemini-generate-content",
]);
const REQUEST_KEYS = new Set([
  "version", "requestId", "operation", "providerId", "servicePresetId",
  "apiFormat", "baseURL", "modelId", "cursor",
]);

/**
 * Validate and execute the narrow catalog operation. It deliberately has no
 * credential field and never invokes a provider endpoint.
 */
export function runCatalogListOperation(value, catalogData = {}) {
  const request = validateCatalogRequest(value);
  const generatedAt = typeof catalogData.generatedAt === "string" ? Date.parse(catalogData.generatedAt) : undefined;
  const result = listPiModelCatalogPage(request, {
    generatedAt: Number.isFinite(generatedAt) ? generatedAt : undefined,
    getModels: (providerId) => catalogData.providers?.[providerId] ?? [],
  });
  return {
    version: CATALOG_PROTOCOL_VERSION,
    event: {
      type: "operation-result",
      requestId: request.requestId,
      operation: CATALOG_OPERATION,
      result,
    },
  };
}

export function validateCatalogRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || [...Object.keys(value)].some((key) => !REQUEST_KEYS.has(key))
    || value.version !== CATALOG_PROTOCOL_VERSION
    || value.operation !== CATALOG_OPERATION
    || typeof value.requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId)
    || typeof value.providerId !== "string" || !value.providerId.trim() || value.providerId.length > 128
    || (value.servicePresetId !== undefined && (typeof value.servicePresetId !== "string" || value.servicePresetId.length > 128))
    || (value.apiFormat !== undefined && (typeof value.apiFormat !== "string" || !API_FORMATS.has(value.apiFormat)))
    || (value.baseURL !== undefined && (typeof value.baseURL !== "string" || value.baseURL.length > 2048 || !safeBaseURL(value.baseURL)))
    || (value.modelId !== undefined && (typeof value.modelId !== "string" || value.modelId.length > 256))
    || (value.cursor !== undefined && (typeof value.cursor !== "string" || value.cursor.length > 4096))) {
    throw new Error("invalid-catalog-request");
  }
  return {
    version: CATALOG_PROTOCOL_VERSION,
    operation: CATALOG_OPERATION,
    requestId: value.requestId,
    providerId: value.providerId.trim(),
    ...(value.servicePresetId !== undefined ? { servicePresetId: value.servicePresetId.trim() } : {}),
    ...(value.apiFormat !== undefined ? { apiFormat: value.apiFormat } : {}),
    ...(value.baseURL !== undefined ? { baseURL: value.baseURL.trim() } : {}),
    ...(value.modelId !== undefined ? { modelId: value.modelId.trim() } : {}),
    ...(value.cursor !== undefined ? { cursor: value.cursor } : {}),
  };
}

function safeBaseURL(value) {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:")
      && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export async function runCatalogWorker({ input = process.stdin, output = process.stdout } = {}) {
  await writeFrame(output, CATALOG_READY_FRAME);
  const source = await readAll(input);
  const line = source.split("\n").find((entry) => entry.trim());
  if (!line) throw new Error("missing-catalog-request");
  const catalogData = await readCatalogData();
  const frame = runCatalogListOperation(JSON.parse(line), catalogData);
  await writeFrame(output, frame);
  return frame;
}

function writeFrame(output, frame) {
  return new Promise((resolve, reject) => output.write(`${JSON.stringify(frame)}\n`, (error) => error ? reject(error) : resolve()));
}

async function readCatalogData() {
  try {
    return JSON.parse(await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "model-catalog-data.json"), "utf8"));
  } catch {
    // Source checkout tests and malformed packages fail closed to an empty catalog.
    return {};
  }
}

async function readAll(input) {
  const chunks = [];
  for await (const chunk of input) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

// Compare the executable basename instead of import.meta.url: esbuild keeps
// the latter's source URL semantics when producing the packaged worker.
if (process.argv[1] && path.basename(process.argv[1]) === "model-catalog-worker.mjs") {
  try {
    await runCatalogWorker();
  } catch (error) {
    process.stderr.write(`catalog worker failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
