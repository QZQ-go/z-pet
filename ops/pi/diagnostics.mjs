// Developer-only stderr diagnostics. stdout remains the versioned worker protocol.
// String/event budgets stay above the bundled capability system prompt (~24.6K
// chars), so a captured provider request body is auditable without truncation.
export const MAX_DIAGNOSTIC_EVENT_BYTES = 64 * 1024;
export const MAX_DIAGNOSTIC_BYTES = 512 * 1024;
const MAX_STRING_CHARS = 32 * 1024;
const REDACTED = "[redacted]";
const TRUNCATED = "[truncated]";
const SENSITIVE_KEY = /^(?:.*(?:api[_-]?key|password|passwd|secret|credential|authorization|cookie|access[_-]?token|refresh[_-]?token)|headers|token)$/i;
const BINARY_KEY = /^(?:b64_json|base64|image_data|audio_data|binary)$/i;

export function createDiagnosticWriter({ mode = process.env.ZPET_CHAT_DIAGNOSTICS, write = (line) => process.stderr.write(line, () => {}) } = {}) {
  const secrets = new Set();
  let written = 0;
  let stopped = false;
  const enabled = mode === "detailed";

  function cleanString(value) {
    // Include enough lookahead to redact a credential crossing the output boundary.
    const lookahead = Math.max(256, ...[...secrets].map((secret) => secret.length));
    let result = value.slice(0, MAX_STRING_CHARS + lookahead);
    for (const secret of secrets) result = result.split(secret).join(REDACTED);
    result = result
      .replace(/\bdata:[^\s"'<>]*/gi, "[data omitted]")
      .replace(/\bBearer\s+[^\s"'<>;,]+/gi, `Bearer ${REDACTED}`)
      .replace(/\bsk-[a-zA-Z0-9_-]+/g, REDACTED)
      .replace(/((?:api[_-]?key|password|secret|access[_-]?token|refresh[_-]?token|authorization)["']?\s*[=:]\s*["']?)[^\s"'<>;,}&]+/gi, `$1${REDACTED}`)
      .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[redacted]@");
    return result.length > MAX_STRING_CHARS || value.length > MAX_STRING_CHARS + lookahead
      ? `${result.slice(0, MAX_STRING_CHARS)}${TRUNCATED}` : result;
  }

  function sanitize(value, seen = new WeakSet(), budget = { nodes: 1024, chars: 48 * 1024 }, depth = 0) {
    if (--budget.nodes < 0 || depth > 8 || budget.chars <= 0) return TRUNCATED;
    if (typeof value === "string") {
      const cleaned = cleanString(value);
      const result = cleaned.slice(0, budget.chars);
      budget.chars -= result.length;
      return result.length < cleaned.length ? `${result}${TRUNCATED}` : result;
    }
    if (value == null || typeof value === "boolean" || typeof value === "number") return value;
    if (typeof value !== "object") return `[${typeof value}]`;
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Blob) return "[binary omitted]";
    if (seen.has(value)) return "[circular]";
    seen.add(value);
    if (value instanceof Error) {
      const result = { name: cleanString(value.name), message: cleanString(value.message), stack: cleanString(value.stack ?? "") };
      if (value.cause !== undefined) result.cause = depth < 3 ? sanitize(value.cause, seen, budget, depth + 1) : TRUNCATED;
      return result;
    }
    const result = Array.isArray(value) ? [] : {};
    let count = 0;
    // Stop enumeration early instead of constructing an unbounded Object.entries array.
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      if (count++ >= 128 || budget.nodes <= 0) { result[Array.isArray(value) ? result.length : "_truncated"] = true; break; }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      const safeKey = cleanString(key);
      const item = SENSITIVE_KEY.test(key) ? REDACTED : BINARY_KEY.test(key) ? "[binary omitted]"
        : descriptor && "value" in descriptor ? sanitize(descriptor.value, seen, budget, depth + 1) : "[accessor omitted]";
      if (Array.isArray(value)) result.push(item);
      else Object.defineProperty(result, safeKey, { value: item, enumerable: true, configurable: true });
    }
    return result;
  }

  const diagnostic = (stage, detail) => {
    if (!enabled || stopped) return;
    try {
      const safeStage = cleanString(String(stage)).slice(0, 128);
      const safeDetail = sanitize(detail);
      let line = `${JSON.stringify({ stage: safeStage, detail: safeDetail })}\n`;
      if (Buffer.byteLength(line) > MAX_DIAGNOSTIC_EVENT_BYTES) {
        // Keep valid JSON even when the full structured event exceeds the per-event budget.
        const preview = JSON.stringify(safeDetail).slice(0, 4096);
        line = `${JSON.stringify({ stage: safeStage, detail: { truncated: true, preview } })}\n`;
      }
      const size = Buffer.byteLength(line);
      const exhausted = `${JSON.stringify({ stage: "diagnostic.truncated", detail: { reason: "worker-diagnostic-budget", limitBytes: MAX_DIAGNOSTIC_BYTES } })}\n`;
      if (written + size + Buffer.byteLength(exhausted) > MAX_DIAGNOSTIC_BYTES) {
        stopped = true;
        write(exhausted);
        return;
      }
      written += size;
      // The worker-wide byte budget also bounds the optional pipe's pending write queue.
      write(line);
    } catch { /* Diagnostics must not change request behavior. */ }
  };
  diagnostic.enabled = enabled;
  diagnostic.registerSecret = (secret) => {
    if (enabled && typeof secret === "string" && secret && secret.length <= 512 * 1024) secrets.add(secret);
  };
  return diagnostic;
}

export function diagnosticEndpoint(value) {
  try {
    const url = new URL(String(value));
    // No credentials, query parameters, fragments, or arbitrary endpoint path segments.
    return { origin: url.origin, operation: url.pathname.endsWith("/chat/completions") ? "chat/completions" : url.pathname.endsWith("/responses") ? "responses" : "other" };
  } catch { return { origin: "invalid", operation: "unknown" }; }
}

// Provider wire image containers (Anthropic base64 blocks, OpenAI image_url /
// input_image parts, Gemini inlineData) never enter the diagnostic journal;
// the host-side counterpart is chat_diagnostics::without_images.
const IMAGE_BLOCK_TYPES = new Set(["image", "input_image", "image_url"]);
const IMAGE_DATA_KEYS = new Set(["inlineData", "inline_data"]);

function withoutImagePayloads(value) {
  if (Array.isArray(value)) return value.map(withoutImagePayloads);
  if (!value || typeof value !== "object") return value;
  if (typeof value.type === "string" && IMAGE_BLOCK_TYPES.has(value.type)) {
    return { omitted: true, reason: "image-content" };
  }
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = IMAGE_DATA_KEYS.has(key) ? { omitted: true, reason: "image-content" } : withoutImagePayloads(item);
  }
  return result;
}

export function diagnosticBody(value) {
  if (typeof value !== "string") return { omitted: "non-text-body" };
  // SDK requests may include previous tool results; don't parse an unbounded body for logging.
  if (value.length > 1024 * 1024) return { omitted: "body-budget", characters: value.length };
  try { return withoutImagePayloads(JSON.parse(value)); } catch { return value; }
}

// A preview ends at an arbitrary byte boundary. Omit its final word/JSON fragment
// so that partial credentials and data URL tails never escape exact redaction.
export function diagnosticResponsePreview(value, truncated, contentType) {
  if ((contentType && !/(?:text\/|json|xml|javascript)/i.test(contentType))
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) return { omitted: "non-text-body" };
  if (!truncated) return diagnosticBody(value);
  const boundary = Math.max(value.lastIndexOf("\n"), value.lastIndexOf(" "), value.lastIndexOf(","));
  return boundary < 0 ? "[truncated]" : `${value.slice(0, boundary)} [truncated]`;
}

// Provider failures sometimes return a terse body that carries no reason. Keep a
// bounded, allowlisted header digest so the failing hop (edge, gateway, upstream)
// and any rate-limit signal stay visible; credential-bearing names never qualify.
const RESPONSE_HEADER_NAMES = new Set([
  "content-type", "content-length", "date", "server", "via", "retry-after",
  "request-id", "x-request-id", "x-trace-id", "cf-ray", "cf-cache-status", "cf-mitigated",
]);
const RESPONSE_HEADER_PREFIXES = ["x-opencode-", "x-ratelimit-", "x-zen-"];
const UNSAFE_RESPONSE_HEADER = /(?:auth|cookie|token|secret|key|credential|session)/i;
const MAX_RESPONSE_HEADER_ENTRIES = 16;
const MAX_RESPONSE_HEADER_VALUE_CHARS = 200;

export function diagnosticResponseHeaders(headers) {
  let entries;
  try {
    entries = typeof headers?.entries === "function" ? [...headers.entries()]
      : headers && typeof headers === "object" ? Object.entries(headers) : [];
  } catch { return { omitted: "unreadable-headers" }; }

  const digest = {};
  let kept = 0;
  for (const [rawName, rawValue] of entries) {
    const name = String(rawName).toLowerCase().slice(0, 64);
    if (UNSAFE_RESPONSE_HEADER.test(name)) continue;
    if (!RESPONSE_HEADER_NAMES.has(name) && !RESPONSE_HEADER_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
    if (kept++ >= MAX_RESPONSE_HEADER_ENTRIES) break;
    digest[name] = String(rawValue).slice(0, MAX_RESPONSE_HEADER_VALUE_CHARS);
  }
  return kept ? digest : { omitted: "no-allowlisted-headers" };
}
