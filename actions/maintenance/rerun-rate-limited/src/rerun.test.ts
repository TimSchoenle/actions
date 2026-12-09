import * as core from 'actions-util/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rerunRateLimited } from './rerun.js';

import type { Annotation, RunApi, WorkflowJob, WorkflowRun } from './github-api.js';
import type { RerunOptions } from './rerun.js';

vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  info: vi.fn(),
  warning: vi.fn(),
}));

const RATE_LIMITED: Annotation = { message: 'API rate limit exceeded for installation ID 1', title: '' };
const ASSERTION: Annotation = { message: 'expected 1 to be 2', title: 'AssertionError' };

function workflowRun(id: number, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    conclusion: 'failure',
    createdAt: '2026-12-09T08:00:00Z',
    event: 'pull_request',
    headBranch: `branch-${id}`,
    headRepository: 'owner/repo',
    htmlUrl: `https://github.com/owner/repo/actions/runs/${id}`,
    id,
    runAttempt: 1,
    status: 'completed',
    ...overrides,
  };
}

/** A fake where each run has one failed job (id = run id * 10) whose annotations are given per run. */
function fakeApi(
  runs: WorkflowRun[],
  annotationsByRun: Record<number, Annotation[]>,
  refused = new Set<number>(),
): RunApi {
  return {
    listAnnotations: vi.fn(async (_repository, jobId: number) => annotationsByRun[jobId / 10] ?? []),
    listJobs: vi.fn(async (_repository, runId: number): Promise<WorkflowJob[]> => [
      { conclusion: 'success', id: runId * 10 + 1, name: 'fine' },
      { conclusion: 'failure', id: runId * 10, name: `job-${runId}` },
    ]),
    listRuns: vi.fn(async () => runs),
    rerunFailedJobs: vi.fn(async (_repository, runId: number) => {
      if (refused.has(runId)) {
        throw new Error('This workflow run cannot be rerun');
      }
    }),
  };
}

const options: RerunOptions = {
  dryRun: false,
  match: 'API rate limit',
  maxAttempts: 3,
  maxReruns: 5,
  repository: { owner: 'owner', repo: 'repo' },
  since: new Date('2026-12-09T02:00:00Z'),
  workflow: 'verify.yaml',
};

describe('rerunRateLimited', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('re-runs a run whose failed job hit the rate limit and leaves other failures', async () => {
    const api = fakeApi([workflowRun(1), workflowRun(2)], { 1: [RATE_LIMITED], 2: [ASSERTION] });

    const result = await rerunRateLimited(api, options);

    expect(api.listRuns).toHaveBeenCalledWith(options.repository, 'verify.yaml', options.since);
    expect(api.rerunFailedJobs).toHaveBeenCalledExactlyOnceWith(options.repository, 1);
    expect(result.rerun.map((run) => run.id)).toEqual([1]);
    expect(result.examined.map((run) => run.id)).toEqual([2, 1]);
    expect(result.failures).toEqual([]);
  });

  it('reads annotations of failed jobs only', async () => {
    const api = fakeApi([workflowRun(1)], { 1: [RATE_LIMITED] });

    await rerunRateLimited(api, options);

    expect(api.listAnnotations).toHaveBeenCalledExactlyOnceWith(options.repository, 10);
  });

  it('skips a run superseded by a newer run of the same branch', async () => {
    const api = fakeApi(
      [
        workflowRun(2, { conclusion: null, headBranch: 'b', status: 'in_progress' }),
        workflowRun(1, { headBranch: 'b' }),
      ],
      {
        1: [RATE_LIMITED],
      },
    );

    const result = await rerunRateLimited(api, options);

    expect(api.listJobs).not.toHaveBeenCalled();
    expect(result.rerun).toEqual([]);
  });

  it('leaves a run at the attempt limit', async () => {
    const api = fakeApi([workflowRun(1, { runAttempt: 3 })], { 1: [RATE_LIMITED] });

    const result = await rerunRateLimited(api, options);

    expect(api.listJobs).not.toHaveBeenCalled();
    expect(result.examined).toEqual([]);
    expect(core.info).toHaveBeenCalledWith(expect.stringContaining('already at attempt 3 of 3'));
  });

  it('logs nothing for successful runs', async () => {
    await rerunRateLimited(fakeApi([workflowRun(1, { conclusion: 'success' })], {}), options);

    expect(core.info).not.toHaveBeenCalled();
  });

  it('re-runs at most max_reruns runs, newest first', async () => {
    const runs = [workflowRun(1), workflowRun(3), workflowRun(2)];
    const api = fakeApi(runs, { 1: [RATE_LIMITED], 2: [RATE_LIMITED], 3: [RATE_LIMITED] });

    const result = await rerunRateLimited(api, { ...options, maxReruns: 2 });

    expect(result.rerun.map((run) => run.id)).toEqual([3, 2]);
    expect(api.listJobs).toHaveBeenCalledTimes(2);
  });

  it('only reports on a dry run', async () => {
    const api = fakeApi([workflowRun(1)], { 1: [RATE_LIMITED] });

    const result = await rerunRateLimited(api, { ...options, dryRun: true });

    expect(api.rerunFailedJobs).not.toHaveBeenCalled();
    expect(result.rerun.map((run) => run.id)).toEqual([1]);
  });

  it('records a refused re-run and goes on to the next run', async () => {
    const api = fakeApi([workflowRun(2), workflowRun(1)], { 1: [RATE_LIMITED], 2: [RATE_LIMITED] }, new Set([2]));

    const result = await rerunRateLimited(api, options);

    expect(result.rerun.map((run) => run.id)).toEqual([1]);
    expect(result.failures).toEqual([{ error: 'This workflow run cannot be rerun', run: workflowRun(2) }]);
    expect(core.warning).toHaveBeenCalledWith(expect.stringContaining('Could not re-run run 2'));
  });

  it('rejects when listing fails', async () => {
    const api = fakeApi([], {});
    vi.mocked(api.listRuns).mockRejectedValue(new Error('Not Found'));

    await expect(rerunRateLimited(api, options)).rejects.toThrow('Not Found');
  });
});
