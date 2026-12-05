import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('Hosted chat WebView acceptance requires macOS arm64');
}
if (process.cwd() !== resolve(fileURLToPath(new URL('../..', import.meta.url)))) {
  throw new Error('Run this fixture from the repository root');
}
const directory = mkdtempSync(join(tmpdir(), 'zpet-hosted-e2e-'));
const profile = join(directory, 'profile');
mkdirSync(profile);
const external = join(directory, 'approval.txt');
writeFileSync(external, 'isolated approval fixture');
let requests = 0;
const held = new Map();
let processOutcome;
const receipts = new Map();
const required = ['quick-retried-after-setup', 'cross-window-stop', 'approval-recovered', 'app-tool-receipt',
  'overlapping-poses-and-bubble', 'dedup', 'reverse-cross-window-stop', 'complete'];
function isPassed() {
  const overlap = receipts.get('overlapping-poses-and-bubble');
  const viewports = receipts.get('viewport') ?? [];
  const expectedWidths = [1100, 820, 560];
  return required.every(id => receipts.has(id)) && overlap?.worked && overlap?.workingPose && overlap?.focusUnchanged
    && overlap?.b === 'running' && overlap?.bubble === true && receipts.get('dedup')?.absent
    && viewports.length === expectedWidths.length
    && viewports.every((viewport, index) => viewport.width === expectedWidths[index]
      && viewport.width >= viewport.scrollWidth && viewport.messagesClientWidth === viewport.messagesScrollWidth);
}
const model = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/report') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const receipt = JSON.parse(body);
    const { id } = receipt;
    if (id === 'viewport') receipts.set(id, [...(receipts.get(id) ?? []), receipt]);
    else receipts.set(id, receipt);
    console.log('[receipt]', JSON.stringify(receipt));
    res.end();
    if (id === 'error' || id === 'complete') {
      processOutcome = id === 'complete' && isPassed() ? 0 : 1;
      stop();
    }
    return;
  }
  if (url.pathname === '/release') {
    held.get(url.searchParams.get('turn'))?.();
    res.end(); return;
  }
  if (url.pathname !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const input = body.messages.filter(x => x.role === 'user').at(-1).content;
  const turn = typeof input === 'string' ? input : input.map(p => p.text).join('');
  const toolResult = body.messages.at(-1).role === 'tool';
  const tools = body.tools?.map(x => x.function.name) ?? [];
  console.log('[request]', ++requests, turn, toolResult ? 'after tool' : '', tools.length);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const send = (delta, finish = null) => res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-fixture', object: 'chat.completion.chunk', created: 1, model: body.model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  }) + '\n\n');
  const end = (reason) => { send({}, reason); res.end('data: [DONE]\n\n'); };
  if ((turn === 'approval' || turn === 'work-b' || turn === 'app-tool') && !toolResult) {
    const name = turn === 'app-tool' ? 'ai_connection_list' : 'read';
    const args = turn === 'app-tool' ? {} : {
      path: turn === 'approval' ? external : join(profile, 'workspace', 'AGENTS.md'),
    };
    console.log('[tool]', name, tools.includes(name));
    send({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_fixture', type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] });
    end('tool_calls'); return;
  }
  send({ role: 'assistant', content: 'begin ' + turn });
  if (turn !== 'approval' && turn !== 'app-tool') await new Promise(resolve => {
    held.set(turn, resolve);
    res.on('close', resolve);
  });
  held.delete(turn);
  if (!res.destroyed) { send({ content: ' end ' + turn }); end('stop'); }
});
await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + model.address().port;
const dev = await createVite({ server: { port: 1420, strictPort: true, hmr: false, proxy: { '/hosted-qa': { target: origin, rewrite: path => path.slice('/hosted-qa'.length) } } }, plugins: [{
  name: 'hosted-e2e', transformIndexHtml() {
    return [{ tag: 'script', attrs: { type: 'module', src: '/ops/hosted-chat-webview-e2e/webview.ts?origin=' + encodeURIComponent(origin) } }];
  },
}] });
await dev.listen();
const config = createE2eCapabilityOverlay({ capabilitiesDirectory: 'src-tauri/capabilities', identifier: 'com.qzq.zpet.hosted-e2e-' + Date.now() });
config.productName = 'z-pet Hosted QA';
config.build = { beforeDevCommand: '', devUrl: 'http://127.0.0.1:1420' };
config.app.security.capabilities.push({
  identifier: 'hosted-e2e-destroy', local: true, windows: ['main', 'pet-chat', 'pet-quick-input'],
  permissions: ['core:window:allow-destroy', 'core:window:allow-is-focused', 'core:window:allow-set-min-size', 'core:window:allow-set-max-size'],
});
const overlay = join(directory, 'tauri-qa.json');
writeFileSync(overlay, JSON.stringify(config));
const child = spawn(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'dev', '--no-watch', '--config', overlay], {
  env: {
    ...process.env, ZPET_HOSTED_CHAT: '1', ZPET_PROFILE_HOME: profile,
    ZPET_CREDENTIALS_FILE: join(profile, 'credentials.json'), ZPET_CHAT_DIAGNOSTICS: 'off',
    NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
  },
  stdio: 'inherit',
});
function stop() { child.kill('SIGINT'); }
const timeout = setTimeout(stop, 180_000);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('close', async () => {
  clearTimeout(timeout);
  await dev.close();
  model.closeAllConnections();
  model.close();
  rmSync(directory, { recursive: true, force: true });
  rmSync(join(homedir(), 'Library/Application Support', config.identifier), { recursive: true, force: true });
  process.exitCode = processOutcome ?? 1;
});
