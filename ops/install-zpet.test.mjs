import { afterEach, describe, expect, test } from 'vitest';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';
import { DEFAULT_PET_SUITE_ID } from '../src/suite/pet-suite-model';
import {
  INSTALL_SCHEMA_VERSION,
  LIMITS,
  defaultDataBase,
  hashDirectory,
  newOperationId,
  parseArgs,
  plannedIdentity,
  publishDrop,
  runCommand,
  scanInstances,
  summarizeJob,
} from './install-zpet.mjs';

const run = promisify(execFile);
const temporary = [];
const CAN_CREATE_FILE_SYMLINK = (() => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zpet-install-symlink-probe-'));
  try {
    const target = path.join(root, 'target');
    writeFileSync(target, 'probe');
    symlinkSync(target, path.join(root, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function workspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zpet-install-zpet-'));
  temporary.push(dir);
  const base = path.join(dir, 'app-data');
  await fs.mkdir(base, { recursive: true });
  return { dir, base };
}

async function instanceFixture(base, { identifier = 'com.qzq.zpet', instanceId = 'instance-0123456789abcdef', pid = process.pid } = {}) {
  const root = path.join(base, identifier);
  const jobRoot = path.join(root, 'install-jobs');
  const dropDirectory = path.join(jobRoot, 'drop');
  const jobsDirectory = path.join(jobRoot, 'jobs');
  await fs.mkdir(dropDirectory, { recursive: true });
  await fs.mkdir(jobsDirectory, { recursive: true });
  await fs.writeFile(path.join(jobRoot, 'instance-id'), instanceId);
  await fs.writeFile(path.join(jobRoot, 'instance.json'), JSON.stringify({
    schemaVersion: INSTALL_SCHEMA_VERSION,
    protocolVersion: 1,
    instanceId,
    identifier,
    appVersion: '0.2.0',
    pid,
    execPath: path.join(root, 'z-pet'),
    dropDirectory,
    jobsDirectory,
    updatedAt: 1_700_000_000_000,
  }));
  return { root, dropDirectory, jobsDirectory, instanceId, identifier };
}

async function packageFixture(dir, name = 'firefly.zpet') {
  const file = path.join(dir, name);
  await fs.writeFile(file, 'package-bytes');
  return file;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

describe('external install client arguments and paths', () => {
  test('resolves platform application data bases', () => {
    expect(defaultDataBase('darwin', '/home/test', {})).toBe('/home/test/Library/Application Support');
    expect(defaultDataBase('win32', 'C:\\Users\\test', { LOCALAPPDATA: 'C:\\Local' })).toBe('C:\\Local');
    expect(defaultDataBase('linux', '/home/test', { XDG_DATA_HOME: '/data' })).toBe('/data');
    expect(defaultDataBase('linux', '/home/test', {})).toBe('/home/test/.local/share');
  });

  test('parses the three documented commands', () => {
    expect(parseArgs(['instances', '--json'])).toMatchObject({ command: 'instances', json: true });
    expect(parseArgs(['install', '/tmp/a.zpet', '--instance', 'instance-1', '--operation-id', 'op-1', '--wait', '--timeout', '5']))
      .toMatchObject({ command: 'install', target: '/tmp/a.zpet', instanceId: 'instance-1', wait: true, timeoutSeconds: 5 });
    expect(parseArgs(['status', 'op-1', '--instance', 'instance-1', '--json']))
      .toMatchObject({ command: 'status', instanceId: 'instance-1' });
  });

  test.each([
    ['unknown command', ['delete', 'op-1']],
    ['unknown option', ['instances', '--force']],
    ['status without id', ['status', '--instance', 'instance-1']],
    ['unsafe operation id', ['status', 'op/1', '--instance', 'instance-1']],
    ['non numeric timeout', ['instances', '--timeout', 'soon']],
    ['option without value', ['install', '/tmp/a.zpet', '--instance']],
    ['too many positionals', ['status', 'op-1', 'extra']],
  ])('rejects %s', (_label, argv) => {
    expect(() => parseArgs(argv)).toThrow('invalid-arguments');
  });

  test('generates bounded operation ids and stable planned identities', () => {
    const operationId = newOperationId(1_700_000_000_000);
    expect(operationId).toMatch(/^op-[a-z0-9]+-[a-f0-9]{12}$/);
    expect(LIMITS.operationId).toBe(128);
    const first = plannedIdentity(operationId);
    expect(plannedIdentity(operationId)).toEqual(first);
    expect(first.plannedSuiteId).toMatch(/^ext-[a-f0-9]{16}$/);
    expect(first.packageInstanceId).toMatch(/^install-ext-[a-f0-9]{12}$/);
    expect(plannedIdentity('op-other').plannedSuiteId).not.toBe(first.plannedSuiteId);
    expect(plannedIdentity(operationId, { operationKind: 'upgrade', suiteId: 'suite-picked' })).toEqual({
      plannedSuiteId: 'suite-picked',
      packageInstanceId: plannedIdentity(operationId, { operationKind: 'upgrade', suiteId: 'suite-picked' }).packageInstanceId,
    });
    expect(plannedIdentity(operationId, { operationKind: 'upgrade', suiteId: 'suite-picked' }).packageInstanceId).toMatch(/^upgrade-ext-[a-f0-9]{12}$/);
  });

  test('requires explicit target and revision for an external upgrade job', () => {
    expect(parseArgs(['install', '/tmp/a.zpet', '--instance', 'instance-1', '--suite-id', 'suite-1', '--expected-revision', '8']))
      .toMatchObject({ suiteId: 'suite-1', expectedRevision: 8 });
    expect(() => parseArgs(['install', '/tmp/a.zpet', '--instance', 'instance-1', '--suite-id', 'suite-1']))
      .toThrow('invalid-arguments');
  });
});

describe('instance discovery', () => {
  test('lists only verified descriptors inside the application data base', async () => {
    const { base } = await workspace();
    const fixture = await instanceFixture(base);
    await instanceFixture(base, { identifier: 'com.qzq.zpet.dev.abc', instanceId: 'instance-dev' });
    await fs.mkdir(path.join(base, 'unrelated-profiler'), { recursive: true });
    const instances = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    expect(instances.map((instance) => instance.instanceId)).toEqual(['instance-0123456789abcdef', 'instance-dev']);
    expect(instances[1]).toMatchObject({ identifier: 'com.qzq.zpet.dev.abc', running: true });
    expect(instances[0].dropDirectory).toBe(fixture.dropDirectory);
  });

  test('drops descriptors whose stored identity or published paths disagree', async () => {
    const { base } = await workspace();
    const fixture = await instanceFixture(base);
    await fs.writeFile(path.join(fixture.root, 'install-jobs', 'instance-id'), 'instance-other');
    expect(await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} })).toEqual([]);

    await fs.writeFile(path.join(fixture.root, 'install-jobs', 'instance-id'), fixture.instanceId);
    const descriptor = JSON.parse(await fs.readFile(path.join(fixture.root, 'install-jobs', 'instance.json'), 'utf8'));
    await fs.writeFile(path.join(fixture.root, 'install-jobs', 'instance.json'), JSON.stringify({ ...descriptor, dropDirectory: '/tmp/elsewhere' }));
    expect(await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} })).toEqual([]);
  });

  test('reports a live descriptor as not running when its process is gone', async () => {
    const { base } = await workspace();
    await instanceFixture(base, { pid: 999_999 });
    const instances = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {}, isRunning: () => false });
    expect(instances).toHaveLength(1);
    expect(instances[0].running).toBe(false);
  });
});

describe('drop delivery', () => {
  test('refuses the reserved local identity before copying an upgrade payload', async () => {
    const { dir, base } = await workspace();
    const instance = await instanceFixture(base);
    const payloadPath = await packageFixture(dir);
    await expect(publishDrop({
      instance, payloadPath, operationId: 'protected-upgrade', operationKind: 'upgrade',
      suiteId: DEFAULT_PET_SUITE_ID, expectedRevision: 3,
    })).rejects.toThrow('suite-protected');
    const result = await runCommand([
      'install', payloadPath, '--instance', instance.instanceId, '--suite-id', DEFAULT_PET_SUITE_ID,
      '--expected-revision', '3', '--base', base,
    ]);
    expect(result).toMatchObject({ ok: false, code: 'suite-protected', exitCode: 1 });
    expect(await fs.readdir(instance.dropDirectory)).toEqual([]);
  });

  test('writes the payload then the ready marker the native side validates', async () => {
    const { dir, base } = await workspace();
    const fixture = await instanceFixture(base);
    const file = await packageFixture(dir);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const published = await publishDrop({ instance, payloadPath: file, operationId: 'op-1', now: 1_700_000_000_000, spawn: () => ({ unref() {} }) });

    expect(published.wake).toBe('requested');
    expect(published.dropDirectory).toBe(path.join(fixture.dropDirectory, 'op-1'));
    expect(published.payloadSha256).toBe(sha256('package-bytes'));
    const names = (await fs.readdir(published.dropDirectory)).sort();
    expect(names).toEqual(['payload.zpet', 'request.json']);
    const request = JSON.parse(await fs.readFile(path.join(published.dropDirectory, 'request.json'), 'utf8'));
    expect(request).toEqual({
      schemaVersion: 1,
      operationId: 'op-1',
      plannedSuiteId: published.plannedSuiteId,
      packageInstanceId: published.packageInstanceId,
      payload: 'payload.zpet',
      payloadSha256: published.payloadSha256,
      payloadBytes: 13,
      createdAt: 1_700_000_000_000,
    });
  });

  test('binds external upgrade drop identity to suite, revision and payload hash', async () => {
    const { dir, base } = await workspace();
    const fixture = await instanceFixture(base);
    const file = await packageFixture(dir);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const published = await publishDrop({
      instance,
      payloadPath: file,
      operationId: 'op-upgrade',
      operationKind: 'upgrade',
      suiteId: 'suite-picked',
      expectedRevision: 42,
      spawn: () => undefined,
    });
    const request = JSON.parse(await fs.readFile(path.join(published.dropDirectory, 'request.json'), 'utf8'));
    expect(request).toMatchObject({
      operationId: 'op-upgrade',
      operationKind: 'upgrade',
      plannedSuiteId: 'suite-picked',
      expectedRevision: 42,
      payloadSha256: published.payloadSha256,
    });
  });

  test('reuses the same ready drop and identity without replacing its payload', async () => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const file = await packageFixture(dir);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const first = await publishDrop({ instance, payloadPath: file, operationId: 'op-1', spawn: () => undefined });
    await fs.writeFile(path.join(first.dropDirectory, 'leftover.tmp'), 'x');
    const second = await publishDrop({ instance, payloadPath: file, operationId: 'op-1', spawn: () => undefined });
    expect(second.plannedSuiteId).toBe(first.plannedSuiteId);
    expect((await fs.readdir(second.dropDirectory)).sort()).toEqual(['leftover.tmp', 'payload.zpet', 'request.json']);
    expect(await fs.readFile(path.join(second.dropDirectory, 'payload.zpet'), 'utf8')).toBe('package-bytes');
  });

  test('does not overwrite a ready delivery when an operation id is reused with another payload', async () => {
    const { dir, base } = await workspace();
    const fixture = await instanceFixture(base);
    const file = await packageFixture(dir);
    const replacement = await packageFixture(dir, 'replacement.zpet');
    await fs.writeFile(replacement, 'different-package-bytes');
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const first = await publishDrop({ instance, payloadPath: file, operationId: 'op-1', spawn: () => undefined });

    await expect(publishDrop({ instance, payloadPath: replacement, operationId: 'op-1', spawn: () => undefined }))
      .rejects.toThrow('operation-identity-mismatch');
    expect(await fs.readFile(path.join(first.dropDirectory, 'payload.zpet'), 'utf8')).toBe('package-bytes');
    expect(await fs.readdir(fixture.dropDirectory)).toEqual(['op-1']);
  });

  test('accepts a directory package with the native deterministic digest', async () => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const source = path.join(dir, 'package');
    await fs.mkdir(path.join(source, 'assets'), { recursive: true });
    await fs.writeFile(path.join(source, 'manifest.json'), '{}');
    await fs.writeFile(path.join(source, 'assets', 'idle.png'), 'png');
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const published = await publishDrop({ instance, payloadPath: source, operationId: 'op-dir', spawn: () => undefined });
    expect(published.sourceKind).toBe('directory');
    expect(published.payloadBytes).toBe(5);
    expect((await fs.readdir(published.dropDirectory)).sort()).toEqual(['package', 'request.json']);
    expect(await fs.readdir(path.join(published.dropDirectory, 'package', 'assets'))).toEqual(['idle.png']);
  });

  test('hashes directories deterministically regardless of creation order', async () => {
    const { dir } = await workspace();
    const first = path.join(dir, 'first');
    const second = path.join(dir, 'second');
    await fs.mkdir(first);
    await fs.mkdir(second);
    await fs.writeFile(path.join(first, 'b.txt'), 'b');
    await fs.writeFile(path.join(first, 'a.txt'), 'a');
    await fs.writeFile(path.join(second, 'a.txt'), 'a');
    await fs.writeFile(path.join(second, 'b.txt'), 'b');
    expect(await hashDirectory(first)).toEqual(await hashDirectory(second));
    await fs.writeFile(path.join(second, 'b.txt'), 'c');
    expect((await hashDirectory(second)).hash).not.toBe((await hashDirectory(first)).hash);
  });

  test.each([
    ['unsupported extension', 'notes.txt', 'invalid-extension'],
    ['empty payload', 'empty.zpet', 'invalid-payload'],
  ])('refuses %s', async (_label, name, code) => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const file = path.join(dir, name);
    await fs.writeFile(file, name === 'empty.zpet' ? '' : 'notes');
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    await expect(publishDrop({ instance, payloadPath: file, operationId: 'op-1', spawn: () => undefined })).rejects.toThrow(code);
  });

  test('uses the archive byte limit and permits two directory files beyond the asset limit', async () => {
    expect(LIMITS.payloadBytes).toBe(ZPET_PACKAGE_LIMITS.archiveMaxBytes);
    expect(LIMITS.payloadFiles).toBe(ZPET_PACKAGE_LIMITS.assetMaxCount + 2);
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    const file = await packageFixture(dir);
    // Extend the apparent file size without writing or hashing hundreds of MiB.
    await fs.truncate(file, LIMITS.payloadBytes + 1);
    await expect(publishDrop({ instance, payloadPath: file, operationId: 'op-1', spawn: () => undefined }))
      .rejects.toThrow('payload-too-large');
  });

  test.skipIf(!CAN_CREATE_FILE_SYMLINK)('refuses a symlinked payload', async () => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const file = await packageFixture(dir);
    const link = path.join(dir, 'link.zpet');
    await fs.symlink(file, link);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    await expect(publishDrop({ instance, payloadPath: link, operationId: 'op-1', spawn: () => undefined })).rejects.toThrow('unsafe-path');
  });

  test('rejects an operation id that could escape the drop directory', async () => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const file = await packageFixture(dir);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    await expect(publishDrop({ instance, payloadPath: file, operationId: '../escape', spawn: () => undefined })).rejects.toThrow('invalid-operation-id');
  });
});

describe('install and status reports', () => {
  async function prepared() {
    const { dir, base } = await workspace();
    const fixture = await instanceFixture(base);
    const file = await packageFixture(dir);
    const [instance] = await scanInstances({ base, platform: 'linux', home: '/home/test', env: {} });
    return { dir, base, fixture, file, instance };
  }

  function committedJob(operationId, instanceId) {
    return {
      schemaVersion: 1, operationId, requestId: 'install-abcdef0123456789', instanceId, origin: 'external',
      sourceKind: 'zpet', payloadSha256: sha256('package-bytes'), payloadBytes: 13, contentPolicyVersion: 1,
      plannedSuiteId: 'ext-1', packageInstanceId: 'install-ext-1', status: 'committed', attempt: 1,
      result: { suiteId: 'ext-1', suiteName: 'Firefly', assetCount: 4, committedRevision: 12 },
      createdAt: 1, updatedAt: 2,
    };
  }

  test('reports instance-unavailable instead of guessing a profile', async () => {
    const { dir, base } = await workspace();
    await instanceFixture(base);
    const file = await packageFixture(dir);
    const report = await runCommand(['install', file, '--instance', 'instance-unknown', '--json'], { base, platform: 'linux', home: '/home/test', env: {} });
    expect(report).toEqual({ ok: false, code: 'instance-unavailable', exitCode: 1 });
  });

  test('submits without waiting and returns the operation identity', async () => {
    const { file, base } = await prepared();
    const report = await runCommand(['install', file, '--instance', 'instance-0123456789abcdef', '--json'], {
      base, platform: 'linux', home: '/home/test', env: {}, spawn: () => ({ unref() {} }),
    });
    expect(report).toMatchObject({ ok: true, code: 'ok', status: 'pending', suiteId: null, requestId: null, exitCode: 0 });
    expect(report.operationId).toMatch(/^op-/);
    expect(report.plannedSuiteId).toBe(plannedIdentity(report.operationId).plannedSuiteId);
  });

  test('waits for a committed job and reports its suite facts', async () => {
    const { file, base, instance } = await prepared();
    const report = await runCommand(['install', file, '--instance', instance.instanceId, '--wait', '--json'], {
      base, platform: 'linux', home: '/home/test', env: {}, spawn: () => undefined,
      readJob: async ({ operationId }) => ({
        ...committedJob(operationId, instance.instanceId),
        plannedSuiteId: plannedIdentity(operationId).plannedSuiteId,
        packageInstanceId: plannedIdentity(operationId).packageInstanceId,
      }),
    });
    expect(report).toMatchObject({ ok: true, code: 'ok', status: 'committed', suiteId: 'ext-1', suiteName: 'Firefly', assetCount: 4, committedRevision: 12, timedOut: false, exitCode: 0 });
  });

  test('rejects a different payload for an existing operation without publishing it', async () => {
    const { dir, base, instance } = await prepared();
    const replacement = await packageFixture(dir, 'replacement.zpet');
    await fs.writeFile(replacement, 'different-package-bytes');
    let spawnCalls = 0;
    const report = await runCommand(['install', replacement, '--instance', instance.instanceId, '--operation-id', 'op-retry', '--wait', '--json'], {
      base, platform: 'linux', home: '/home/test', env: {},
      spawn: () => { spawnCalls += 1; return undefined; },
      readJob: async ({ operationId }) => ({
        ...committedJob(operationId, instance.instanceId),
        plannedSuiteId: plannedIdentity(operationId).plannedSuiteId,
        packageInstanceId: plannedIdentity(operationId).packageInstanceId,
      }),
    });

    expect(report).toEqual({ ok: false, code: 'operation-identity-mismatch', exitCode: 1 });
    expect(spawnCalls).toBe(0);
    expect(await fs.readdir(instance.dropDirectory)).toEqual([]);
  });

  test('reports a waited failure as a failure', async () => {
    const { file, base, instance } = await prepared();
    const report = await runCommand(['install', file, '--instance', instance.instanceId, '--operation-id', 'op-retry', '--wait', '--json'], {
      base, platform: 'linux', home: '/home/test', env: {}, spawn: () => undefined,
      readJob: async ({ operationId }) => ({
        ...committedJob(operationId, instance.instanceId),
        plannedSuiteId: plannedIdentity(operationId).plannedSuiteId,
        packageInstanceId: plannedIdentity(operationId).packageInstanceId,
        status: 'failed', result: undefined, errorCode: 'invalid-extension',
      }),
    });
    expect(report).toMatchObject({ ok: false, code: 'install-failed', errorCode: 'invalid-extension', exitCode: 1 });
  });

  test('a wait timeout stays pending and keeps the identity', async () => {
    const { file, base, instance } = await prepared();
    const report = await runCommand(['install', file, '--instance', instance.instanceId, '--operation-id', 'op-slow', '--wait', '--timeout', '0', '--json'], {
      base, platform: 'linux', home: '/home/test', env: {}, spawn: () => undefined,
      readJob: async () => { throw new Error('job-not-found'); },
    });
    expect(report).toMatchObject({ ok: true, code: 'ok', operationId: 'op-slow', status: 'pending', timedOut: true, exitCode: 0 });
  });

  test('reads a job only from the addressed instance', async () => {
    const { base, instance } = await prepared();
    await fs.writeFile(path.join(instance.jobsDirectory, 'op-1.json'), JSON.stringify(committedJob('op-1', instance.instanceId)));
    const deps = { base, platform: 'linux', home: '/home/test', env: {} };
    expect(await runCommand(['status', 'op-1', '--instance', instance.instanceId, '--json'], deps)).toMatchObject({
      ok: true, status: 'committed', suiteId: 'ext-1', assetCount: 4, exitCode: 0,
    });
    await fs.writeFile(path.join(instance.jobsDirectory, 'op-1.json'), JSON.stringify(committedJob('op-1', 'instance-elsewhere')));
    expect(await runCommand(['status', 'op-1', '--instance', instance.instanceId, '--json'], deps))
      .toEqual({ ok: false, code: 'job-unreadable', exitCode: 1 });
    expect(await runCommand(['status', 'op-missing', '--instance', instance.instanceId, '--json'], deps))
      .toEqual({ ok: false, code: 'job-not-found', exitCode: 1 });
  });

  test('summarizes only bounded job facts', () => {
    const summary = summarizeJob({
      ...committedJob('op-1', 'instance-1'),
      payloadSha256: 'not-a-hash',
      result: { suiteId: 'ext-1', suiteName: 'Firefly', assetCount: 4, committedRevision: 12, contentSummary: 'private' },
      executorId: 'main-1',
    });
    expect(summary.payloadSha256).toBeNull();
    expect(summary).not.toHaveProperty('executorId');
    expect(JSON.stringify(summary)).not.toContain('private');
  });
});

describe('command line process', () => {
  test('lists instances from the real process with --json', async () => {
    const { base } = await workspace();
    await instanceFixture(base);
    const script = path.join(process.cwd(), 'ops', 'install-zpet.mjs');
    const { stdout, stderr } = await run(process.execPath, [script, 'instances', '--base', base, '--json']);
    expect(stderr).toBe('');
    const report = JSON.parse(stdout);
    expect(report).toMatchObject({ ok: true, code: 'ok', command: 'instances' });
    expect(report.instances).toEqual([{
      instanceId: 'instance-0123456789abcdef',
      identifier: 'com.qzq.zpet',
      appVersion: '0.2.0',
      pid: process.pid,
      running: true,
      packageOperations: [],
    }]);
  });

  test('exits non-zero with a machine-readable failure', async () => {
    const { base } = await workspace();
    const script = path.join(process.cwd(), 'ops', 'install-zpet.mjs');
    await expect(run(process.execPath, [script, 'status', 'op-1', '--instance', 'instance-1', '--base', base, '--json']))
      .rejects.toMatchObject({ code: 1 });
  });
});
