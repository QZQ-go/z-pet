import { WEB_SEARCH_TOOL_NAME, MAX_SEARCH_CALLS, validateSearchArguments, validateSearchResult, WEB_FETCH_TOOL_NAME, MAX_WEB_FETCH_CALLS, validateWebFetchArguments, validateWebFetchResult } from "./web-tools.mjs";
import { FILE_TOOL_NAMES, PROCESS_TOOL_NAMES, IMAGE_TOOL_NAMES, MAX_IMAGE_TOOL_CALLS, MAX_TOOL_RESULT_FRAME_BYTES, validateFileArguments, validateImageResult } from "./file-tools.mjs";
import { IMAGE_MATERIAL_TOOL_NAMES, validateImageMaterialArguments, validateImageMaterialResult } from "./image-material-tools.mjs";
import { APP_TOOL_NAMES, MAX_APP_TOOL_CALLS, validateAppToolArguments, validateAppToolResult } from "./app-tools.mjs";
import {
  MAX_IMAGE_DATA_CHARS,
  MAX_REQUEST_LINE_BYTES,
  MAX_TOOL_CALLS,
  PET_ACTION_TOOL_NAME,
  PROTOCOL_VERSION,
  validatePetActionResult,
  validateRequest,
  validateToolResult,
} from "./agent.mjs";

const MAX_RESULT_BYTES = MAX_TOOL_RESULT_FRAME_BYTES;
// One bounded image may ride a view_image tool-result frame beside the JSON.
export const MAX_IMAGE_FRAME_BYTES = MAX_IMAGE_DATA_CHARS + 4096;
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const BASE64_DATA = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function sniffImageMime(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return undefined;
}

function validateToolImage(value, result) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2
    || typeof value.mimeType !== "string" || !IMAGE_MIME_TYPES.has(value.mimeType)
    || typeof value.data !== "string" || value.data.length === 0 || value.data.length > MAX_IMAGE_DATA_CHARS
    || !BASE64_DATA.test(value.data)) throw new Error("worker-input");
  const bytes = Buffer.from(value.data, "base64");
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== value.data
    || sniffImageMime(bytes) !== value.mimeType || result?.mimeType !== value.mimeType) throw new Error("worker-input");
  return value;
}

// The native parent owns authorization and filesystem access. This channel carries only one outstanding tool RPC.
export function createWorkerInput(input, controller, emit, pendingChanged = () => {}) {
  let buffer = Buffer.alloc(0);
  let bytes = 0;
  let request;
  let pending;
  let sequence = 0;
  let workSequence = 0;
  let searchSequence = 0;
  let webFetchSequence = 0;
  let actionSequence = 0;
  let appSequence = 0;
  let imageSequence = 0;
  let ended = false;
  let failure;
  let resolveRequest;
  let rejectRequest;
  const firstRequest = new Promise((resolve, reject) => { resolveRequest = resolve; rejectRequest = reject; });
  firstRequest.catch(() => {});

  function fail() {
    failure ??= new Error("worker-input");
    rejectRequest(failure);
    pending?.reject(failure);
    pending = undefined;
    input.pause();
    controller.abort();
  }

  function line(raw) {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!request) {
      request = validateRequest(value);
      resolveRequest(request);
      return;
    }
    if (!pending || value?.version !== PROTOCOL_VERSION || value.type !== "tool-result"
      || value.id !== pending.id || ![4, 5].includes(Object.keys(value).length)
      || (Object.keys(value).length === 5 && value.image === undefined)) throw new Error("worker-input");
    // Only image tools may carry the dedicated image channel; other frames reject it.
    const image = value.image === undefined ? undefined
      : IMAGE_TOOL_NAMES.includes(pending.name) ? validateToolImage(value.image, value.result) : undefined;
    if (value.image !== undefined && image === undefined) throw new Error("worker-input");
    const name = pending.name;
    let result;
    if (IMAGE_TOOL_NAMES.includes(name)) {
      result = validateImageResult(value.result, {
        toolName: name, hasImage: image !== undefined, imageMimeType: image?.mimeType,
      });
    } else if (FILE_TOOL_NAMES.includes(name) || PROCESS_TOOL_NAMES.includes(name)) {
      result = validateToolResult(value.result, name);
    } else if (name === WEB_SEARCH_TOOL_NAME) {
      result = validateSearchResult(value.result);
    } else if (name === WEB_FETCH_TOOL_NAME) {
      result = validateWebFetchResult(value.result);
    } else if (IMAGE_MATERIAL_TOOL_NAMES.includes(name)) {
      result = validateImageMaterialResult(name, value.result);
    } else if (APP_TOOL_NAMES.includes(name)) {
      result = validateAppToolResult(name, value.result);
    } else {
      result = validatePetActionResult(value.result);
    }
    const completion = pending;
    pending = undefined;
    pendingChanged(false);
    completion.resolve(image ? { result, image } : result);
  }

  const onData = (chunk) => {
    if (failure) return;
    try {
      bytes += chunk.length;
      if (bytes > MAX_REQUEST_LINE_BYTES + (MAX_TOOL_CALLS + 1) * (MAX_RESULT_BYTES + 1)
        + MAX_IMAGE_TOOL_CALLS * (MAX_IMAGE_FRAME_BYTES + 1) + 1) throw new Error("input-budget");
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const newline = buffer.indexOf(10);
        // The pending image tool may receive one bounded image beside its JSON result.
        const limit = !request ? MAX_REQUEST_LINE_BYTES
          : pending && IMAGE_TOOL_NAMES.includes(pending.name) ? MAX_RESULT_BYTES + MAX_IMAGE_FRAME_BYTES
          : MAX_RESULT_BYTES;
        if (newline === -1) {
          if (buffer.length > limit) throw new Error("input-budget");
          break;
        }
        if (newline > limit) throw new Error("input-budget");
        const current = buffer.subarray(0, newline);
        buffer = buffer.subarray(newline + 1);
        line(current);
      }
    } catch { fail(); }
  };
  const onEnd = () => {
    ended = true;
    // The parent keeps stdin open until completion. EOF always means its request owner is gone.
    fail();
  };
  const onAbort = () => fail();
  input.on("data", onData);
  input.once("end", onEnd);
  input.once("error", fail);
  controller.signal.addEventListener("abort", onAbort, { once: true });

  return {
    readRequest: () => firstRequest,
    executeTool: async (name, args, signal) => {
      const isFile = FILE_TOOL_NAMES.includes(name) || PROCESS_TOOL_NAMES.includes(name);
      const isMaterial = IMAGE_MATERIAL_TOOL_NAMES.includes(name);
      const isFetch = name === WEB_FETCH_TOOL_NAME;
      const isDaily = PROCESS_TOOL_NAMES.includes(name) || isMaterial || isFetch;
      const isWork = isFile || isDaily || name === WEB_SEARCH_TOOL_NAME;
      const isImage = IMAGE_TOOL_NAMES.includes(name);
      // view_image needs a vision-capable chat route; analyze_image only needs
      // the host's frozen analysis route (ZP-2026-0159 C).
      const enabled = name === "view_image" ? request?.fileTools && request?.imageTools
        : name === "analyze_image" ? request?.fileTools && request?.imageAnalysis
        : isDaily ? request?.dailyTools
        : isFile ? request?.fileTools
        : name === WEB_SEARCH_TOOL_NAME ? request?.webSearch
        : name === PET_ACTION_TOOL_NAME ? request?.petFeedback
        : APP_TOOL_NAMES.includes(name) && request?.appTools;
      if (!enabled || failure || ended || pending || signal?.aborted
        || (isWork && workSequence >= MAX_TOOL_CALLS)
        || (isImage && imageSequence >= MAX_IMAGE_TOOL_CALLS)
        || (name === WEB_SEARCH_TOOL_NAME && searchSequence >= MAX_SEARCH_CALLS)
        || (isFetch && webFetchSequence >= MAX_WEB_FETCH_CALLS)
        || (name === PET_ACTION_TOOL_NAME && actionSequence >= 1)
        || (APP_TOOL_NAMES.includes(name) && appSequence >= MAX_APP_TOOL_CALLS)) throw new Error("tool-unavailable");
      if (isFile) validateFileArguments(name, args);
      if (isFetch) { validateWebFetchArguments(args); webFetchSequence++; }
      if (isMaterial) validateImageMaterialArguments(name, args);
      if (name === WEB_SEARCH_TOOL_NAME) { validateSearchArguments(args); searchSequence++; }
      if (APP_TOOL_NAMES.includes(name)) { validateAppToolArguments(name, args); appSequence++; }
      if (isImage) imageSequence++;
      if (isWork) workSequence++;
      if (name === PET_ACTION_TOOL_NAME) actionSequence++;
      const id = `tool-${++sequence}`;
      const result = new Promise((resolve, reject) => { pending = { id, name, resolve, reject }; });
      // Attach the rejection handler before writing, because the parent may close stdin immediately.
      const settled = result.then((value) => ({ value }), () => ({ error: true }));
      const abort = () => fail();
      signal?.addEventListener("abort", abort, { once: true });
      try {
        pendingChanged(true);
        await emit({ type: "tool-call", id, name, arguments: args });
        const outcome = await settled;
        if (outcome.error || failure || signal?.aborted) throw new Error("tool-unavailable");
        return outcome.value;
      } catch {
        fail();
        throw new Error("tool-unavailable");
      } finally {
        pendingChanged(false);
        signal?.removeEventListener("abort", abort);
      }
    },
    dispose: () => {
      controller.signal.removeEventListener("abort", onAbort);
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      input.removeListener("error", fail);
      pending?.reject(new Error("worker-closed"));
      pending = undefined;
      buffer = Buffer.alloc(0);
      input.destroy();
    },
  };
}
