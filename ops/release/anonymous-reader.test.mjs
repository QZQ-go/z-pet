import { describe, expect, it } from 'vitest';
import { createAnonymousReader } from './anonymous-reader.mjs';

/** Serves canned answers without any network: each call maps to a `Response`. */
function serve(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers ?? null });
    const route = routes.find(([pattern]) => pattern === url);
    if (!route) return new Response('missing', { status: 404 });
    return route[1]();
  };
  return { fetchImpl, calls };
}

const URL_ = 'https://updates.example.invalid/z-pet-updates/stable/latest.json';
const reader = (routes, options) => createAnonymousReader({ fetchImpl: serve(routes).fetchImpl, ...options });

describe('anonymous reader', () => {
  it('refuses anything but an absolute HTTPS address before any request is made', async () => {
    const { fetchImpl, calls } = serve([]);
    const target = createAnonymousReader({ fetchImpl });
    await expect(target.download('http://updates.example.invalid/feed.json')).rejects.toMatchObject({ code: 'anonymous-url' });
    await expect(target.download('feed.json')).rejects.toMatchObject({ code: 'anonymous-url' });
    expect(calls).toEqual([]);
  });

  it('reports a missing object as such instead of a generic failure', async () => {
    await expect(reader([]).download(URL_)).rejects.toMatchObject({ code: 'anonymous-missing' });
    await expect(reader([[URL_, () => new Response('denied', { status: 403 })]]).download(URL_))
      .rejects.toMatchObject({ code: 'anonymous-http', message: expect.stringContaining('HTTP 403') });
  });

  it('rejects an HTML page served with 200, which is how a login wall looks', async () => {
    const target = reader([[URL_, () => new Response('<html>sign in</html>', { headers: { 'content-type': 'text/html; charset=utf-8' } })]]);
    await expect(target.download(URL_)).rejects.toMatchObject({ code: 'anonymous-html' });
  });

  it('sends no authorization header or cookie and returns the bytes untouched', async () => {
    const bytes = Buffer.from([0, 1, 2, 255, 254, 0, 13]);
    const { fetchImpl, calls } = serve([[URL_, () => new Response(bytes, { headers: { 'content-type': 'application/octet-stream', etag: '"abc"' } })]]);
    const result = await createAnonymousReader({ fetchImpl }).download(URL_);
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.headers.get('etag')).toBe('"abc"');
    expect(calls[0].headers).toBeNull();
  });

  it('reads JSON only when the response says it is JSON', async () => {
    const json = [[URL_, () => new Response('{"version":"0.2.4"}', { headers: { 'content-type': 'application/json' } })]];
    expect(await reader(json).json(URL_)).toEqual({ version: '0.2.4' });
    await expect(reader([[URL_, () => new Response('{}', { headers: { 'content-type': 'text/plain' } })]]).json(URL_))
      .rejects.toMatchObject({ code: 'anonymous-not-json' });
    await expect(reader([[URL_, () => new Response('{', { headers: { 'content-type': 'application/json' } })]]).json(URL_))
      .rejects.toMatchObject({ code: 'anonymous-invalid-json' });
  });

  it('stops reading a body larger than the limit', async () => {
    const target = reader([[URL_, () => new Response('x'.repeat(2048), { headers: { 'content-type': 'application/octet-stream' } })]], { maxBytes: 1024 });
    await expect(target.download(URL_)).rejects.toMatchObject({ code: 'anonymous-payload-too-large' });
  });

  it('answers a HEAD with the status so an existence probe can see 404', async () => {
    expect((await reader([]).head(URL_)).status).toBe(404);
    expect((await reader([[URL_, () => new Response(null, { headers: { 'content-length': '1024' } })]]).head(URL_)).headers.get('content-length')).toBe('1024');
  });
});
