import * as core from 'actions-util/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseMatch, parsePositiveInteger, parseWorkflow, run } from './action.js';
import { createBudgetApi, createRunApi } from './github-api.js';

import type { BudgetApi, RunApi, WorkflowRun } from './github-api.js';

vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  info: vi.fn(),
  notice: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
  setSecret: vi.fn(),
  warning: vi.fn(),
}));

// Only the factories are replaced, so a case can run without injected APIs and still reach no network.
vi.mock('./github-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./github-api.js')>()),
  createBudgetApi: vi.fn(),
  createRunApi: vi.fn(),
}));

type Inputs = Record<string, string>;

const defaultInputs: Inputs = {
  budget_token: '',
  dry_run: 'false',
  lookback_hours: '6',
  match: 'API rate limit',
  max_attempts: '3',
  max_reruns: '2',
  min_remaining: '1000',
  repository: 'owner/repo',
  token: 'ghs_test_token',
  workflow: 'verify.yaml',
};

const NOW = new Date('2026-12-09T08:00:00Z');

function setInputs(overrides: Inputs = {}): void {
  for (const [name, value] of Object.entries({ ...defaultInputs, ...overrides })) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

function failedRun(id: number): WorkflowRun {
  return {
    conclusion: 'failure',
    createdAt: '2026-12-09T07:00:00Z',
    event: 'pull_request',
    headBranch: `branch-${id}`,
    headRepository: 'owner/repo',
    htmlUrl: `https://github.com/owner/repo/actions/runs/${id}`,
    id,
    runAttempt: 1,
    status: 'completed',
  };
}

function fakeRunApi(refused = new Set<number>()): RunApi {
  return {
    listAnnotations: vi.fn(async () => [{ message: 'API rate limit exceeded', title: '' }]),
    listJobs: vi.fn(async (_repository, runId: number) => [{ conclusion: 'failure', id: runId, name: 'job' }]),
    listRuns: vi.fn(async () => [failedRun(2), failedRun(1)]),
    rerunFailedJobs: vi.fn(async (_repository, runId: number) => {
      if (refused.has(runId)) {
        throw new Error('refused');
      }
    }),
  };
}

function fakeBudgetApi(remaining: number): BudgetApi {
  return {
    getCoreBudget: vi.fn(async () => ({ limit: 5000, remaining, reset: new Date('2026-12-09T08:30:00Z') })),
  };
}

function outputs(): Record<string, string> {
  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls.map(([name, value]) => [name, String(value)]));
}

describe('rerun-rate-limited action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setInputs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('re-runs the rate-limited runs of the lookback window and publishes them', async () => {
    const runApi = fakeRunApi();

    await run({ now: () => NOW, runApi });

    expect(runApi.listRuns).toHaveBeenCalledWith(
      { owner: 'owner', repo: 'repo' },
      'verify.yaml',
      new Date('2026-12-09T02:00:00Z'),
    );
    expect(outputs()).toEqual({ rerun_count: '2', rerun_run_ids: '[2,1]', skipped_reason: '' });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('skips everything while the budget token has too little left', async () => {
    setInputs({ budget_token: 'ghs_budget' });
    const runApi = fakeRunApi();
    const budgetApi = fakeBudgetApi(999);

    await run({ budgetApi, now: () => NOW, runApi });

    expect(core.setSecret).toHaveBeenCalledWith('ghs_budget');
    expect(runApi.listRuns).not.toHaveBeenCalled();
    expect(outputs()).toEqual({ rerun_count: '0', rerun_run_ids: '[]', skipped_reason: 'budget' });
    expect(core.notice).toHaveBeenCalledWith(expect.stringContaining('999 of 5000 requests left'));
  });

  it('proceeds once the budget token has enough left', async () => {
    setInputs({ budget_token: 'ghs_budget' });
    const runApi = fakeRunApi();

    await run({ budgetApi: fakeBudgetApi(1000), now: () => NOW, runApi });

    expect(runApi.listRuns).toHaveBeenCalled();
    expect(outputs()['skipped_reason']).toBe('');
  });

  it('does not re-run on a dry run', async () => {
    setInputs({ dry_run: 'true' });
    const runApi = fakeRunApi();

    await run({ now: () => NOW, runApi });

    expect(runApi.rerunFailedJobs).not.toHaveBeenCalled();
    expect(outputs()['rerun_count']).toBe('2');
  });

  it('fails the step after trying every run when GitHub refuses a re-run', async () => {
    const runApi = fakeRunApi(new Set([2]));

    await run({ now: () => NOW, runApi });

    expect(runApi.rerunFailedJobs).toHaveBeenCalledTimes(2);
    expect(outputs()['rerun_run_ids']).toBe('[1]');
    expect(core.setFailed).toHaveBeenCalledWith('GitHub refused to re-run 1 run(s).');
  });

  it('builds both APIs from their tokens when none is injected', async () => {
    setInputs({ budget_token: 'ghs_budget' });
    const runApi = fakeRunApi();
    vi.mocked(createRunApi).mockReturnValue(runApi);
    vi.mocked(createBudgetApi).mockReturnValue(fakeBudgetApi(4000));

    await run();

    expect(createBudgetApi).toHaveBeenCalledWith('ghs_budget');
    expect(createRunApi).toHaveBeenCalledWith('ghs_test_token');
    expect(runApi.listRuns).toHaveBeenCalled();
  });

  it.each<[string, string, RegExp]>([
    ['workflow', '../../../user', /workflow must be a workflow file name/],
    ['lookback_hours', '0', /lookback_hours must be a positive integer/],
    ['max_attempts', 'three', /max_attempts must be a positive integer/],
    ['max_reruns', '-1', /max_reruns must be a positive integer/],
    ['min_remaining', '1.5', /min_remaining must be a positive integer/],
    ['match', '   ', /match must contain text other than whitespace/],
    ['repository', 'not-a-repo', /repository/],
  ])('rejects %s = %j before any request', async (name, value, message) => {
    setInputs({ budget_token: 'ghs_budget', [name]: value });
    const runApi = fakeRunApi();
    const budgetApi = fakeBudgetApi(5000);

    await run({ budgetApi, now: () => NOW, runApi });

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringMatching(message));
    expect(budgetApi.getCoreBudget).not.toHaveBeenCalled();
    expect(runApi.listRuns).not.toHaveBeenCalled();
  });

  it('ignores min_remaining without a budget token', async () => {
    setInputs({ min_remaining: '0' });
    const runApi = fakeRunApi();

    await run({ now: () => NOW, runApi });

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(runApi.listRuns).toHaveBeenCalled();
  });

  it('requires a non-empty match', async () => {
    setInputs({ match: '' });
    const runApi = fakeRunApi();

    await run({ now: () => NOW, runApi });

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('match'));
    expect(runApi.listRuns).not.toHaveBeenCalled();
  });
});

describe('parsePositiveInteger', () => {
  it('accepts positive integers with surrounding whitespace', () => {
    expect(parsePositiveInteger('n', ' 12 ')).toBe(12);
  });

  it.each(['', '0', '01', '-3', '1e3', '1234567890'])('rejects %j', (value) => {
    expect(() => parsePositiveInteger('n', value)).toThrow('n must be a positive integer');
  });
});

describe('parseWorkflow', () => {
  it.each(['verify.yaml', 'release.yml', 'my_flow-2.yaml', '123456'])('accepts %j', (value) => {
    expect(parseWorkflow(value)).toBe(value);
  });

  it.each(['', 'verify', '../verify.yaml', 'a/b.yaml', '0', 'verify.yaml?x=1'])('rejects %j', (value) => {
    expect(() => parseWorkflow(value)).toThrow('workflow must be');
  });
});

describe('parseMatch', () => {
  it('trims the text', () => {
    expect(parseMatch('  API rate limit ')).toBe('API rate limit');
  });

  it.each(['', ' ', '\t\n'])('rejects %j', (value) => {
    expect(() => parseMatch(value)).toThrow('match must contain text other than whitespace');
  });
});
