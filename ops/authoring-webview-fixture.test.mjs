import { afterEach, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { AUTHORING_FAILURE_REPLY, startAuthoringWebviewFixture } from './authoring-webview-fixture.mjs';
import { PI_IMAGE_TOKEN } from './pi-image-webview-fixture.mjs';

let fixture;
afterEach(async () => { await fixture?.close(); fixture = undefined; });
async function request(results, message = '', raw = false) {
  return fetch(`${fixture.origin}/v1/chat/completions`, { method: 'POST',
    headers: { Authorization: `Bearer ${PI_IMAGE_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [...(message ? [{ role: 'user', content: message }] : []), ...results.map((result) => ({ role: 'tool', content: raw ? result : JSON.stringify(result) }))], tools: ['authoring_attach_image', 'skill_run', 'suite_package_select', 'suite_package_install', 'suite_package_status'].map((name) => ({ function: { name } })) }) });
}
it('waits for the actual install status and rejects a failed native result', async () => {
  fixture = await startAuthoringWebviewFixture({ workspacePath: '/workspace', imagePath: fileURLToPath(new URL('../src/assets/pet-xiaoz-idle.webp', import.meta.url)) });
  const results = [
    { ok: true, phases: [] }, { ok: true, artifactPath: 'authoring/inputs/input.webp' },
    { ok: true, runDirectory: 'authoring/run', exitCode: 0 },
  ];
  const directInstall = await (await request(results)).text();
  expect(directInstall).toContain('suite_package_install');
  expect(directInstall).toContain('authoring/run/package.zpet');
  results.push({ ok: true, operationId: 'install', status: 'pending' });
  const pending = await request(results);
  expect(await pending.text()).toContain('suite_package_status');
  const committed = await request([...results, { ok: true, operationId: 'install', status: 'committed', errorCode: null }]);
  expect(await committed.text()).toContain('制作与安装已完成');
  const failed = await request([...results, { ok: false, code: 'storage-failure' }]);
  expect(failed.status).toBe(200);
  const failure = await failed.text();
  expect(failure).toContain(AUTHORING_FAILURE_REPLY);
  expect(failure).not.toContain('制作与安装已完成');
  expect(fixture.getObservations().at(-1)).toEqual({ error: 'tool-storage-failure' });
});

it.each([
  ['install-failed', 'install-failed'],
  ['"install-failed"', 'install-failed'],
  [[{ type: 'text', text: 'install-failed' }], 'install-failed'],
  ['private path C:/Users/demo/key.txt and token secret', 'invalid-tool-result'],
  ['{"ok": false, "code": "private path C:/key.txt", "detail": "secret"}', 'invalid-tool-result'],
])('ends a failed tool turn with a low-sensitivity observation for %j', async (content, code) => {
  fixture = await startAuthoringWebviewFixture({ workspacePath: '/workspace' });
  const response = await request([content], '', true);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  const reply = await response.text();
  expect(reply).toContain(AUTHORING_FAILURE_REPLY);
  expect(reply).not.toContain('tool_calls');
  expect(reply).not.toContain('secret');
  expect(fixture.getObservations()).toEqual([
    { scenario: 'default-pet', step: 1, ok: false, code, status: null },
    { error: `tool-${code}` },
  ]);
});

it('uses the granted external file in the second pet and only delivers the supplied generated package', async () => {
  fixture = await startAuthoringWebviewFixture({ workspacePath: '/workspace', externalPath: '/external/授权.webp', generatedPackage: { path: '/external/generated.zpet', metadata: { id: 'generated', version: '2' } } });
  const external = await request([{ ok: true, phases: [] }], 'ZP0158 new pet external authoring');
  const text = await external.text();
  expect(text).toContain('authoring_attach_image');
  expect(text).toContain('/external/授权.webp');
  const generated = await request([], 'ZP0158 generated package install');
  const delivery = await generated.text();
  expect(delivery).toContain('suite_package_select');
  expect(delivery).toContain('/external/generated.zpet');
  expect(delivery).not.toContain('pet_hatch_start');
});
