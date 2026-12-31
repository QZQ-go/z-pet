#!/usr/bin/env node
// Isolated native storage/backup acceptance. No provider, credential, or network request.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { arch, homedir, platform, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createE2eCapabilityOverlay } from './e2e-capability-overlay.mjs';
import { resolveProfilePaths } from './profile-paths.mjs';
import { parsePiResponsesResult } from './run-pi-responses-webview-e2e.mjs';
import { resolveAppData, snapshotIdentityDirectory } from './run-pi-live-webview-e2e.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stamp = String(Date.now());
const identifier = `com.qzq.zpet.pi-live-memory-${stamp}`;
const temporary = realpathSync(mkdtempSync(join(tmpdir(), 'zpet-memory-storage-')));
const home = join(temporary, 'home');
const profile = resolveProfilePaths({ ZPET_PROFILE_HOME: join(temporary, 'profile') });
const reportDir = join(repo, 'local', 'e2e', 'companion-memory-storage', stamp);
const report = { schema: 'zpet-companion-memory-storage/1', outcome: 'fail', meta: { identifier, platform: platform(), arch: arch(),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), renderer: 'WebView', providerRequests: 0 }, actions: [], checks: [] };
mkdirSync(home, { recursive: true }); mkdirSync(reportDir, { recursive: true });

function run(command, args, env, timeoutMs, cwd = repo) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (platform() === 'win32') { try { execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
      else child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-16 * 1024 * 1024); });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-16 * 1024 * 1024); });
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(timer); resolveRun({ code, timedOut, stdout, stderr }); });
  });
}

try {
  if (!((platform() === 'win32' && arch() === 'x64') || (platform() === 'darwin' && arch() === 'arm64'))) throw new Error('supported desktop platform required');
  const config = join(temporary, 'tauri.memory.json');
  writeFileSync(config, JSON.stringify(createE2eCapabilityOverlay({ capabilitiesDirectory: join(repo, 'src-tauri', 'capabilities'), identifier })));
  const buildEnv = { ...process.env, PATH: [dirname(process.execPath), join(homedir(), '.cargo', 'bin'), process.env.PATH].filter(Boolean).join(delimiter) };
  const built = await run(process.execPath, [join(repo, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), 'build', '--debug', '--no-bundle', '--config', config], buildEnv, 30 * 60_000);
  writeFileSync(join(reportDir, 'build.stdout.log'), built.stdout); writeFileSync(join(reportDir, 'build.stderr.log'), built.stderr);
  if (built.code !== 0 || built.timedOut) throw new Error('memory acceptance debug build failed');
  const binary = join(repo, 'src-tauri', 'target', 'debug', platform() === 'win32' ? 'z-pet.exe' : 'z-pet');
  report.meta.binarySha256 = createHash('sha256').update(readFileSync(binary)).digest('hex');
  const realRoots = platform() === 'win32' ? [process.env.LOCALAPPDATA, process.env.APPDATA] : [join(homedir(), 'Library', 'Application Support')];
  const production = realRoots.filter(Boolean).flatMap((root) => ['com.qzq.zpet', 'com.qzq.zpet.dev'].map((id) => ({ directory: join(root, id), before: snapshotIdentityDirectory(join(root, id)) })));
  for (const action of ['memory-storage-save', 'memory-storage-reopen']) {
    console.log(`[memory-storage-e2e] ${action}`);
    const resultFile = join(reportDir, `${action}.result.json`);
    const env = { ...buildEnv, HOME: home, ZPET_PROFILE_HOME: profile.home, ZPET_CREDENTIALS_FILE: profile.credentialsFile,
      ZPET_AI_PERSISTENCE_E2E: '1', ZPET_AI_PERSISTENCE_E2E_ACTION: action,
      ZPET_E2E_EXIT: '1', ZPET_E2E_RESULT_FILE: resultFile, ZPET_CHAT_DIAGNOSTICS: 'off' };
    if (platform() === 'win32') {
      env.USERPROFILE = home; env.APPDATA = join(home, 'AppData', 'Roaming'); env.LOCALAPPDATA = join(home, 'AppData', 'Local'); env.WEBVIEW2_USER_DATA_FOLDER = join(home, 'webview2');
      [env.APPDATA, env.LOCALAPPDATA, env.WEBVIEW2_USER_DATA_FOLDER].forEach((path) => mkdirSync(path, { recursive: true }));
    }
    const result = await run(binary, [], env, 180_000, temporary);
    writeFileSync(join(reportDir, `${action}.stdout.log`), result.stdout); writeFileSync(join(reportDir, `${action}.stderr.log`), result.stderr);
    const parsed = parsePiResponsesResult(result.stdout, action, resultFile);
    report.actions.push({ action, result: parsed.result, checks: parsed.checks, exitCode: result.code, timedOut: result.timedOut });
    if (result.code !== 0 || result.timedOut || !parsed.result?.ok || parsed.checks.some((check) => !check.ok)) throw new Error(`${action} failed`);
  }
  report.checks.push({ id: 'production-profiles-unmodified', ok: production.every((entry) => JSON.stringify(entry.before) === JSON.stringify(snapshotIdentityDirectory(entry.directory))) });
  const data = resolveAppData(home, identifier);
  const body = join(profile.assistantPrivateRoot, createHash('sha256').update('default-suite').digest('hex'), 'context', 'MEMORY.md');
  report.checks.push({ id: 'disk:restored-source-fact', ok: existsSync(body) && readFileSync(body, 'utf8').includes('合成 Windows/macOS 记忆 M0130') });
  report.meta.appDataSource = data.source;
  if (data.source === 'user-profile') {
    // Exact fresh identifier only. Ordinary profiles are never cleanup candidates.
    for (const directory of new Set([data.local, data.roaming])) {
      if (dirname(directory) && directory.endsWith(identifier)) rmSync(directory, { recursive: true, force: true });
    }
  }
  if (report.checks.some((check) => !check.ok)) throw new Error('native memory storage check failed');
  report.outcome = 'pass';
} catch (error) {
  report.error = error instanceof Error ? error.message : 'memory acceptance failed';
  process.exitCode = 1;
} finally {
  writeFileSync(join(reportDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (report.outcome === 'pass') rmSync(temporary, { recursive: true, force: true });
  console.log(`[memory-storage-e2e] ${report.outcome}: ${join(reportDir, 'report.json')}`);
}
