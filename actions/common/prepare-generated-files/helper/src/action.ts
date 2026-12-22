import { tmpdir } from 'node:os';

import { runAction } from 'actions-util';
import * as core from 'actions-util/core';

import { parseCheckPaths, writeCheckPaths } from './check-paths.js';
import { ActionInput, ActionOutput, getInput, setOutput } from './generated/action-io.js';

/** The process-level facts this helper reads, gathered in one place so tests can supply them. */
export interface RunnerContext {
  /** The repository fetch-head made: `GITHUB_WORKSPACE`, or the working directory outside a runner. */
  readonly workspace: string;
  /** Per-job scratch space: `RUNNER_TEMP`, or the system temporary directory outside a runner. */
  readonly temp: string;
}

/** Reads the {@link RunnerContext} from the runner's environment. */
function readRunnerContext(): RunnerContext {
  return {
    temp: process.env['RUNNER_TEMP'] || tmpdir(),
    workspace: process.env['GITHUB_WORKSPACE'] || process.cwd(),
  };
}

/**
 * The bundle `common/prepare-generated-files` runs once the head is fetched, to write the
 * `check_paths` files as the merged patch leaves them.
 *
 * The patch and the head may come from a fork's run. Both are read only through git plumbing, and
 * the files are written as data: nothing here executes them.
 */
export function run(context: RunnerContext = readRunnerContext()): Promise<void> {
  return runAction(async () => {
    const paths = parseCheckPaths(getInput(ActionInput.paths, { required: true }));
    const patch = getInput(ActionInput.patch, { required: true });

    await writeCheckPaths(context.workspace, context.temp, paths, patch);

    setOutput(ActionOutput.check_paths, paths.join(' '));
    core.info(`Wrote ${paths.join(' ')} as the merged patch leaves them.`);
  });
}
