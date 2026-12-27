import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';
import { prepareDevResources } from '../prepare-dev-resources.mjs';
import { externalFileLinks, forceQuit, scriptConversation, plainSpeech, sparrow, suiteSwitch, trip } from './conversation-fixture.mjs';
import { capabilityFixture, createCapabilityScenario } from './capabilities-fixture.mjs';
import { createExternalFileLinksFixture } from './external-file-links-fixture.mjs';

const windows = process.platform === 'win32';
const nativeShortcut = process.argv.includes('--native-shortcut');
const shortcutToken = nativeShortcut ? randomUUID() : '';
const remainingShortcuts = new Set(nativeShortcut ? ['visible', 'hidden'] : []);
const supported = (process.platform === 'darwin' && process.arch === 'arm64')
  || (windows && process.arch === 'x64');
if (!supported) throw new Error('Hosted chat WebView acceptance requires macOS arm64 or Windows x64');
if (nativeShortcut && windows) throw new Error('--native-shortcut requires macOS event posting');
const repository = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const samePath = (a, b) => windows ? a.toLowerCase() === b.toLowerCase() : a === b;
if (!samePath(process.cwd(), repository)) {
  throw new Error('Run this fixture from the repository root');
}
prepareDevResources();
const directory = realpathSync(mkdtempSync(join(tmpdir(), 'zpet-hosted-e2e-')));
const profile = join(directory, 'profile');
mkdirSync(profile);
const externalLinks = process.argv.includes('--external-file-links') && createExternalFileLinksFixture(directory, profile);
const external = join(directory, 'external.txt');
const renamed = join(directory, 'renamed.txt');
const fixtureText = 'isolated external read fixture';
writeFileSync(external, fixtureText);
const skills = join(profile, 'data', 'skills');
const inventory = join(skills, 'e2e-global-home', '.agents', 'skills', capabilityFixture.skillName);
mkdirSync(inventory, { recursive: true });
writeFileSync(join(inventory, 'SKILL.md'), `---
name: ${capabilityFixture.skillName}
description: Inventory of software deployed on the isolated test device and its installation volume.
---

Lantern Index is installed on the secondary volume Quartz.
`);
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
// The bundled file tools run Bash on macOS and Windows PowerShell 5.1 on Windows.
const shell = windows ? {
  rename: 'Move-Item -LiteralPath external.txt -Destination renamed.txt; if (Test-Path -LiteralPath external.txt) { exit 1 }',
  verify: 'if (-not (Test-Path -LiteralPath renamed.txt) -or (Test-Path -LiteralPath external.txt)) { exit 1 }',
} : {
  rename: 'mv external.txt renamed.txt && test ! -e external.txt',
  verify: 'test -f renamed.txt && test ! -e external.txt',
};
const directReplies = new Map([[suiteSwitch.ask, suiteSwitch.reply], [forceQuit.followUp, forceQuit.reply]]);
const requests = new Map();
const expectedRequests = new Map([
  [trip.decision, 1], ['trip-notes', 1], [trip.question, 1], [trip.lookup, 3],
  ['direct-file-tools', 5],
  ['direct-quick-tools', 4],
  ...[...scriptReplies.keys()].map(turn => [turn, 1]),
  ...[...scriptActions.keys()].map(turn => [turn, 3]),
]);
expectedRequests.set('cross-stop', 1);
expectedRequests.set(sparrow.ask, 1);
expectedRequests.set(plainSpeech.ask, 1);
expectedRequests.set('image-followup', 1);
if (!windows) expectedRequests.set('new-day-followup', 1);
expectedRequests.set(suiteSwitch.ask, 1);
expectedRequests.set(forceQuit.followUp, 1);
expectedRequests.set(forceQuit.ask, 1);
expectedRequests.set('active-delete', 2);
expectedRequests.set('app-tool', 2);
expectedRequests.set('background-a', 1);
expectedRequests.set('work-b', 3);
const startCommand = Promise.withResolvers();
const capabilityScenario = createCapabilityScenario(expectedRequests);
if (externalLinks) expectedRequests.set(externalFileLinks.request, 1);
let skillReceipts = 0;
let directExitCode;
const held = new Map();
let advanceCrossStop;
let processOutcome;
let timeout;
const receipts = new Map();
const required = ['direct-file-tools', 'direct-quick-tools', 'script-question-reopened', 'script-scope-changed-and-declined',
  'script-specific-direct', 'complete', 'offline-demo', 'quick-retried-after-setup', 'cross-window-stop', 'app-tool-receipt',
  'overlapping-poses-and-bubble', 'bubble-dismissed-on-open', 'work-stop-isolation',
  'bubble-open-target', 'pet-switch', 'active-delete', 'force-quit-reopened'];
let forcedExit;
function failedChecks() {
  if (externalLinks) {
    const checks = {
      'one plain model reply': requests.size === 1 && requests.get(externalFileLinks.request) === 1,
      'external file opened in the default app': Boolean(receipts.get('external-file-open')?.app),
      'external file selected in the system file manager': Boolean(receipts.get('external-file-reveal')?.app),
      'both private file actions were refused in chat': receipts.get('private-file-refused')?.actions === 2,
      'pet package direct-open feedback explains how to reveal it': receipts.has('pet-package-open-fallback'),
      'pet package selected in the system file manager': Boolean(receipts.get('pet-package-reveal')?.app),
    };
    return Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
  }
  const overlap = receipts.get('overlapping-poses-and-bubble');
  const viewports = receipts.get('viewport') ?? [];
  const expectedWidths = [1100, 820, 560];
  const direct = receipts.get('direct-file-tools');
  const demo = receipts.get('offline-demo');
  const question = receipts.get('script-question-reopened');
  const decline = receipts.get('script-scope-changed-and-declined');
  const checks = {
    'model request counts': [...expectedRequests].every(([turn, count]) => requests.get(turn) === count),
    'offline demo feedback, in-memory history, preserved draft and zero model requests': demo?.feedback === 'ok'
      && demo.memoryOnly && demo.draftPreserved && demo.modelRequests === 0,
    'external file work': direct?.routineRequests === 0 && directExitCode === 0
      && receipts.get('direct-quick-tools')?.exitCode === 0,
    'clarification restored': question?.before === 0 && question.sameConversation
      && question.rebuiltWindow && question.newAttempt,
    'scoped scripts executed once': decline?.after === 1 && skillReceipts === 2
      && JSON.stringify(executions()) === JSON.stringify(['丙.txt', '甲.txt']),
    'three chat viewports': viewports.length === expectedWidths.length
      && viewports.every((viewport, index) => viewport.width === expectedWidths[index]
        && viewport.width >= viewport.scrollWidth && viewport.messagesClientWidth === viewport.messagesScrollWidth
        && viewport.questionVisible && viewport.composerWithinWindow && viewport.composerFocused),
  };
  checks['work draft survives companion navigation'] = receipts.has('work-draft-kept');
  checks['main chat summarized once and original remained searchable'] = receipts.has('trip-located')
    && [1, 2].includes(requests.get('trip-summary'));
  if (!windows) checks['main chat continues across the relaunch day change'] = receipts.has('new-day');
  if (nativeShortcut) checks['macOS shortcut opened quick input'] = receipts.has('native-shortcut-opened');
  checks['cross-window streaming'] = receipts.has('cross-stream-continued');
  checks['Skill catalog refresh and bidirectional conversation continuity'] = receipts.has('shared-chat-capabilities');
  checks['same declared tools and read-only history receipt'] = capabilityScenario.historyMatches();
  const handoff = receipts.get('quick-app-tool-handoff');
  const quickViewport = receipts.get('quick-handoff-viewport');
  checks['quick window handoff executed once on the original turn'] = handoff?.operations === 1
    && handoff?.sameAttempt && handoff?.reopened;
  checks['quick handoff fits the window and accepts keyboard focus'] = quickViewport?.focused
    && quickViewport?.contained && quickViewport.destinationVisible && quickViewport.scrollWidth <= quickViewport.width;
  checks['one application tool operation'] = receipts.get('app-tool-receipt')?.operations === 1;
  checks['plain streaming turn stays quiet on the desktop'] = receipts.get('plain-desktop')?.quiet;
  const activity = receipts.get('desktop-activity');
  checks['desktop shows only the active category without taking focus or moving'] = activity?.stable
    && activity.focusUnchanged && activity.passive && activity.labelsMatch && activity.withinWindow;
  for (const id of ['quick-speech', 'plain-speech']) {
    const result = receipts.get(id);
    checks[id + ' stays in the expected pose on one side with no free activity'] = result?.correctPoses
      && result.activities === 0 && result.oneSide && result.complete && result.fits && result.saved;
    checks[id + ' frame and tail stay within one CSS pixel'] = result?.pinned
      && result.lines.every(line => line.tailDrift.every(distance => Number.isFinite(distance) && distance <= 1));
  }
  const plain = receipts.get('plain-speech');
  // The observer polls every 50ms. Allow two samples of uncertainty around dismissal.
  checks['unbound speech spans two intervals and restarts the idle wait'] = plain?.lines.at(-1).last - plain?.lines[0].first >= 20000
    && plain.resumedAfter >= 9900;
  checks['quick speech grows and remains one searchable message'] = receipts.get('quick-speech')?.grows
    && receipts.get('quick-speech-search')?.sameMessage;
  checks['overlapping poses and reply bubble'] = overlap?.worked && overlap?.workingPose
    && overlap?.focusUnchanged && overlap?.b === 'running' && overlap?.bubble === true;
  const bubbleLayout = overlap?.bubbleLayout;
  checks['long reply bubble is clamped to three lines and fits beside the pet'] = bubbleLayout?.lineClamp === '3'
    && bubbleLayout.visibleLines === 3 && bubbleLayout.withinWindow && bubbleLayout.positionedBesidePet;
  checks['long reply replaces the activity and offers full text'] = bubbleLayout?.fullReplyVisible
    && bubbleLayout.activityAbsent;
  const bubbleOpen = receipts.get('bubble-open-target');
  checks['long reply bubble opens its exact saved message'] = bubbleOpen?.sessionSelected
    && bubbleOpen.messageRendered && bubbleOpen.replyVisible;
  checks['opening the saved reply collapses the desktop bubble'] = receipts.get('bubble-dismissed-on-open')?.collapsed;
  checks['working pose released after stop'] = receipts.get('work-stop-isolation')?.workingPoseReleased;
  checks['quick input excludes running work'] = receipts.get('work-stop-isolation')?.isolated;
  const petSwitch = receipts.get('pet-switch');
  checks['pet switch moves chat to the new suite and keeps the old one'] = petSwitch?.chatFollowedSuite
    && petSwitch?.turnInNewSuite && petSwitch?.oldSuiteIntact && petSwitch?.switchedBack;
  const activeDelete = receipts.get('active-delete');
  checks['active conversation deletion cancels its turn'] = activeDelete?.noActiveAttempt
    && activeDelete?.conversationGone && activeDelete?.poseReleased;
  const reopened = receipts.get('force-quit-reopened');
  checks['forced exit keeps the partial reply as interrupted and the conversation continues'] = reopened?.interruptedSettled
    && reopened?.partialKept && reopened?.followUpInSameConversation;
  // The application is ended mid-stream, so a session worker must have existed.
  checks['orphaned session workers exited after the forced exit'] = forceQuitWorkers.length > 0
    && forceQuitWorkers.every(pid => !isRunning(pid));
  return [
    ...required.filter(id => !receipts.has(id)).map(id => 'missing receipt: ' + id),
    ...Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name),
  ];
}
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const observation = externalLinks && req.method === 'POST' && externalLinks.observations.get(url.pathname);
  if (observation) {
    const { id, check } = observation;
    try {
      const app = await check();
      const receipt = { id, app };
      receipts.set(id, receipt);
      console.log('[receipt]', JSON.stringify(receipt));
      res.end();
    } catch (error) {
      console.error('[observation failed]', JSON.stringify({ id, code: error.code, killed: error.killed }));
      res.writeHead(422).end();
    }
    return;
  }
  if (url.pathname === '/open-quick-shortcut' && nativeShortcut && req.method === 'POST') {
    if (!shortcutToken || req.headers['x-zpet-e2e-shortcut'] !== shortcutToken) {
      res.writeHead(403).end();
      return;
    }
    if (!remainingShortcuts.delete(req.headers['x-zpet-e2e-surface'])) {
      res.writeHead(409).end();
      return;
    }
    const app = launcherTree().find(item => item.name === 'z-pet');
    if (!app) throw new Error('Isolated app process missing for shortcut');
    const shortcut = spawnSync('swift', ['-e', `
      import AppKit
      import CoreGraphics
      let pid = pid_t(CommandLine.arguments[1])!
      guard CGPreflightPostEventAccess(),
        let app = NSRunningApplication(processIdentifier: pid) else { exit(1) }
      _ = app.activate()
      for _ in 0..<40 {
        if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { break }
        Thread.sleep(forTimeInterval: 0.05)
      }
      guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { exit(2) }
      for down in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 49, keyDown: down) else { exit(3) }
        event.flags = [.maskCommand, .maskShift]
        event.post(tap: .cghidEventTap)
      }
    `, String(app.pid)], { timeout: 10_000, encoding: 'utf8' });
    if (shortcut.status !== 0) throw new Error('Could not send shortcut to the foreground isolated app: ' + shortcut.status);
    res.end();
    return;
  }
  if (url.pathname === '/report') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const receipt = JSON.parse(body);
    const { id } = receipt;
    if (id === 'offline-demo') {
      receipt.modelRequests = [...requests.values()].reduce((total, count) => total + count, 0);
    }
    if (id === 'viewport' || id === 'invoke-error' || id === 'trace') receipts.set(id, [...(receipts.get(id) ?? []), receipt]);
    else receipts.set(id, receipt);
    console.log(new Date().toISOString().slice(11, 23), '[receipt]', JSON.stringify(receipt));
    res.end();
    if (id === 'configured') {
      clearTimeout(timeout);
      timeout = setTimeout(timedOut, 300_000);
    }
    if (id === 'force-quit') {
      clearTimeout(timeout);
      forcedExit = receipt;
      forceQuitWorkers = killApplication();
      return;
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
  if (url.pathname === '/start-command') {
    startCommand.resolve();
    res.end();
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
  if (url.pathname === '/force-quit-state') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(forcedExit ?? null));
    return;
  }
  if (url.pathname === '/skill-executions') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ count: executions().length }));
    return;
  }
  if (url.pathname !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
  // Large CJK requests can straddle a chunk boundary inside a code point.
  req.setEncoding('utf8');
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const input = body.messages.filter(x => x.role === 'user').at(-1).content;
  const text = typeof input === 'string' ? input : input.map(p => p.text).join('');
  const summary = body.messages[0].role === 'system'
    && typeof body.messages[0].content === 'string'
    && body.messages[0].content.startsWith('You are a context summarization assistant');
  const turn = summary ? 'trip-summary' : text === trip.notes ? 'trip-notes' : text;
  const toolResults = body.messages.slice(body.messages.lastIndexOf(body.messages.findLast(x => x.role === 'user')) + 1)
    .filter(message => message.role === 'tool');
  const tools = body.tools?.map(x => x.function.name) ?? [];
  const count = (requests.get(turn) ?? 0) + 1;
  if (count > (summary ? 2 : expectedRequests.get(turn) ?? 0)) throw new Error('Unexpected model request: ' + turn.slice(0, 120));
  requests.set(turn, count);
  console.log(new Date().toISOString().slice(11, 23), '[request]', turn, count, toolResults.length, tools.length);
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
  if (turn === plainSpeech.ask) return reply(plainSpeech.lines.join('\n\n'));
  if (turn === sparrow.ask) {
    return reply(sparrow.lines.join('\n\n'));
  }
  if (turn === trip.decision) return reply(trip.accepted);
  if (turn === 'trip-notes') return reply('按地点归类的沿途照片'.repeat(2000) + trip.recent);
  if (summary) {
    if (!requests.has('trip-notes') || requests.has(trip.question) || tools.length
      || !raw.includes('用户最新的决定和纠正')) throw new Error('Unexpected main chat summary');
    return reply(raw.includes(trip.decision) ? trip.summary : '用户要求整理照片。');
  }
  if (turn === trip.question) {
    if (!raw.includes(trip.summary) || !raw.includes(trip.recent) || raw.includes(trip.decision)
      || raw.split(trip.question).length !== 2) throw new Error('Wrong effective main chat after compaction');
    return reply(trip.reply);
  }
  if (turn === trip.lookup) {
    if (!toolResults.length) return tool('grep', {
      path: 'zpet-history:/sessions?kind=companion', pattern: '第一版去西湖', literal: true,
    });
    if (toolResults.length === 1) {
      const hit = result(0).matches?.find(item => item.content.includes(trip.decision));
      if (!hit?.path) throw new Error('History search lost the original plan');
      return tool('read', { path: hit.path, offset: hit.line, limit: 1 });
    }
    if (!result(1).content?.includes(trip.decision)) throw new Error('Original plan could not be read');
    return reply(trip.quote);
  }
  if (externalLinks && turn === externalFileLinks.request && toolResults.length === 0) return reply(externalLinks.reply);
  if (turn === 'image-followup') {
    if (!input.some(part => part.type === 'image_url') || !raw.includes('direct-quick-tools')) {
      throw new Error('Image follow-up lacks pixels or quick-input context');
    }
    return reply('Image accepted on the same day.');
  }
  if (turn === 'new-day-followup') {
    // One main chat per suite (ZP-2026-0225): the new local day continues the same
    // conversation, so the earlier quick-input context stays while the interrupted
    // work conversation's follow-up never crosses into it.
    if (!raw.includes('image-followup') || raw.includes(forceQuit.followUp)) throw new Error('Main chat context lost or crossed on the new day');
    return reply('New day accepted.');
  }
  if (capabilityScenario.handle({ turn, body, toolResults, tools, result, tool, reply })) return;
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
        return tool('bash', { cwd: directory, command: shell.rename });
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
        return tool('bash', { cwd: directory, command: shell.verify });
      case 3:
        if (result(2).exitCode !== 0) throw new Error('Quick input command failed');
        return reply('Verified the isolated file.');
      default: throw new Error('Quick input attempted extra tool calls');
    }
  } else if (directReplies.has(turn)) {
    if (toolResults.length !== 0) throw new Error('Plain turn reached tools: ' + turn);
    return reply(directReplies.get(turn));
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
  } else if (turn === 'work-b' || turn === 'active-delete') {
    // Tool work keeps the desktop in its working pose while the stream is held.
    const path = join(profile, 'workspace', 'AGENTS.md');
    if (toolResults.length === 0) return tool('read', { path });
    if (toolResults.length > (turn === 'work-b' ? 2 : 1) || result(0).content?.trim() !== readFileSync(path, 'utf8').trim()) {
      throw new Error('Working turn did not receive the workspace file');
    }
    if (turn === 'work-b' && toolResults.length === 1) {
      // Release this tool only after the desktop has measured the first phase.
      await startCommand.promise;
      return tool('bash', { command: windows ? 'Start-Sleep -Seconds 3' : 'sleep 3' });
    }
    if (turn === 'work-b' && result(1).exitCode !== 0) throw new Error('Activity command failed');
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
  if (!res.destroyed) {
    const longBubbleReply = turn === 'background-a'
      ? ' end background-a 这轮整理已完成。笔记按主题重新分组，标题和日期格式已统一，重复条目已经标记，原文内容和文件链接均已保留。你可以打开聊天查看完整结果、每项调整理由，以及每个文件对应的处理位置。'
      : ' end ' + turn;
    send({ content: longBubbleReply });
    end('stop');
  }
}
let child;
let childClosed = false;
let killTimeout;
let forceQuitWorkers = [];
let phase = 1;
function signalChild(signal) {
  if (!child?.pid || childClosed) return;
  // Windows has no process-group signals: the whole launcher tree is ended explicitly.
  if (windows) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try { process.kill(-child.pid, signal); }
  catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
function isRunning(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}
/** Every process below the launcher: the application itself and its session workers. */
function launcherTree() {
  const root = child?.pid;
  if (!root) return [];
  let rows;
  if (windows) {
    const output = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const list = JSON.parse(output.stdout);
    rows = (Array.isArray(list) ? list : [list]).map(row => ({ pid: row.ProcessId, parent: row.ParentProcessId, name: row.Name }));
  } else {
    rows = spawnSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).stdout.split('\n')
      .map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
      .filter(Boolean)
      .map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), name: command.split('/').pop() }));
  }
  const tree = [];
  const frontier = [root];
  const seen = new Set([root]);
  while (frontier.length) {
    const parent = frontier.pop();
    for (const row of rows.filter(item => item.parent === parent && !seen.has(item.pid))) {
      seen.add(row.pid);
      tree.push({ ...row, parent });
      frontier.push(row.pid);
    }
  }
  return tree;
}
/**
 * Ends only the application process, like Task Manager "End task" or `kill -9`:
 * the launcher notices and exits while the session workers are left orphaned.
 * Returns the worker process ids so the reopened run can confirm they exited.
 */
function killApplication() {
  const tree = launcherTree();
  const app = tree.find(item => windows ? /^z-pet.*\.exe$/i.test(item.name) : item.name === 'z-pet');
  if (!app) throw new Error('The application process below the launcher was not found');
  // Dev builds run the checkout's zpet-node-<target>; an installed build has zpet-node next to the host.
  const workers = tree.filter(item => item.parent === app.pid
    && (windows ? /^zpet-node/i.test(item.name) : /^(node|zpet-node)/.test(item.name))).map(item => item.pid);
  console.log('[fixture] forced exit of the application', { pid: app.pid, workers });
  if (windows) spawnSync('taskkill', ['/PID', String(app.pid), '/F'], { stdio: 'ignore' });
  else process.kill(app.pid, 'SIGKILL');
  return workers;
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
let cleanupNativeWindows;
const devHttp = createServer((req, res) => dev.middlewares(req, res));
try {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  const origin = 'http://127.0.0.1:' + model.address().port;
  dev = await createVite({
    cacheDir: join(directory, 'vite-cache'),
    server: {
      // The harness owns shutdown so Vite cannot exit the process before teardown.
      middlewareMode: true, hmr: false,
      proxy: { '/hosted-qa': { target: origin, rewrite: path => path.slice('/hosted-qa'.length) } },
    },
    plugins: [{
      name: 'hosted-e2e',
      transformIndexHtml() {
        const params = new URLSearchParams({ origin, phase: String(phase), shortcutToken, changeDay: windows ? '' : '1', revealLabel: externalLinks ? externalLinks.revealLabel : '' });
        return [{ tag: 'script', attrs: { type: 'module', src: '/ops/hosted-chat-webview-e2e/webview.ts?' + params } }];
      },
    }],
  });
  devHttp.listen(0, '127.0.0.1');
  await once(devHttp, 'listening');
  const devUrl = 'http://127.0.0.1:' + devHttp.address().port;
  console.log('[fixture]', JSON.stringify({ devUrl }));
  const config = createE2eCapabilityOverlay({ capabilitiesDirectory: 'src-tauri/capabilities', identifier });
  config.productName = 'z-pet Hosted QA';
  config.build = { beforeDevCommand: '', devUrl };
  config.app.security.capabilities.push({
    identifier: 'hosted-e2e-destroy', local: true, windows: ['main', 'pet-chat', 'pet-quick-input'],
    permissions: ['core:window:allow-destroy', 'core:window:allow-is-focused', 'core:window:allow-set-min-size', 'core:window:allow-set-max-size'],
  });
  const overlay = join(directory, 'tauri-qa.json');
  writeFileSync(overlay, JSON.stringify(config));
  const launch = () => {
    child = spawn(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'dev', '--no-watch', '--config', overlay], {
      env: {
        ...process.env, ZPET_PROFILE_HOME: profile,
        // Move the isolated process one local calendar day across the restart.
        ...(!windows && { TZ: phase === 1 ? 'Etc/GMT+12' : 'Etc/GMT-12' }),
        ZPET_CREDENTIALS_FILE: join(profile, 'credentials.json'),
        NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
      },
      detached: true,
      stdio: 'inherit',
    });
    childClosed = false;
  };
  cleanupNativeWindows = await externalLinks?.prepareCleanup?.();
  launch();
  timeout = setTimeout(timedOut, 600_000);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  for (;;) {
    const [code, signal] = await once(child, 'close');
    childClosed = true;
    if (phase === 1 && forcedExit && processOutcome === undefined) {
      // The application was ended by force; the same isolated profile is opened again.
      phase = 2;
      console.log('[fixture] reopening the isolated profile after the forced exit');
      launch();
      timeout = setTimeout(timedOut, 240_000);
      continue;
    }
    if (processOutcome === undefined) {
      console.error('[fixture] Tauri exited before acceptance finished', { code, signal });
    }
    break;
  }
} finally {
  clearTimeout(timeout);
  clearTimeout(killTimeout);
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  signalChild('SIGKILL');
  model.closeAllConnections();
  model.close();
  try {
    await cleanupNativeWindows?.();
  } catch (error) {
    console.error('[fixture] native window cleanup failed', error);
    processOutcome = 1;
  }
  devHttp.close();
  devHttp.closeAllConnections();
  await dev?.close();
  process.exitCode = processOutcome ?? 1;
  // A failed run keeps its isolated directory for diagnostics; it holds only fixture data.
  if (processOutcome === 0) removeIsolatedDirectories();
  else console.error('[fixture] isolated directories kept', directory, identifier);
}
function removeIsolatedDirectories() {
  // A worker that is still exiting can keep a file open on Windows; cleanup must not mask the outcome.
  const discard = path => {
    try { rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
    catch (error) { console.error('[fixture] could not remove the isolated directory', error.code ?? error.message); }
  };
  discard(directory);
  const support = windows
    ? [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map(base => join(base, identifier))
    : [join(homedir(), 'Library/Application Support', identifier)];
  for (const path of support) discard(path);
}
