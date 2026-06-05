import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const failures = [];
const warnings = [];

async function git(args, options = {}) {
  try {
    const result = await execFileAsync('git', args, {
      cwd: options.cwd,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
      timeout: options.timeout ?? 15_000,
    });
    return { ok: true, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
  } catch (error) {
    if (options.allowFailure) {
      return {
        ok: false,
        stdout: error.stdout?.trim() ?? '',
        stderr: error.stderr?.trim() ?? error.message,
      };
    }
    throw error;
  }
}

async function listSubmodulePaths(repoRoot) {
  const result = await git(
    ['config', '--file', '.gitmodules', '--get-regexp', 'path'],
    { cwd: repoRoot, allowFailure: true },
  );

  if (!result.ok || result.stdout.length === 0) {
    return [];
  }

  return result.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/)[1])
    .filter(Boolean);
}

async function checkSubmodulePointer(repoRoot, submodulePath) {
  const result = await git(
    ['status', '--porcelain=v1', '--ignore-submodules=dirty', '--', submodulePath],
    { cwd: repoRoot },
  );

  if (result.stdout.length > 0) {
    failures.push(
      `${submodulePath}: superproject has an uncommitted submodule pointer change. Commit the submodule pointer in the main repo after pushing the submodule commit.`,
    );
  }
}

async function checkSubmoduleWorktree(repoRoot, submodulePath) {
  const absolutePath = path.join(repoRoot, submodulePath);
  const initialized = await git(
    ['-C', absolutePath, 'rev-parse', '--is-inside-work-tree'],
    { cwd: repoRoot, allowFailure: true },
  );

  if (!initialized.ok || initialized.stdout !== 'true') {
    failures.push(`${submodulePath}: submodule is not initialized. Run git submodule update --init --recursive.`);
    return false;
  }

  const status = await git(
    ['-C', absolutePath, 'status', '--porcelain=v1', '--untracked-files=all'],
    { cwd: repoRoot },
  );

  if (status.stdout.length > 0) {
    failures.push(`${submodulePath}: submodule worktree has uncommitted changes.`);
  }

  return true;
}

async function checkSubmoduleRemoteReachability(repoRoot, submodulePath) {
  const absolutePath = path.join(repoRoot, submodulePath);
  const head = await git(['-C', absolutePath, 'rev-parse', 'HEAD'], { cwd: repoRoot });
  const remotes = await git(['-C', absolutePath, 'remote'], { cwd: repoRoot });
  const remoteNames = remotes.stdout.split('\n').map((line) => line.trim()).filter(Boolean);

  if (remoteNames.length === 0) {
    failures.push(`${submodulePath}: submodule has no remote, so HEAD ${head.stdout} cannot be recovered from another machine.`);
    return;
  }

  for (const remote of remoteNames) {
    const fetchResult = await git(
      ['-C', absolutePath, 'fetch', '--quiet', '--prune', remote],
      { cwd: repoRoot, allowFailure: true, timeout: 30_000 },
    );
    if (!fetchResult.ok) {
      warnings.push(`${submodulePath}: could not fetch ${remote}: ${fetchResult.stderr}`);
    }
  }

  const containingRefs = await git(
    ['-C', absolutePath, 'branch', '-r', '--contains', 'HEAD', '--format=%(refname:short)'],
    { cwd: repoRoot, allowFailure: true },
  );

  if (!containingRefs.ok || containingRefs.stdout.length === 0) {
    failures.push(
      `${submodulePath}: HEAD ${head.stdout} is not contained in any remote-tracking branch. Push the submodule commit before pushing the main repo pointer.`,
    );
  }
}

async function main() {
  const repoRootResult = await git(['rev-parse', '--show-toplevel'], { cwd: process.cwd() });
  const repoRoot = repoRootResult.stdout;
  const submodulePaths = await listSubmodulePaths(repoRoot);

  if (submodulePaths.length === 0) {
    console.log('No submodules configured.');
    return;
  }

  for (const submodulePath of submodulePaths) {
    await checkSubmodulePointer(repoRoot, submodulePath);
    const initialized = await checkSubmoduleWorktree(repoRoot, submodulePath);
    if (initialized) {
      await checkSubmoduleRemoteReachability(repoRoot, submodulePath);
    }
  }

  for (const warning of warnings) {
    console.warn(`Warning: ${warning}`);
  }

  if (failures.length > 0) {
    console.error('Submodule check failed:');
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('Submodule check passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
