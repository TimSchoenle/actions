/**
 * Wires the inputs, cargo-deny and the pruning together for `actions/rust/cargo-deny-prune`.
 *
 * Deleting a skip entry that cargo-deny calls unnecessary has one correct result for a given
 * lockfile, and it can only make the bans check stricter. Adding an entry for a new duplicate is a
 * decision about the dependency graph, so this action never writes one: a new duplicate still fails
 * the gate for a human to look at.
 *
 * In verify mode it runs nothing and writes nothing: it checks that a configuration someone else
 * changed differs from its committed copy only by deleted skip entries.
 */
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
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
import { runGit } from 'actions-util/patch';

import { createCommandRunner, stderrTail } from './command.js';
import { BaseConfigError, CargoDenyReportError, SkipListError } from './errors.js';
import { getInput, setOutput } from './generated/action-io.js';
import { pruneSkips } from './prune.js';
import { parseStaleSkips } from './report.js';
import { decodeConfig, verifyPrune } from './verify.js';

import type { CommandRunner } from './command.js';
import type { StaleSkip } from './report.js';

/** The things this action cannot do for itself, injected so its wiring stays testable. */
export interface ActionDependencies {
  readonly runCommand: CommandRunner;
  readonly readFile: (absolutePath: string) => Promise<string>;
  readonly writeFile: (absolutePath: string, text: string) => Promise<void>;
  readonly readFileBytes: (absolutePath: string) => Promise<Uint8Array>;
  /** The file's bytes as committed at `ref` in the repository rooted at `workspace`. */
  readonly readCommitted: (ref: string, workspace: string, absolutePath: string) => Promise<Uint8Array>;
  /** Whether the path is a regular file, not following a symbolic link. */
  readonly isRegularFile: (absolutePath: string) => Promise<boolean>;
}

/**
 * In a partial clone git would fetch a missing blob from the promisor remote; verify must stay
 * offline and write nothing, so a blob that is not local fails the read instead.
 * `GIT_NO_LAZY_FETCH` exists only in newer git; `GIT_ALLOW_PROTOCOL=none` leaves any git no
 * transport to fetch with.
 */
const OFFLINE = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' } as const;

/**
 * Reads the committed copy from the workspace's own repository.
 *
 * git runs from the workspace root and the repository it finds there must be rooted at the
 * workspace: run from the file's folder, a `.git` planted beside the file would make git read the
 * reference copy out of a repository the patch supplied. `git cat-file blob`, not `git show`, so
 * no textconv driver applies.
 */
async function readCommitted(ref: string, workspace: string, absolutePath: string): Promise<Uint8Array> {
  const topLevel = (await runGit(['rev-parse', '--show-toplevel'], { cwd: workspace, env: OFFLINE }))
    .toString('utf8')
    .trim();

  if ((await realpath(topLevel)) !== (await realpath(workspace))) {
    throw new Error(`The workspace is not the root of its git repository (${quoteForLog(topLevel)}).`);
  }

  const relative = path.relative(workspace, absolutePath).split(path.sep).join('/');

  return runGit(['cat-file', 'blob', `${ref}:${relative}`], { cwd: workspace, env: OFFLINE });
}

function defaultDependencies(): ActionDependencies {
  return {
    runCommand: createCommandRunner(),
    readFile: (absolutePath) => readFile(absolutePath, 'utf8'),
    writeFile: (absolutePath, text) => writeFile(absolutePath, text, 'utf8'),
    readFileBytes: (absolutePath) => readFile(absolutePath),
    readCommitted,
    isRegularFile: async (absolutePath) => (await lstat(absolutePath)).isFile(),
  };
}

/** The two paths prune mode works on, both proven to stay in the workspace. */
interface Paths {
  readonly sourceDirectory: string;
  readonly config: string;
}

/**
 * Resolves `source_directory`, following symbolic links, because the configuration beneath it is
 * rewritten in place and a link out of the checkout would turn that into a write anywhere on the
 * runner.
 */
async function resolveSourceDirectory(workspace: string): Promise<string> {
  const sourceDirectory = resolveWithinWorkspace(getInput('source_directory'), workspace, 'source_directory');

  await resolveRealWithinWorkspace(path.relative(workspace, sourceDirectory) || '.', workspace, 'source_directory');

  return sourceDirectory;
}

/** Resolves one configuration beneath `sourceDirectory`, following symbolic links, for the same reason. */
async function resolveConfig(workspace: string, sourceDirectory: string, value: string): Promise<string> {
  const config = resolveWithinWorkspace(value, sourceDirectory, 'config');

  await resolveRealWithinWorkspace(path.relative(workspace, config), workspace, 'config');

  return config;
}

/**
 * The configurations verify mode checks: `config` split on whitespace. A repository with one Cargo
 * workspace per folder keeps one configuration in each, and the job that commits a patch has to
 * check every one the patch could touch.
 */
function configList(value: string): string[] {
  const configs = value.split(/\s+/u).filter((config) => config !== '');

  if (configs.length === 0) {
    throw new Error('config must name at least one configuration.');
  }

  return configs;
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

const MODES = ['prune', 'verify'] as const;

type Mode = (typeof MODES)[number];

function parseMode(value: string): Mode {
  const mode = MODES.find((candidate) => candidate === value);

  if (mode === undefined) {
    throw new Error(`mode must be one of ${MODES.join(', ')}, got ${quoteForLog(value)}.`);
  }

  return mode;
}

/**
 * Refuses a revision git could read as an option or that would change which file is read: a leading
 * `-` is an option to `cat-file`, and a `:` would move the path inside the revision.
 */
function parseBaseRef(value: string): string {
  if (value === '' || value.startsWith('-') || value.includes(':') || /[\s\p{Cc}]/u.test(value)) {
    throw new Error(`base_ref must be a git revision without whitespace or a colon, got ${quoteForLog(value)}.`);
  }

  return value;
}

/** Prunes the configuration in place and publishes what changed. */
async function prune(dependencies: ActionDependencies, paths: Paths): Promise<void> {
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
}

/** What verifying one configuration found. */
interface Verified {
  readonly changed: boolean;
  readonly removed: readonly string[];
}

/** Fails unless the configuration differs from its copy at `baseRef` only by deleted skip entries. */
async function verifyOne(
  dependencies: ActionDependencies,
  workspace: string,
  config: string,
  baseRef: string,
): Promise<Verified> {
  // A link inside the workspace passes the path checks, but committing it would make the policy
  // follow another file, which a comparison of contents cannot see.
  if (!(await dependencies.isRegularFile(config))) {
    throw new SkipListError(`${quoteForLog(config)} is not a regular file.`);
  }

  let committed;

  try {
    committed = await dependencies.readCommitted(baseRef, workspace, config);
  } catch (error) {
    throw new BaseConfigError(`${quoteForLog(config)} could not be read at ${quoteForLog(baseRef)}.`, {
      cause: error,
    });
  }

  const before = decodeConfig(committed, 'committed');
  const bytes = await dependencies.readFileBytes(config);
  let after;
  let removed;

  // With several configurations a refusal has to say which one it is about.
  try {
    after = decodeConfig(bytes, 'changed');
    ({ removed } = verifyPrune(before, after));
  } catch (error) {
    if (error instanceof SkipListError) {
      const named = path.relative(workspace, config).split(path.sep).join('/');

      throw new SkipListError(`${quoteForLog(named)}: ${error.message}`);
    }
    throw error;
  }

  core.info(
    before === after
      ? `${quoteForLog(config)} is unchanged from ${quoteForLog(baseRef)}.`
      : `${quoteForLog(config)} differs from ${quoteForLog(baseRef)} only by deleted skip entries: ${quoteAllForLog(removed)}.`,
  );

  return { changed: before !== after, removed };
}

/**
 * Verifies every configuration, and publishes outputs only once all of them passed, so a step running
 * after a refusal is not told of a change.
 */
async function verify(
  dependencies: ActionDependencies,
  workspace: string,
  configs: readonly string[],
  baseRef: string,
): Promise<void> {
  const results: Verified[] = [];

  for (const config of configs) {
    results.push(await verifyOne(dependencies, workspace, config, baseRef));
  }

  setOutput('changed', String(results.some((result) => result.changed)));
  setOutput('removed', results.flatMap((result) => result.removed).join(' '));
}

/** Reads the inputs and runs the mode they name. */
export async function run(dependencies: ActionDependencies = defaultDependencies()): Promise<void> {
  await runAction(async () => {
    const mode = parseMode(getInput('mode'));
    const baseRef = parseBaseRef(getInput('base_ref'));
    const workspace = workspaceRoot();
    const sourceDirectory = await resolveSourceDirectory(workspace);

    if (mode === 'prune') {
      const config = await resolveConfig(workspace, sourceDirectory, getInput('config'));

      await prune(dependencies, { sourceDirectory, config });
      return;
    }

    // Each file once, however it was spelled, so `removed` holds each deletion once.
    const configs = new Set<string>();

    for (const value of configList(getInput('config'))) {
      configs.add(await resolveConfig(workspace, sourceDirectory, value));
    }

    await verify(dependencies, workspace, [...configs], baseRef);
  });
}
