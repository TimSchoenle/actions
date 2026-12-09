import { describe, expect, it } from 'vitest';

import { failedJobs, ineligibility, latestRuns, mentionsRateLimit } from './select.js';

import type { WorkflowRun } from './github-api.js';

function workflowRun(id: number, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    conclusion: 'failure',
    createdAt: '2026-12-09T08:00:00Z',
    event: 'pull_request',
    headBranch: 'feature',
    headRepository: 'owner/repo',
    htmlUrl: `https://github.com/owner/repo/actions/runs/${id}`,
    id,
    runAttempt: 1,
    status: 'completed',
    ...overrides,
  };
}

describe('latestRuns', () => {
  it('keeps only the newest run per event, head repository and branch', () => {
    const runs = [
      workflowRun(3),
      workflowRun(1),
      workflowRun(2, { headBranch: 'other' }),
      workflowRun(4, { event: 'push' }),
      workflowRun(5, { headRepository: 'fork/repo' }),
    ];

    expect(latestRuns(runs).map((run) => run.id)).toEqual([3, 2, 4, 5]);
  });

  it('orders by run id, whatever order the runs came in', () => {
    expect(latestRuns([workflowRun(1), workflowRun(9), workflowRun(4)]).map((run) => run.id)).toEqual([9]);
  });

  it('keeps every run without a branch, since none supersedes another', () => {
    const runs = [workflowRun(1, { headBranch: null }), workflowRun(2, { headBranch: null })];

    expect(latestRuns(runs).map((run) => run.id)).toEqual([1, 2]);
  });

  it('returns nothing for no runs', () => {
    expect(latestRuns([])).toEqual([]);
  });
});

describe('ineligibility', () => {
  it('allows a completed failed run below the attempt limit', () => {
    expect(ineligibility(workflowRun(1, { runAttempt: 2 }), 3)).toBeUndefined();
  });

  it.each<[Partial<WorkflowRun>, string]>([
    [{ conclusion: null, status: 'in_progress' }, 'still in_progress'],
    [{ conclusion: null, status: null }, 'still running'],
    [{ conclusion: 'success' }, 'concluded success'],
    [{ conclusion: 'cancelled' }, 'concluded cancelled'],
    [{ conclusion: null }, 'concluded without a conclusion'],
    [{ runAttempt: 3 }, 'already at attempt 3 of 3'],
  ])('refuses %j', (overrides, reason) => {
    expect(ineligibility(workflowRun(1, overrides), 3)).toBe(reason);
  });
});

describe('failedJobs', () => {
  it('keeps failed jobs and drops cancelled, skipped and successful ones', () => {
    const jobs = [
      { conclusion: 'failure', id: 1, name: 'a' },
      { conclusion: 'cancelled', id: 2, name: 'b' },
      { conclusion: 'skipped', id: 3, name: 'c' },
      { conclusion: 'success', id: 4, name: 'd' },
      { conclusion: null, id: 5, name: 'e' },
    ];

    expect(failedJobs(jobs).map((job) => job.id)).toEqual([1]);
  });
});

describe('mentionsRateLimit', () => {
  const match = 'API rate limit';

  it('matches the message case-insensitively', () => {
    const annotations = [{ message: 'HttpError: api RATE LIMIT exceeded for installation ID 109212825', title: '' }];

    expect(mentionsRateLimit(annotations, match)).toBe(true);
  });

  it('matches the title', () => {
    expect(mentionsRateLimit([{ message: 'x', title: 'API rate limit exceeded' }], match)).toBe(true);
  });

  it('does not match other failures or no annotations', () => {
    expect(mentionsRateLimit([{ message: 'expected 1 to be 2', title: 'AssertionError' }], match)).toBe(false);
    expect(mentionsRateLimit([], match)).toBe(false);
  });
});
