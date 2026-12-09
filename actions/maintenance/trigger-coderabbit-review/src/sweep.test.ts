import { describe, expect, it, vi } from 'vitest';

import { COOLDOWN_GRACE_MS, sweepRateLimited } from './sweep.js';

import type { ActivityComment, ReviewActivity } from './activity.js';
import type { ListedPullRequest, TokenIdentity, TriggerApi } from './github-api.js';
import type { SweepOptions } from './sweep.js';

const HEAD = 'a'.repeat(40);
const NOTICED_AT = '2026-11-09T10:00:00Z';
const COOLDOWN_MS = 31 * 60_000;
/** The first moment a notice at {@link NOTICED_AT} naming 31 minutes may be retried. */
const DUE = Date.parse(NOTICED_AT) + COOLDOWN_MS + COOLDOWN_GRACE_MS;

const options: SweepOptions = {
  baseBranch: 'main',
  collapseOutdated: true,
  command: 'review',
  maxRetries: 1,
  now: DUE,
  rejectForks: true,
  repository: { owner: 'owner', repo: 'repo' },
  requiredWorkflows: [],
  skipAuthors: new Set(),
  skipBots: true,
  skipDrafts: true,
  skipDuplicates: true,
  stacked: false,
};

function listed(number: number, overrides: Partial<ListedPullRequest> = {}): ListedPullRequest {
  return {
    authorLogin: 'alice',
    authorType: 'User',
    baseRef: 'main',
    baseRepoFullName: 'owner/repo',
    draft: false,
    headRepoFullName: 'owner/repo',
    headRef: `feature-${number}`,
    headSha: HEAD,
    number,
    state: 'open',
    ...overrides,
  };
}

function rateLimited(updatedAt: string, cooldown = '31 minutes'): ActivityComment {
  return {
    authorIsBot: true,
    authorLogin: 'coderabbitai',
    body:
      '<!-- CodeRabbit review command invocation: v2:abc -->\n<details>\n<summary>Action not completed</summary>\n' +
      `Review rate limited. More included reviews will be available in ${cooldown}.\n</details>`,
    createdAt: updatedAt,
    isMinimized: false,
    nodeId: `IC_${updatedAt}`,
    updatedAt,
  };
}

function fakeApi(
  pullRequests: ListedPullRequest[],
  activities: Record<number, ReviewActivity>,
  identity: TokenIdentity | null = { login: 'owner-user', type: 'User' },
): TriggerApi {
  return {
    getDefaultBranch: vi.fn(async () => 'trunk'),
    getPullRequest: vi.fn(async () => {
      throw new Error('the sweep must not read pull requests one by one');
    }),
    getReviewActivity: vi.fn(async ({ number }) => activities[number] ?? { comments: [], reviews: [] }),
    getTokenIdentity: vi.fn(async () => identity ?? undefined),
    listOpenPullRequests: vi.fn(async () => pullRequests),
    hasSuccessfulWorkflowRun: vi.fn(async () => true),
    minimizeComment: vi.fn(async () => undefined),
    postComment: vi.fn(async ({ number }) => ({
      id: number,
      url: `https://github.com/owner/repo/pull/${number}#issuecomment-${number}`,
    })),
  };
}

describe('sweepRateLimited', () => {
  it('asks again once the cooldown and the grace period have passed, and collapses the failed reply', async () => {
    const api = fakeApi([listed(7)], { 7: { comments: [rateLimited(NOTICED_AT)], reviews: [] } });

    const result = await sweepRateLimited(api, options);

    expect(result.entries).toEqual([
      {
        collapse: { collapsed: 1, failures: [] },
        comment: { id: 7, url: 'https://github.com/owner/repo/pull/7#issuecomment-7' },
        number: 7,
        reason: 'rate-limited',
        retried: true,
      },
    ]);
    expect(api.postComment).toHaveBeenCalledWith(
      { number: 7, owner: 'owner', repo: 'repo' },
      `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${HEAD} -->`,
    );
    expect(api.minimizeComment).toHaveBeenCalledWith(`IC_${NOTICED_AT}`);
    expect(api.listOpenPullRequests).toHaveBeenCalledWith(options.repository, 'main');
  });

  it('waits while the cooldown runs, reporting when it ends', async () => {
    const api = fakeApi([listed(7)], { 7: { comments: [rateLimited(NOTICED_AT)], reviews: [] } });

    const result = await sweepRateLimited(api, { ...options, now: DUE - 1 });

    expect(result.entries).toEqual([
      { availableAt: new Date(DUE).toISOString(), number: 7, retried: false, skipReason: 'cooling-down' },
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('leaves alone a pull request without a notice, and one whose cooldown it cannot read', async () => {
    const api = fakeApi([listed(7), listed(8)], {
      8: { comments: [rateLimited(NOTICED_AT, 'a little while')], reviews: [] },
    });

    const result = await sweepRateLimited(api, options);

    expect(result.entries).toEqual([
      { number: 7, retried: false, skipReason: 'not-rate-limited' },
      { number: 8, retried: false, skipReason: 'unknown-cooldown' },
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('asks on at most max_retries pull requests, those whose cooldown ended first', async () => {
    const api = fakeApi([listed(7), listed(8), listed(9)], {
      7: { comments: [rateLimited('2026-11-09T09:50:00Z')], reviews: [] },
      8: { comments: [rateLimited('2026-11-09T09:40:00Z')], reviews: [] },
      9: { comments: [rateLimited(NOTICED_AT)], reviews: [] },
    });

    const result = await sweepRateLimited(api, { ...options, maxRetries: 2 });

    expect(result.entries.map((entry) => [entry.number, entry.retried ? 'retried' : entry.skipReason])).toEqual([
      [7, 'retried'],
      [8, 'retried'],
      [9, 'retry-limit'],
    ]);
  });

  it('applies the skip rules from the list without reading comments', async () => {
    const api = fakeApi(
      [
        listed(1, { draft: true }),
        listed(2, { authorType: 'Bot' }),
        listed(3, { headRepoFullName: 'fork/repo' }),
        listed(4, { authorLogin: 'Mallory' }),
      ],
      {},
    );

    const result = await sweepRateLimited(api, { ...options, skipAuthors: new Set(['mallory']) });

    expect(result.entries.map((entry) => (entry.retried ? 'retried' : entry.skipReason))).toEqual([
      'draft',
      'bot-author',
      'fork',
      'skipped-author',
    ]);
    expect(api.getReviewActivity).not.toHaveBeenCalled();
  });

  it('skips an incomplete entry and still retries the others', async () => {
    const api = fakeApi([{ incomplete: true, number: 6 }, listed(7)], {
      7: { comments: [rateLimited(NOTICED_AT)], reviews: [] },
    });

    const result = await sweepRateLimited(api, options);

    expect(result.entries.map((entry) => [entry.number, entry.retried ? 'retried' : entry.skipReason])).toEqual([
      [6, 'incomplete-data'],
      [7, 'retried'],
    ]);
    expect(api.getReviewActivity).toHaveBeenCalledTimes(1);
  });

  it('skips a pull request whose retry is still pending', async () => {
    const request: ActivityComment = {
      authorIsBot: false,
      authorLogin: 'owner-user',
      body: `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${HEAD} -->`,
      createdAt: '2026-11-09T10:40:00Z',
      isMinimized: false,
      nodeId: 'IC_request',
      updatedAt: '2026-11-09T10:40:00Z',
    };
    const api = fakeApi([listed(7)], { 7: { comments: [rateLimited(NOTICED_AT), request], reviews: [] } });

    const result = await sweepRateLimited(api, options);

    expect(result.entries).toEqual([{ number: 7, retried: false, skipReason: 'already-requested' }]);
  });

  it('asks again on a pending request when skip_duplicates is off', async () => {
    const request: ActivityComment = {
      authorIsBot: false,
      authorLogin: 'owner-user',
      body: `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${HEAD} -->`,
      createdAt: '2026-11-09T09:00:00Z',
      isMinimized: false,
      nodeId: 'IC_request',
      updatedAt: '2026-11-09T09:00:00Z',
    };
    const api = fakeApi([listed(7)], { 7: { comments: [request, rateLimited(NOTICED_AT)], reviews: [] } });

    const result = await sweepRateLimited(api, { ...options, skipDuplicates: false });

    expect(result.entries[0]?.retried).toBe(true);
  });

  it('uses the default branch when no base branch is given', async () => {
    const api = fakeApi([], {});

    const result = await sweepRateLimited(api, { ...options, baseBranch: '' });

    expect(result.baseBranch).toBe('trunk');
    expect(api.listOpenPullRequests).toHaveBeenCalledWith(options.repository, 'trunk');
  });

  it('refuses a token that is not a user token before listing anything', async () => {
    const api = fakeApi([listed(7)], {}, null);

    await expect(sweepRateLimited(api, options)).rejects.toThrow(/CodeRabbit ignores commands/);
    expect(api.listOpenPullRequests).not.toHaveBeenCalled();
  });

  it('stops when the comments of a pull request cannot be read', async () => {
    const api = fakeApi([listed(7)], {});
    vi.mocked(api.getReviewActivity).mockRejectedValue(new Error('GraphQL down'));

    await expect(sweepRateLimited(api, options)).rejects.toThrow('GraphQL down');
    expect(api.postComment).not.toHaveBeenCalled();
  });
});

describe('sweepRateLimited with stacked pull requests', () => {
  const stacked: SweepOptions = { ...options, stacked: true };
  /** #1 into main, #2 on #1, #3 on #2; each on its own head. */
  const stack = (): ListedPullRequest[] => [
    listed(1, { headRef: 'feat-a', headSha: '1'.repeat(40) }),
    listed(2, { baseRef: 'feat-a', headRef: 'feat-b', headSha: '2'.repeat(40) }),
    listed(3, { baseRef: 'feat-b', headRef: 'feat-c', headSha: '3'.repeat(40) }),
  ];

  function reviewedOn(headSha: string): ReviewActivity {
    return {
      comments: [],
      reviews: [
        { authorIsBot: true, authorLogin: 'coderabbitai', body: 'Review', commitSha: headSha, submittedAt: NOTICED_AT },
      ],
    };
  }

  function summary(entries: Awaited<ReturnType<typeof sweepRateLimited>>['entries']) {
    return entries.map((entry) => [
      entry.number,
      entry.retried ? entry.reason : entry.skipReason,
      ...(entry.retried || entry.waitingFor === undefined ? [] : [entry.waitingFor]),
    ]);
  }

  it('lists every open pull request and asks for the child of a reviewed parent first', async () => {
    const api = fakeApi(stack(), { 1: reviewedOn('1'.repeat(40)) });

    const result = await sweepRateLimited(api, stacked);

    expect(summary(result.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'stacked'],
      [3, 'parent-pending', 2],
    ]);
    expect(api.listOpenPullRequests).toHaveBeenCalledWith(options.repository, undefined);
    expect(api.postComment).toHaveBeenCalledWith(
      { number: 2, owner: 'owner', repo: 'repo' },
      `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'2'.repeat(40)} -->`,
    );
    // #1 is read once for its own entry and as the parent of #2, then again right before posting on #2.
    expect(api.getReviewActivity).toHaveBeenCalledTimes(4);
  });

  it('reads the parent again right before posting and holds back when it moved', async () => {
    const api = fakeApi(stack().slice(0, 2), { 1: reviewedOn('1'.repeat(40)) });
    vi.mocked(api.getReviewActivity)
      .mockResolvedValueOnce(reviewedOn('1'.repeat(40)))
      .mockResolvedValueOnce({ comments: [], reviews: [] })
      .mockResolvedValueOnce({ ...reviewedOn('1'.repeat(40)), headSha: 'f'.repeat(40) });

    const result = await sweepRateLimited(api, stacked);

    expect(summary(result.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'parent-pending', 1],
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('asks for nothing above an unreviewed parent', async () => {
    const api = fakeApi(stack(), {});

    const result = await sweepRateLimited(api, stacked);

    expect(summary(result.entries)).toEqual([
      [1, 'not-rate-limited'],
      [2, 'parent-pending', 1],
      [3, 'parent-pending', 1],
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('retries the lower pull request first when the budget allows one', async () => {
    const pulls = stack();
    const api = fakeApi(pulls, {
      1: { comments: [rateLimited(NOTICED_AT)], reviews: [] },
      2: { comments: [rateLimited('2026-11-09T09:00:00Z')], reviews: [] },
    });

    const result = await sweepRateLimited(api, stacked);

    // #2 cooled down earlier, but its parent is not reviewed yet.
    expect(summary(result.entries)).toEqual([
      [1, 'rate-limited'],
      [2, 'parent-pending', 1],
      [3, 'parent-pending', 1],
    ]);
  });

  it('orders by stack depth before the cooldown across stacks', async () => {
    const api = fakeApi(
      [
        listed(1, { headRef: 'feat-a', headSha: '1'.repeat(40) }),
        listed(2, { baseRef: 'feat-a', headRef: 'feat-b', headSha: '2'.repeat(40) }),
        listed(9, { headRef: 'other', headSha: '9'.repeat(40) }),
      ],
      {
        1: reviewedOn('1'.repeat(40)),
        2: { comments: [rateLimited('2026-11-09T09:00:00Z')], reviews: [] },
        9: { comments: [rateLimited(NOTICED_AT)], reviews: [] },
      },
    );

    const result = await sweepRateLimited(api, stacked);

    expect(summary(result.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'retry-limit'],
      [9, 'rate-limited'],
    ]);
  });

  it('does not ask again on a stacked pull request already asked about, even without skip_duplicates', async () => {
    const request: ActivityComment = {
      authorIsBot: false,
      authorLogin: 'owner-user',
      body: `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'2'.repeat(40)} -->`,
      createdAt: '2026-11-09T10:40:00Z',
      isMinimized: false,
      nodeId: 'IC_request',
      updatedAt: '2026-11-09T10:40:00Z',
    };
    const api = fakeApi(stack().slice(0, 2), {
      1: reviewedOn('1'.repeat(40)),
      2: { comments: [request], reviews: [] },
    });

    const result = await sweepRateLimited(api, { ...stacked, skipDuplicates: false });

    expect(summary(result.entries)).toEqual([
      [1, 'not-rate-limited'],
      [2, 'already-requested'],
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('does not post a first request again after CodeRabbit refused it for another reason', async () => {
    const request: ActivityComment = {
      authorIsBot: false,
      authorLogin: 'owner-user',
      body: `@coderabbitai review\n\n<!-- trigger-coderabbit-review head=${'2'.repeat(40)} -->`,
      createdAt: '2026-11-09T10:40:00Z',
      isMinimized: false,
      nodeId: 'IC_request',
      updatedAt: '2026-11-09T10:40:00Z',
    };
    const refused: ActivityComment = {
      authorIsBot: true,
      authorLogin: 'coderabbitai',
      body: '<!-- CodeRabbit review command invocation: v2:abc -->\n<summary>Action not completed</summary>\nPaused.',
      createdAt: '2026-11-09T10:41:00Z',
      isMinimized: false,
      nodeId: 'IC_refused',
      updatedAt: '2026-11-09T10:41:00Z',
    };
    const api = fakeApi(stack().slice(0, 2), {
      1: reviewedOn('1'.repeat(40)),
      2: { comments: [request, refused], reviews: [] },
    });

    const result = await sweepRateLimited(api, stacked);

    expect(summary(result.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'already-requested'],
    ]);
    expect(api.postComment).not.toHaveBeenCalled();
  });

  it('asks for a stacked first review only once a required workflow succeeded on its head', async () => {
    const api = fakeApi(stack().slice(0, 2), { 1: reviewedOn('1'.repeat(40)) });
    vi.mocked(api.hasSuccessfulWorkflowRun).mockResolvedValue(false);

    const pending = await sweepRateLimited(api, { ...stacked, requiredWorkflows: ['Generate'] });

    expect(summary(pending.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'workflow-pending'],
    ]);
    expect(api.hasSuccessfulWorkflowRun).toHaveBeenCalledWith(options.repository, '2'.repeat(40), ['Generate']);
    expect(api.postComment).not.toHaveBeenCalled();

    vi.mocked(api.hasSuccessfulWorkflowRun).mockResolvedValue(true);

    const done = await sweepRateLimited(api, { ...stacked, requiredWorkflows: ['Generate'] });

    expect(summary(done.entries)).toEqual([
      [1, 'already-reviewed'],
      [2, 'stacked'],
    ]);
  });

  it('does not look at workflow runs without required workflows, nor for a rate-limited retry', async () => {
    const api = fakeApi(stack().slice(0, 2), {
      1: { comments: [rateLimited(NOTICED_AT)], reviews: [] },
    });

    const withoutGate = await sweepRateLimited(api, stacked);
    const withGate = await sweepRateLimited(api, { ...stacked, requiredWorkflows: ['Generate'] });

    expect(summary(withoutGate.entries)).toEqual([
      [1, 'rate-limited'],
      [2, 'parent-pending', 1],
    ]);
    expect(summary(withGate.entries)).toEqual(summary(withoutGate.entries));
    expect(api.hasSuccessfulWorkflowRun).not.toHaveBeenCalled();
  });

  it('leaves out pull requests into unrelated branches', async () => {
    const api = fakeApi([listed(1, { headRef: 'feat-a' }), listed(4, { baseRef: 'release', headRef: 'x' })], {});

    const result = await sweepRateLimited(api, stacked);

    expect(result.entries.map((entry) => entry.number)).toEqual([1]);
  });
});
