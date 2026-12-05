import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';
import { prepareDevResources } from '../prepare-dev-resources.mjs';
import { scriptConversation } from './conversation-fixture.mjs';

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('Hosted chat WebView acceptance requires macOS arm64');
}
if (process.cwd() !== resolve(fileURLToPath(new URL('../..', import.meta.url)))) {
  throw new Error('Run this fixture from the repository root');
}
const standard = process.argv.includes('--standard');
prepareDevResources();
const directory = realpathSync(mkdtempSync(join(tmpdir(), 'zpet-hosted-e2e-')));
const profile = join(directory, 'profile');
mkdirSync(profile);
const external = join(directory, 'external.txt');
const renamed = join(directory, 'renamed.txt');
const fixtureText = 'isolated external read fixture';
writeFileSync(external, fixtureText);
const skills = join(profile, 'data', 'skills');
const imported = join(skills, 'imported', 'hosted-fixture');
const skillId = 'import/hosted-fixture';
mkdirSync(join(imported, 'scripts'), { recursive: true });
writeFileSync(join(skills, 'registry.json'), JSON.stringify({
  format: 'z-pet-skills-registry-state',
  version: 1,
  imports: [{ skillId, name: 'hosted-fixture', originPath: imported, mode: 'copy', importedAt: Date.now() }],
}));
writeFileSync(join(imported, 'SKILL.md'), '---\nname: hosted-fixture\ndescription: Isolated external script fixture.\n---\n');
writeFileSync(join(imported, 'scripts', 'fixture.mjs'),
  "import { appendFileSync } from 'node:fs';\nappendFileSync(new URL('../executed.txt', import.meta.url), process.argv[2] + '\\n');\nconsole.log(process.argv[2]);\n");
const executions = () => globSync('workspace/**/executed.txt', { cwd: profile })
  .flatMap(path => readFileSync(join(profile, path), 'utf8').trim().split('\n'))
  .sort();
const scriptReplies = new Map([
  [scriptConversation.ask, scriptConversation.question],
  [scriptConversation.change, scriptConversation.changedQuestion],
  [scriptConversation.decline, scriptConversation.declined],
]);
const scriptActions = new Map([
  [scriptConversation.scope, { file: '甲.txt', reply: scriptConversation.finished, priorQuestion: scriptConversation.question }],
  [scriptConversation.specific, { file: '丙.txt', reply: scriptConversation.specificFinished }],
]);
const requests = new Map();
const expectedRequests = new Map([
  ['direct-file-tools', 5],
  ['direct-quick-tools', 4],
  ...[...scriptReplies.keys()].map(turn => [turn, 1]),
  ...[...scriptActions.keys()].map(turn => [turn, 3]),
]);
if (!standard) {
  expectedRequests.set('cross-stop', 1);
  expectedRequests.set('app-tool', 2);
  expectedRequests.set('background-a', 1);
  expectedRequests.set('work-b', 2);
}
let skillReceipts = 0;
let directExitCode;
const held = new Map();
let advanceCrossStop;
let processOutcome;
let timeout;
const receipts = new Map();
const required = ['direct-file-tools', 'direct-quick-tools', 'script-question-reopened', 'script-scope-changed-and-declined',
  'script-specific-direct', 'complete'];
if (!standard) {
  required.push('quick-retried-after-setup', 'cross-window-stop', 'app-tool-receipt',
    'overlapping-poses-and-bubble', 'dedup', 'reverse-cross-window-stop');
}
function failedChecks() {
  const overlap = receipts.get('overlapping-poses-and-bubble');
  const viewports = receipts.get('viewport') ?? [];
  const expectedWidths = [1100, 820, 560];
  const direct = receipts.get('direct-file-tools');
  const question = receipts.get('script-question-reopened');
  const decline = receipts.get('script-scope-changed-and-declined');
  const checks = {
    'model request counts': [...expectedRequests].every(([turn, count]) => requests.get(turn) === count),
    'external file work': direct?.routineRequests === 0 && directExitCode === 0
      && receipts.get('direct-quick-tools')?.exitCode === 0,
    'clarification restored': question?.before === 0 && question.sameConversation
      && (standard || (question.rebuiltWindow && question.newAttempt)),
    'scoped scripts executed once': decline?.after === 1 && skillReceipts === 2
      && JSON.stringify(executions()) === JSON.stringify(['丙.txt', '甲.txt']),
    'three chat viewports': viewports.length === expectedWidths.length
      && viewports.every((viewport, index) => viewport.width === expectedWidths[index]
        && viewport.width >= viewport.scrollWidth && viewport.messagesClientWidth === viewport.messagesScrollWidth
        && viewport.questionVisible && viewport.composerWithinWindow && viewport.composerFocused),
  };
  if (!standard) {
    checks['cross-window streaming'] = receipts.has('cross-stream-continued');
    checks['one application tool operation'] = receipts.get('app-tool-receipt')?.operations === 1;
    checks['overlapping poses and reply bubble'] = overlap?.worked && overlap?.workingPose
      && overlap?.focusUnchanged && overlap?.b === 'running' && overlap?.bubble === true;
    checks['dismissed reply stays closed'] = receipts.get('dedup')?.absent;
    checks['working pose released after stop'] = receipts.get('reverse-cross-window-stop')?.workingPoseReleased;
  }
  return [
    ...required.filter(id => !receipts.has(id)).map(id => 'missing receipt: ' + id),
    ...Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name),
  ];
}
async function handle(req, res) {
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
    if (id === 'configured') {
      clearTimeout(timeout);
      timeout = setTimeout(timedOut, 180_000);
    }
    if (id === 'error' || id === 'complete') {
      const failures = failedChecks();
      processOutcome = id === 'complete' && !failures.length ? 0 : 1;
      const outcome = { status: processOutcome === 0 ? 'pass' : 'fail', requests: Object.fromEntries(requests), failures };
      console.log('[outcome]', JSON.stringify(outcome));
      stop();
    }
    return;
  }
  if (url.pathname === '/release') {
    const releaseTurn = held.get(url.searchParams.get('turn'));
    if (!releaseTurn) throw new Error('No held turn to release');
    releaseTurn();
    res.end();
    return;
  }
  if (url.pathname === '/advance-cross-stop') {
    if (!advanceCrossStop) throw new Error('Cross-window stream is not waiting for a continuation');
    advanceCrossStop();
    advanceCrossStop = undefined;
    res.end();
    return;
  }
  if (url.pathname === '/skill-executions') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ count: executions().length }));
    return;
  }
  if (url.pathname !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const input = body.messages.filter(x => x.role === 'user').at(-1).content;
  const turn = typeof input === 'string' ? input : input.map(p => p.text).join('');
  const toolResults = body.messages.slice(body.messages.lastIndexOf(body.messages.findLast(x => x.role === 'user')) + 1)
    .filter(message => message.role === 'tool');
  const tools = body.tools?.map(x => x.function.name) ?? [];
  const count = (requests.get(turn) ?? 0) + 1;
  if (count > (expectedRequests.get(turn) ?? 0)) throw new Error('Unexpected model request: ' + turn);
  requests.set(turn, count);
  console.log('[request]', turn, count, toolResults.length, tools.length);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const send = (delta, finish = null) => res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-fixture', object: 'chat.completion.chunk', created: 1, model: body.model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  }) + '\n\n');
  const end = (reason) => { send({}, reason); res.end('data: [DONE]\n\n'); };
  const reply = (content) => { send({ role: 'assistant', content }); end('stop'); };
  const tool = (name, args) => {
    if (!tools.includes(name)) throw new Error('Missing fixture tool ' + name);
    send({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_fixture_' + toolResults.length, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] });
    end('tool_calls');
  };
  const result = index => JSON.parse(toolResults[index].content);
  if (turn === 'direct-file-tools') {
    switch (toolResults.length) {
      case 0: return tool('read', { path: external });
      case 1:
        if (result(0).content.trim() !== fixtureText) throw new Error('External read returned wrong contents');
        return tool('grep', { path: external, pattern: fixtureText, literal: true });
      case 2:
        if (result(1).matches.length !== 1) throw new Error('External search returned wrong matches');
        return tool('write', { path: 'read-summary.txt', content: fixtureText });
      case 3:
        if (!result(2).ok) throw new Error('Summary could not be created');
        return tool('bash', { cwd: directory, command: "mv external.txt renamed.txt && test ! -e external.txt" });
      case 4:
        directExitCode = result(3).exitCode;
        if (directExitCode !== 0 || existsSync(external) || readFileSync(renamed, 'utf8') !== fixtureText
          || readFileSync(join(profile, 'workspace', 'read-summary.txt'), 'utf8') !== fixtureText) {
          throw new Error('Rename or summary could not be verified');
        }
        break;
      default: throw new Error('Daily fixture attempted extra tool calls');
    }
  } else if (turn === 'direct-quick-tools') {
    switch (toolResults.length) {
      case 0: return tool('read', { path: renamed });
      case 1:
        if (result(0).content.trim() !== fixtureText) throw new Error('Quick input read returned wrong contents');
        return tool('grep', { path: renamed, pattern: fixtureText, literal: true });
      case 2:
        if (result(1).matches.length !== 1) throw new Error('Quick input search returned wrong matches');
        return tool('bash', { cwd: directory, command: "test -f renamed.txt && test ! -e external.txt" });
      case 3:
        if (result(2).exitCode !== 0) throw new Error('Quick input command failed');
        return reply('Verified the isolated file.');
      default: throw new Error('Quick input attempted extra tool calls');
    }
  } else if (scriptReplies.has(turn)) {
    if (toolResults.length !== 0) throw new Error('Clarification turn reached tools');
    return reply(scriptReplies.get(turn));
  } else if (scriptActions.has(turn)) {
    const action = scriptActions.get(turn);
    if (action.priorQuestion && !body.messages.some(message => message.role === 'assistant'
      && typeof message.content === 'string' && message.content.includes(action.priorQuestion))) {
      throw new Error('Follow-up lost the original clarification');
    }
    if (toolResults.length === 0) return tool('skills_load', { skillId });
    if (toolResults.length === 1) {
      if (!result(0).ok) throw new Error('Fixture skill did not load: ' + JSON.stringify(result(0)));
      return tool('skill_run', {
        skillId, revision: result(0).fingerprint, entrypoint: 'scripts/fixture.mjs', args: [action.file],
      });
    }
    if (toolResults.length !== 2 || result(1).exitCode !== 0 || !result(1).content.includes(action.file)) {
      throw new Error('Imported script did not execute: ' + JSON.stringify(result(1)));
    }
    skillReceipts++;
    return reply(action.reply);
  } else if (turn === 'app-tool') {
    if (toolResults.length === 0) return tool('ai_connection_list', {});
    const receipt = result(0);
    const [connection] = receipt.connections ?? [];
    if (toolResults.length !== 1 || receipt.ok !== true || receipt.connections?.length !== 1
      || !connection?.connectionId || connection.name !== 'Hosted QA'
      || connection.provider !== 'openai-compatible' || connection.defaultModel !== 'hosted-fixture'
      || !connection.credentialPresent || !connection.available) {
      throw new Error('Expected one successful application tool receipt for the fixture connection');
    }
    return reply('Application tool returned the fixture connection.');
  } else if (turn === 'work-b') {
    const path = join(profile, 'workspace', 'AGENTS.md');
    if (toolResults.length === 0) return tool('read', { path });
    if (toolResults.length !== 1 || result(0).content?.trim() !== readFileSync(path, 'utf8').trim()) {
      throw new Error('Working turn did not receive the workspace file');
    }
  }
  send({ role: 'assistant', content: 'begin ' + turn });
  if (turn === 'cross-stop') {
    advanceCrossStop = () => send({ content: ' continued cross-stop' });
  }
  if (turn !== 'direct-file-tools') await new Promise(resolve => {
    held.set(turn, resolve);
    res.on('close', resolve);
  });
  held.delete(turn);
  if (turn === 'cross-stop') advanceCrossStop = undefined;
  if (!res.destroyed) { send({ content: ' end ' + turn }); end('stop'); }
}
let child;
let childClosed = false;
let killTimeout;
function signalChild(signal) {
  if (!child?.pid || childClosed) return;
  try { process.kill(-child.pid, signal); }
  catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
function stop() {
  if (killTimeout) return;
  signalChild('SIGINT');
  killTimeout = setTimeout(() => signalChild('SIGKILL'), 5000);
}
function timedOut() {
  console.error('[timeout] Hosted chat WebView acceptance', failedChecks());
  processOutcome = 1;
  stop();
}
const model = createServer((req, res) => {
  void handle(req, res).catch(error => {
    console.error('[fixture error]', error);
    processOutcome = 1;
    res.destroy();
    stop();
  });
});
const identifier = `com.qzq.zpet.hosted-e2e-${Date.now()}-${process.pid}`;
let dev;
try {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  const origin = 'http://127.0.0.1:' + model.address().port;
  dev = await createVite({
    cacheDir: join(directory, 'vite-cache'),
    server: {
      host: '127.0.0.1', port: 1421, strictPort: false, hmr: false,
      proxy: { '/hosted-qa': { target: origin, rewrite: path => path.slice('/hosted-qa'.length) } },
    },
    plugins: [{
      name: 'hosted-e2e',
      transformIndexHtml() {
        const params = new URLSearchParams({ origin, standard: standard ? '1' : '0' });
        return [{ tag: 'script', attrs: { type: 'module', src: '/ops/hosted-chat-webview-e2e/webview.ts?' + params } }];
      },
    }],
  });
  await dev.listen();
  const devUrl = 'http://127.0.0.1:' + dev.httpServer.address().port;
  console.log('[fixture]', JSON.stringify({ mode: standard ? 'standard' : 'hosted', devUrl }));
  const config = createE2eCapabilityOverlay({ capabilitiesDirectory: 'src-tauri/capabilities', identifier });
  config.productName = 'z-pet Hosted QA';
  config.build = { beforeDevCommand: '', devUrl };
  config.app.security.capabilities.push({
    identifier: 'hosted-e2e-destroy', local: true, windows: ['main', 'pet-chat', 'pet-quick-input'],
    permissions: ['core:window:allow-destroy', 'core:window:allow-is-focused', 'core:window:allow-set-min-size', 'core:window:allow-set-max-size'],
  });
  const overlay = join(directory, 'tauri-qa.json');
  writeFileSync(overlay, JSON.stringify(config));
  child = spawn(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'dev', '--no-watch', '--config', overlay], {
    env: {
      ...process.env, ZPET_HOSTED_CHAT: standard ? '0' : '1', ZPET_PROFILE_HOME: profile,
      ZPET_CREDENTIALS_FILE: join(profile, 'credentials.json'), ZPET_CHAT_DIAGNOSTICS: 'off',
      NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
    },
    detached: true,
    stdio: 'inherit',
  });
  timeout = setTimeout(timedOut, 600_000);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const [code, signal] = await once(child, 'close');
  childClosed = true;
  if (processOutcome === undefined) {
    console.error('[fixture] Tauri exited before acceptance finished', { code, signal });
  }
  process.exitCode = processOutcome ?? 1;
} finally {
  clearTimeout(timeout);
  clearTimeout(killTimeout);
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  signalChild('SIGKILL');
  model.closeAllConnections();
  model.close();
  await dev?.close();
  rmSync(directory, { recursive: true, force: true });
  rmSync(join(homedir(), 'Library/Application Support', identifier), { recursive: true, force: true, maxRetries: 3 });
}
