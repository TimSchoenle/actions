import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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
  for (const [name, value] of Object.entries({ source_directory: '.', config: 'deny.toml', ...inputs })) {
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
