import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { resolveInputEnv } from './action-inputs.js';
import { loadActionManifest } from './action-manifest.js';
import { assertBuiltBundle } from './built-bundle.js';
import { parseFileCommands } from './github-file-commands.js';
import { resolveRuntime } from './runtime.js';
import { parseWorkflowCommands, redact } from './workflow-commands.js';
import { Workspace } from './workspace.js';

import type { ProvidedInputs } from './action-inputs.js';
import type { ActionManifest } from './action-manifest.js';
import type { ActionRuntime } from './runtime.js';
import type { WorkflowCommands } from './workflow-commands.js';
import type { WorkspaceFiles } from './workspace.js';

/** Which build of the action to execute. */
export type ActionEntry = 'dist' | 'source';

/** What the case expects of the action's exit status. */
export type ExpectedOutcome = 'success' | 'failure' | 'any';

/** Default ceiling on a single action run, generous enough for a slow API call but not a hang. */
const DEFAULT_TIMEOUT_MS = 120_000;

/** How many trailing log lines a failure report quotes before it stops being readable. */
const REPORT_LOG_LINES = 40;

/**
 * Parent environment variables a spawned action may inherit.
 *
 * An allowlist rather than `...process.env`: inheriting the developer's shell would let a run pass
 * locally on an ambient `GITHUB_TOKEN` and fail in CI, which is precisely the class of flake this
 * harness exists to remove. Everything an action legitimately needs is passed explicitly.
 */
const INHERITED_ENV = new Set([
  'PATH',
  // Windows-only, and load-bearing there: `@actions/exec` resolves an executable by trying each
  // PATHEXT suffix, so without it `git` is looked up as an extensionless file and never found.
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'SYSTEMROOT',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'NODE_EXTRA_CA_CERTS',
  'ACTIONS_STEP_DEBUG',
]);

/**
 * Set by the verify workflow's end-to-end jobs to the file `api-usage-recorder.mjs` appends to.
 *
 * Not in {@link INHERITED_ENV}: passing it on is not enough, the recorder has to be loaded into the
 * spawned action too, which {@link apiUsageEnv} does through `NODE_OPTIONS`.
 */
const API_USAGE_LOG_ENV = 'GITHUB_API_USAGE_LOG';

/** Names the spawned action in each line the recorder writes for it. */
const API_USAGE_SOURCE_ENV = 'GITHUB_API_USAGE_SOURCE';

const API_USAGE_RECORDER = new URL('api-usage-recorder.mjs', import.meta.url).href;

/**
 * The variables that make a spawned node action record its GitHub requests, when this run records
 * them; none otherwise. Only node honours `NODE_OPTIONS=--import`, and only CI runs the `dist` bundle
 * under node with the log set, so a `source` run under bun is left alone.
 */
export function apiUsageEnv(
  runtime: ActionRuntime,
  env: Readonly<Record<string, string | undefined>> = process.env,
  actionDirectory?: string,
): Record<string, string> {
  const logFile = env[API_USAGE_LOG_ENV];
  if (!logFile || runtime !== 'node') {
    return {};
  }

  return {
    [API_USAGE_LOG_ENV]: logFile,
    NODE_OPTIONS: `--import=${API_USAGE_RECORDER}`,
    // Lets the job report tell the action's own requests from the harness's.
    ...(actionDirectory === undefined
      ? {}
      : { [API_USAGE_SOURCE_ENV]: `action:${path.relative(process.cwd(), actionDirectory) || '.'}` }),
  };
}

/** Set when the caller wants the scratch workspace left behind for inspection. */
const KEEP_WORKSPACE_ENV = 'E2E_KEEP_WORKSPACE';

export interface RunActionOptions<TInput extends string> {
  /** Directory holding the `action.yaml` of the action under test. */
  actionDirectory: string;
  inputs?: ProvidedInputs<TInput>;
  /**
   * `dist` runs the bundle GitHub itself would run, and is the default because it is the artifact
   * that ships. In CI that is the bundle the verify workflow built and installed, checked against
   * `BUILT_ACTIONS_MANIFEST` before it runs. `source` runs `src/generated/index.ts` under bun, for a
   * fast edit loop.
   */
  entry?: ActionEntry;
  expect?: ExpectedOutcome;
  /** Extra environment, typically the `GITHUB_*` context an action reads. Overrides the defaults. */
  env?: Readonly<Record<string, string>>;
  /** Values to redact from any failure report, on top of whatever the action masks itself. */
  secrets?: readonly string[];
  /**
   * Workspace to run in, for an action that reads or writes files.
   *
   * The caller owns it and is responsible for disposing of it, which is what lets several runs share
   * one working tree — `commit-changes` is asserted on by running it twice over the same checkout.
   * Omitted, the harness creates an empty one and removes it afterwards.
   */
  workspace?: Workspace;
  /** Fixture files written into the workspace before the run, keyed by relative path. */
  files?: WorkspaceFiles;
  timeoutMs?: number;
}

/**
 * The bytes of each command file, exactly as the action left them.
 *
 * The parsed views above answer "what did the action publish"; these answer "what did it write",
 * which is a different question as soon as a value is hostile. A value carrying the heredoc
 * delimiter, or a bare `key=value` line, is only visible before parsing — and `actions-util/core`
 * refusing to write it is precisely the property worth asserting.
 */
export type RawCommandFiles = Readonly<Record<'GITHUB_OUTPUT' | 'GITHUB_ENV' | 'GITHUB_STATE', string>>;

export interface ActionRunResult<TOutput extends string> extends WorkflowCommands {
  exitCode: number;
  /** Everything written to `GITHUB_OUTPUT`; absent keys were never set. */
  outputs: Partial<Record<TOutput, string>>;
  /** Everything written to `GITHUB_ENV`, which a later step would see as environment. */
  exportedEnv: Record<string, string>;
  /** Everything written to `GITHUB_STATE`, which the action's own post step would read back. */
  state: Record<string, string>;
  /** Directories appended to `GITHUB_PATH`, in order. */
  addedPath: string[];
  /** Everything appended to `GITHUB_STEP_SUMMARY`, which the runner renders as Markdown. */
  stepSummary: string;
  raw: RawCommandFiles;
  stdout: string;
  stderr: string;
  /** The scratch directory used as `GITHUB_WORKSPACE`; removed unless `E2E_KEEP_WORKSPACE` is set. */
  workspace: string;
}

/** Raised when a run's exit status is not the one the case declared. */
export class ActionOutcomeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ActionOutcomeError';
  }
}

function lastLines(text: string, count: number): string {
  const lines = text.split(/\r?\n/).filter((line) => line !== '');

  return lines.slice(-count).join('\n');
}

function section(title: string, body: string): string {
  return body === '' ? '' : `\n${title}:\n${body.replace(/^/gm, '  ')}`;
}

function describeRun(manifest: ActionManifest, result: ActionRunResult<string>, expected: ExpectedOutcome): string {
  const masks = [...result.masks];

  return (
    `Action '${manifest.name}' (${manifest.directory}) exited with ${result.exitCode}, expected ${expected}.` +
    section('annotated errors', redact(result.errors.join('\n'), masks)) +
    section('stderr', redact(lastLines(result.stderr, REPORT_LOG_LINES), masks)) +
    section('stdout (tail)', redact(lastLines(result.stdout, REPORT_LOG_LINES), masks))
  );
}

function outcomeMatches(exitCode: number, expected: ExpectedOutcome): boolean {
  switch (expected) {
    case 'success': {
      return exitCode === 0;
    }
    case 'failure': {
      return exitCode !== 0;
    }
    case 'any': {
      return true;
    }
  }
}

function entryPoint(manifest: ActionManifest, entry: ActionEntry): { script: string; runtime: ActionRuntime } {
  return entry === 'dist'
    ? { script: path.join(manifest.directory, manifest.main), runtime: 'node' }
    : { script: path.join(manifest.directory, 'src', 'generated', 'index.ts'), runtime: 'bun' };
}

/** `RUNNER_OS` as the runner reports it, which some actions branch on. */
function runnerOs(): string {
  switch (process.platform) {
    case 'win32': {
      return 'Windows';
    }
    case 'darwin': {
      return 'macOS';
    }
    default: {
      return 'Linux';
    }
  }
}

function inheritedEnv(): Record<string, string> {
  const inherited: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && INHERITED_ENV.has(key.toUpperCase())) {
      inherited[key] = value;
    }
  }

  return inherited;
}

/** The command files the runner creates for a step, and which `actions-util/core` appends to. */
const COMMAND_FILES = ['GITHUB_OUTPUT', 'GITHUB_ENV', 'GITHUB_STATE', 'GITHUB_PATH', 'GITHUB_STEP_SUMMARY'] as const;

async function prepareCommandFiles(directory: string): Promise<Record<string, string>> {
  const paths: Record<string, string> = {};

  for (const variable of COMMAND_FILES) {
    const file = path.join(directory, `${variable.toLowerCase()}.txt`);

    // `actions-util/core` throws rather than creating the file, exactly as the runner would.
    await writeFile(file, '', 'utf8');
    paths[variable] = file;
  }

  return paths;
}

interface SpawnResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * The largest a single environment entry may be, which is the ceiling on any one action input.
 *
 * Linux caps one entry of the environment at `MAX_ARG_STRLEN` — 32 pages, 131072 bytes — including
 * the name and the `=`. The runner passes every action input as an `INPUT_*` variable, so this is
 * not a limit of the harness: a workflow cannot hand an action a value this large either.
 */
const MAX_ENV_ENTRY_BYTES = 131_072;

/**
 * Rejects an environment the kernel would refuse, so the case says why instead of reporting E2BIG.
 *
 * `spawn` fails with a bare `E2BIG` and no indication of which variable was at fault, and Windows
 * has no equivalent limit — so an oversized payload passes locally and fails only on a runner, which
 * is the most expensive place to work it out.
 */
function assertDeliverableEnvironment(env: Record<string, string>): void {
  for (const [name, value] of Object.entries(env)) {
    const bytes = Buffer.byteLength(`${name}=${value}`, 'utf8');

    if (bytes > MAX_ENV_ENTRY_BYTES) {
      throw new ActionOutcomeError(
        `${name} is ${bytes} bytes, past the ${MAX_ENV_ENTRY_BYTES}-byte limit on one environment entry. ` +
          'A workflow could not deliver this input either; test a value the runner can actually pass.',
      );
    }
  }
}

function spawnAction(
  executable: string,
  script: string,
  env: Record<string, string>,
  cwd: string,
  timeoutMs: number,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    assertDeliverableEnvironment(env);

    const child = spawn(executable, [script], { cwd, env, windowsHide: true });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ActionOutcomeError(`Action did not finish within ${timeoutMs}ms and was killed.`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        // A killed process reports a null code; treating that as success would pass a crashed action.
        exitCode: code ?? (signal === null ? 1 : 128),
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
  });
}

/**
 * Runs a node24 action the way the GitHub runner does, and returns everything it published.
 *
 * The point of driving the action as a subprocess rather than importing its `run()` is fidelity:
 * this exercises the shipped bundle, the `INPUT_*` decoding, the `action.yaml` defaults and the
 * `GITHUB_OUTPUT` encoding — all the seams a unit test mocks away and a workflow tests by accident.
 */
export async function runAction<TInput extends string, TOutput extends string>(
  options: RunActionOptions<TInput>,
): Promise<ActionRunResult<TOutput>> {
  const manifest = await loadActionManifest(options.actionDirectory);
  const entry = options.entry ?? 'dist';
  const { script, runtime } = entryPoint(manifest, entry);
  if (entry === 'dist') {
    assertBuiltBundle(script);
  }
  const executable = resolveRuntime(runtime, { declaredRuntime: manifest.using });

  const scratch = await mkdtemp(path.join(tmpdir(), 'actions-e2e-'));
  // A caller-supplied workspace is the caller's to dispose of; one created here is not, so the two
  // are tracked separately and only the second is cleaned up below.
  const ownedWorkspace = options.workspace === undefined ? await Workspace.create() : undefined;
  const workspace = (options.workspace ?? ownedWorkspace)?.path ?? '';
  const expected = options.expect ?? 'success';

  try {
    if (options.files !== undefined) {
      await (options.workspace ?? ownedWorkspace)?.write(options.files);
    }

    const commandFiles = await prepareCommandFiles(scratch);

    const env: Record<string, string> = {
      ...inheritedEnv(),
      CI: 'true',
      GITHUB_ACTIONS: 'true',
      GITHUB_ACTION: '__run',
      GITHUB_API_URL: 'https://api.github.com',
      GITHUB_GRAPHQL_URL: 'https://api.github.com/graphql',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_WORKSPACE: workspace,
      RUNNER_OS: runnerOs(),
      RUNNER_TEMP: scratch,
      ...commandFiles,
      ...apiUsageEnv(runtime, process.env, options.actionDirectory),
      ...options.env,
      ...resolveInputEnv(manifest, options.inputs),
    };

    // The runner starts a step in `GITHUB_WORKSPACE`, so the harness must too: an action that
    // resolves a path against `process.cwd()` would otherwise read a directory GitHub never uses.
    const spawned = await spawnAction(executable, script, env, workspace, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const commands = parseWorkflowCommands(spawned.stdout);
    const raw: RawCommandFiles = {
      GITHUB_OUTPUT: await readFile(commandFiles['GITHUB_OUTPUT'], 'utf8'),
      GITHUB_ENV: await readFile(commandFiles['GITHUB_ENV'], 'utf8'),
      GITHUB_STATE: await readFile(commandFiles['GITHUB_STATE'], 'utf8'),
    };

    const result: ActionRunResult<TOutput> = {
      ...commands,
      masks: [...commands.masks, ...(options.secrets ?? [])],
      exitCode: spawned.exitCode,
      outputs: parseFileCommands(raw.GITHUB_OUTPUT) as Partial<Record<TOutput, string>>,
      exportedEnv: parseFileCommands(raw.GITHUB_ENV),
      state: parseFileCommands(raw.GITHUB_STATE),
      // `GITHUB_PATH` is a plain list of directories, not key/value pairs, so it is read as one.
      addedPath: (await readFile(commandFiles['GITHUB_PATH'], 'utf8')).split(/\r?\n/).filter((line) => line !== ''),
      stepSummary: await readFile(commandFiles['GITHUB_STEP_SUMMARY'], 'utf8'),
      raw,
      stdout: spawned.stdout,
      stderr: spawned.stderr,
      workspace,
    };

    if (!outcomeMatches(result.exitCode, expected)) {
      throw new ActionOutcomeError(describeRun(manifest, result, expected));
    }

    return result;
  } finally {
    if (process.env[KEEP_WORKSPACE_ENV] === undefined) {
      await rm(scratch, { recursive: true, force: true });
      await ownedWorkspace?.dispose();
    }
  }
}
