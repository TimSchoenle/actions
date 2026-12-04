import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  commandInjectionPayload,
  expectCleanRejection,
  expectNoInjection,
  expectSecretNotLeaked,
  linkOutside,
  OUTSIDE_SECRET,
  oversized,
  runAction,
  Workspace,
} from 'actions-e2e';
import { afterEach, describe, expect, it } from 'vitest';

import type { ActionInput, ActionOutput } from '../src/generated/action-io.js';
import type { ActionRunResult, ExpectedOutcome, OutsideTarget, ProvidedInputs, WorkspaceFiles } from 'actions-e2e';

/**
 * End-to-end cases for `actions/rust/cargo-deny-prune` in verify mode.
 *
 * Verify mode runs in the job that commits a patch a build job produced, so the working copy is
 * hostile input and the committed copy, read through real `git`, is the reference.
 */

const ACTION_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

const SYMLINKS = await Workspace.symlinksSupported();

const CONFIG = [
  '[bans]',
  'deny = [',
  '    { crate = "openssl" },',
  ']',
  'skip = [',
  '    # The rand cluster.',
  '    { crate = "rand" },',
  '    { crate = "rand_core" },',
  ']',
  '',
].join('\n');

const PRUNED = ['[bans]', 'deny = [', '    { crate = "openssl" },', ']', 'skip = [', ']', ''].join('\n');

describe('cargo-deny-prune verify mode', () => {
  let workspace: Workspace;
  let outside: OutsideTarget | undefined;

  afterEach(async () => {
    await workspace.dispose();
    await outside?.dispose();
    outside = undefined;
  });

  /** Commits `committed`, then writes `current` over it, as an applied patch would. */
  async function checkout(committed: WorkspaceFiles, current: WorkspaceFiles): Promise<void> {
    workspace = await Workspace.create(committed);
    await workspace.initGit();
    await workspace.git(['add', '--all']);
    await workspace.git([
      '-c',
      'user.name=e2e',
      '-c',
      'user.email=e2e@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'base',
    ]);
    await workspace.write(current);
  }

  function verify(
    inputs: ProvidedInputs<ActionInput> = {},
    expected: ExpectedOutcome = 'success',
  ): Promise<ActionRunResult<ActionOutput>> {
    return runAction<ActionInput, ActionOutput>({
      actionDirectory: ACTION_DIRECTORY,
      inputs: { mode: 'verify', ...inputs },
      workspace,
      expect: expected,
    });
  }

  it('passes a pruned configuration and names what it lost', async () => {
    await checkout({ 'deny.toml': CONFIG }, { 'deny.toml': PRUNED });

    const result = await verify();

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand rand_core' });
    await expect(workspace.read('deny.toml')).resolves.toBe(PRUNED);
  });

  it('passes an unchanged configuration', async () => {
    await checkout({ 'deny.toml': CONFIG }, {});

    expect((await verify()).outputs).toMatchObject({ changed: 'false', removed: '' });
  });

  it('reads the committed copy beside a configuration in a subdirectory', async () => {
    const file = 'tools/indexer/ci/deny.toml';
    await checkout({ [file]: CONFIG }, { [file]: PRUNED });

    const result = await verify({ source_directory: 'tools/indexer', config: 'ci/deny.toml' });

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand rand_core' });
  });

  it('compares against the base_ref it is given', async () => {
    await checkout({ 'deny.toml': CONFIG }, {});
    await workspace.git(['tag', 'base']);
    await workspace.write({ 'deny.toml': PRUNED });

    expect((await verify({ base_ref: 'base' })).outputs).toMatchObject({ removed: 'rand rand_core' });
  });

  // Run from the configuration's folder, git would read the reference copy from this planted repository.
  it('reads the committed copy from the workspace repository, not one planted beside the file', async () => {
    const loosened = CONFIG.replace('    { crate = "openssl" },\n', '');
    await checkout({ 'ci/deny.toml': CONFIG }, {});
    await workspace.git(['-C', 'ci', 'init', '--quiet']);
    await workspace.write({ 'ci/deny.toml': loosened });
    await workspace.git(['-C', 'ci', 'add', 'deny.toml']);
    await workspace.git([
      '-C',
      'ci',
      '-c',
      'user.name=e2e',
      '-c',
      'user.email=e2e@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '-m',
      'planted',
    ]);

    expectCleanRejection(await verify({ config: 'ci/deny.toml' }, 'failure'), /outside the \[bans\] skip array/);
  });

  // Dropping a `deny` entry loosens policy: the edit this mode exists to stop.
  it('refuses a configuration that lost a deny entry, and leaves it as found', async () => {
    const loosened = CONFIG.replace('    { crate = "openssl" },\n', '');
    await checkout({ 'deny.toml': CONFIG }, { 'deny.toml': loosened });

    expectCleanRejection(await verify({}, 'failure'), /outside the \[bans\] skip array/);
    await expect(workspace.read('deny.toml')).resolves.toBe(loosened);
  });

  it('refuses a configuration that gained an entry', async () => {
    const grown = CONFIG.replace('    { crate = "rand" },\n', '    { crate = "rand" },\n    { crate = "evil" },\n');
    await checkout({ 'deny.toml': CONFIG }, { 'deny.toml': grown });

    expectCleanRejection(await verify({}, 'failure'), /gained or changed a line/);
  });

  // git calls a file with a NUL binary and prints no lines for it.
  it('refuses a configuration holding a NUL byte', async () => {
    await checkout({ 'deny.toml': CONFIG }, { 'deny.toml': `${PRUNED}# \0\n` });

    expectCleanRejection(await verify({}, 'failure'), /NUL/);
  });

  describe('in a partial clone', () => {
    let upstream: Workspace;

    afterEach(async () => {
      await upstream.dispose();
    });

    const commit = ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', '-c', 'commit.gpgsign=false'];

    /** A blobless clone whose HEAD~1 copy of deny.toml was never fetched, and whose HEAD copy was. */
    async function partialClone(): Promise<void> {
      upstream = await Workspace.create({ 'deny.toml': CONFIG });
      await upstream.initGit();
      await upstream.git(['add', '--all']);
      await upstream.git([...commit, 'commit', '--quiet', '-m', 'one']);
      await upstream.write({ 'deny.toml': `${CONFIG}# two\n` });
      await upstream.git([...commit, 'commit', '--quiet', '--all', '-m', 'two']);
      await upstream.git(['config', 'uploadpack.allowFilter', 'true']);

      workspace = await Workspace.create({});
      await workspace.git(['clone', '--quiet', '--filter=blob:none', pathToFileURL(upstream.path).href, '.']);
    }

    function missingObjects(): Promise<string> {
      return workspace.git(['rev-list', '--objects', '--all', '--missing=print']);
    }

    // Verify runs in the job that holds the commit token; it must not reach out to a remote.
    it('fails on a blob that is not local instead of fetching it', async () => {
      await partialClone();
      const before = await missingObjects();

      expectCleanRejection(await verify({ base_ref: 'HEAD~1' }, 'failure'), /could not be read at "HEAD~1"/);
      await expect(missingObjects()).resolves.toBe(before);
    });

    it('reads a blob the clone already holds', async () => {
      await partialClone();
      await workspace.write({ 'deny.toml': `${PRUNED}# two\n` });

      expect((await verify({ base_ref: 'HEAD' })).outputs).toMatchObject({
        changed: 'true',
        removed: 'rand rand_core',
      });
    });
  });

  it('fails when the configuration was not committed at base_ref', async () => {
    await checkout({ 'README.md': 'x\n' }, { 'deny.toml': PRUNED });

    expectCleanRejection(await verify({}, 'failure'), /could not be read at "HEAD"/);
  });

  it.each(['--output=/tmp/owned', 'HEAD:README.md'])('refuses the base_ref %j', async (baseRef) => {
    await checkout({ 'deny.toml': CONFIG, 'README.md': 'x\n' }, { 'deny.toml': PRUNED });

    expectCleanRejection(await verify({ base_ref: baseRef }, 'failure'), /base_ref/);
  });

  it('verifies a configuration whose path is not ASCII', async () => {
    const file = 'ci/déni-規則.toml';
    await checkout({ [file]: CONFIG }, { [file]: PRUNED });

    const result = await verify({ config: file });

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand rand_core' });
    expectNoInjection(result);
  });

  it('passes the deletion of an entry whose crate name is oversized', async () => {
    const crate = oversized(100_000);
    const config = ['[bans]', 'skip = [', `    "${crate}",`, '    "nom",', ']', ''].join('\n');
    await checkout({ 'deny.toml': config }, { 'deny.toml': ['[bans]', 'skip = [', '    "nom",', ']', ''].join('\n') });

    expect((await verify()).outputs).toMatchObject({ changed: 'true', removed: crate });
  });

  it('refuses an oversized added line, and publishes no outputs', async () => {
    const grown = CONFIG.replace('skip = [\n', `skip = [\n    "${oversized(100_000)}",\n`);
    await checkout({ 'deny.toml': CONFIG }, { 'deny.toml': grown });

    const result = await verify({}, 'failure');

    expectCleanRejection(result, /gained or changed a line/);
    expectNoInjection(result);
    expect(result.outputs).toEqual({});
  });

  // The removed entries come from the committed copy, which a pull request wrote, and the step logs them.
  it('logs a removed crate name carrying a workflow command without executing it', async () => {
    const crate = commandInjectionPayload('rand');
    const config = ['[bans]', 'skip = [', `    { crate = ${JSON.stringify(crate)} },`, '    "nom",', ']', ''].join(
      '\n',
    );
    await checkout({ 'deny.toml': config }, { 'deny.toml': ['[bans]', 'skip = [', '    "nom",', ']', ''].join('\n') });

    expectNoInjection(await verify());
  });

  describe.skipIf(!SYMLINKS)('symbolic links out of the workspace', () => {
    it('refuses a configuration that links outside', async () => {
      await checkout({ 'deny.toml': CONFIG }, {});
      await workspace.git(['rm', '--quiet', 'deny.toml']);
      outside = await linkOutside(workspace, 'deny.toml', `${PRUNED}# ${OUTSIDE_SECRET}\n`);

      const result = await verify({}, 'failure');

      expectCleanRejection(result, /symbolic link/);
      expectSecretNotLeaked(result, OUTSIDE_SECRET);
    });
  });
});
