import { createHash } from 'node:crypto';

/**
 * Reads what a client without an account sees: plain HTTPS, no Authorization
 * header, no cookie jar. The static feed and every OSS object are public web
 * addresses, so their readback goes through here rather than through a provider
 * SDK that might quietly add credentials.
 */

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_MAX_BYTES = 1024 * 1024 * 1024;

export class AnonymousReadError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AnonymousReadError';
    this.code = code;
  }
}

function assertHttps(url, label) {
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    throw new AnonymousReadError('anonymous-url', `${label} requires an absolute HTTPS URL, received ${String(url).slice(0, 200)}`);
  }
}

export function sha256Bytes(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function createAnonymousReader({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_BYTES,
} = {}) {
  async function open(url, { method = 'GET' } = {}) {
    assertHttps(url, `anonymous ${method}`);
    try {
      return await fetchImpl(url, { method, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new AnonymousReadError('anonymous-transport', `${method} ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function failure(url, response) {
    if (response.status === 404) return new AnonymousReadError('anonymous-missing', `${url} returned 404`);
    const detail = (await response.text().catch(() => '')).slice(0, 200);
    return new AnonymousReadError('anonymous-http', `${url} returned HTTP ${response.status}: ${detail}`);
  }

  /** `HEAD` as an existence probe: the status is the answer, so 404 is not an error. */
  async function head(url) {
    const response = await open(url, { method: 'HEAD' });
    await response.body?.cancel();
    return { status: response.status, headers: response.headers };
  }

  /** Downloads the whole body and refuses anything but the file itself: an HTML page served with 200 is a failure. */
  async function download(url) {
    const response = await open(url);
    if (!response.ok) throw await failure(url, response);
    const contentType = response.headers.get('content-type') ?? '';
    if (/text\/html/i.test(contentType)) {
      await response.body?.cancel();
      throw new AnonymousReadError('anonymous-html', `${url} served an HTML page instead of the file`);
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > maxBytes) throw new AnonymousReadError('anonymous-payload-too-large', `${url} exceeded ${maxBytes} bytes`);
      chunks.push(Buffer.from(chunk));
    }
    return { bytes: Buffer.concat(chunks), contentType, headers: response.headers };
  }

  async function json(url) {
    const { bytes, contentType } = await download(url);
    if (!/json/i.test(contentType)) {
      throw new AnonymousReadError('anonymous-not-json', `${url} served ${contentType || 'an unknown content type'} instead of JSON`);
    }
    try {
      return JSON.parse(bytes.toString('utf8'));
    } catch (error) {
      throw new AnonymousReadError('anonymous-invalid-json', `${url} did not return JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { head, download, json };
}
