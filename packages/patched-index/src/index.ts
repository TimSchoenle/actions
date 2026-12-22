/**
 * The one place a merged patch is applied to a throwaway index, for the actions that must agree on
 * what it changes: commit-patch commits from that index, and prepare-generated-files writes files
 * from it for a caller's checks, so what a check reads is what the commit holds.
 *
 * A package of its own rather than part of actions-util: every action bundling actions-util records
 * a digest of all its sources, so a file added there would release every one of them.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';

import { runGit } from 'actions-util/patch';

import type { GitCommandOptions } from 'actions-util/patch';

/**
 * Applies `patchPath` to a throwaway index holding `baseSha` in `workspace`, runs `use` with the git
 * options that read that index, and removes the index afterwards, whether or not `use` succeeded.
 *
 * The checkout's own index and working tree are never written. `read-tree` and `apply --cached` are
 * plumbing that reads objects and never runs hooks, filters or diff drivers, so nothing from the
 * repository executes. Rename, copy, deletion and mode change sections take effect as the patch
 * states them, whatever path git attributes a hunk to.
 *
 * @param scratchRoot where the throwaway index is created.
 * @throws {GitCommandError} when `baseSha` cannot be read or the patch does not apply cleanly.
 */
export async function withPatchedIndex<T>(
  workspace: string,
  scratchRoot: string,
  baseSha: string,
  patchPath: string,
  use: (git: GitCommandOptions) => Promise<T>,
): Promise<T> {
  const scratch = await mkdtemp(path.join(scratchRoot, 'patched-index-'));
  const git: GitCommandOptions = { cwd: workspace, env: { GIT_INDEX_FILE: path.join(scratch, 'index') } };

  try {
    await runGit(['read-tree', '--end-of-options', baseSha], git);
    await runGit(['apply', '--cached', '--whitespace=nowarn', '--', patchPath], git);

    return await use(git);
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
}
