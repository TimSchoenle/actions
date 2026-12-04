import { fileURLToPath } from 'node:url';

import { runAction, StubCommands, Workspace } from 'actions-e2e';
import { afterEach, describe, expect, it } from 'vitest';

import type { ActionInput, ActionOutput } from '../src/generated/action-io.js';
import type { ActionRunResult, ExpectedOutcome, ProvidedInputs, StubRule, WorkspaceFiles } from 'actions-e2e';

/**
 * End-to-end cases for `actions/rust/cargo-deny-prune`.
 *
 * cargo-deny is a stub on `PATH` that answers with a recorded JSON report, so these cases run the
 * shipped bundle, the `action.yaml` defaults, the process spawn and the file rewrite for real, and
 * fake only which skip entries cargo-deny calls unnecessary.
 */

const ACTION_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

const CONFIG = [
  '[bans]',
  'multiple-versions = "deny"',
  'skip = [',
  '    # The rand 0.8 cluster.',
  '    { crate = "rand" },',
  '    { crate = "rand_core" },',
  '    # Collapses when crypto-glue bumps.',
  '    { crate = "argon2" },',
  ']',
  '',
].join('\n');

const SUMMARY = '{"fields":{"bans":{"errors":1,"helps":0,"notes":0,"warnings":0}},"type":"summary"}';

function unnecessarySkip(line: number, crate: string): string {
  return JSON.stringify({
    fields: {
      code: 'unnecessary-skip',
      graphs: [],
      labels: [{ column: 16, line, message: 'unnecessary skip configuration', span: crate }],
      message: `skip '${crate}' applied to a crate with only one version`,
      severity: 'error',
    },
    type: 'diagnostic',
  });
}

/** A new duplicate, which this action must leave for a human. */
const NEW_DUPLICATE = JSON.stringify({
  fields: { code: 'duplicate', labels: [{ line: 127, span: 'ed25519-dalek' }], message: 'found 2 duplicate entries' },
  type: 'diagnostic',
});

describe('cargo-deny-prune', () => {
  let workspace: Workspace;
  let stubs: StubCommands;

  afterEach(async () => {
    await workspace.dispose();
    await stubs.dispose();
  });

  async function prune(
    report: readonly string[],
    inputs: ProvidedInputs<ActionInput> = {},
    expected: ExpectedOutcome = 'success',
    files: WorkspaceFiles = { 'deny.toml': CONFIG },
    cargoDeny: StubRule[] = [{ exitCode: 1, stderr: `${report.join('\n')}\n` }],
  ): Promise<ActionRunResult<ActionOutput>> {
    workspace = await Workspace.create(files);
    stubs = await StubCommands.create({ 'cargo-deny': cargoDeny });

    return runAction<ActionInput, ActionOutput>({
      actionDirectory: ACTION_DIRECTORY,
      inputs,
      env: { PATH: stubs.pathPrepended() },
      workspace,
      expect: expected,
    });
  }

  it('deletes the reported entries and the comment that only explained them', async () => {
    const result = await prune([unnecessarySkip(8, 'argon2'), SUMMARY]);

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'argon2' });
    await expect(workspace.read('deny.toml')).resolves.toBe(
      [
        '[bans]',
        'multiple-versions = "deny"',
        'skip = [',
        '    # The rand 0.8 cluster.',
        '    { crate = "rand" },',
        '    { crate = "rand_core" },',
        ']',
        '',
      ].join('\n'),
    );
  });

  // The failing exit is what a pull request that resolved one duplicate and added another looks like.
  it('prunes despite a new duplicate failing the check, and leaves that duplicate alone', async () => {
    const result = await prune([NEW_DUPLICATE, unnecessarySkip(6, 'rand_core'), SUMMARY]);

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand_core' });
    await expect(workspace.read('deny.toml')).resolves.not.toContain('ed25519-dalek');
  });

  it('changes nothing when cargo-deny reports nothing stale', async () => {
    const result = await prune([SUMMARY]);

    expect(result.outputs).toMatchObject({ changed: 'false', removed: '' });
    await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
  });

  it('runs the bans check once, in the workspace, against the configuration it rewrites', async () => {
    await prune([SUMMARY]);

    const invocations = await stubs.invocationsOf('cargo-deny');

    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.cwd).toBe(workspace.path);
    expect(invocations[0]?.args.slice(0, 3)).toEqual(['--format', 'json', '--config']);
    expect(invocations[0]?.args.at(-3)).toMatch(/deny\.toml$/);
    expect(invocations[0]?.args.slice(-2)).toEqual(['check', 'bans']);
  });

  it('works on a configuration with another name in a subdirectory', async () => {
    const result = await prune(
      [unnecessarySkip(5, 'rand'), SUMMARY],
      { source_directory: 'tools/indexer', config: 'ci/cargo-deny.toml' },
      'success',
      { 'tools/indexer/ci/cargo-deny.toml': CONFIG },
    );

    expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand' });
    expect((await stubs.invocationsOf('cargo-deny'))[0]?.cwd).toMatch(/indexer$/);
    await expect(workspace.read('tools/indexer/ci/cargo-deny.toml')).resolves.not.toContain('"rand"');
  });

  it('fails, quoting cargo-deny, when the check never ran', async () => {
    const result = await prune(['error: failed to deserialize deny.toml'], {}, 'failure');

    expect(result.errors.join('\n')).toContain('wrote no summary');
    expect(result.errors.join('\n')).toContain('failed to deserialize deny.toml');
    await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
  });

  it('fails without writing when the reported line holds a different crate', async () => {
    const result = await prune([unnecessarySkip(5, 'argon2'), SUMMARY], {}, 'failure');

    expect(result.errors.join('\n')).toContain('not a single skip entry for "argon2"');
    await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
  });

  it('fails when the configuration does not exist', async () => {
    const result = await prune([SUMMARY], { config: 'missing.toml' }, 'failure');

    expect(result.errors.join('\n')).toMatch(/missing\.toml/);
  });
});
