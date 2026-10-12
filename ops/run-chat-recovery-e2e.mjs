#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createE2eCapabilityOverlay } from './e2e-capability-overlay.mjs';

if (process.platform !== 'darwin') throw new Error('Chat recovery WebView acceptance currently runs on macOS');
const root = resolve(new URL('..', import.meta.url).pathname);
const identifier = `com.qzq.zpet.recovery-${Date.now()}`;
const configDirectory = mkdtempSync(join(tmpdir(), 'zpet-recovery-'));
const overlayPath = join(configDirectory, 'tauri.recovery.json');
const reportDirectory = join(root, 'local/e2e/chat-recovery', identifier);
mkdirSync(reportDirectory, { recursive: true });
const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory: join(root, 'src-tauri/capabilities'), identifier });
overlay.app.security.capabilities.push({ identifier: 'recovery-profile-e2e', local: true, windows: ['main', 'pet-chat'], permissions: ['core:path:allow-resolve-directory'] });
writeFileSync(overlayPath, JSON.stringify(overlay));

function run(command, args, extraEnv = {}, timeout = 300_000) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd: root, env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true; child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 5000);
    }, timeout);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); clearTimeout(killTimer); resolveRun({ code, timedOut, stdout, stderr }); });
  });
}
const report = { operation: 'chat-recovery', date: new Date().toISOString(), identifier, ok: false, phases: [] };
try {
  console.log('[chat-recovery-e2e] building isolated debug WebView');
  const built = await run('npx', ['tauri', 'build', '--debug', '--no-bundle', '--config', overlayPath], {}, 900_000);
  if (built.code !== 0 || built.timedOut) throw new Error(`Isolated build failed: ${built.stderr}`);
  const target = process.env.CARGO_TARGET_DIR || join(root, 'src-tauri/target');
  for (const phase of ['seed', 'reopen']) {
    console.log(`[chat-recovery-e2e] ${phase}`);
    const result = await run(join(target, 'debug/z-pet'), [], { ZPET_AI_PERSISTENCE_E2E: '1', ZPET_AI_PERSISTENCE_E2E_ACTION: `chat-recovery-${phase}`, ZPET_E2E_EXIT: '1', ZPET_CHAT_DIAGNOSTICS: 'off' }, 60_000);
    const marker = 'ZPET_E2E_RESULT:';
    const receipts = result.stdout.split('\n').filter(line => line.includes(marker)).map(line => JSON.parse(line.slice(line.indexOf(marker) + marker.length)));
    report.phases.push(...receipts);
    if (result.code !== 0 || result.timedOut || receipts.length !== 1 || !receipts[0].ok) throw new Error(`WebView ${phase} failed`);
  }
  report.ok = true;
} catch (error) {
  report.error = error.message;
} finally {
  writeFileSync(join(reportDirectory, 'report.json'), JSON.stringify(report, null, 2));
  rmSync(configDirectory, { recursive: true, force: true });
  rmSync(join(homedir(), 'Library/Application Support', identifier), { recursive: true, force: true });
}
console.log(JSON.stringify(report));
console.log(`[chat-recovery-e2e] report: ${join(reportDirectory, 'report.json')}`);
if (!report.ok) process.exitCode = 1;
