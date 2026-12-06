#!/usr/bin/env node
// Isolated macOS/Windows WebView acceptance for the production Pi image tools.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { arch, homedir, platform, release, tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve, win32 } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { deflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createE2eCapabilityOverlay } from './e2e-capability-overlay.mjs';
import { parsePiResponsesResult, scanPiResponsesSecrets } from './run-pi-responses-webview-e2e.mjs';
import { createPiImageObservationChecks, PI_IMAGE_TOKEN, startPiImageWebviewFixture } from './pi-image-webview-fixture.mjs';
import { startAuthoringWebviewFixture } from './authoring-webview-fixture.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ACTIONS = ['pi-responses-images-run', 'pi-responses-images-reopen'];
const RUN_TIMEOUT_MS = 240_000;
const BUILD_TIMEOUT_MS = 15 * 60_000;
const ATTACHMENT_IMAGE_SHA256 = createHash('sha256').update(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==', 'base64')).digest('hex');
const WINDOWS_PLATFORM_ARTIFACT_PREFIXES = ['webview2', 'AppData/Local/Microsoft'];
const activeChildren = new Set();

function check(id, ok, expected, actual) { return { id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) }; }
function redact(value) { return String(value).replaceAll(PI_IMAGE_TOKEN, '[fixture-token-redacted]'); }
function sha256(file) { return createHash('sha256').update(readFileSync(file)).digest('hex'); }
function log(message) { console.log(`[pi-images-webview-e2e] ${message}`); }

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data = Buffer.alloc(0)) {
  const name = Buffer.from(type, 'ascii');
  const content = Buffer.concat([name, data]);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(content));
  return Buffer.concat([length, content, checksum]);
}

export function createAcceptancePng() {
  const width = 64, height = 48;
  const pixels = Buffer.alloc(width * height * 3);
  const glyphs = {
    Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
    P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  };
  const pixel = (x, y, color) => pixels.set(color, (y * width + x) * 3);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixel(x, y, [255, 255, 255]);
  for (let y = 7; y < 20; y += 1) for (let x = 7; x < 20; x += 1) {
    if ((x - 13) ** 2 + (y - 13) ** 2 <= 36) pixel(x, y, [220, 35, 35]);
  }
  for (let y = 31; y < 44; y += 1) for (let x = 44; x < 57; x += 1) pixel(x, y, [25, 85, 220]);
  const startX = 18, startY = 20;
  for (const [index, character] of [...'ZP15'].entries()) {
    for (let y = 0; y < 7; y += 1) for (let x = 0; x < 5; x += 1) {
      if (glyphs[character][y][x] === '1') pixel(startX + index * 7 + x, startY + y, [0, 0, 0]);
    }
  }
  const scanlines = [];
  for (let y = 0; y < height; y += 1) scanlines.push(Buffer.from([0]), pixels.subarray(y * width * 3, (y + 1) * width * 3));
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(scanlines))),
    pngChunk('IEND'),
  ]);
}

export function createPiImagesWebviewOverlay(capabilitiesDirectory, identifier) {
  const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory, identifier });
  overlay.app.security.capabilities.push({
    identifier: 'pi-images-webview-e2e', local: true, windows: ['main', 'pet-chat'],
    permissions: ['core:path:allow-resolve-directory', 'core:window:allow-set-min-size', 'core:window:allow-set-max-size'],
  });
  return overlay;
}

function killProcessTree(child, signal) {
  if (!child.pid) { child.kill(signal); return; }
  if (platform() === 'win32') {
    try { execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }
    catch { child.kill(signal); }
    return;
  }
  try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
}

function runProcess(command, args, { env, timeoutMs }) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true, windowsHide: true });
    activeChildren.add(child);
    let stdout = '', stderr = '', bytes = 0, overflow = false, timedOut = false, spawnError = false;
    const stdoutDecoder = new StringDecoder('utf8'), stderrDecoder = new StringDecoder('utf8');
    const timer = setTimeout(() => { timedOut = true; killProcessTree(child, 'SIGTERM'); setTimeout(() => killProcessTree(child, 'SIGKILL'), 2_000).unref(); }, timeoutMs);
    const capture = (target, chunk) => {
      bytes += chunk.length;
      if (bytes > 16 * 1024 * 1024) { overflow = true; return; }
      if (target === 'stdout') stdout += stdoutDecoder.write(chunk); else stderr += stderrDecoder.write(chunk);
    };
    child.stdout.on('data', (chunk) => capture('stdout', chunk)); child.stderr.on('data', (chunk) => capture('stderr', chunk));
    child.on('error', () => { spawnError = true; });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer); activeChildren.delete(child); stdout += stdoutDecoder.end(); stderr += stderrDecoder.end();
      resolveRun({ stdout, stderr, exitCode, signal, timedOut, overflow, spawnError });
    });
  });
}

export function buildEnvironment(home, fixtureOrigin, action, resultFile) {
  const env = {
    ...process.env, HOME: home, ZPET_AI_BACKEND: 'pi', ZPET_PI_NODE: '', ZPET_PI_FILE_TOOLS: '1',
    ZPET_AI_PERSISTENCE_E2E: '1', ZPET_AI_PERSISTENCE_E2E_ACTION: action, ZPET_AI_E2E_FIXTURE_BASE: fixtureOrigin,
    ZPET_E2E_EXIT: '1', ZPET_E2E_RESULT_FILE: resultFile, ZPET_CHAT_DIAGNOSTICS: 'detailed', ZPET_PI_PET_FEEDBACK: '',
    ZPET_E2E_OWN_VIEW_CAPTURE: platform() === 'darwin' && action.startsWith('pi-responses-images-authoring') ? '1' : '',
    VITE_ZPET_NATIVE_SURFACE_SPIKE: '', VITE_ZPET_DCOMP_PERSIST: '', VITE_ZPET_DCOMP_FLIP_SMOKE: '',
    ZPET_DCOMP_SOLID_SMOKE: '', ZPET_DCOMP_FLIP_SMOKE: '', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
  };
  delete env.ZPET_PROFILE_HOME;
  env.ZPET_CREDENTIALS_FILE = join(home, '.zpet', 'credentials.json');
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete env[name];
  if (platform() === 'win32') {
    env.USERPROFILE = home; env.APPDATA = join(home, 'AppData', 'Roaming'); env.LOCALAPPDATA = join(home, 'AppData', 'Local');
    env.WEBVIEW2_USER_DATA_FOLDER = join(home, 'webview2');
  }
  return env;
}

function prepareWorkspace(appData, externalPath) {
  const profile = join(appData, 'profile');
  const workspace = join(profile, 'workspace');
  const png = createAcceptancePng();
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(externalPath), { recursive: true, mode: 0o700 });
  for (const directory of [profile, workspace, dirname(externalPath)]) {
    try { chmodSync(directory, 0o700); } catch {}
  }
  const workspaceImage = join(workspace, '验收 样本.png');
  const privateImage = join(profile, 'data', '验收 私有.png');
  mkdirSync(dirname(privateImage), { recursive: true, mode: 0o700 });
  writeFileSync(privateImage, png, { mode: 0o600 });
  writeFileSync(workspaceImage, png, { mode: 0o600 });
  writeFileSync(externalPath, png, { mode: 0o600 });
  return { workspace, workspaceImage, privateImage, imageSha256: createHash('sha256').update(png).digest('hex') };
}

// The host returns a relative authoring snapshot for each successful skill run.
// Several model requests can observe the same receipt while a package installs.
export function findAuthoringOutput(workspace, observations, scenario) {
  const directories = new Set(observations.filter((entry) => entry.scenario === scenario
    && entry.ok && entry.exitCode === 0 && entry.runDirectory).map((entry) => entry.runDirectory));
  if (directories.size !== 1) return undefined;
  const [directory] = directories;
  if (typeof directory !== 'string' || !/^authoring\/[A-Za-z0-9_-]+$/.test(directory)) return undefined;
  const path = join(realpathSync(workspace), directory, 'package.zpet');
  if (!existsSync(path) || realpathSync(path) !== path || !statSync(path).isFile()) return undefined;
  return path;
}

export function resolveWindowsImageProfile(identifier, folders) {
  if (!/^com\.qzq\.zpet\.pi-responses-images-[A-Za-z0-9-]+$/.test(identifier)) throw new Error('invalid-isolated-identifier');
  const profile = {};
  for (const name of ['data', 'localData']) {
    const base = folders[name];
    if (typeof base !== 'string' || !win32.isAbsolute(base)) throw new Error('invalid-known-folder');
    const target = win32.resolve(base, identifier);
    if (win32.dirname(target) !== win32.resolve(base) || win32.basename(target) !== identifier) throw new Error('invalid-isolated-app-data-path');
    profile[name] = target;
  }
  return profile;
}

function windowsKnownFolders(env) {
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); @{data=[Environment]::GetFolderPath('ApplicationData'); localData=[Environment]::GetFolderPath('LocalApplicationData')} | ConvertTo-Json -Compress";
  return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env, encoding: 'utf8', windowsHide: true }));
}

function removeWindowsImageProfile(identifier, folders) {
  // Revalidate exact owned targets immediately before recursive removal.
  const profile = resolveWindowsImageProfile(identifier, folders);
  let removed = true;
  for (const directory of new Set(Object.values(profile))) {
    try { rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
    catch { removed = false; }
  }
  return removed && Object.values(profile).every((directory) => !existsSync(directory));
}

function prepareRunContext(root, stamp, identifier) {
  const home = join(root, 'home'); mkdirSync(home);
  const config = join(root, 'tauri.e2e.json');
  const reportDir = join(REPO_ROOT, 'local', 'e2e', 'pi-images-webview', stamp); mkdirSync(reportDir, { recursive: true });
  // Resolve with the app's environment, so the seed and scanner follow the same
  // Windows Known Folders without relying on newer CLI config properties.
  const knownFolders = platform() === 'win32' ? windowsKnownFolders(buildEnvironment(home, '', '', '')) : undefined;
  if (knownFolders && (win32.resolve(knownFolders.data) !== win32.resolve(home, 'AppData', 'Roaming')
    || win32.resolve(knownFolders.localData) !== win32.resolve(home, 'AppData', 'Local'))) {
    throw new Error('windows-known-folders-not-isolated');
  }
  const windowsProfile = knownFolders && resolveWindowsImageProfile(identifier, knownFolders);
  const appData = platform() === 'win32'
    ? windowsProfile.data
    : join(home, 'Library', 'Application Support', identifier);
  const appLocalData = platform() === 'win32'
    ? windowsProfile.localData
    : appData;
  if (platform() === 'win32' && (existsSync(appData) || existsSync(appLocalData))) {
    throw new Error('isolated-app-data-path-already-exists');
  }
  const externalPath = join(root, 'external', '验收 外部.png');
  const originalConfigHash = sha256(join(REPO_ROOT, 'src-tauri', 'tauri.conf.json'));
  const targetDir = process.env.CARGO_TARGET_DIR ? resolve(REPO_ROOT, process.env.CARGO_TARGET_DIR) : join(REPO_ROOT, 'src-tauri', 'target');
  const binary = join(targetDir, 'debug', platform() === 'win32' ? 'z-pet.exe' : 'z-pet');
  let fixtureImage;
  try { fixtureImage = prepareWorkspace(appData, externalPath); }
  catch (error) {
    if (knownFolders) removeWindowsImageProfile(identifier, knownFolders);
    throw error;
  }
  return { home, config, reportDir, appData, appLocalData, knownFolders, externalPath, fixtureImage, originalConfigHash, binary };
}

export function createPiImageHashChecks(observations, imageSha256, attachmentSha256 = ATTACHMENT_IMAGE_SHA256) {
  return ['direct', 'delegate', 'external', 'attachment', 'cancel'].map((scenario) => {
    const images = observations.filter((entry) => entry.scenario === scenario && entry.imageCount === 1);
    const expected = scenario === 'attachment' ? attachmentSha256 : imageSha256;
    return check(`fixture:${scenario}-pixels-match-source`, images.length === 1 && images[0].imageSha256 === expected, expected, images[0]?.imageSha256 ?? null);
  });
}

export async function main({ authoring = false } = {}) {
  if (!((platform() === 'darwin' && arch() === 'arm64') || (platform() === 'win32' && arch() === 'x64'))) {
    throw new Error('Pi Images WebView acceptance requires macOS Apple Silicon or Windows x64');
  }
  const stamp = Date.now().toString();
  const actions = authoring ? ['pi-responses-images-authoring-run', 'pi-responses-images-authoring-reopen', 'pi-responses-images-authoring-new-pet'] : ACTIONS;
  if (authoring && process.env.ZPET_AUTHORING_GENERATED_PACKAGE) actions.push('pi-responses-images-authoring-generated');
  const identifier = `com.qzq.zpet.pi-responses-images-${stamp}`;
  // Native descriptor-pinned reads reject symlink ancestors. macOS temp roots
  // can start at /var; use their canonical /private/var identity everywhere.
  // CreateProcessW limits lpCurrentDirectory to MAX_PATH even for verbatim
  // paths. Keep the isolated Windows HOME short enough for the real skill
  // workspace nested under Known Folders, the isolated profile and snapshot directory.
  const temporaryBase = platform() === 'win32' ? homedir() : tmpdir();
  const root = realpathSync(mkdtempSync(join(temporaryBase, platform() === 'win32' ? '.zp-e2e-' : 'zpet-pi-images-webview-')));
  let runContext;
  try { runContext = prepareRunContext(root, stamp, identifier); }
  catch (error) {
    try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
    throw error;
  }
  const { home, config, reportDir, appData, appLocalData, knownFolders, externalPath, fixtureImage, originalConfigHash, binary } = runContext;
  const report = {
    schema: authoring ? 'zpet-authoring-webview-e2e/1' : 'zpet-pi-images-webview-e2e/1',
    meta: { generatedAt: new Date().toISOString(), identifier, platform: platform(), arch: arch(), release: release(), node: process.version, renderer: 'WebView', backend: 'pi', fixture: 'loopback-only', imageSha256: fixtureImage.imageSha256, attachmentImageSha256: ATTACHMENT_IMAGE_SHA256 },
    outcome: 'fail', actions: [], checks: [], fixtureObservations: [],
    coverage: { notCovered: ['Real provider accounts or paid requests', 'Interactive native file-picker dialog', 'Linux, DComp, installers and release default switching'] },
  };
  try {
    report.meta.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
    report.meta.workingTreeDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim());
  } catch { report.meta.commit = 'unavailable'; }
  let fixture;
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
    for (const child of activeChildren) killProcessTree(child, 'SIGKILL');
  };
  process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
  try {
    if (platform() === 'win32') for (const directory of [appData, appLocalData, join(home, 'AppData', 'Local'), join(home, 'AppData', 'Roaming'), join(home, 'webview2')]) mkdirSync(directory, { recursive: true });
    writeFileSync(config, JSON.stringify(createPiImagesWebviewOverlay(join(REPO_ROOT, 'src-tauri', 'capabilities'), identifier)));
    const cargoBin = join(homedir(), '.cargo', 'bin');
    const env = { ...process.env, PATH: [dirname(process.execPath), cargoBin, process.env.PATH].filter(Boolean).join(delimiter), VITE_ZPET_NATIVE_SURFACE_SPIKE: '', VITE_ZPET_DCOMP_PERSIST: '', VITE_ZPET_DCOMP_FLIP_SMOKE: '' };
    log(`report: ${reportDir}`); log('building isolated debug WebView binary');
    const build = await runProcess(process.execPath, [join(REPO_ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), 'build', '--debug', '--no-bundle', '--config', config], { env, timeoutMs: BUILD_TIMEOUT_MS });
    writeFileSync(join(reportDir, 'build.stdout.log'), redact(build.stdout)); writeFileSync(join(reportDir, 'build.stderr.log'), redact(build.stderr));
    report.checks.push(check('build:isolated-debug-success', build.exitCode === 0 && !build.timedOut && !build.overflow && !build.spawnError, 0, build.exitCode));
    if (!report.checks.at(-1).ok) throw new Error('isolated-build-failed');
    report.meta.binarySha256 = sha256(binary); report.meta.packageLockSha256 = sha256(join(REPO_ROOT, 'package-lock.json'));
    const authoringExternalPath = join(root, 'external', '授权 外部.webp');
    if (authoring) writeFileSync(authoringExternalPath, readFileSync(join(REPO_ROOT, 'src/assets/pet-xiaoz-idle.webp')), { mode: 0o600 });
    let generatedPackage;
    if (authoring && process.env.ZPET_AUTHORING_GENERATED_PACKAGE) {
      const bytes = readFileSync(realpathSync(process.env.ZPET_AUTHORING_GENERATED_PACKAGE));
      if (bytes.length > 128 * 1024 * 1024) throw new Error('generated-package-too-large');
      const { parsePetSuitePackageArchive } = await import('./load-zpet-import-api.mjs');
      const bundle = await parsePetSuitePackageArchive(new Uint8Array(bytes));
      if (!bundle) throw new Error('generated-package-not-canonical');
      const path = join(root, 'external', 'generated-package.zpet'); writeFileSync(path, bytes, { mode: 0o600 });
      generatedPackage = { path, metadata: bundle.manifest.metadata };
      report.meta.generatedPackage = { ...bundle.manifest.metadata, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length,
        assets: Object.fromEntries(Object.entries(bundle.assets).map(([id, asset]) => [id, createHash('sha256').update(asset.bytes).digest('hex')])) };
    }
    fixture = authoring
      ? await startAuthoringWebviewFixture({ imagePath: join(REPO_ROOT, 'src/assets/pet-xiaoz-idle.webp'), externalPath: authoringExternalPath, generatedPackage })
      : await startPiImageWebviewFixture({ externalPath, privatePath: fixtureImage.privateImage, workspacePath: fixtureImage.workspace });
    for (const action of actions) {
      if (interrupted) throw new Error('runner-interrupted');
      const before = fixture.getObservations().length;
      log(`running ${action}`);
      const resultFile = join(reportDir, `${action}.result.json`);
      const run = await runProcess(binary, [], { env: buildEnvironment(home, fixture.origin, action, resultFile), timeoutMs: RUN_TIMEOUT_MS });
      const parsed = parsePiResponsesResult(run.stdout, action, resultFile);
      const actionChecks = [
        check('process:clean-exit', run.exitCode === 0 && !run.timedOut && !run.spawnError, 0, run.exitCode),
        check('process:complete-logs', !run.overflow, false, run.overflow),
        check('secret:absent-from-app-output', !run.stdout.includes(PI_IMAGE_TOKEN) && !run.stderr.includes(PI_IMAGE_TOKEN), true),
        ...parsed.checks,
        ...(authoring ? [] : createPiImageObservationChecks(action, fixture.getObservations().slice(before))),
      ];
      writeFileSync(join(reportDir, `${action}.stdout.log`), redact(run.stdout)); writeFileSync(join(reportDir, `${action}.stderr.log`), redact(run.stderr));
      report.actions.push({ action, result: JSON.parse(redact(JSON.stringify(parsed.result))), checks: actionChecks });
      log(`${action}: ${actionChecks.every((entry) => entry.ok) ? 'pass' : 'fail'}`);
      if (actionChecks.some((entry) => !entry.ok)) break;
    }
    report.fixtureObservations = fixture.getObservations();
    report.checks.push(check('fixture:no-observation-overflow', fixture.getDroppedObservationCount() === 0, 0, fixture.getDroppedObservationCount()));
    if (!authoring) report.checks.push(...createPiImageHashChecks(report.fixtureObservations, fixtureImage.imageSha256));
    if (authoring) {
      report.checks.push(check('fixture:all-native-results-successful', !report.fixtureObservations.some((entry) => entry.error || entry.ok === false)));
      report.checks.push(check('fixture:real-install-status-committed', report.fixtureObservations.some((entry) => entry.status === 'committed')));
      if (platform() === 'darwin') {
        report.checks.push(check('visual:activated-pet-screenshot-captured', existsSync(join(reportDir, 'activated-pet.png'))));
        if (generatedPackage) report.checks.push(check('visual:generated-pet-screenshot-captured', existsSync(join(reportDir, 'generated-pet.png'))));
      }
      if (generatedPackage) report.checks.push(check('generated:delivered-package-byte-identity', report.fixtureObservations.some((entry) => entry.scenario === 'generated' && entry.payloadSha256 === report.meta.generatedPackage.sha256)));
      const { parsePetSuitePackageArchive } = await import('./load-zpet-import-api.mjs');
      const packagePath = findAuthoringOutput(fixtureImage.workspace, report.fixtureObservations, 'default-pet');
      const newPetPackagePath = findAuthoringOutput(fixtureImage.workspace, report.fixtureObservations, 'new-pet');
      report.checks.push(check('package:one-script-output', Boolean(packagePath)));
      report.checks.push(check('new-pet:distinct-script-output', Boolean(newPetPackagePath && newPetPackagePath !== packagePath)));
      if (newPetPackagePath) {
        const bundle = await parsePetSuitePackageArchive(new Uint8Array(readFileSync(newPetPackagePath)));
        report.checks.push(check('new-pet:external-pixels-and-identity', bundle?.manifest.metadata.id === 'authoring-new-pet'
          && bundle?.assets.idle && createHash('sha256').update(bundle.assets.idle.bytes).digest('hex') === sha256(join(REPO_ROOT, 'src/assets/pet-xiaoz-idle.webp'))));
      }
      if (packagePath) {
        const bundle = await parsePetSuitePackageArchive(new Uint8Array(readFileSync(packagePath)));
        const suite = bundle?.manifest.suite;
        report.checks.push(check('package:canonical-parser-accepts', Boolean(bundle)));
        report.checks.push(check('package:independent-identity-version', bundle?.manifest.metadata.id === 'authoring-acceptance' && bundle?.manifest.metadata.name === '验收小宠' && bundle?.manifest.metadata.version === '1.0.0'));
        report.checks.push(check('package:source-pixels-identical', bundle?.assets.idle && createHash('sha256').update(bundle.assets.idle.bytes).digest('hex') === sha256(join(REPO_ROOT, 'src/assets/pet-xiaoz-idle.webp'))));
        report.checks.push(check('package:explicit-action-groups', suite?.actionGroups.groups.map((group) => group.id).join(',') === 'idle,greet'));
        report.checks.push(check('package:explicit-upper-click-route', suite?.actionRoutes.routes.some((route) => route.trigger.token === 'pet-click.head' && route.selection.type === 'pool' && route.selection.actionGroupIds.join(',') === 'greet') === true));
        report.checks.push(check('package:persona-and-lore', suite?.aiPersona?.identity.name === '验收小宠' && suite?.knowledgeSkill?.text === '这是一只用于验证制作闭环的小宠。'));
        const project = join(dirname(packagePath), 'project');
        report.checks.push(check('project:continuable-source-tree', ['README.md', 'authoring.json', 'assets', 'picture', 'exports'].every((name) => existsSync(join(project, name)))));
        const exports = existsSync(join(project, 'exports')) ? readdirSync(join(project, 'exports')).filter((name) => name.endsWith('-v1.0.0.zpet')) : [];
        report.checks.push(check('project:versioned-export-matches-package', exports.length === 1 && sha256(join(project, 'exports', exports[0])) === sha256(packagePath)));
        report.meta.outputPackageSha256 = sha256(packagePath);
        report.meta.sourceImageSha256 = sha256(join(REPO_ROOT, 'src/assets/pet-xiaoz-idle.webp'));
      }
    }
    const seededRelativePath = relative(appData, fixtureImage.workspaceImage).split('\\').join('/');
    report.checks.push(check('workspace:seeded-chinese-space-image', seededRelativePath === 'profile/workspace/验收 样本.png', true));
    const artifactPrefixes = platform() === 'win32' ? WINDOWS_PLATFORM_ARTIFACT_PREFIXES : [];
    const scans = [
      scanPiResponsesSecrets(home, join(home, '.zpet', 'credentials.json'), artifactPrefixes, [PI_IMAGE_TOKEN]),
      scanPiResponsesSecrets(appData, undefined, artifactPrefixes, [PI_IMAGE_TOKEN]),
      ...(appLocalData === appData ? [] : [scanPiResponsesSecrets(appLocalData, undefined, artifactPrefixes, [PI_IMAGE_TOKEN])]),
    ];
    report.secretScan = {
      scannedFiles: scans.reduce((sum, scan) => sum + scan.scannedFiles, 0),
      leakedPaths: scans.flatMap((scan) => scan.leakedPaths),
      unreadablePaths: scans.flatMap((scan) => scan.unreadablePaths),
      complete: scans.every((scan) => scan.complete),
      platformArtifacts: scans.flatMap((scan) => scan.platformArtifacts ?? []),
    };
    report.checks.push(check('secret:isolated-data-fully-scanned', report.secretScan.complete, true), check('secret:absent-outside-credential-store', report.secretScan.leakedPaths.length === 0, 0, report.secretScan.leakedPaths.length));
    report.checks.push(// 非默认 identifier 的实例由壳层隔离到 application support 下的 profile（ZP-2026-0181）。
    check('storage:isolated-settings-persisted', existsSync(join(appData, 'profile', 'data', 'settings', 'ai-settings.json')), true), check('storage:isolated-credentials-persisted', existsSync(join(home, '.zpet', 'credentials.json')), true));
  } catch (error) {
    report.error = redact(error instanceof Error ? error.message : 'runner-failed').slice(0, 500);
    report.checks.push(check('runner:no-exception', false));
  } finally {
    if (fixture) { report.fixtureObservations = fixture.getObservations(); await fixture.close(); }
    report.checks.push(check('fixture:source-files-unchanged', [fixtureImage.workspaceImage, fixtureImage.privateImage, externalPath]
      .every((path) => existsSync(path) && sha256(path) === fixtureImage.imageSha256), true));
    report.checks.push(check('configuration:production-file-unchanged', sha256(join(REPO_ROOT, 'src-tauri', 'tauri.conf.json')) === originalConfigHash, true));
    report.checks.push(check('actions:both-completed', report.actions.length === actions.length, actions.length, report.actions.length));
    report.checks.push(check('secret:absent-from-report', !JSON.stringify(report).includes(PI_IMAGE_TOKEN), true));
    report.outcome = report.checks.every((entry) => entry.ok) && report.actions.every((action) => action.checks.every((entry) => entry.ok)) ? 'pass' : 'fail';
    writeFileSync(join(reportDir, 'report.json'), `${redact(JSON.stringify(report, null, 2))}\n`);
    const reportScan = scanPiResponsesSecrets(reportDir, undefined, [], [PI_IMAGE_TOKEN]);
    report.reportSecretScan = reportScan;
    report.checks.push(check('secret:report-and-logs-fully-scanned', reportScan.complete, true), check('secret:absent-from-report-and-logs', reportScan.leakedPaths.length === 0, 0, reportScan.leakedPaths.length));
    const keepIsolated = process.env.ZPET_E2E_KEEP_ISOLATED === '1' || (authoring && report.outcome !== 'pass');
    if (keepIsolated) report.meta.retainedIsolatedRoot = root;
    if (platform() === 'win32' && !keepIsolated) {
      report.checks.push(check('storage:isolated-appdata-cleaned', removeWindowsImageProfile(identifier, knownFolders), true));
    }
    if (report.checks.some((entry) => !entry.ok)) report.outcome = 'fail';
    writeFileSync(join(reportDir, 'report.json'), `${redact(JSON.stringify(report, null, 2))}\n`);
    if (!keepIsolated) {
      try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
      catch { log(`isolated data could not be removed yet: ${root}`); }
    } else log(`isolated data kept at ${root}`);
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    log(`${report.outcome.toUpperCase()}: ${join(reportDir, 'report.json')}`);
  }
  if (report.outcome !== 'pass') process.exitCode = 1;
  return { report, reportDir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`[pi-images-webview-e2e] ${redact(error.message)}`); process.exitCode = 1; });
}
