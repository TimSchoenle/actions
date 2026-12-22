import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as core from 'actions-util/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from './action.js';
import { createTriggerApi } from './github-api.js';

import type { PullRequestInfo, TriggerApi } from './github-api.js';

/**
 * Only the reporting side of `actions-util/core` is mocked. Input reading stays real so the tests
 * exercise the actual `getInput` semantics, including `required` and boolean parsing.
 */
vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  info: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
  warning: vi.fn(),
}));

// Only the factory is replaced, so a case can run without an injected API and still reach no network.
vi.mock('./github-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./github-api.js')>()),
  createTriggerApi: vi.fn(),
}));

type Inputs = Record<string, string>;

const defaultInputs: Inputs = {
  base_branch: 'main',
  collapse_outdated: 'true',
  command: 'review',
  max_retries: '1',
  pr_url: 'https://github.com/owner/repo/pull/7',
  reject_forks: 'true',
  required_workflows: '',
  retry_rate_limited: 'false',
  skip_authors: '',
  skip_bots: 'true',
  skip_drafts: 'true',
  skip_duplicates: 'true',
  stacked_pull_requests: 'true',
  token: 'github_pat_test',
};

const openPullRequest: PullRequestInfo = {
  authorLogin: 'alice',
  authorType: 'User',
  baseRef: 'main',
  baseRepoFullName: 'owner/repo',
  draft: false,
  headRepoFullName: 'owner/repo',
  headRef: 'feature',
  headSha: 'a'.repeat(40),
  state: 'open',
};

function setInputs(overrides: Inputs = {}): void {
  for (const [name, value] of Object.entries({ ...defaultInputs, ...overrides })) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

function fakeApi(pullRequest: PullRequestInfo = openPullRequest): TriggerApi {
  return {
    getDefaultBranch: vi.fn(async () => 'main'),
    getPullRequest: vi.fn(async () => pullRequest),
    listOpenPullRequests: vi.fn(async () => []),
    getReviewActivity: vi.fn(async () => ({ comments: [], reviews: [] })),
    getTokenIdentity: vi.fn(async () => ({ login: 'owner-user', type: 'User' })),
    hasSuccessfulWorkflowRun: vi.fn(async () => true),
    minimizeComment: vi.fn(async () => undefined),
    postComment: vi.fn(async () => ({ id: 1, url: 'https://github.com/owner/repo/pull/7#issuecomment-1' })),
  };
}

function outputs(): Record<string, string> {
  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls.map(([name, value]) => [name, String(value)]));
}

describe('trigger-coderabbit-review action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setInputs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('posts the command and publishes the comment URL', async () => {
    const api = fakeApi();

    await run(api);

    expect(api.postComment).toHaveBeenCalledWith(
      { number: 7, owner: 'owner', repo: 'repo' },
      `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'a'.repeat(40)} -->`,
    );
    expect(outputs()).toEqual({
      collapsed_comments: '0',
      comment_url: 'https://github.com/owner/repo/pull/7#issuecomment-1',
      retried_pull_requests: '[]',
      skip_reason: '',
      triggered: 'true',
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('publishes the collapsed count and warns about a comment it could not collapse', async () => {
    const api = fakeApi();
    const ownRequest = {
      authorIsBot: false,
      authorLogin: 'owner-user',
      body: `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'b'.repeat(40)} -->`,
      createdAt: '2026-11-09T10:00:00Z',
      updatedAt: '2026-11-09T10:00:00Z',
      isMinimized: false,
    };
    vi.mocked(api.getReviewActivity).mockResolvedValue({
      comments: [
        { ...ownRequest, nodeId: 'IC_1' },
        { ...ownRequest, nodeId: 'IC_2' },
      ],
      reviews: [],
    });
    vi.mocked(api.minimizeComment).mockRejectedValueOnce(new Error('Resource not accessible'));

    await run(api);

    expect(outputs()).toMatchObject({ collapsed_comments: '1', triggered: 'true' });
    expect(core.warning).toHaveBeenCalledWith('Could not collapse an outdated comment: IC_1: Resource not accessible');
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('passes skip_duplicates and collapse_outdated through', async () => {
    setInputs({ collapse_outdated: 'false', skip_duplicates: 'false' });
    const api = fakeApi();

    await run(api);

    expect(api.getReviewActivity).not.toHaveBeenCalled();
    expect(outputs()).toMatchObject({ triggered: 'true' });
  });

  it('publishes the skip reason and posts nothing', async () => {
    const api = fakeApi({ ...openPullRequest, authorLogin: 'renovate[bot]', authorType: 'Bot' });

    await run(api);

    expect(api.postComment).not.toHaveBeenCalled();
    expect(outputs()).toEqual({
      collapsed_comments: '0',
      comment_url: '',
      retried_pull_requests: '[]',
      skip_reason: 'bot-author',
      triggered: 'false',
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('passes skip_authors through', async () => {
    setInputs({ skip_authors: 'someone,\nAlice' });
    const api = fakeApi();

    await run(api);

    expect(outputs()).toMatchObject({ skip_reason: 'skipped-author', triggered: 'false' });
  });

  it('honours a disabled skip rule', async () => {
    setInputs({ skip_drafts: 'false' });
    const api = fakeApi({ ...openPullRequest, draft: true });

    await run(api);

    expect(outputs()).toMatchObject({ triggered: 'true' });
  });

  it.each([
    ['command', { command: 'resume' }, 'Invalid command'],
    ['pr_url', { pr_url: 'https://github.com/owner/repo/issues/7' }, 'Invalid pull request URL'],
    ['skip_drafts', { skip_drafts: 'maybe' }, 'skip_drafts'],
  ])('fails on an invalid %s before calling the API', async (_input, overrides, message) => {
    setInputs(overrides);
    const api = fakeApi();

    await run(api);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining(message));
    expect(api.getTokenIdentity).not.toHaveBeenCalled();
  });

  it('fails when the token is not a user token', async () => {
    const api = { ...fakeApi(), getTokenIdentity: vi.fn(async () => undefined) };

    await run(api);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('CodeRabbit ignores commands'));
    expect(api.postComment).not.toHaveBeenCalled();
    expect(outputs()).toEqual({});
  });

  describe('in a workflow_run job', () => {
    let root: string;

    /** Points the run at a workflow_run event whose run ran on `headSha` for pull request 7. */
    function stubWorkflowRun(run: Record<string, unknown> = {}): void {
      const file = path.join(root, 'event.json');
      writeFileSync(
        file,
        JSON.stringify({
          repository: { id: 42 },
          workflow_run: {
            event: 'pull_request',
            head_repository: { full_name: 'owner/repo' },
            head_branch: 'feature',
            head_sha: 'a'.repeat(40),
            pull_requests: [
              { base: { ref: 'main', repo: { id: 42 } }, head: { ref: 'feature', sha: 'a'.repeat(40) }, number: 7 },
            ],
            ...run,
          },
        }),
      );
      vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_run');
      vi.stubEnv('GITHUB_EVENT_PATH', file);
      vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
      setInputs({ pr_url: '' });
    }

    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'coderabbit-action-'));
    });

    afterEach(() => {
      rmSync(root, { force: true, recursive: true });
    });

    it('posts on the pull request the triggering run belongs to', async () => {
      stubWorkflowRun();
      const api = fakeApi();

      await run(api);

      expect(api.getPullRequest).toHaveBeenCalledWith({ number: 7, owner: 'owner', repo: 'repo' });
      expect(api.postComment).toHaveBeenCalledWith(
        { number: 7, owner: 'owner', repo: 'repo' },
        `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'a'.repeat(40)} -->`,
      );
      expect(outputs()).toMatchObject({ triggered: 'true' });
    });

    it('skips a pull request whose head moved after the triggering run', async () => {
      stubWorkflowRun();
      const api = fakeApi({ ...openPullRequest, headSha: 'b'.repeat(40) });

      await run(api);

      expect(api.postComment).not.toHaveBeenCalled();
      expect(outputs()).toEqual({
        collapsed_comments: '0',
        comment_url: '',
        retried_pull_requests: '[]',
        skip_reason: 'outdated',
        triggered: 'false',
      });
    });

    it('skips a fork without calling GitHub', async () => {
      stubWorkflowRun({ head_repository: { full_name: 'someone/repo' }, pull_requests: [] });
      const api = fakeApi();

      await run(api);

      expect(api.getTokenIdentity).not.toHaveBeenCalled();
      expect(outputs()).toEqual({
        collapsed_comments: '0',
        comment_url: '',
        retried_pull_requests: '[]',
        skip_reason: 'fork',
        triggered: 'false',
      });
      expect(core.setFailed).not.toHaveBeenCalled();
    });

    describe('on a stacked pull request', () => {
      const parent = { ...openPullRequest, headRef: 'feat-a', headSha: 'c'.repeat(40), number: 5 };
      const child = { ...openPullRequest, baseRef: 'feat-a' };

      function stackedRun(): TriggerApi {
        stubWorkflowRun({
          pull_requests: [
            { base: { ref: 'feat-a', repo: { id: 42 } }, head: { ref: 'feature', sha: 'a'.repeat(40) }, number: 7 },
          ],
        });
        const api = fakeApi(child);
        vi.mocked(api.listOpenPullRequests).mockResolvedValue([parent, { ...child, number: 7 }]);

        return api;
      }

      it('posts once the parent is reviewed on its head', async () => {
        const api = stackedRun();
        vi.mocked(api.getReviewActivity).mockImplementation(async ({ number }) => ({
          comments: [],
          reviews:
            number === 5
              ? [
                  {
                    authorIsBot: true,
                    authorLogin: 'coderabbitai',
                    body: 'Review',
                    commitSha: 'c'.repeat(40),
                    submittedAt: 'x',
                  },
                ]
              : [],
        }));

        await run(api);

        expect(outputs()).toMatchObject({ skip_reason: '', triggered: 'true' });
      });

      it('waits for an unreviewed parent and names it', async () => {
        const api = stackedRun();

        await run(api);

        expect(api.postComment).not.toHaveBeenCalled();
        expect(outputs()).toMatchObject({ skip_reason: 'parent-pending', triggered: 'false' });
        expect(core.info).toHaveBeenCalledWith(
          'Skipping owner/repo#7: a pull request below it in its stack is not reviewed on its head yet; ' +
            'the retry sweep asks later (waits for #5).',
        );
      });

      it('ignores it with stacked_pull_requests off', async () => {
        const api = stackedRun();
        setInputs({ pr_url: '', stacked_pull_requests: 'false' });

        await run(api);

        expect(api.getTokenIdentity).not.toHaveBeenCalled();
        expect(outputs()).toMatchObject({ skip_reason: 'no-pull-request', triggered: 'false' });
      });
    });

    it('still validates the command before reading the event', async () => {
      stubWorkflowRun();
      setInputs({ command: 'resume', pr_url: '' });
      const api = fakeApi();

      await run(api);

      expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Invalid command'));
      expect(api.getTokenIdentity).not.toHaveBeenCalled();
    });
  });

  it('requires pr_url outside a workflow_run job', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request');
    setInputs({ pr_url: '' });
    const api = fakeApi();

    await run(api);

    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('pr_url is required outside a workflow_run job'),
    );
    expect(api.getTokenIdentity).not.toHaveBeenCalled();
  });

  it('builds the API from the token when none is injected', async () => {
    vi.mocked(createTriggerApi).mockReturnValue(fakeApi());

    await run();

    expect(createTriggerApi).toHaveBeenCalledWith('github_pat_test');
  });

  describe('with retry_rate_limited', () => {
    const notice = {
      authorIsBot: true,
      authorLogin: 'coderabbitai',
      body:
        '<!-- CodeRabbit review command invocation: v2:abc -->\n<summary>Action not completed</summary>\n' +
        'Review rate limited. More included reviews will be available in 4 minutes.',
      createdAt: '2026-11-09T10:00:00Z',
      isMinimized: false,
      nodeId: 'IC_notice',
      updatedAt: '2026-11-09T10:00:00Z',
    };

    function sweepApi(): TriggerApi {
      const api = fakeApi();
      vi.mocked(api.listOpenPullRequests).mockResolvedValue([
        { ...openPullRequest, number: 7 },
        { ...openPullRequest, number: 8 },
      ]);
      vi.mocked(api.getReviewActivity).mockImplementation(async ({ number }) => ({
        comments: number === 7 ? [notice] : [],
        reviews: [],
      }));

      return api;
    }

    beforeEach(() => {
      vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
      setInputs({ pr_url: '', retry_rate_limited: 'true' });
    });

    it('posts again where the cooldown has passed and publishes the sweep', async () => {
      const api = sweepApi();

      await run(api, () => Date.parse('2026-11-09T10:10:00Z'));

      expect(api.postComment).toHaveBeenCalledTimes(1);
      // stacked_pull_requests lists every open pull request to find the stacks.
      expect(api.listOpenPullRequests).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo' }, undefined);
      expect(outputs()).toEqual({
        collapsed_comments: '1',
        comment_url: 'https://github.com/owner/repo/pull/7#issuecomment-1',
        retried_pull_requests: '[7]',
        skip_reason: '',
        triggered: 'true',
      });
      expect(core.info).toHaveBeenCalledWith(
        'Skipping owner/repo#8: CodeRabbit has no rate-limit notice standing on it.',
      );
      expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('asks for a stacked pull request whose parent is reviewed and says why', async () => {
      const api = fakeApi();
      vi.mocked(api.listOpenPullRequests).mockResolvedValue([
        { ...openPullRequest, headRef: 'feat-a', number: 5 },
        { ...openPullRequest, baseRef: 'feat-a', headRef: 'feat-b', headSha: 'b'.repeat(40), number: 6 },
      ]);
      vi.mocked(api.getReviewActivity).mockImplementation(async ({ number }) => ({
        comments: [],
        reviews:
          number === 5
            ? [
                {
                  authorIsBot: true,
                  authorLogin: 'coderabbitai',
                  body: 'Review',
                  commitSha: 'a'.repeat(40),
                  submittedAt: 'x',
                },
              ]
            : [],
      }));

      await run(api);

      expect(outputs()).toMatchObject({ retried_pull_requests: '[6]', triggered: 'true' });
      expect(core.info).toHaveBeenCalledWith(
        'Posted "@coderabbitai review" on owner/repo#6 now that the pull requests below it are settled: ' +
          'https://github.com/owner/repo/pull/7#issuecomment-1',
      );
      expect(core.info).toHaveBeenCalledWith(
        'Checked 2 open pull request(s) into or stacked on "main" as "owner-user".',
      );
    });

    it('passes required_workflows one per line and logs a stacked pull request held back by them', async () => {
      const api = fakeApi();
      vi.mocked(api.listOpenPullRequests).mockResolvedValue([
        { ...openPullRequest, headRef: 'feat-a', number: 5 },
        { ...openPullRequest, baseRef: 'feat-a', headRef: 'feat-b', headSha: 'b'.repeat(40), number: 6 },
      ]);
      vi.mocked(api.getReviewActivity).mockImplementation(async ({ number }) => ({
        comments: [],
        reviews:
          number === 5
            ? [
                {
                  authorIsBot: true,
                  authorLogin: 'coderabbitai',
                  body: 'Review',
                  commitSha: 'a'.repeat(40),
                  submittedAt: 'x',
                },
              ]
            : [],
      }));
      vi.mocked(api.hasSuccessfulWorkflowRun).mockResolvedValue(false);
      setInputs({
        pr_url: '',
        required_workflows: 'Auto Format\n\n  Update Files, nightly \n',
        retry_rate_limited: 'true',
      });

      await run(api);

      expect(api.hasSuccessfulWorkflowRun).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo' }, 'b'.repeat(40), [
        'Auto Format',
        'Update Files, nightly',
      ]);
      expect(api.postComment).not.toHaveBeenCalled();
      expect(core.info).toHaveBeenCalledWith(
        'Skipping owner/repo#6: none of required_workflows has succeeded on its head yet.',
      );
    });

    it('warns about a pull request GitHub listed without its author', async () => {
      const api = sweepApi();
      vi.mocked(api.listOpenPullRequests).mockResolvedValue([{ incomplete: true, number: 9 }]);

      await run(api);

      expect(core.warning).toHaveBeenCalledWith(
        'owner/repo#9: GitHub listed it without its author or a repository; it is not retried.',
      );
      expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('posts nothing while the cooldown runs', async () => {
      const api = sweepApi();

      await run(api, () => Date.parse('2026-11-09T10:02:00Z'));

      expect(api.postComment).not.toHaveBeenCalled();
      expect(outputs()).toMatchObject({ retried_pull_requests: '[]', triggered: 'false' });
      expect(core.info).toHaveBeenCalledWith(
        'Skipping owner/repo#7: the CodeRabbit cooldown has not ended (until 2026-11-09T10:05:00.000Z).',
      );
    });

    it('refuses a pr_url, which would be ignored', async () => {
      setInputs({ pr_url: 'https://github.com/owner/repo/pull/7', retry_rate_limited: 'true' });
      const api = sweepApi();

      await run(api);

      expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('pr_url must be empty'));
      expect(api.getTokenIdentity).not.toHaveBeenCalled();
    });

    it.each(['0', '-1', 'two', '1.5'])('refuses max_retries %j', async (value) => {
      setInputs({ max_retries: value, pr_url: '', retry_rate_limited: 'true' });
      const api = sweepApi();

      await run(api);

      expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('max_retries must be a positive integer'));
      expect(api.getTokenIdentity).not.toHaveBeenCalled();
    });
  });
});
