/**
 * Wires the inputs, cargo-deny and the pruning together for `actions/rust/cargo-deny-prune`.
 *
 * Deleting a skip entry that cargo-deny calls unnecessary has one correct result for a given
 * lockfile, and it can only make the bans check stricter. Adding an entry for a new duplicate is a
 * decision about the dependency graph, so this action never writes one: a new duplicate still fails
 * the gate for a human to look at.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  errorMessage,
  quoteAllForLog,
  quoteForLog,
  resolveRealWithinWorkspace,
  resolveWithinWorkspace,
  runAction,
  workspaceRoot,
} from 'actions-util';
import * as core from 'actions-util/core';

import { createCommandRunner, stderrTail } from './command.js';
import { CargoDenyReportError } from './errors.js';
import { getInput, setOutput } from './generated/action-io.js';
import { pruneSkips } from './prune.js';
import { parseStaleSkips } from './report.js';

import type { CommandRunner } from './command.js';
import type { StaleSkip } from './report.js';

/** The things this action cannot do for itself, injected so its wiring stays testable. */
export interface ActionDependencies {
  readonly runCommand: CommandRunner;
  readonly readFile: (absolutePath: string) => Promise<string>;
  readonly writeFile: (absolutePath: string, text: string) => Promise<void>;
}

function defaultDependencies(): ActionDependencies {
  return {
    runCommand: createCommandRunner(),
    readFile: (absolutePath) => readFile(absolutePath, 'utf8'),
    writeFile: (absolutePath, text) => writeFile(absolutePath, text, 'utf8'),
  };
}

/** The two paths the action works on, both proven to stay in the workspace. */
interface Paths {
  readonly sourceDirectory: string;
  readonly config: string;
}

/**
 * Resolves both path inputs, following symbolic links, because the configuration is rewritten in
 * place and a link out of the checkout would turn that into a write anywhere on the runner.
 */
async function resolvePaths(workspace: string): Promise<Paths> {
  const sourceDirectory = resolveWithinWorkspace(getInput('source_directory'), workspace, 'source_directory');
  const config = resolveWithinWorkspace(getInput('config'), sourceDirectory, 'config');

  await resolveRealWithinWorkspace(path.relative(workspace, sourceDirectory) || '.', workspace, 'source_directory');
  await resolveRealWithinWorkspace(path.relative(workspace, config), workspace, 'config');

  return { sourceDirectory, config };
}

/**
 * Runs the bans check and returns its JSON report, which cargo-deny writes to stderr.
 *
 * `cargo-deny` is run directly, not as `cargo deny`: cargo resolves a subcommand through the
 * `[alias]` table of the checkout's `.cargo/config.toml`, and on a pull request that file is the
 * author's, so `cargo deny` would run whatever command the pull request named.
 */
async function bansReport(runCommand: CommandRunner, paths: Paths): Promise<string> {
  // No `-D unnecessary-skip`: it only changes the exit status, and the status is not the signal here.
  const args = ['--format', 'json', '--config', paths.config, 'check', 'bans'];
  let result;

  try {
    result = await runCommand('cargo-deny', args, { cwd: paths.sourceDirectory });
  } catch (error) {
    throw new CargoDenyReportError('cargo-deny could not be started. Install it before this step runs.', {
      cause: error,
    });
  }

  return result.stderr;
}

/** Parses the report, quoting cargo-deny's own stderr when it cannot, since that names the cause. */
function staleSkipsOf(report: string): StaleSkip[] {
  try {
    return parseStaleSkips(report);
  } catch (error) {
    throw new CargoDenyReportError(`${errorMessage(error)}\ncargo-deny stderr:\n${stderrTail(report)}`, {
      cause: error,
    });
  }
}

/** Reads the inputs, prunes the configuration in place and publishes what changed. */
export async function run(dependencies: ActionDependencies = defaultDependencies()): Promise<void> {
  await runAction(async () => {
    const paths = await resolvePaths(workspaceRoot());
    const stale = staleSkipsOf(await bansReport(dependencies.runCommand, paths));
    const original = await dependencies.readFile(paths.config);
    const { removed, text } = pruneSkips(original, stale);

    if (removed.length === 0) {
      setOutput('changed', 'false');
      setOutput('removed', '');
      core.info(`${quoteForLog(paths.config)} has no unnecessary skip entries.`);
      return;
    }

    // Published only once the write landed, so a step running after a failure is not told of a change.
    await dependencies.writeFile(paths.config, text);
    setOutput('changed', 'true');
    setOutput('removed', removed.join(' '));
    core.info(`Removed the skip entries for ${quoteAllForLog(removed)} from ${quoteForLog(paths.config)}.`);
  });
}
