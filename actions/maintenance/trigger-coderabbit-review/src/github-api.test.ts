import * as github from 'actions-util/octokit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTriggerApi } from './github-api.js';

vi.mock('actions-util/octokit');

interface OctokitMock {
  graphql: ReturnType<typeof vi.fn>;
  paginate: ReturnType<typeof vi.fn>;
  request: ReturnType<typeof vi.fn>;
  rest: {
    issues: { createComment: ReturnType<typeof vi.fn> };
    pulls: { get: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn> };
    repos: { get: ReturnType<typeof vi.fn> };
    users: { getAuthenticated: ReturnType<typeof vi.fn> };
  };
}

function mockOctokit(): OctokitMock {
  const octokit: OctokitMock = {
    graphql: vi.fn(),
    paginate: vi.fn(),
    request: vi.fn(),
    rest: {
      issues: { createComment: vi.fn() },
      pulls: { get: vi.fn(), list: vi.fn() },
      repos: { get: vi.fn() },
      users: { getAuthenticated: vi.fn() },
    },
  };

  vi.mocked(github.getOctokit).mockReturnValue(octokit as unknown as ReturnType<typeof github.getOctokit>);

  return octokit;
}

function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

function apiPullRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    base: { ref: 'main', repo: { full_name: 'owner/repo' } },
    draft: false,
    head: { ref: 'feature', repo: { full_name: 'owner/repo' }, sha: 'a'.repeat(40) },
    state: 'open',
    user: { login: 'alice', type: 'User' },
    ...overrides,
  };
}

const pullRequest = { number: 7, owner: 'owner', repo: 'repo' };

describe('createTriggerApi', () => {
  let octokit: OctokitMock;

  beforeEach(() => {
    vi.clearAllMocks();
    octokit = mockOctokit();
  });

  describe('getTokenIdentity', () => {
    it('returns the login and account type', async () => {
      octokit.rest.users.getAuthenticated.mockResolvedValue({ data: { login: 'alice', type: 'User' } });

      await expect(createTriggerApi('token').getTokenIdentity()).resolves.toEqual({ login: 'alice', type: 'User' });
    });

    it('returns undefined when GET /user answers 403', async () => {
      octokit.rest.users.getAuthenticated.mockRejectedValue(httpError(403));

      await expect(createTriggerApi('token').getTokenIdentity()).resolves.toBeUndefined();
    });

    it('reports a rejected token as expired, revoked or malformed rather than as an app token', async () => {
      const rejection = httpError(401);
      octokit.rest.users.getAuthenticated.mockRejectedValue(rejection);

      const error: unknown = await createTriggerApi('token')
        .getTokenIdentity()
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain('expired, revoked or malformed');
      expect((error as Error).cause).toBe(rejection);
    });

    it('propagates any other failure', async () => {
      octokit.rest.users.getAuthenticated.mockRejectedValue(httpError(502));

      await expect(createTriggerApi('token').getTokenIdentity()).rejects.toThrow('HTTP 502');
    });
  });

  describe('getDefaultBranch', () => {
    it('reads the default branch of the repository', async () => {
      octokit.rest.repos.get.mockResolvedValue({ data: { default_branch: 'trunk' } });

      await expect(createTriggerApi('token').getDefaultBranch({ owner: 'owner', repo: 'repo' })).resolves.toBe('trunk');
      expect(octokit.rest.repos.get).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo' });
    });
  });

  describe('listOpenPullRequests', () => {
    it('lists every open pull request into the base branch, oldest first', async () => {
      octokit.paginate.mockResolvedValue([apiPullRequest({ number: 3 }), apiPullRequest({ draft: true, number: 9 })]);

      const pulls = await createTriggerApi('token').listOpenPullRequests({ owner: 'owner', repo: 'repo' }, 'main');

      expect(pulls.map((pull) => (pull.incomplete ? [] : [pull.number, pull.draft, pull.headSha]))).toEqual([
        [3, false, 'a'.repeat(40)],
        [9, true, 'a'.repeat(40)],
      ]);
      expect(octokit.paginate).toHaveBeenCalledWith(octokit.rest.pulls.list, {
        base: 'main',
        direction: 'asc',
        owner: 'owner',
        per_page: 100,
        repo: 'repo',
        sort: 'created',
        state: 'open',
      });
    });

    it('lists the open pull requests into every branch when no base branch is given', async () => {
      octokit.paginate.mockResolvedValue([apiPullRequest({ number: 3 })]);

      const pulls = await createTriggerApi('token').listOpenPullRequests({ owner: 'owner', repo: 'repo' });

      expect(pulls.map((pull) => (pull.incomplete ? [] : [pull.number, pull.headRef]))).toEqual([[3, 'feature']]);
      expect(octokit.paginate).toHaveBeenCalledWith(octokit.rest.pulls.list, {
        direction: 'asc',
        owner: 'owner',
        per_page: 100,
        repo: 'repo',
        sort: 'created',
        state: 'open',
      });
    });

    it('returns an entry without an author or head repository as incomplete, keeping the others', async () => {
      octokit.paginate.mockResolvedValue([
        apiPullRequest({ number: 3, user: null }),
        apiPullRequest({ head: { repo: null, sha: 'a'.repeat(40) }, number: 4 }),
        apiPullRequest({ number: 5 }),
      ]);

      const pulls = await createTriggerApi('token').listOpenPullRequests({ owner: 'owner', repo: 'repo' }, 'main');

      expect(pulls.map((pull) => [pull.number, pull.incomplete === true])).toEqual([
        [3, true],
        [4, true],
        [5, false],
      ]);
    });
  });

  describe('getPullRequest', () => {
    it('maps the fields the decision reads', async () => {
      octokit.rest.pulls.get.mockResolvedValue({
        data: apiPullRequest({
          draft: true,
          base: { ref: 'release', repo: { full_name: 'owner/repo' } },
          head: { ref: 'renovate/x', repo: { full_name: 'fork/repo' }, sha: 'b'.repeat(40) },
          user: { login: 'renovate[bot]', type: 'Bot' },
        }),
      });

      await expect(createTriggerApi('token').getPullRequest(pullRequest)).resolves.toEqual({
        authorLogin: 'renovate[bot]',
        authorType: 'Bot',
        baseRef: 'release',
        baseRepoFullName: 'owner/repo',
        draft: true,
        headRef: 'renovate/x',
        headRepoFullName: 'fork/repo',
        headSha: 'b'.repeat(40),
        state: 'open',
      });
      expect(octokit.rest.pulls.get).toHaveBeenCalledWith({ owner: 'owner', pull_number: 7, repo: 'repo' });
    });

    it('reads a missing draft flag as not a draft', async () => {
      octokit.rest.pulls.get.mockResolvedValue({ data: apiPullRequest({ draft: undefined }) });

      await expect(createTriggerApi('token').getPullRequest(pullRequest)).resolves.toMatchObject({ draft: false });
    });

    it.each([
      ['author', { user: null }],
      ['head repository', { head: { repo: null } }],
      ['base repository', { base: { repo: null } }],
    ])('refuses a pull request without a %s', async (_field, overrides) => {
      octokit.rest.pulls.get.mockResolvedValue({ data: apiPullRequest(overrides) });

      await expect(createTriggerApi('token').getPullRequest(pullRequest)).rejects.toThrow(
        'Incomplete data for pull request #7',
      );
    });
  });

  describe('getReviewActivity', () => {
    it('reads comments and reviews, marking bots and deleted accounts', async () => {
      octokit.graphql.mockResolvedValue({
        repository: {
          pullRequest: {
            headRefOid: 'd'.repeat(40),
            comments: {
              nodes: [
                {
                  author: { __typename: 'Bot', login: 'coderabbitai' },
                  body: 'reply',
                  createdAt: '2026-11-09T10:00:00Z',
                  id: 'IC_1',
                  updatedAt: '2026-11-09T10:05:00Z',
                  isMinimized: true,
                },
                {
                  author: null,
                  body: 'ghost',
                  createdAt: '2026-11-09T11:00:00Z',
                  id: 'IC_2',
                  isMinimized: false,
                  updatedAt: '2026-11-09T11:00:00Z',
                },
                null,
              ],
            },
            reviews: {
              nodes: [
                {
                  author: { __typename: 'User', login: 'alice' },
                  body: 'lgtm',
                  commit: { oid: 'a'.repeat(40) },
                  submittedAt: '2026-11-09T12:00:00Z',
                },
                { author: { __typename: 'Bot', login: 'coderabbitai' }, body: '', commit: null, submittedAt: null },
              ],
            },
          },
        },
      });

      await expect(createTriggerApi('token').getReviewActivity(pullRequest)).resolves.toEqual({
        headSha: 'd'.repeat(40),
        comments: [
          {
            authorIsBot: true,
            authorLogin: 'coderabbitai',
            body: 'reply',
            createdAt: '2026-11-09T10:00:00Z',
            isMinimized: true,
            nodeId: 'IC_1',
            updatedAt: '2026-11-09T10:05:00Z',
          },
          {
            authorIsBot: false,
            authorLogin: '',
            body: 'ghost',
            createdAt: '2026-11-09T11:00:00Z',
            isMinimized: false,
            nodeId: 'IC_2',
            updatedAt: '2026-11-09T11:00:00Z',
          },
        ],
        reviews: [
          {
            authorIsBot: false,
            authorLogin: 'alice',
            body: 'lgtm',
            commitSha: 'a'.repeat(40),
            submittedAt: '2026-11-09T12:00:00Z',
          },
          { authorIsBot: true, authorLogin: 'coderabbitai', body: '', commitSha: '', submittedAt: '' },
        ],
      });
      expect(octokit.graphql).toHaveBeenCalledWith(expect.stringContaining('comments(last: $pageSize)'), {
        number: 7,
        owner: 'owner',
        pageSize: 100,
        repo: 'repo',
      });
    });

    it.each([{ repository: null }, { repository: { pullRequest: null } }])(
      'fails when GitHub returns no pull request (%j)',
      async (response) => {
        octokit.graphql.mockResolvedValue(response);

        await expect(createTriggerApi('token').getReviewActivity(pullRequest)).rejects.toThrow(
          'GitHub returned no comments or reviews for pull request #7.',
        );
      },
    );
  });

  describe('hasSuccessfulWorkflowRun', () => {
    const head = 'a'.repeat(40);
    const repository = { owner: 'owner', repo: 'repo' };
    const runs = (...workflowRuns: Record<string, unknown>[]) => ({ data: { workflow_runs: workflowRuns } });

    it('asks only for successful pull_request runs on the head', async () => {
      const octokit = mockOctokit();
      octokit.request.mockResolvedValue(runs({ conclusion: 'success', head_sha: head, name: 'Generate' }));

      await expect(createTriggerApi('token').hasSuccessfulWorkflowRun(repository, head, ['Generate'])).resolves.toBe(
        true,
      );
      expect(octokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs', {
        event: 'pull_request',
        head_sha: head,
        owner: 'owner',
        per_page: 100,
        repo: 'repo',
        status: 'success',
      });
    });

    it('ignores runs of other workflows, of other commits and without success', async () => {
      const octokit = mockOctokit();
      octokit.request.mockResolvedValue(
        runs(
          { conclusion: 'success', head_sha: head, name: 'CodeQL' },
          { conclusion: 'success', head_sha: 'b'.repeat(40), name: 'Generate' },
          { conclusion: 'failure', head_sha: head, name: 'Generate' },
          { conclusion: 'success', head_sha: head, name: null },
        ),
      );

      await expect(createTriggerApi('token').hasSuccessfulWorkflowRun(repository, head, ['Generate'])).resolves.toBe(
        false,
      );
    });
  });

  describe('minimizeComment', () => {
    it('collapses the comment as outdated', async () => {
      octokit.graphql.mockResolvedValue({ minimizeComment: { clientMutationId: null } });

      await createTriggerApi('token').minimizeComment('IC_1');

      expect(octokit.graphql).toHaveBeenCalledWith(expect.stringContaining('classifier: OUTDATED'), {
        subjectId: 'IC_1',
      });
    });
  });

  describe('postComment', () => {
    it('creates an issue comment and returns its id and URL', async () => {
      octokit.rest.issues.createComment.mockResolvedValue({
        data: { html_url: 'https://github.com/owner/repo/pull/7#issuecomment-1', id: 1 },
      });

      await expect(createTriggerApi('token').postComment(pullRequest, '@coderabbitai review')).resolves.toEqual({
        id: 1,
        url: 'https://github.com/owner/repo/pull/7#issuecomment-1',
      });
      expect(octokit.rest.issues.createComment).toHaveBeenCalledWith({
        body: '@coderabbitai review',
        issue_number: 7,
        owner: 'owner',
        repo: 'repo',
      });
    });
  });
});
