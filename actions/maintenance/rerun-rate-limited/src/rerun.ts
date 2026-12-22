import { errorMessage } from 'actions-util';
import * as core from 'actions-util/core';

import { failedJobs, ineligibility, latestRuns, mentionsRateLimit } from './select.js';

import type { RunApi, WorkflowJob, WorkflowRun } from './github-api.js';
import type { RepositoryCoordinates } from 'actions-util';

export interface RerunOptions {
  repository: RepositoryCoordinates;
  /** File name or id of the workflow whose runs are examined. */
  workflow: string;
  /** Runs created before this are not examined. */
  since: Date;
  /** A run at this attempt number or above is left failed. */
  maxAttempts: number;
  /** Stop after this many runs were re-run (or, on a dry run, would have been). */
  maxReruns: number;
  /** Text marking a rate-limit failure in a failed job's annotations. */
  match: string;
  dryRun: boolean;
}

/** A re-run GitHub refused, such as for a run that has grown too old to re-run. */
export interface RerunFailure {
  run: WorkflowRun;
  error: string;
}

export interface RerunResult {
  /** Failed runs that were the newest of their branch and below the attempt limit. */
  examined: WorkflowRun[];
  /** Runs whose failed jobs were re-run; on a dry run, those that would have been. */
  rerun: WorkflowRun[];
  failures: RerunFailure[];
}

function describeRun(run: WorkflowRun): string {
  return `run ${run.id} (${run.event} on ${run.headBranch ?? 'no branch'}, attempt ${run.runAttempt})`;
}

/** The first failed job carrying a rate-limit annotation, or `undefined` when none does. */
async function rateLimitedJob(
  api: RunApi,
  repository: RepositoryCoordinates,
  run: WorkflowRun,
  match: string,
): Promise<WorkflowJob | undefined> {
  for (const job of failedJobs(await api.listJobs(repository, run.id))) {
    if (mentionsRateLimit(await api.listAnnotations(repository, job.id), match)) {
      return job;
    }
  }

  return undefined;
}

/**
 * Re-runs the failed jobs of the newest runs of a workflow that failed on the rate limit.
 *
 * Only the newest run per event, head repository and branch is considered, newest first, and only
 * when it failed below the attempt limit. A run qualifies when any of its failed jobs has an
 * annotation containing `match`; its other failed jobs are re-run with it, since GitHub re-runs a
 * run's failed jobs together. A re-run GitHub refuses is recorded and the next run is tried, so one
 * stale run cannot block the rest. Any error while listing rejects.
 */
export async function rerunRateLimited(api: RunApi, options: RerunOptions): Promise<RerunResult> {
  const { dryRun, match, maxAttempts, maxReruns, repository, since, workflow } = options;
  const runs = latestRuns(await api.listRuns(repository, workflow, since)).toSorted((a, b) => b.id - a.id);
  const result: RerunResult = { examined: [], failures: [], rerun: [] };

  for (const run of runs) {
    if (result.rerun.length >= maxReruns) {
      core.info(`Stopping: ${maxReruns} run(s) re-run, the most one invocation may.`);
      break;
    }

    const reason = ineligibility(run, maxAttempts);

    if (reason !== undefined) {
      // Successful and running runs are the common case; only a failed one left alone is worth a line.
      if (run.conclusion === 'failure') {
        core.info(`Leaving ${describeRun(run)}: ${reason}.`);
      }
      continue;
    }

    result.examined.push(run);
    const job = await rateLimitedJob(api, repository, run, match);

    if (job === undefined) {
      core.info(`Leaving ${describeRun(run)}: no failed job mentions the rate limit.`);
      continue;
    }

    if (dryRun) {
      core.info(`Would re-run ${describeRun(run)}: job ${job.name} hit the rate limit. ${run.htmlUrl}`);
      result.rerun.push(run);
      continue;
    }

    try {
      await api.rerunFailedJobs(repository, run.id);
      core.info(`Re-ran the failed jobs of ${describeRun(run)}: job ${job.name} hit the rate limit. ${run.htmlUrl}`);
      result.rerun.push(run);
    } catch (error) {
      result.failures.push({ error: errorMessage(error), run });
      core.warning(`Could not re-run ${describeRun(run)}: ${errorMessage(error)}`);
    }
  }

  return result;
}
