import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runGit, runGitText } from 'actions-util/patch';

import { withPatchedIndex } from './index.js';

describe('withPatchedIndex', () => {
  let root: string;
  let repo: string;
  let scratch: string;
  let base: string;

  async function git(...args: string[]): Promise<string> {
    return runGitText(args, { cwd: repo });
  }

  async function patchFile(lines: string[]): Promise<string> {
    const file = path.join(root, 'changes.patch');
    await writeFile(file, `${lines.join('\n')}\n`);
    return file;
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'patched-index-test-'));
    repo = path.join(root, 'repo');
    scratch = path.join(root, 'scratch');
    await runGit(['init', '-q', repo], { cwd: root });
    await mkdir(scratch);
    await writeFile(path.join(repo, 'file.txt'), 'one\n');
    await git('add', 'file.txt');
    await git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'base');
    base = await git('rev-parse', 'HEAD');
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  it('hands over the patched index, leaves the checkout alone and removes the index', async () => {
    const file = await patchFile([
      'diff --git a/file.txt b/file.txt',
      '--- a/file.txt',
      '+++ b/file.txt',
      '@@ -1 +1 @@',
      '-one',
      '+two',
    ]);

    const blob = await withPatchedIndex(repo, scratch, base, file, async (options) => {
      const listed = await runGitText(['ls-files', '--stage', '--', 'file.txt'], options);
      return runGitText(['cat-file', 'blob', listed.split(/\s/)[1] ?? ''], options);
    });

    expect(blob).toBe('two');
    expect(await git('status', '--porcelain')).toBe('');
    expect(await readdir(scratch)).toEqual([]);
  });

  it('applies a rename the way the commit would make it', async () => {
    const file = await patchFile([
      'diff --git a/file.txt b/moved.txt',
      'similarity index 100%',
      'rename from file.txt',
      'rename to moved.txt',
    ]);

    const listed = await withPatchedIndex(repo, scratch, base, file, (options) => runGitText(['ls-files'], options));

    expect(listed).toBe('moved.txt');
  });

  it('fails, and still removes the index, when the patch does not apply', async () => {
    const file = await patchFile([
      'diff --git a/file.txt b/file.txt',
      '--- a/file.txt',
      '+++ b/file.txt',
      '@@ -1 +1 @@',
      '-nope',
      '+two',
    ]);

    await expect(withPatchedIndex(repo, scratch, base, file, async () => 'unused')).rejects.toThrow(/git apply failed/);
    expect(await readdir(scratch)).toEqual([]);
  });

  it('removes the index when the caller fails', async () => {
    const file = await patchFile([
      'diff --git a/file.txt b/file.txt',
      '--- a/file.txt',
      '+++ b/file.txt',
      '@@ -1 +1 @@',
      '-one',
      '+two',
    ]);

    await expect(
      withPatchedIndex(repo, scratch, base, file, async () => {
        throw new Error('the caller failed');
      }),
    ).rejects.toThrow('the caller failed');
    expect(await readdir(scratch)).toEqual([]);
  });
});
