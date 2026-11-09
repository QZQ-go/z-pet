import { afterEach, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { startAuthoringWebviewFixture } from './authoring-webview-fixture.mjs';
import { PI_IMAGE_TOKEN } from './pi-image-webview-fixture.mjs';

let fixture;
afterEach(async () => { await fixture?.close(); fixture = undefined; });
async function request(results, message = '') {
  return fetch(`${fixture.origin}/v1/chat/completions`, { method: 'POST',
    headers: { Authorization: `Bearer ${PI_IMAGE_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [...(message ? [{ role: 'user', content: message }] : []), ...results.map((result) => ({ role: 'tool', content: JSON.stringify(result) }))], tools: ['authoring_attach_image', 'skill_run', 'suite_package_select', 'suite_package_status'].map((name) => ({ function: { name } })) }) });
}
it('waits for the actual install status and rejects a failed native result', async () => {
  fixture = await startAuthoringWebviewFixture({ workspacePath: '/workspace', imagePath: fileURLToPath(new URL('../src/assets/pet-xiaoz-idle.webp', import.meta.url)) });
  const results = [
    { ok: true, phases: [] }, { ok: true, artifactPath: 'authoring/inputs/input.webp' },
    { ok: true, runDirectory: 'authoring/run', exitCode: 0 },
    { ok: true, payloadSha256: 'a'.repeat(64), requestId: 'request' },
    { ok: true, packageId: 'pet' }, { ok: true, operationId: 'install', status: 'pending' },
  ];
  const pending = await request(results);
  expect(await pending.text()).toContain('suite_package_status');
  const committed = await request([...results, { ok: true, operationId: 'install', status: 'committed', errorCode: null }]);
  expect(await committed.text()).toContain('制作与安装已完成');
  const failed = await request([...results, { ok: false, code: 'storage-failure' }]);
  expect(failed.status).toBe(400);
  expect(await failed.text()).not.toContain('制作与安装已完成');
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
