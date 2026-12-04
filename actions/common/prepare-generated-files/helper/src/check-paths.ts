import { lstat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { withPatchedIndex } from 'actions-patched-index';
import { GitCommandError, runGit, runGitText } from 'actions-util/patch';

import type { GitCommandOptions } from 'actions-util/patch';

/**
 * One path segment: starts with a letter, digit or `_`. A segment may never start with `.` or `-`,
 * which rules out a parent walk, a `.git` segment and a leading dash at once.
 */
const SEGMENT = '[A-Za-z0-9_][A-Za-z0-9._-]*';

/**
 * A plain relative path. Each is also a pathspec and a revision path, so a glob character, a `:`, a
 * backslash or an empty segment could make git read another file.
 */
const PLAIN_PATH = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*$`);

/** The mode of a regular, non-executable file in a git tree or index. */
const REGULAR_FILE = '100644';

/** Largest file written by default. A file a check parses is a configuration, far below this. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

/**
 * Splits the `paths` input on spaces, tabs and line breaks and validates each entry.
 *
 * @throws when no path is named, a path is not plain, or a path is named twice, letter case aside: a
 *   case-insensitive file system would hold both as one file.
 */
export function parseCheckPaths(value: string): string[] {
  const paths = value.split(/[ \t\r\n]+/).filter((entry) => entry !== '');
  if (paths.length === 0) {
    throw new Error('check_paths names no file.');
  }

  const seen = new Map<string, string>();
  for (const entry of paths) {
    if (!PLAIN_PATH.test(entry)) {
      throw new Error(
        `check_paths path ${JSON.stringify(entry)} must be a relative path whose segments start with a letter, digit or '_'.`,
      );
    }
    const earlier = seen.get(entry.toLowerCase());
    if (earlier === entry) {
      throw new Error(`check_paths names ${JSON.stringify(entry)} more than once.`);
    }
    if (earlier !== undefined) {
      throw new Error(
        `check_paths names ${JSON.stringify(earlier)} and ${JSON.stringify(entry)}, which a case-insensitive file system holds as one file.`,
      );
    }
    seen.set(entry.toLowerCase(), entry);
  }

  return paths;
}

/**
 * The mode and object of `entry` in `git ls-tree -z` or `git ls-files --stage -z` output, when that
 * output lists it.
 *
 * Records are `<mode> SP <field> SP <field> TAB <path>`, NUL-terminated. Only an exact path match
 * counts, so a folder of that name, which lists its own entries, is not mistaken for the file.
 */
export function findEntry(
  output: string,
  entry: string,
  objectField: 1 | 2,
): { mode: string; object: string } | undefined {
  for (const record of output.split('\0')) {
    const tab = record.indexOf('\t');
    if (tab === -1 || record.slice(tab + 1) !== entry) {
      continue;
    }

    const fields = record.slice(0, tab).split(' ');
    return { mode: fields[0] ?? '', object: fields[objectField] ?? '' };
  }

  return undefined;
}

/** What `target` is, without following a link: absent, a real folder, or anything else. */
async function kind(target: string): Promise<'absent' | 'folder' | 'other'> {
  try {
    return (await lstat(target)).isDirectory() ? 'folder' : 'other';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 'absent';
    }
    throw error;
  }
}

/**
 * Refuses a path that already exists in the workspace, as anything, or that has a parent which exists
 * as anything but a real folder: writing would replace a file or follow a link out of the workspace.
 */
async function assertWritable(workspace: string, entry: string): Promise<void> {
  // Parents first: lstat on a path below a file fails with ENOTDIR rather than naming the parent.
  const segments = entry.split('/');
  for (let depth = 1; depth < segments.length; depth++) {
    const parent = segments.slice(0, depth).join('/');
    const parentKind = await kind(path.join(workspace, parent));
    if (parentKind === 'absent') {
      return;
    }
    if (parentKind === 'other') {
      throw new Error(
        `${JSON.stringify(parent)}, a parent of ${JSON.stringify(entry)}, is not a folder in the workspace.`,
      );
    }
  }

  if ((await kind(path.join(workspace, entry))) !== 'absent') {
    throw new Error(
      `${JSON.stringify(entry)} already exists in the workspace; this step writes it from the fetched head only.`,
    );
  }
}

/** The bytes of each blob, all read before any is written, so a blob too large to write refuses the lot. */
async function readBlobs(
  head: GitCommandOptions,
  blobs: Map<string, string>,
  maxFileBytes: number,
): Promise<Map<string, Buffer>> {
  const contents = new Map<string, Buffer>();

  for (const [entry, blob] of blobs) {
    try {
      contents.set(entry, await runGit(['cat-file', 'blob', blob], { ...head, maxOutputBytes: maxFileBytes }));
    } catch (error) {
      if (error instanceof GitCommandError && error.outputLimitExceeded) {
        throw new Error(`The merged patch makes ${JSON.stringify(entry)} larger than ${maxFileBytes} bytes.`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  return contents;
}

/** The blob each path holds in the patched index, refusing anything but a regular file at the head and after. */
async function patchedBlobs(
  git: GitCommandOptions,
  head: GitCommandOptions,
  headSha: string,
  paths: string[],
): Promise<Map<string, string>> {
  const blobs = new Map<string, string>();

  for (const entry of paths) {
    const atHead = findEntry(
      (await runGit(['ls-tree', '-z', '--full-tree', headSha, '--', entry], head)).toString('utf8'),
      entry,
      2,
    );
    if (atHead?.mode !== REGULAR_FILE) {
      throw new Error(`${JSON.stringify(entry)} is not a regular file at the pull request head.`);
    }

    const patched = findEntry(
      (await runGit(['ls-files', '--stage', '-z', '--', entry], git)).toString('utf8'),
      entry,
      1,
    );
    if (patched === undefined) {
      throw new Error(`The merged patch deletes or renames ${JSON.stringify(entry)}.`);
    }
    if (patched.mode !== REGULAR_FILE) {
      throw new Error(`The merged patch makes ${JSON.stringify(entry)} something other than a regular file.`);
    }

    blobs.set(entry, patched.object);
  }

  return blobs;
}

/**
 * Writes each of `paths` into `workspace` exactly as the commit would hold it, for a caller's checks
 * to compare with the head's blob (`git show HEAD:<path>`).
 *
 * The whole merged patch is applied through {@link withPatchedIndex}, as commit-patch applies it, so
 * a rename, copy, deletion or mode change is seen the way the commit would make it, whatever path git
 * attributes a hunk to. Every path is checked before any is written: each must be a regular file both
 * at the head and in the patched index, at most `maxFileBytes` long, and absent from the workspace
 * below real folders, so a refusal writes nothing. Files are written as data and created exclusively,
 * so nothing already there is followed or replaced.
 *
 * @param workspace the repository fetch-head made, with `HEAD` at the pull request head and no checkout.
 * @param scratchRoot where the throwaway index is created.
 * @throws when the patch does not apply, or any path is refused.
 */
export async function writeCheckPaths(
  workspace: string,
  scratchRoot: string,
  paths: string[],
  patchPath: string,
  maxFileBytes: number = MAX_FILE_BYTES,
): Promise<void> {
  for (const entry of paths) {
    await assertWritable(workspace, entry);
  }

  const head: GitCommandOptions = { cwd: workspace };
  let headSha: string;
  try {
    headSha = await runGitText(['rev-parse', '--verify', '--end-of-options', 'HEAD^{commit}'], head);
  } catch (error) {
    throw new Error('The fetched head cannot be read.', { cause: error });
  }

  let blobs: Map<string, string>;
  try {
    blobs = await withPatchedIndex(workspace, scratchRoot, headSha, patchPath, (git) =>
      patchedBlobs(git, head, headSha, paths),
    );
  } catch (error) {
    if (error instanceof GitCommandError && error.args[0] === 'apply') {
      throw new Error('The merged patch does not apply to the pull request head.', { cause: error });
    }
    throw error;
  }

  const contents = await readBlobs(head, blobs, maxFileBytes);
  for (const [entry, content] of contents) {
    const target = path.join(workspace, entry);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, { flag: 'wx' });
  }
}
