import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as core from 'actions-util/core';
import { runGit } from 'actions-util/patch';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from './action.js';

vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  info: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
}));

let root: string;
let workspace: string;
let patch: string;

function setInputs(inputs: Record<string, string>): void {
  for (const [name, value] of Object.entries(inputs)) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'prepare-helper-'));
  const source = path.join(root, 'source');
  workspace = path.join(root, 'workspace');
  const git = (cwd: string, ...args: string[]) =>
    runGit(['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd });
  await runGit(['init', '-q', source], { cwd: root });
  await writeFile(path.join(source, 'deny.toml'), 'one\n');
  await git(source, 'add', '.');
  await git(source, 'commit', '-q', '-m', 'base');
  await runGit(['init', '-q', workspace], { cwd: root });
  await git(workspace, 'fetch', '-q', source, 'HEAD');
  await git(workspace, 'update-ref', 'HEAD', 'FETCH_HEAD');
  patch = path.join(root, 'changes.patch');
  await writeFile(
    patch,
    [
      'diff --git a/deny.toml b/deny.toml',
      '--- a/deny.toml',
      '+++ b/deny.toml',
      '@@ -1 +1 @@',
      '-one',
      '+two',
      '',
    ].join('\n'),
  );
  vi.clearAllMocks();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { force: true, recursive: true });
});

describe('run', () => {
  it('writes the files and sets check_paths, one per space', async () => {
    setInputs({ paths: 'deny.toml\n', patch });

    await run({ temp: root, workspace });

    expect(await readFile(path.join(workspace, 'deny.toml'), 'utf8')).toBe('two\n');
    expect(core.setOutput).toHaveBeenCalledWith('check_paths', 'deny.toml');
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('fails the step, setting no output, for a path it refuses', async () => {
    setInputs({ paths: '../deny.toml', patch });

    await run({ temp: root, workspace });

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('must be a relative path'));
    expect(core.setOutput).not.toHaveBeenCalled();
  });
});
