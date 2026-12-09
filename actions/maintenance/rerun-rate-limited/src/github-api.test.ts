import * as github from 'actions-util/octokit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createBudgetApi, createRunApi } from './github-api.js';

vi.mock('actions-util/octokit');

interface OctokitMock {
  paginate: ReturnType<typeof vi.fn>;
  request: ReturnType<typeof vi.fn>;
  rest: { actions: { listJobsForWorkflowRun: ReturnType<typeof vi.fn> } };
}

function mockOctokit(): OctokitMock {
  const octokit: OctokitMock = {
    paginate: vi.fn(),
    request: vi.fn(),
    rest: { actions: { listJobsForWorkflowRun: vi.fn() } },
  };

  vi.mocked(github.getOctokit).mockReturnValue(octokit as unknown as ReturnType<typeof github.getOctokit>);

  return octokit;
}

const repository = { owner: 'owner', repo: 'repo' };

describe('createRunApi', () => {
  let octokit: OctokitMock;

  beforeEach(() => {
    vi.clearAllMocks();
    octokit = mockOctokit();
  });

  it('lists the runs created since the cutoff and maps them', async () => {
    octokit.paginate.mockResolvedValue([
      {
        conclusion: 'failure',
        created_at: '2026-12-09T07:00:00Z',
        event: 'pull_request',
        head_branch: 'feature',
        head_repository: { full_name: 'fork/repo' },
        html_url: 'https://github.com/owner/repo/actions/runs/7',
        id: 7,
        run_attempt: 2,
        status: 'completed',
      },
      {
        conclusion: null,
        created_at: '2026-12-09T07:01:00Z',
        event: 'push',
        head_branch: null,
        head_repository: null,
        html_url: 'https://github.com/owner/repo/actions/runs/8',
        id: 8,
        status: 'queued',
      },
    ]);

    const runs = await createRunApi('token').listRuns(repository, 'verify.yaml', new Date('2026-12-09T02:00:00Z'));

    expect(octokit.paginate).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs', {
      created: '>=2026-12-09T02:00:00.000Z',
      owner: 'owner',
      per_page: 100,
      repo: 'repo',
      workflow_id: 'verify.yaml',
    });
    expect(runs).toEqual([
      {
        conclusion: 'failure',
        createdAt: '2026-12-09T07:00:00Z',
        event: 'pull_request',
        headBranch: 'feature',
        headRepository: 'fork/repo',
        htmlUrl: 'https://github.com/owner/repo/actions/runs/7',
        id: 7,
        runAttempt: 2,
        status: 'completed',
      },
      {
        conclusion: null,
        createdAt: '2026-12-09T07:01:00Z',
        event: 'push',
        headBranch: null,
        headRepository: '#8',
        htmlUrl: 'https://github.com/owner/repo/actions/runs/8',
        id: 8,
        runAttempt: 1,
        status: 'queued',
      },
    ]);
  });

  it("lists the jobs of the run's latest attempt", async () => {
    octokit.paginate.mockResolvedValue([{ conclusion: 'failure', extra: true, id: 3, name: 'e2e' }]);

    const jobs = await createRunApi('token').listJobs(repository, 7);

    expect(octokit.paginate).toHaveBeenCalledWith(octokit.rest.actions.listJobsForWorkflowRun, {
      filter: 'latest',
      owner: 'owner',
      per_page: 100,
      repo: 'repo',
      run_id: 7,
    });
    expect(jobs).toEqual([{ conclusion: 'failure', id: 3, name: 'e2e' }]);
  });

  it("lists a job's annotations through its check run, filling missing text", async () => {
    octokit.paginate.mockResolvedValue([{ message: 'API rate limit exceeded', title: null }, {}]);

    const annotations = await createRunApi('token').listAnnotations(repository, 3);

    expect(octokit.paginate).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/check-runs/{check_run_id}/annotations', {
      check_run_id: 3,
      owner: 'owner',
      per_page: 100,
      repo: 'repo',
    });
    expect(annotations).toEqual([
      { message: 'API rate limit exceeded', title: '' },
      { message: '', title: '' },
    ]);
  });

  it('re-runs the failed jobs of a run', async () => {
    octokit.request.mockResolvedValue({ status: 201 });

    await createRunApi('token').rerunFailedJobs(repository, 7);

    expect(octokit.request).toHaveBeenCalledWith('POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs', {
      owner: 'owner',
      repo: 'repo',
      run_id: 7,
    });
  });

  it('propagates a refused re-run', async () => {
    octokit.request.mockRejectedValue(new Error('cannot be rerun'));

    await expect(createRunApi('token').rerunFailedJobs(repository, 7)).rejects.toThrow('cannot be rerun');
  });
});

describe('createBudgetApi', () => {
  it('reads the core budget of the token', async () => {
    const octokit = mockOctokit();
    octokit.request.mockResolvedValue({
      data: { resources: { core: { limit: 5000, remaining: 1234, reset: 1_796_803_200, used: 3766 } } },
    });

    const budget = await createBudgetApi('token').getCoreBudget();

    expect(octokit.request).toHaveBeenCalledWith('GET /rate_limit');
    expect(budget).toEqual({ limit: 5000, remaining: 1234, reset: new Date(1_796_803_200_000) });
  });
});
