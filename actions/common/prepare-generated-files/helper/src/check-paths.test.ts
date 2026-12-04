import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runGit, runGitText } from 'actions-util/patch';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findEntry, parseCheckPaths, writeCheckPaths } from './check-paths.js';

const FULL = '[bans]\nskip = [\n    { crate = "a" },\n    { crate = "b" },\n]\n';
const WITHOUT_B = '[bans]\nskip = [\n    { crate = "a" },\n]\n';
const WITHOUT_A = '[bans]\nskip = [\n    { crate = "b" },\n]\n';

/** Runs git with `input` on standard input, for hash-object and mktree, and resolves to its trimmed output. */
function gitWithInput(args: string[], cwd: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd }, (error, stdout) => (error ? reject(error) : resolve(stdout.trim())));
    child.stdin?.end(input);
  });
}

describe('parseCheckPaths', () => {
  it('splits on any whitespace, newlines included', () => {
    expect(parseCheckPaths('deny.toml\ncli/deny.toml\t rust/deny.toml\n')).toEqual([
      'deny.toml',
      'cli/deny.toml',
      'rust/deny.toml',
    ]);
  });

  it.each(['', ' ', '\n\t'])('refuses %j, which names no file', (value) => {
    expect(() => parseCheckPaths(value)).toThrow('check_paths names no file.');
  });

  it('refuses a path named twice', () => {
    expect(() => parseCheckPaths('deny.toml cli/deny.toml deny.toml')).toThrow('names "deny.toml" more than once');
  });

  it('refuses two paths that differ only in letter case', () => {
    expect(() => parseCheckPaths('deny.toml Deny.toml')).toThrow(
      'names "deny.toml" and "Deny.toml", which a case-insensitive file system holds as one file.',
    );
  });

  it('does not split on whitespace beyond spaces, tabs and line breaks', () => {
    expect(() => parseCheckPaths('deny.toml cli/deny.toml')).toThrow('must be a relative path');
  });

  it.each([
    '../deny.toml',
    'cli/../deny.toml',
    './deny.toml',
    '.git/config',
    '-deny.toml',
    '/deny.toml',
    'cli//deny.toml',
    'cli/',
    'de*ny.toml',
    'de?ny.toml',
    'deny.toml:x',
    'cli\\deny.toml',
    ':(glob)deny.toml',
  ])('refuses the path %j', (entry) => {
    expect(() => parseCheckPaths(entry)).toThrow(
      'must be a relative path whose segments start with a letter, digit or',
    );
  });
});

describe('findEntry', () => {
  const sha = 'a'.repeat(40);

  it('matches only the exact path, not a folder of that name or a longer path', () => {
    const output = [`100644 blob ${sha}\tcli/deny.toml`, `100644 blob ${sha}\tdeny.toml.bak`, ''].join('\0');

    expect(findEntry(output, 'cli', 2)).toBeUndefined();
    expect(findEntry(output, 'deny.toml', 2)).toBeUndefined();
    expect(findEntry(output, 'cli/deny.toml', 2)).toEqual({ mode: '100644', object: sha });
  });

  it('reads the object from the field the listing puts it in', () => {
    expect(findEntry(`100755 ${sha} 0\tdeny.toml\0`, 'deny.toml', 1)).toEqual({ mode: '100755', object: sha });
  });
});

describe('writeCheckPaths', () => {
  let root: string;
  let source: string;
  let patches: string;

  async function inSource(...args: string[]): Promise<string> {
    return runGitText(['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: source });
  }

  /** The staged diff `change` leaves in the source repository, renames detected, then reset. */
  async function makePatch(name: string, change: () => Promise<unknown>): Promise<string> {
    await change();
    await inSource('add', '-A');
    const diff = await runGit(['diff', '--cached', '--binary', '-M'], { cwd: source });
    await inSource('reset', '-q', '--hard');
    await inSource('clean', '-qfd');
    const file = path.join(patches, `${name}.patch`);
    await writeFile(file, diff);
    return file;
  }

  async function writePatch(name: string, lines: string[]): Promise<string> {
    const file = path.join(patches, `${name}.patch`);
    await writeFile(file, `${lines.join('\n')}\n`);
    return file;
  }

  async function edit(file: string, transform: (text: string) => string): Promise<void> {
    const target = path.join(source, file);
    await writeFile(target, transform(await readFile(target, 'utf8')));
  }

  /** A repository fetched from the source without a checkout, as fetch-head leaves the workspace. */
  async function workspace(): Promise<{ directory: string; scratch: string }> {
    const directory = await mkdtemp(path.join(root, 'ws-'));
    const scratch = await mkdtemp(path.join(root, 'scratch-'));
    await runGit(['init', '-q'], { cwd: directory });
    await runGit(['fetch', '-q', source, 'HEAD'], { cwd: directory });
    await runGit(['update-ref', 'HEAD', 'FETCH_HEAD'], { cwd: directory });
    return { directory, scratch };
  }

  async function read(directory: string, file: string): Promise<string> {
    return readFile(path.join(directory, file), 'utf8');
  }

  /** The files in the workspace beside `.git`. */
  async function written(directory: string): Promise<string[]> {
    return (await readdir(directory)).filter((entry) => entry !== '.git');
  }

  let lockfile: string;
  let prune: string;
  let pruneCli: string;
  let remove: string;
  let rename: string;
  let renameCli: string;
  let executable: string;
  let link: string;
  let copy: string;
  let stale: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'check-paths-'));
    source = path.join(root, 'source');
    patches = path.join(root, 'patches');
    await mkdir(path.join(source, 'cli'), { recursive: true });
    await mkdir(patches);
    await runGit(['init', '-q', source], { cwd: root });
    await inSource('config', 'core.autocrlf', 'false');
    await writeFile(path.join(source, 'deny.toml'), FULL);
    await writeFile(path.join(source, 'cli', 'deny.toml'), FULL);
    await writeFile(path.join(source, 'Cargo.lock'), 'version = 1\n');
    await inSource('add', '.');
    await inSource('commit', '-q', '-m', 'base');

    lockfile = await makePatch('lockfile', () => writeFile(path.join(source, 'Cargo.lock'), 'version = 2\n'));
    prune = await makePatch('prune', async () => {
      await edit('deny.toml', (text) => text.replace('    { crate = "b" },\n', ''));
      await writeFile(path.join(source, 'Cargo.lock'), 'version = 2\n');
    });
    pruneCli = await makePatch('prune-cli', () =>
      edit('cli/deny.toml', (text) => text.replace('    { crate = "a" },\n', '')),
    );
    remove = await makePatch('delete', () => rm(path.join(source, 'deny.toml')));
    rename = await makePatch('rename', () => inSource('mv', 'deny.toml', 'evil.rs'));
    renameCli = await makePatch('rename-cli', async () => {
      await inSource('mv', 'cli/deny.toml', 'cli/old.toml');
      await writeFile(path.join(source, 'Cargo.lock'), 'x\n');
    });
    // Staged directly: makePatch's `add -A` would put back a mode or file type the filesystem cannot hold.
    executable = path.join(patches, 'executable.patch');
    await inSource('update-index', '--chmod=+x', 'deny.toml');
    await writeFile(executable, await runGit(['diff', '--cached'], { cwd: source }));
    await inSource('reset', '-q', '--hard');
    link = path.join(patches, 'link.patch');
    const blob = await gitWithInput(['hash-object', '-w', '--stdin'], source, 'Cargo.lock');
    await inSource('update-index', '--cacheinfo', `120000,${blob},deny.toml`);
    await writeFile(link, await runGit(['diff', '--cached'], { cwd: source }));
    await inSource('reset', '-q', '--hard');
    copy = await writePatch('copy', [
      'diff --git a/deny.toml b/deny.toml',
      'deleted file mode 100644',
      '--- a/deny.toml',
      '+++ /dev/null',
      '@@ -1,5 +0,0 @@',
      '-[bans]',
      '-skip = [',
      '-    { crate = "a" },',
      '-    { crate = "b" },',
      '-]',
      'diff --git a/Cargo.lock b/deny.toml',
      'similarity index 100%',
      'copy from Cargo.lock',
      'copy to deny.toml',
    ]);
    stale = await writePatch('stale', [
      'diff --git a/deny.toml b/deny.toml',
      '--- a/deny.toml',
      '+++ b/deny.toml',
      '@@ -1 +1 @@',
      '-[nope]',
      '+[bans]',
    ]);

    // Each patch must hold the change its cases are about, or a refusal could pass for another reason.
    expect(await readFile(remove, 'utf8')).toContain('deleted file mode 100644');
    expect(await readFile(rename, 'utf8')).toContain('rename from deny.toml');
    expect(await readFile(renameCli, 'utf8')).toContain('rename from cli/deny.toml');
    expect(await readFile(executable, 'utf8')).toContain('new mode 100755');
    expect(await readFile(link, 'utf8')).toContain('new file mode 120000');
  }, 60_000);

  afterAll(async () => {
    await rm(root, { force: true, recursive: true });
  });

  it('writes the head copy of a configuration the patch leaves alone, and nothing else', async () => {
    const { directory, scratch } = await workspace();

    await writeCheckPaths(directory, scratch, ['deny.toml'], lockfile);

    expect(await read(directory, 'deny.toml')).toBe(FULL);
    expect(await written(directory)).toEqual(['deny.toml']);
    expect(await readdir(scratch)).toEqual([]);
  });

  it('writes a pruned configuration as pruned, leaving the other hunks out', async () => {
    const { directory, scratch } = await workspace();

    await writeCheckPaths(directory, scratch, ['deny.toml'], prune);

    expect(await read(directory, 'deny.toml')).toBe(WITHOUT_B);
    expect(await written(directory)).toEqual(['deny.toml']);
  });

  it('writes several configurations, one of them in a folder', async () => {
    const { directory, scratch } = await workspace();

    await writeCheckPaths(directory, scratch, ['deny.toml', 'cli/deny.toml'], pruneCli);

    expect(await read(directory, 'deny.toml')).toBe(FULL);
    expect(await read(directory, 'cli/deny.toml')).toBe(WITHOUT_A);
  });

  it('writes what another file copied over the configuration holds, for the check to refuse', async () => {
    const { directory, scratch } = await workspace();

    await writeCheckPaths(directory, scratch, ['deny.toml'], copy);

    expect(await read(directory, 'deny.toml')).toBe('version = 1\n');
  });

  // The commit would hold no configuration, or another file in its place: refused before any check runs.
  it.each([
    ['deletes the configuration', () => remove, ['deny.toml'], 'The merged patch deletes or renames "deny.toml".'],
    [
      'renames the configuration to an allowed path',
      () => rename,
      ['deny.toml'],
      'The merged patch deletes or renames "deny.toml".',
    ],
    [
      'renames a later configuration',
      () => renameCli,
      ['deny.toml', 'cli/deny.toml'],
      'The merged patch deletes or renames "cli/deny.toml".',
    ],
    [
      'makes the configuration executable',
      () => executable,
      ['deny.toml'],
      'makes "deny.toml" something other than a regular file',
    ],
    [
      'replaces the configuration with a link',
      () => link,
      ['deny.toml'],
      'makes "deny.toml" something other than a regular file',
    ],
    [
      'does not apply to the head',
      () => stale,
      ['deny.toml'],
      'The merged patch does not apply to the pull request head.',
    ],
    [
      'leaves a configuration the head does not have',
      () => lockfile,
      ['other/deny.toml'],
      '"other/deny.toml" is not a regular file at the pull request head.',
    ],
    ['names a folder of the head', () => lockfile, ['cli'], '"cli" is not a regular file at the pull request head.'],
  ])('refuses a patch that %s, writing nothing', async (_name, patch, paths, message) => {
    const { directory, scratch } = await workspace();

    await expect(writeCheckPaths(directory, scratch, paths, patch())).rejects.toThrow(message);
    expect(await written(directory)).toEqual([]);
    expect(await readdir(scratch)).toEqual([]);
  });

  it('refuses a link at the head', async () => {
    const { directory, scratch } = await workspace();
    const git = { cwd: directory };
    const listing = (await runGit(['ls-tree', '-z', 'HEAD'], git)).toString('utf8');
    const blob = await runGitText(['rev-parse', 'HEAD:Cargo.lock'], git);
    const tree = listing
      .split('\0')
      .filter((record) => record !== '')
      .map((record) => (record.endsWith('\tdeny.toml') ? `120000 blob ${blob}\tdeny.toml` : record))
      .join('\n');
    const treeSha = await gitWithInput(['mktree'], directory, `${tree}\n`);
    const commit = await runGitText(
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit-tree', '-p', 'HEAD', '-m', 'link', treeSha],
      git,
    );
    await runGit(['update-ref', 'HEAD', commit], git);

    await expect(writeCheckPaths(directory, scratch, ['deny.toml'], lockfile)).rejects.toThrow(
      '"deny.toml" is not a regular file at the pull request head.',
    );
    expect(await written(directory)).toEqual([]);
  });

  it('writes nothing when a later path is refused', async () => {
    const { directory, scratch } = await workspace();

    await expect(writeCheckPaths(directory, scratch, ['cli/deny.toml', 'deny.toml'], remove)).rejects.toThrow(
      'deletes or renames "deny.toml"',
    );
    expect(await written(directory)).toEqual([]);
  });

  it('writes nothing when a later file is larger than the limit', async () => {
    const { directory, scratch } = await workspace();

    await expect(
      writeCheckPaths(directory, scratch, ['cli/deny.toml', 'deny.toml'], prune, WITHOUT_B.length - 1),
    ).rejects.toThrow(`The merged patch makes "cli/deny.toml" larger than ${WITHOUT_B.length - 1} bytes.`);
    expect(await written(directory)).toEqual([]);
  });

  it('refuses a path below something in the workspace that is not a folder', async () => {
    const { directory, scratch } = await workspace();
    await writeFile(path.join(directory, 'cli'), 'x');

    await expect(writeCheckPaths(directory, scratch, ['deny.toml', 'cli/deny.toml'], lockfile)).rejects.toThrow(
      '"cli", a parent of "cli/deny.toml", is not a folder in the workspace.',
    );
    expect(await written(directory)).toEqual(['cli']);
  });

  it('refuses a path below a link in the workspace', async () => {
    const { directory, scratch } = await workspace();
    const elsewhere = await mkdtemp(path.join(root, 'elsewhere-'));
    await symlink(elsewhere, path.join(directory, 'cli'), 'dir');

    await expect(writeCheckPaths(directory, scratch, ['cli/deny.toml'], lockfile)).rejects.toThrow(
      '"cli", a parent of "cli/deny.toml", is not a folder in the workspace.',
    );
    expect(await readdir(elsewhere)).toEqual([]);
  });

  it('refuses to overwrite a file already in the workspace', async () => {
    const { directory, scratch } = await workspace();
    await writeFile(path.join(directory, 'deny.toml'), 'x');

    await expect(writeCheckPaths(directory, scratch, ['deny.toml'], lockfile)).rejects.toThrow(
      '"deny.toml" already exists in the workspace',
    );
    expect(await read(directory, 'deny.toml')).toBe('x');
  });

  it('refuses to follow a link already in the workspace', async () => {
    const { directory, scratch } = await workspace();
    const before = await read(directory, '.git/HEAD');
    await symlink('.git/HEAD', path.join(directory, 'deny.toml'), 'file');

    await expect(writeCheckPaths(directory, scratch, ['deny.toml'], lockfile)).rejects.toThrow(
      '"deny.toml" already exists in the workspace',
    );
    expect(await read(directory, '.git/HEAD')).toBe(before);
  });

  it('reports a missing patch file as a patch that does not apply', async () => {
    const { directory, scratch } = await workspace();

    await expect(
      writeCheckPaths(directory, scratch, ['deny.toml'], path.join(patches, 'missing.patch')),
    ).rejects.toThrow('The merged patch does not apply to the pull request head.');
  });

  it('refuses a workspace without a fetched head', async () => {
    const directory = await mkdtemp(path.join(root, 'empty-'));
    await runGit(['init', '-q'], { cwd: directory });

    await expect(writeCheckPaths(directory, root, ['deny.toml'], lockfile)).rejects.toThrow(
      'The fetched head cannot be read.',
    );
  });
});
