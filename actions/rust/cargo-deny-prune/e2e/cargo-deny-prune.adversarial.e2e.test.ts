import { fileURLToPath } from 'node:url';

import {
  commandInjectionPayload,
  expectCleanRejection,
  expectNoCrash,
  expectNoInjection,
  expectSecretNotLeaked,
  HOSTILE_CHARACTERS,
  linkOutside,
  OUTSIDE_SECRET,
  oversized,
  runAction,
  StubCommands,
  TRAVERSAL_PATHS,
  Workspace,
} from 'actions-e2e';
import { afterEach, describe, expect, it } from 'vitest';

import type { ActionInput, ActionOutput } from '../src/generated/action-io.js';
import type { ActionRunResult, ExpectedOutcome, OutsideTarget, ProvidedInputs } from 'actions-e2e';

/**
 * Hostile cases for `actions/rust/cargo-deny-prune`.
 *
 * The action rewrites a file in place, so its paths are a write primitive, and it runs in an
 * auto-fix job on a pull request whose `deny.toml` and lockfile the pull request author wrote. The
 * crate names it logs come out of that file through cargo-deny's report, so a name carrying a
 * workflow command is the ordinary hostile case.
 */

const ACTION_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

const SYMLINKS = await Workspace.symlinksSupported();

const CONFIG = ['[bans]', 'skip = [', '    { crate = "rand" },', ']', ''].join('\n');

const SUMMARY = '{"fields":{"bans":{"errors":0,"helps":0,"notes":0,"warnings":1}},"type":"summary"}';

function unnecessarySkip(line: number, crate: string): string {
  return JSON.stringify({ fields: { code: 'unnecessary-skip', labels: [{ line, span: crate }] }, type: 'diagnostic' });
}

describe('cargo-deny-prune under hostile input', () => {
  let workspace: Workspace;
  let stubs: StubCommands;
  let outside: OutsideTarget | undefined;

  afterEach(async () => {
    await workspace.dispose();
    await stubs.dispose();
    await outside?.dispose();
    outside = undefined;
  });

  /** Runs the action in the workspace the case created, with cargo-deny answering `report`. */
  async function prune(
    inputs: ProvidedInputs<ActionInput> = {},
    expected: ExpectedOutcome = 'any',
    report: readonly string[] = [SUMMARY],
  ): Promise<ActionRunResult<ActionOutput>> {
    stubs = await StubCommands.create({ 'cargo-deny': [{ exitCode: 0, stderr: `${report.join('\n')}\n` }] });

    return runAction<ActionInput, ActionOutput>({
      actionDirectory: ACTION_DIRECTORY,
      inputs,
      env: { PATH: stubs.pathPrepended() },
      workspace,
      expect: expected,
    });
  }

  describe('path inputs', () => {
    it.each(TRAVERSAL_PATHS)('refuses $name in source_directory, and runs nothing', async ({ value }) => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG });
      const result = await prune({ source_directory: value }, 'failure');

      expectCleanRejection(result, /source_directory/);
      expectNoInjection(result);
      await expect(stubs.invocations()).resolves.toEqual([]);
    });

    it.each(TRAVERSAL_PATHS)('refuses $name in config, and runs nothing', async ({ value }) => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG });
      const result = await prune({ config: value }, 'failure');

      expectCleanRejection(result, /config/);
      await expect(stubs.invocations()).resolves.toEqual([]);
    });

    it('prunes a configuration whose path is not ASCII', async () => {
      const config = 'ci/déni-規則.toml';
      workspace = await Workspace.create({ [config]: CONFIG });
      const result = await prune({ config }, 'success', [unnecessarySkip(3, 'rand'), SUMMARY]);

      expect(result.outputs).toMatchObject({ changed: 'true', removed: 'rand' });
      await expect(workspace.read(config)).resolves.toBe(['[bans]', 'skip = [', ']', ''].join('\n'));
      expectNoInjection(result);
    });

    // Git runs what `.git/config` names, so a write there is code execution.
    it('refuses a config inside .git', async () => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG, '.git/config': '[core]\n' });
      const result = await prune({ config: '.git/config' }, 'failure');

      expectCleanRejection(result, /config/);
      await expect(workspace.read('.git/config')).resolves.toBe('[core]\n');
    });
  });

  describe.skipIf(!SYMLINKS)('symbolic links out of the workspace', () => {
    // The file is rewritten in place: a link would turn the prune into a write anywhere on the runner.
    it('refuses a config that links outside, and writes nothing through it', async () => {
      workspace = await Workspace.create({});
      outside = await linkOutside(workspace, 'deny.toml', `${CONFIG}# ${OUTSIDE_SECRET}\n`);
      const result = await prune({}, 'failure', [unnecessarySkip(3, 'rand'), SUMMARY]);

      expectCleanRejection(result, /^config resolves outside the workspace through a symbolic link/);
      expectSecretNotLeaked(result, OUTSIDE_SECRET);
      await expect(outside.read('target')).resolves.toContain('{ crate = "rand" }');
      await expect(stubs.invocations(), 'nothing may run before the paths are settled').resolves.toEqual([]);
    });

    it('refuses a source directory that links outside, and runs nothing there', async () => {
      workspace = await Workspace.create({});
      outside = await linkOutside(workspace, 'service', { 'deny.toml': CONFIG });
      const result = await prune({ source_directory: 'service' }, 'failure');

      expectCleanRejection(result, /source_directory/);
      await expect(stubs.invocations()).resolves.toEqual([]);
    });
  });

  describe('the report', () => {
    it('logs a crate name carrying a workflow command without executing it', async () => {
      const crate = commandInjectionPayload('rand');
      const config = ['[bans]', 'skip = [', `    { crate = ${JSON.stringify(crate)} },`, ']', ''].join('\n');
      workspace = await Workspace.create({ 'deny.toml': config });

      const result = await prune({}, 'any', [unnecessarySkip(3, crate), SUMMARY]);

      expectNoInjection(result);
    });

    // The refusal quotes the line it refused, and that line is the pull request author's text.
    it('quotes a refused line carrying a workflow command without executing it', async () => {
      const config = [
        '[bans]',
        'skip = [',
        `    { crate = "rand" }, # ${commandInjectionPayload('note')}`,
        ']',
        '',
      ].join('\n');
      workspace = await Workspace.create({ 'deny.toml': config });

      const result = await prune({}, 'failure', [unnecessarySkip(3, 'nom'), SUMMARY]);

      expectCleanRejection(result, /not a single (skip )?entry/);
      expectNoInjection(result);
    });

    // A control character is written as a TOML escape, which the line check does not decode, so the
    // entry is refused; any other character is written as itself and the entry is pruned.
    it.each(HOSTILE_CHARACTERS)('handles a crate name carrying a $name', async ({ value }) => {
      const crate = `rand${value}`;
      const config = ['[bans]', 'skip = [', `    { crate = ${JSON.stringify(crate)} },`, '    "nom",', ']', ''].join(
        '\n',
      );
      const escaped = JSON.stringify(crate) !== `"${crate}"`;
      workspace = await Workspace.create({ 'deny.toml': config });

      const result = await prune({}, escaped ? 'failure' : 'success', [unnecessarySkip(3, crate), SUMMARY]);

      expectNoCrash(result);
      expectNoInjection(result);
      await expect(workspace.read('deny.toml')).resolves.toBe(
        escaped ? config : ['[bans]', 'skip = [', '    "nom",', ']', ''].join('\n'),
      );
    });

    it('prunes an entry whose crate name is oversized', async () => {
      const crate = oversized(100_000);
      const config = ['[bans]', 'skip = [', `    "${crate}",`, '    "nom",', ']', ''].join('\n');
      workspace = await Workspace.create({ 'deny.toml': config });

      const result = await prune({}, 'success', [unnecessarySkip(3, crate), SUMMARY]);

      expect(result.outputs).toMatchObject({ changed: 'true', removed: crate });
      await expect(workspace.read('deny.toml')).resolves.toBe(['[bans]', 'skip = [', '    "nom",', ']', ''].join('\n'));
    });

    it('refuses an oversized crate name that the line does not hold, and leaves the file alone', async () => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG });

      const result = await prune({}, 'failure', [unnecessarySkip(3, oversized(100_000)), SUMMARY]);

      expectCleanRejection(result, /not a single skip entry/);
      expectNoInjection(result);
      await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
    });

    it('fails cleanly on a report line that is not valid JSON', async () => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG });

      expectCleanRejection(await prune({}, 'failure', ['{"type":', SUMMARY]), /not JSON/);
      await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
    });

    it('refuses a reported line outside the skip array, and leaves the file alone', async () => {
      workspace = await Workspace.create({ 'deny.toml': CONFIG });

      expectCleanRejection(await prune({}, 'failure', [unnecessarySkip(1, '[bans]'), SUMMARY]));
      await expect(workspace.read('deny.toml')).resolves.toBe(CONFIG);
    });
  });
});
