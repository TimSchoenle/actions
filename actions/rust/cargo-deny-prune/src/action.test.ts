import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as core from 'actions-util/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from './action.js';

import type { ActionDependencies } from './action.js';
import type { CommandResult, CommandRunner } from './command.js';

/**
 * Only the reporting side of `actions-util/core` is mocked, so input decoding stays the real one.
 */
vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  debug: vi.fn(),
  info: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
}));

const CONFIG = ['[bans]', 'skip = [', '    # Cluster.', '    { crate = "a" },', '    { crate = "b" },', ']', ''].join(
  '\n',
);

const SUMMARY = '{"fields":{"bans":{"errors":0,"helps":0,"notes":0,"warnings":1}},"type":"summary"}';

function unnecessarySkip(line: number, crate: string): string {
  return JSON.stringify({ fields: { code: 'unnecessary-skip', labels: [{ line, span: crate }] }, type: 'diagnostic' });
}

let workspace: string;

function setInputs(inputs: Record<string, string> = {}): void {
  for (const [name, value] of Object.entries({
    mode: 'prune',
    base_ref: 'HEAD',
    source_directory: '.',
    config: 'deny.toml',
    ...inputs,
  })) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

function outputs(): Record<string, string> {
  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls as [string, string][]);
}

function failure(): string {
  return String(vi.mocked(core.setFailed).mock.calls[0]?.[0] ?? '');
}

/** A runner answering every call with one result, recording what it was asked to run. */
function runnerAnswering(result: Partial<CommandResult>): CommandRunner & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const runner = async (command: string, args: readonly string[], options: { cwd: string }) => {
    calls.push([command, args, options]);
    return { exitCode: 0, stdout: '', stderr: '', ...result };
  };

  return Object.assign(runner, { calls });
}

function dependencies(runCommand: CommandRunner): ActionDependencies {
  return {
    runCommand,
    readFile: (absolutePath) => readFile(absolutePath, 'utf8'),
    writeFile: (absolutePath, text) => writeFile(absolutePath, text, 'utf8'),
    readFileBytes: (absolutePath) => readFile(absolutePath),
    readCommitted: () => Promise.reject(new Error('prune mode reads nothing committed')),
    isRegularFile: async (absolutePath) => (await lstat(absolutePath)).isFile(),
  };
}

describe('cargo-deny-prune action', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    workspace = await mkdtemp(path.join(tmpdir(), 'cargo-deny-prune-'));
    await writeFile(path.join(workspace, 'deny.toml'), CONFIG);
    vi.stubEnv('GITHUB_WORKSPACE', workspace);
    setInputs();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(workspace, { recursive: true, force: true });
  });

  it('runs the bans check with the configuration it will rewrite, in the source directory', async () => {
    const runner = runnerAnswering({ stderr: SUMMARY });

    await run(dependencies(runner));

    expect(runner.calls).toEqual([
      [
        'cargo-deny',
        ['--format', 'json', '--config', path.join(workspace, 'deny.toml'), 'check', 'bans'],
        { cwd: workspace },
      ],
    ]);
  });

  it('rewrites the configuration and publishes what it removed', async () => {
    const runner = runnerAnswering({ exitCode: 1, stderr: [unnecessarySkip(5, 'b'), SUMMARY].join('\n') });

    await run(dependencies(runner));

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(outputs()).toEqual({ changed: 'true', removed: 'b' });
    await expect(readFile(path.join(workspace, 'deny.toml'), 'utf8')).resolves.toBe(
      ['[bans]', 'skip = [', '    # Cluster.', '    { crate = "a" },', ']', ''].join('\n'),
    );
  });

  it('leaves the file untouched and says so when nothing is stale', async () => {
    const write = vi.fn();

    await run({ ...dependencies(runnerAnswering({ stderr: SUMMARY })), writeFile: write });

    expect(outputs()).toEqual({ changed: 'false', removed: '' });
    expect(write).not.toHaveBeenCalled();
  });

  it('publishes no outputs when the rewrite fails', async () => {
    const runner = runnerAnswering({ exitCode: 1, stderr: [unnecessarySkip(5, 'b'), SUMMARY].join('\n') });

    await run({ ...dependencies(runner), writeFile: () => Promise.reject(new Error('disk full')) });

    expect(failure()).toContain('disk full');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  it('resolves the configuration beneath source_directory', async () => {
    await mkdir(path.join(workspace, 'crates', 'tool'), { recursive: true });
    await writeFile(path.join(workspace, 'crates', 'tool', 'deny.toml'), CONFIG);
    setInputs({ source_directory: 'crates/tool' });
    const runner = runnerAnswering({ stderr: [unnecessarySkip(4, 'a'), SUMMARY].join('\n') });

    await run(dependencies(runner));

    expect(runner.calls[0]?.[2]).toEqual({ cwd: path.join(workspace, 'crates', 'tool') });
    await expect(readFile(path.join(workspace, 'crates', 'tool', 'deny.toml'), 'utf8')).resolves.not.toContain('"a"');
  });

  it('fails with cargo-deny stderr quoted when the check never ran', async () => {
    await run(dependencies(runnerAnswering({ exitCode: 1, stderr: 'error: failed to parse deny.toml' })));

    expect(failure()).toContain('wrote no summary');
    expect(failure()).toContain('error: failed to parse deny.toml');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  it('names the missing tool when cargo-deny cannot be started', async () => {
    const missing: CommandRunner = async () => {
      throw new Error('Unable to locate executable file: cargo-deny.');
    };

    await run(dependencies(missing));

    expect(failure()).toContain('cargo-deny could not be started');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  // `cargo deny` would resolve through the checkout's `[alias]` table, which a pull request controls.
  it('runs the cargo-deny binary itself, never cargo with a subcommand', async () => {
    const runner = runnerAnswering({ stderr: SUMMARY });

    await run(dependencies(runner));

    expect(runner.calls.map(([command]) => command)).toEqual(['cargo-deny']);
  });

  it('fails without writing when a reported line is not the entry it names', async () => {
    const write = vi.fn();
    const runner = runnerAnswering({ stderr: [unnecessarySkip(4, 'b'), SUMMARY].join('\n') });

    await run({ ...dependencies(runner), writeFile: write });

    expect(failure()).toContain('not a single skip entry for "b"');
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['source_directory', { source_directory: '../elsewhere' }],
    ['config', { config: '../deny.toml' }],
    ['config', { config: '.git/config' }],
  ])('refuses a %s that leaves the workspace, and runs nothing', async (input, inputs) => {
    setInputs(inputs);
    const runner = runnerAnswering({ stderr: SUMMARY });

    await run(dependencies(runner));

    expect(failure()).toContain(input);
    expect(runner.calls).toEqual([]);
  });

  // Prune checks one Cargo workspace per run, so a list in config must never reach cargo-deny as its
  // first entry alone.
  it('takes config as one path in prune mode, never as a list', async () => {
    setInputs({ config: 'deny.toml cli/deny.toml' });
    const runner = runnerAnswering({ stderr: SUMMARY });

    await run(dependencies(runner));

    expect(runner.calls[0]?.[1]).toEqual(
      expect.arrayContaining(['--config', path.join(workspace, 'deny.toml cli/deny.toml')]),
    );
  });

  // The file is rewritten in place, so a link out of the checkout would be a write anywhere.
  it.skipIf(process.platform === 'win32')(
    'refuses a configuration that is a symbolic link out of the workspace',
    async () => {
      const outside = await mkdtemp(path.join(tmpdir(), 'cargo-deny-prune-outside-'));
      await writeFile(path.join(outside, 'deny.toml'), CONFIG);
      await rm(path.join(workspace, 'deny.toml'));
      await symlink(path.join(outside, 'deny.toml'), path.join(workspace, 'deny.toml'));
      const runner = runnerAnswering({ stderr: SUMMARY });

      await run(dependencies(runner));

      expect(failure()).toContain('symbolic link');
      expect(runner.calls).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    },
  );
});

describe('cargo-deny-prune action in verify mode', () => {
  const PRUNED = ['[bans]', 'skip = [', '    # Cluster.', '    { crate = "a" },', ']', ''].join('\n');

  beforeEach(async () => {
    vi.clearAllMocks();
    workspace = await mkdtemp(path.join(tmpdir(), 'cargo-deny-prune-verify-'));
    vi.stubEnv('GITHUB_WORKSPACE', workspace);
    setInputs({ mode: 'verify' });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(workspace, { recursive: true, force: true });
  });

  /** Dependencies whose committed copy is `committed` and whose working copy is `current`. */
  async function verifying(committed: string | Uint8Array, current: string | Uint8Array): Promise<ActionDependencies> {
    await writeFile(path.join(workspace, 'deny.toml'), current);
    const runner = runnerAnswering({});

    return {
      ...dependencies(runner),
      readCommitted: () => Promise.resolve(typeof committed === 'string' ? Buffer.from(committed) : committed),
    };
  }

  it('passes a change that only deleted skip entries, and names them', async () => {
    await run(await verifying(CONFIG, PRUNED));

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(outputs()).toEqual({ changed: 'true', removed: 'b' });
  });

  it('passes an unchanged configuration', async () => {
    await run(await verifying(CONFIG, CONFIG));

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(outputs()).toEqual({ changed: 'false', removed: '' });
  });

  it('runs no command and writes nothing', async () => {
    const deps = await verifying(CONFIG, PRUNED);
    const write = vi.fn();

    await run({ ...deps, writeFile: write });

    expect((deps.runCommand as ReturnType<typeof runnerAnswering>).calls).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it('refuses a change that adds a line, and publishes nothing', async () => {
    await run(await verifying(CONFIG, CONFIG.replace('\n]\n', '\n    { crate = "c" },\n]\n')));

    expect(failure()).toContain('gained or changed a line');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  // A NUL makes git call the file binary and print no lines, which a line-based check reads as no change.
  it('refuses a working copy holding a NUL byte', async () => {
    await run(await verifying(CONFIG, `${PRUNED}# \0\n`));

    expect(failure()).toContain('NUL');
  });

  it('fails, naming the revision, when the committed copy cannot be read', async () => {
    await writeFile(path.join(workspace, 'deny.toml'), CONFIG);

    await run({ ...dependencies(runnerAnswering({})), readCommitted: () => Promise.reject(new Error('bad object')) });

    expect(failure()).toContain('could not be read at "HEAD"');
  });

  it('reads the committed copy from the workspace root, by its path from there', async () => {
    const read = vi.fn(() => Promise.resolve(Buffer.from(CONFIG)));
    await run({ ...(await verifying(CONFIG, PRUNED)), readCommitted: read });

    expect(read).toHaveBeenCalledWith('HEAD', workspace, path.join(workspace, 'deny.toml'));
  });

  // Committing a link would make the policy follow another file, which comparing contents cannot see.
  it.skipIf(process.platform === 'win32')('refuses a configuration that is a link inside the workspace', async () => {
    const deps = await verifying(CONFIG, CONFIG);
    await writeFile(path.join(workspace, 'other.toml'), CONFIG);
    await rm(path.join(workspace, 'deny.toml'));
    await symlink(path.join(workspace, 'other.toml'), path.join(workspace, 'deny.toml'));

    await run(deps);

    expect(failure()).toContain('not a regular file');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  describe('with several configurations', () => {
    const NAMED = ['deny.toml', 'cli/deny.toml'];
    const GAINED = CONFIG.replace('\n]\n', '\n    { crate = "c" },\n]\n');
    const WITHOUT_A = CONFIG.replace('    { crate = "a" },\n', '');

    /** Writes each working copy and answers each committed read with the copy for that path. */
    async function verifyingEach(copies: Record<string, { committed: string; current: string }>) {
      for (const [relative, { current }] of Object.entries(copies)) {
        await mkdir(path.dirname(path.join(workspace, relative)), { recursive: true });
        await writeFile(path.join(workspace, relative), current);
      }

      const read = vi.fn((_ref: string, root: string, absolutePath: string) => {
        const relative = path.relative(root, absolutePath).split(path.sep).join('/');

        return Promise.resolve(Buffer.from(copies[relative]?.committed ?? ''));
      });

      return { deps: { ...dependencies(runnerAnswering({})), readCommitted: read }, read };
    }

    it('checks every configuration config names and publishes what all of them lost', async () => {
      setInputs({ mode: 'verify', config: ` ${NAMED.join('\n')}\n` });
      const { deps, read } = await verifyingEach({
        'deny.toml': { committed: CONFIG, current: PRUNED },
        'cli/deny.toml': { committed: CONFIG, current: WITHOUT_A },
      });

      await run(deps);

      expect(core.setFailed).not.toHaveBeenCalled();
      expect(read).toHaveBeenCalledTimes(2);
      expect(outputs()).toEqual({ changed: 'true', removed: 'b a' });
    });

    it('reports no change when none of them changed', async () => {
      setInputs({ mode: 'verify', config: NAMED.join(' ') });
      const { deps } = await verifyingEach({
        'deny.toml': { committed: CONFIG, current: CONFIG },
        'cli/deny.toml': { committed: CONFIG, current: CONFIG },
      });

      await run(deps);

      expect(outputs()).toEqual({ changed: 'false', removed: '' });
    });

    it('refuses the set, publishing nothing, when one of them gained a line', async () => {
      setInputs({ mode: 'verify', config: NAMED.join(' ') });
      const { deps } = await verifyingEach({
        'deny.toml': { committed: CONFIG, current: PRUNED },
        'cli/deny.toml': { committed: CONFIG, current: GAINED },
      });

      await run(deps);

      expect(failure()).toContain('gained or changed a line');
      expect(failure()).toContain('cli/deny.toml');
      expect(core.setOutput).not.toHaveBeenCalled();
    });

    it('checks a configuration named twice, however spelled, once', async () => {
      setInputs({ mode: 'verify', config: 'deny.toml ./deny.toml' });
      const { deps, read } = await verifyingEach({ 'deny.toml': { committed: CONFIG, current: PRUNED } });

      await run(deps);

      expect(read).toHaveBeenCalledTimes(1);
      expect(outputs()).toEqual({ changed: 'true', removed: 'b' });
    });

    it('refuses a config that names nothing', async () => {
      setInputs({ mode: 'verify', config: ' ' });
      const read = vi.fn();

      await run({ ...(await verifying(CONFIG, CONFIG)), readCommitted: read });

      expect(failure()).toContain('config must name at least one configuration');
      expect(read).not.toHaveBeenCalled();
    });

    it('refuses a parent walk in any of them before reading anything', async () => {
      setInputs({ mode: 'verify', config: 'deny.toml ../deny.toml' });
      const read = vi.fn();

      await run({ ...(await verifying(CONFIG, CONFIG)), readCommitted: read });

      expect(failure()).toContain('must not traverse upwards');
      expect(read).not.toHaveBeenCalled();
    });

    it.skipIf(process.platform === 'win32')(
      'refuses a later configuration that links out of the workspace before reading any',
      async () => {
        const outside = await mkdtemp(path.join(tmpdir(), 'cargo-deny-prune-outside-'));
        await writeFile(path.join(outside, 'deny.toml'), CONFIG);
        setInputs({ mode: 'verify', config: 'deny.toml link.toml' });
        const deps = await verifying(CONFIG, CONFIG);
        await symlink(path.join(outside, 'deny.toml'), path.join(workspace, 'link.toml'));
        const read = vi.fn();

        await run({ ...deps, readCommitted: read });

        expect(failure()).toContain('through a symbolic link');
        expect(read).not.toHaveBeenCalled();
        expect(core.setOutput).not.toHaveBeenCalled();
        await rm(outside, { recursive: true, force: true });
      },
    );

    it.skipIf(process.platform === 'win32')(
      'refuses a later configuration that links to another file inside the workspace',
      async () => {
        setInputs({ mode: 'verify', config: 'deny.toml link.toml' });
        const deps = await verifying(CONFIG, CONFIG);
        await symlink(path.join(workspace, 'deny.toml'), path.join(workspace, 'link.toml'));

        await run(deps);

        expect(failure()).toContain('not a regular file');
        expect(core.setOutput).not.toHaveBeenCalled();
      },
    );
  });

  it('refuses a mode it does not know', async () => {
    setInputs({ mode: 'fix' });

    await run(await verifying(CONFIG, CONFIG));

    expect(failure()).toContain('mode must be one of prune, verify');
  });

  it.each(['--output=/tmp/x', 'HEAD:other.toml', 'main branch', ''])(
    'refuses the base_ref %j before reading anything',
    async (baseRef) => {
      setInputs({ mode: 'verify', base_ref: baseRef });
      const read = vi.fn();

      await run({ ...(await verifying(CONFIG, CONFIG)), readCommitted: read });

      expect(failure()).toContain('base_ref');
      expect(read).not.toHaveBeenCalled();
    },
  );
});
