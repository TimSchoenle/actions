import { createOctokit } from 'actions-util/client';

import type { RepositoryCoordinates } from 'actions-util';

/** One workflow run, reduced to what choosing and re-running it needs. */
export interface WorkflowRun {
  id: number;
  /** `queued`, `in_progress`, `completed`, ...; `null` when GitHub omits it. */
  status: string | null;
  /** `failure`, `success`, `cancelled`, ...; `null` until the run completes. */
  conclusion: string | null;
  /** 1 for the first attempt, incremented by every re-run. */
  runAttempt: number;
  /** `pull_request`, `push`, `schedule`, ... */
  event: string;
  /** The branch the run is for; `null` for some events, such as a tag push. */
  headBranch: string | null;
  /** `owner/repo` of the head commit, which differs from the repository for a fork's pull request. */
  headRepository: string;
  /** ISO 8601 creation time. */
  createdAt: string;
  /** Link for the log and the summary. */
  htmlUrl: string;
}

/** One job of a run's latest attempt. */
export interface WorkflowJob {
  /** Also the id of the job's check run, which holds its annotations. */
  id: number;
  name: string;
  /** `null` until the job completes. */
  conclusion: string | null;
}

/** One check-run annotation, such as the error line a failed step leaves behind. */
export interface Annotation {
  title: string;
  message: string;
}

/** The GitHub operations this action needs on the repository, kept minimal so they can be faked in tests. */
export interface RunApi {
  /** Every run of `workflow` created at or after `since`, of any status, newest first. */
  listRuns(repository: RepositoryCoordinates, workflow: string, since: Date): Promise<WorkflowRun[]>;
  /** Every job of the run's latest attempt. */
  listJobs(repository: RepositoryCoordinates, runId: number): Promise<WorkflowJob[]>;
  /** Every annotation of one job. */
  listAnnotations(repository: RepositoryCoordinates, jobId: number): Promise<Annotation[]>;
  /** Re-runs the failed jobs of a run, and the jobs that depend on them, as a new attempt. */
  rerunFailedJobs(repository: RepositoryCoordinates, runId: number): Promise<void>;
}

/** The REST budget left to a token in its current window. */
export interface CoreBudget {
  remaining: number;
  limit: number;
  /** When the window resets. */
  reset: Date;
}

/** Reads a token's REST budget; separate from {@link RunApi} because it is asked of another token. */
export interface BudgetApi {
  /** The `core` resource of `GET /rate_limit`, which GitHub does not count against the budget. */
  getCoreBudget(): Promise<CoreBudget>;
}

/** GitHub's ceiling on `per_page` for runs, jobs and annotations. */
const PAGE_SIZE = 100;

const MILLISECONDS_PER_SECOND = 1000;

export function createRunApi(token: string): RunApi {
  const octokit = createOctokit(token);

  return {
    async listAnnotations({ owner, repo }: RepositoryCoordinates, jobId: number): Promise<Annotation[]> {
      const annotations = await octokit.paginate('GET /repos/{owner}/{repo}/check-runs/{check_run_id}/annotations', {
        check_run_id: jobId,
        owner,
        per_page: PAGE_SIZE,
        repo,
      });

      return annotations.map((annotation) => ({
        message: annotation.message ?? '',
        title: annotation.title ?? '',
      }));
    },

    async listJobs({ owner, repo }: RepositoryCoordinates, runId: number): Promise<WorkflowJob[]> {
      const jobs = await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRun, {
        filter: 'latest',
        owner,
        per_page: PAGE_SIZE,
        repo,
        run_id: runId,
      });

      return jobs.map((job) => ({ conclusion: job.conclusion, id: job.id, name: job.name }));
    },

    async listRuns({ owner, repo }: RepositoryCoordinates, workflow: string, since: Date): Promise<WorkflowRun[]> {
      const runs = await octokit.paginate('GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs', {
        created: `>=${since.toISOString()}`,
        owner,
        per_page: PAGE_SIZE,
        repo,
        workflow_id: workflow,
      });

      return runs.map((run) => ({
        conclusion: run.conclusion,
        createdAt: run.created_at,
        event: run.event,
        headBranch: run.head_branch,
        // A run whose head repository GitHub no longer knows, such as a deleted fork, is grouped on
        // its own rather than with the base repository's branch of the same name.
        headRepository: run.head_repository?.full_name ?? `#${String(run.id)}`,
        htmlUrl: run.html_url,
        // Typed as possibly a bigint, but JSON.parse only ever yields a number.
        id: Number(run.id),
        runAttempt: run.run_attempt ?? 1,
        status: run.status,
      }));
    },

    async rerunFailedJobs({ owner, repo }: RepositoryCoordinates, runId: number): Promise<void> {
      await octokit.request('POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs', {
        owner,
        repo,
        run_id: runId,
      });
    },
  };
}

export function createBudgetApi(token: string): BudgetApi {
  const octokit = createOctokit(token);

  return {
    async getCoreBudget(): Promise<CoreBudget> {
      const { data } = await octokit.request('GET /rate_limit');
      const { limit, remaining, reset } = data.resources.core;

      return { limit, remaining, reset: new Date(reset * MILLISECONDS_PER_SECOND) };
    },
  };
}
