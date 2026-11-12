// A deterministic provider drives real native Skill, inbox and install tools.
// No install result is fabricated: each step consumes the preceding tool result.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { PI_IMAGE_TOKEN } from './pi-image-webview-fixture.mjs';

export const AUTHORING_MESSAGE = 'ZP0158 authoring acceptance';
export const AUTHORING_REPLY = '制作与安装已完成，原桌宠继续工作。';
export const AUTHORING_NEW_PET_MESSAGE = 'ZP0158 new pet external authoring';
export const AUTHORING_NEW_PET_REPLY = '新桌宠已用授权外部图片制作并安装独立套组。';
export const AUTHORING_GENERATED_MESSAGE = 'ZP0158 generated package install';
export const AUTHORING_GENERATED_REPLY = '真实生成的新版本已安装，等待单独激活。';
export const AUTHORING_FAILURE_REPLY = '验收已停止，原生工具返回失败。';

function toolResult(message) {
  const text = typeof message.content === 'string' ? message.content
    : Array.isArray(message.content) ? message.content.map((part) => part.text ?? '').join('') : '';
  let result;
  try { result = JSON.parse(text); } catch { /* Native tool failures may be bare reason codes. */ }
  if (result && typeof result === 'object' && !Array.isArray(result) && result.ok !== false) return result;
  const code = result?.code ?? (typeof result === 'string' ? result : text);
  return { ok: false, code: typeof code === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(code) ? code : 'invalid-tool-result' };
}

function stream(content, tool) {
  const delta = tool ? { tool_calls: [{ index: 0, id: `authoring-${tool.name}`, type: 'function', function: { name: tool.name, arguments: JSON.stringify(tool.args) } }] } : { content };
  return `data: ${JSON.stringify({ choices: [{ delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`;
}

export async function startAuthoringWebviewFixture({ workspacePath, imagePath, externalPath, generatedPackage, onActivated }) {
  const observations = [];
  let newPetWorkspacePath;
  const server = createServer(async (request, response) => {
    response.setHeader('access-control-allow-origin', '*');
    if (request.method === 'POST' && request.url.startsWith('/e2e-control/activated')) {
      request.resume();
      try { await onActivated?.(request.url.includes('generated=1')); response.writeHead(200); response.end('captured'); }
      catch { response.writeHead(500); response.end('capture-failed'); }
      return;
    }
    if (request.method === 'GET' && request.url === '/e2e-control/source.webp') {
      response.setHeader('content-type', 'image/webp'); response.end(readFileSync(imagePath)); return;
    }
    if (request.method === 'GET' && request.url === '/e2e-control/status') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ observations })); return;
    }
    if (request.method === 'GET' && request.url === '/e2e-control/generated-summary') {
      response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(generatedPackage?.metadata ?? null)); return;
    }
    if (request.method === 'POST' && request.url === '/e2e-control/new-pet-workspace') {
      let body = ''; for await (const chunk of request) { body += chunk; if (body.length > 8192) { response.writeHead(413); response.end(); return; } }
      try { const path = JSON.parse(body).workspacePath; if (typeof path !== 'string' || path.length > 4096 || !/[\\/]workspace$/.test(path) || path.includes('\0')) throw new Error('invalid-workspace'); newPetWorkspacePath = path; response.writeHead(200); response.end('registered'); }
      catch { response.writeHead(400); response.end('invalid-workspace'); }
      return;
    }
    let bytes = 0; const chunks = [];
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > 2 * 1024 * 1024) { response.writeHead(413); response.end(); return; }
      chunks.push(chunk);
    }
    try {
      if (request.headers.authorization !== `Bearer ${PI_IMAGE_TOKEN}` || request.url !== '/v1/chat/completions') throw new Error('unexpected-route');
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const newPet = JSON.stringify(body.messages).includes(AUTHORING_NEW_PET_MESSAGE);
      const generated = JSON.stringify(body.messages).includes(AUTHORING_GENERATED_MESSAGE);
      const results = body.messages.filter((message) => message.role === 'tool').map(toolResult);
      const latest = results.at(-1);
      observations.push({ scenario: generated ? 'generated' : newPet ? 'new-pet' : 'default-pet', step: results.length, ok: latest?.ok ?? null, code: latest?.code ?? null, status: latest?.status ?? null, ...(latest?.payloadSha256 ? { payloadSha256: latest.payloadSha256 } : {}),
        ...(latest?.runDirectory ? { runDirectory: latest.runDirectory, exitCode: latest.exitCode, content: String(latest.content ?? '').slice(-4096), truncated: latest.truncated === true } : {}) });
      if (latest?.ok === false) {
        observations.push({ error: `tool-${latest.code}` });
        response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(stream(AUTHORING_FAILURE_REPLY)); return;
      }
      const tools = body.tools.map((tool) => tool.function.name);
      const call = (name, args) => {
        if (!tools.includes(name)) throw new Error(`missing-tool-${name}`);
        response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(stream(null, { name, args }));
      };
      const readiness = results.find((result) => result.phases);
      const attachment = results.find((result) => result.artifactPath?.startsWith('authoring/inputs/'));
      const run = results.find((result) => result.runDirectory);
      const selection = results.find((result) => result.payloadSha256);
      const installed = results.find((result) => result.operationId);
      if (generated) {
        if (!generatedPackage) throw new Error('generated-package-missing');
        if (!selection) return call('suite_package_select', { path: generatedPackage.path });
        if (!results.some((result) => result.packageId)) return call('suite_package_inspect', { requestId: selection.requestId });
        if (!installed) return call('suite_package_install', { requestId: selection.requestId });
        if (!results.some((result) => result.errorCode === null && result.status === 'committed')) return call('suite_package_status', { operationId: installed.operationId });
        response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(stream(AUTHORING_GENERATED_REPLY)); return;
      }
      if (!readiness) return call('authoring_check', {});
      if (!attachment) {
        if (newPet) return call('authoring_attach_image', { path: externalPath });
        const text = JSON.stringify(body.messages);
        const reference = text.match(/zpet-attachment:([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/);
        if (!reference) throw new Error('attachment-reference-missing');
        const [, session, attachmentId] = reference;
        return call('authoring_attach_image', { attachmentId, storageRef: `chat/attachments/${session}/${attachmentId}.webp` });
      }
      if (!run) {
        const skill = readiness.phases.find((phase) => phase.phase === 'skill');
        const image = attachment.artifactPath.split('/').at(-1);
        const config = { format: 'zpet-authoring-config', version: 1,
          metadata: { id: newPet ? 'authoring-new-pet' : 'authoring-acceptance', name: newPet ? '新宠独立制作' : '验收小宠', version: '1.0.0' },
          images: { idle: `inputs/${image}` },
          actionGroups: [
            { id: 'idle', display: { name: '安静待机' }, behavior: { stateGroupId: 'idle' }, visual: { slotRef: 'idle', materials: [{ id: 'idle-main', assetId: 'idle' }] } },
            { id: 'greet', display: { name: '轻轻问候' }, behavior: { stateGroupId: 'user-feedback', motion: { selectedAppliedActionId: 'expression-pop' } }, visual: { slotRef: 'feedback-head-pat', materials: [{ id: 'greet-main', assetId: 'idle' }] } },
          ],
          actionRoutes: [{ id: 'route:pet-click.head', trigger: { token: 'pet-click.head' }, selection: { type: 'pool', actionGroupIds: ['greet'], policy: 'shuffle-bag', avoidImmediateRepeat: true }, completion: { type: 'return', target: 'idle' } }],
          persona: { identity: { name: '验收小宠', shortDescription: '透明图制作验收' }, soul: { personality: '安静友善' } },
          knowledge: { text: '这是一只用于验证制作闭环的小宠。', source: '合成验收资料', spoilerPolicy: 'safe' } };
        return call('skill_run', { skillId: skill.skillId, revision: skill.fingerprint, entrypoint: 'scripts/assemble.py', runtime: 'python', inputs: [attachment.artifactPath], args: ['--config-chunk', JSON.stringify(config)] });
      }
      if (run.exitCode !== 0) throw new Error('assembly-failed');
      if (!selection) {
        if (newPet && !newPetWorkspacePath) throw new Error('new-pet-workspace-missing');
        return call('suite_package_select', { path: `${newPet ? newPetWorkspacePath : workspacePath}/${run.runDirectory}/package.zpet` });
      }
      if (!results.some((result) => result.packageId)) return call('suite_package_inspect', { requestId: selection.requestId });
      if (!installed) return call('suite_package_install', { requestId: selection.requestId });
      if (!results.some((result) => result.errorCode === null && result.status === 'committed')) return call('suite_package_status', { operationId: installed.operationId });
      response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(stream(newPet ? AUTHORING_NEW_PET_REPLY : AUTHORING_REPLY));
    } catch (error) {
      observations.push({ error: error.message });
      response.writeHead(400, { 'content-type': 'application/json' }); response.end(JSON.stringify({ error: { message: error.message } }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, getObservations: () => observations, getDroppedObservationCount: () => 0, close: () => new Promise((resolve) => server.close(resolve)) };
}
