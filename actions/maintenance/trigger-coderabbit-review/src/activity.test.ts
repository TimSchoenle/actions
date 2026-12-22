import { describe, expect, it } from 'vitest';

import {
  commandBody,
  duplicateReason,
  markedHead,
  outdatedComments,
  parseCooldown,
  standingRateLimit,
} from './activity.js';

import type { ActivityComment, ActivityReview, ReviewActivity } from './activity.js';

const HEAD = 'a'.repeat(40);
const OLD_HEAD = 'b'.repeat(40);
const ACTOR = 'owner-user';

let nextId = 0;

function comment(overrides: Partial<ActivityComment> = {}): ActivityComment {
  nextId += 1;

  return {
    authorIsBot: false,
    authorLogin: ACTOR,
    body: 'hello',
    createdAt: '2026-11-09T10:00:00Z',
    isMinimized: false,
    nodeId: `IC_${nextId}`,
    ...overrides,
    updatedAt: overrides.updatedAt ?? overrides.createdAt ?? '2026-11-09T10:00:00Z',
  };
}

function request(head: string, createdAt: string, overrides: Partial<ActivityComment> = {}): ActivityComment {
  return comment({ body: commandBody('review', head), createdAt, ...overrides });
}

function reply(summary: string, createdAt: string, overrides: Partial<ActivityComment> = {}): ActivityComment {
  return comment({
    authorIsBot: true,
    authorLogin: 'coderabbitai',
    body: `<!-- This is an auto-generated reply by CodeRabbit -->\n<!-- CodeRabbit review command invocation: v2:abc -->\n<details>\n<summary>${summary}</summary>\n</details>`,
    createdAt,
    ...overrides,
  });
}

function review(overrides: Partial<ActivityReview> = {}): ActivityReview {
  return {
    authorIsBot: true,
    authorLogin: 'coderabbitai',
    body: '**Actionable comments posted: 1**',
    commitSha: HEAD,
    submittedAt: '2026-11-09T09:00:00Z',
    ...overrides,
  };
}

function activity(comments: ActivityComment[] = [], reviews: ActivityReview[] = []): ReviewActivity {
  return { comments, reviews };
}

/** CodeRabbit's reply to a command it turned down on the allowance, as posted on pull request 2415. */
function rateLimitedReply(
  createdAt: string,
  cooldown = '31 minutes',
  overrides: Partial<ActivityComment> = {},
): ActivityComment {
  return reply('Action not completed', createdAt, {
    body:
      '<!-- coderabbit-ai-generated:v1 -->\n\n<!-- This is an auto-generated reply by CodeRabbit -->\n' +
      '<!-- CodeRabbit review command invocation: v2:4e83 -->\n<details>\n<summary>Action not completed</summary>\n' +
      `<dl>\n<dd>\n<br>\n\nReview rate limited. More included reviews will be available in ${cooldown}.\n\n` +
      '> Note: CodeRabbit is an incremental review system and does not re-review already reviewed commits.\n</dd>\n</dl>\n</details>',
    ...overrides,
  });
}

/** CodeRabbit's summary comment while a review is held back, as on pull request 2415. */
function summaryNotice(updatedAt: string, cooldown = '30 minutes'): ActivityComment {
  return comment({
    authorIsBot: true,
    authorLogin: 'coderabbitai',
    body:
      '<!-- coderabbit-ai-generated:v1 -->\n\n<!-- This is an auto-generated comment: summarize by coderabbit.ai -->\n' +
      '<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->\n\n> [!WARNING]\n> ## Review limit reached\n' +
      `> \n> **Next included review available in ${cooldown}.**\n`,
    createdAt: '2026-11-09T09:00:00Z',
    updatedAt,
  });
}

describe('commandBody', () => {
  it('puts the command on the first line and the marker last', () => {
    expect(commandBody('full review', HEAD)).toBe(
      `@coderabbitai full review\n\n<!-- trigger-coderabbit-review head=${HEAD} -->`,
    );
  });

  it('accepts a SHA-256 commit id', () => {
    expect(markedHead(commandBody('review', 'c'.repeat(64)))).toBe('c'.repeat(64));
  });

  it.each(['', 'abc', 'A'.repeat(40), `${HEAD} -->\n@coderabbitai pause`])('refuses the head %j', (head) => {
    expect(() => commandBody('review', head)).toThrow(/not a full commit id/);
  });
});

describe('markedHead', () => {
  it('reads the head from a marked command', () => {
    expect(markedHead(commandBody('review', HEAD))).toBe(HEAD);
  });

  it.each([
    '@coderabbitai review',
    `<!-- trigger-coderabbit-review head=${HEAD} --> and more text`,
    `<!-- trigger-coderabbit-review head=${HEAD.slice(1)} -->`,
  ])('ignores %j', (body) => {
    expect(markedHead(body)).toBeUndefined();
  });
});

describe('duplicateReason', () => {
  it('finds nothing on a pull request without activity', () => {
    expect(duplicateReason(activity(), HEAD, ACTOR)).toBeUndefined();
  });

  it('reports a CodeRabbit review on the head commit', () => {
    expect(duplicateReason(activity([], [review()]), HEAD, ACTOR)).toBe('already-reviewed');
  });

  it.each([
    { description: 'on an older commit', overrides: { commitSha: OLD_HEAD } },
    { description: 'with an empty body, which is a thread reply', overrides: { body: '  ' } },
    { description: 'by a user with the same login', overrides: { authorIsBot: false } },
    { description: 'by another bot', overrides: { authorLogin: 'codecov' } },
  ])('ignores a review $description', ({ overrides }) => {
    expect(duplicateReason(activity([], [review(overrides)]), HEAD, ACTOR)).toBeUndefined();
  });

  it('reports a pending request for the head commit', () => {
    expect(duplicateReason(activity([request(HEAD, '2026-11-09T10:00:00Z')]), HEAD, ACTOR)).toBe('already-requested');
  });

  it('compares the actor case-insensitively', () => {
    expect(duplicateReason(activity([request(HEAD, '2026-11-09T10:00:00Z')]), HEAD, 'Owner-User')).toBe(
      'already-requested',
    );
  });

  it('reports a request CodeRabbit carried out', () => {
    const comments = [request(HEAD, '2026-11-09T10:00:00Z'), reply('Action performed', '2026-11-09T10:00:10Z')];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBe('already-requested');
  });

  it('asks again after CodeRabbit did not complete the request', () => {
    const comments = [request(HEAD, '2026-11-09T10:00:00Z'), reply('Action not completed', '2026-11-09T10:00:10Z')];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBeUndefined();
  });

  it('asks again after a failure reply in the same second as the request', () => {
    const comments = [request(HEAD, '2026-11-09T10:00:00Z'), reply('Action not completed', '2026-11-09T10:00:00Z')];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBeUndefined();
  });

  it('asks again after CodeRabbit rewrote an older reply to a failure', () => {
    const comments = [
      reply('Action not completed', '2026-11-09T09:00:00Z', { updatedAt: '2026-11-09T10:00:30Z' }),
      request(HEAD, '2026-11-09T10:00:00Z'),
    ];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBeUndefined();
  });

  it('counts only failures after the latest request', () => {
    const comments = [
      request(HEAD, '2026-11-09T10:00:00Z'),
      reply('Action not completed', '2026-11-09T10:00:10Z'),
      request(HEAD, '2026-11-09T11:00:00Z'),
    ];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBe('already-requested');
  });

  it.each([
    { description: 'for an older commit', item: request(OLD_HEAD, '2026-11-09T10:00:00Z') },
    { description: 'by someone else', item: request(HEAD, '2026-11-09T10:00:00Z', { authorLogin: 'mallory' }) },
    { description: 'without a marker', item: comment({ body: '@coderabbitai review' }) },
    {
      description: 'by a bot with the actor login',
      item: request(HEAD, '2026-11-09T10:00:00Z', { authorIsBot: true }),
    },
  ])('ignores a request $description', ({ item }) => {
    expect(duplicateReason(activity([item]), HEAD, ACTOR)).toBeUndefined();
  });

  it('asks again after CodeRabbit put a rate-limit notice in its summary comment', () => {
    const state = activity([request(HEAD, '2026-11-09T10:00:00Z'), summaryNotice('2026-11-09T10:00:20Z')]);

    expect(duplicateReason(state, HEAD, ACTOR)).toBeUndefined();
  });

  it('ignores a failure reply that does not come from CodeRabbit', () => {
    const comments = [
      request(HEAD, '2026-11-09T10:00:00Z'),
      reply('Action not completed', '2026-11-09T10:00:10Z', { authorIsBot: false, authorLogin: 'mallory' }),
    ];

    expect(duplicateReason(activity(comments), HEAD, ACTOR)).toBe('already-requested');
  });
});

describe('outdatedComments', () => {
  it('collapses earlier requests of the actor and every CodeRabbit command reply', () => {
    const ownRequest = request(OLD_HEAD, '2026-11-09T10:00:00Z');
    const performed = reply('Action performed', '2026-11-09T10:00:10Z');
    const failed = reply('Action not completed', '2026-11-09T10:00:20Z');

    expect(outdatedComments(activity([ownRequest, performed, failed]), ACTOR)).toEqual([
      ownRequest.nodeId,
      performed.nodeId,
      failed.nodeId,
    ]);
  });

  it.each([
    { description: 'an unmarked comment of the actor', item: comment({ body: '@coderabbitai review' }) },
    {
      description: 'a marked comment by someone else',
      item: request(OLD_HEAD, '2026-11-09T10:00:00Z', { authorLogin: 'mallory' }),
    },
    {
      description: 'a CodeRabbit summary',
      item: comment({ authorIsBot: true, authorLogin: 'coderabbitai', body: 'Walkthrough' }),
    },
    { description: 'a collapsed comment', item: request(OLD_HEAD, '2026-11-09T10:00:00Z', { isMinimized: true }) },
    {
      description: 'a reply-shaped comment by a user',
      item: reply('Action performed', '2026-11-09T10:00:00Z', { authorIsBot: false }),
    },
  ])('keeps $description', ({ item }) => {
    expect(outdatedComments(activity([item]), ACTOR)).toEqual([]);
  });
});

describe('parseCooldown', () => {
  it.each([
    ['31 minutes', 31 * 60_000],
    ['1 minute', 60_000],
    ['30 seconds', 30_000],
    ['1 hour and 5 minutes', 65 * 60_000],
    ['2 hours, 3 minutes and 4 seconds', (2 * 3600 + 3 * 60 + 4) * 1000],
    ['1 day', 86_400_000],
  ])('reads %j', (phrase, expected) => {
    expect(parseCooldown(phrase)).toBe(expected);
  });

  it.each(['', 'a few minutes', 'about 5 minutes', '5 minutes or so', '5 fortnights'])('rejects %j', (phrase) => {
    expect(parseCooldown(phrase)).toBeUndefined();
  });
});

describe('standingRateLimit', () => {
  it('finds nothing without a notice', () => {
    expect(standingRateLimit(activity([reply('Action performed', '2026-11-09T10:00:00Z')]))).toBeUndefined();
  });

  it('reads the cooldown of a rate-limited command reply from its last edit', () => {
    const state = activity([
      rateLimitedReply('2026-11-09T10:00:00Z', '31 minutes', { updatedAt: '2026-11-09T10:00:10Z' }),
    ]);

    expect(standingRateLimit(state)).toEqual({ cooldownMs: 31 * 60_000, noticedAt: '2026-11-09T10:00:10Z' });
  });

  it('reads the cooldown of the summary comment', () => {
    expect(standingRateLimit(activity([summaryNotice('2026-11-09T10:00:00Z')]))).toEqual({
      cooldownMs: 30 * 60_000,
      noticedAt: '2026-11-09T10:00:00Z',
    });
  });

  it('takes the latest notice', () => {
    const state = activity([
      rateLimitedReply('2026-11-09T11:00:00Z', '7 minutes'),
      summaryNotice('2026-11-09T10:00:00Z', '45 minutes'),
    ]);

    expect(standingRateLimit(state)).toEqual({ cooldownMs: 7 * 60_000, noticedAt: '2026-11-09T11:00:00Z' });
  });

  it('reports a notice without a readable cooldown', () => {
    const state = activity([rateLimitedReply('2026-11-09T10:00:00Z', 'a little while')]);

    expect(standingRateLimit(state)).toEqual({ cooldownMs: undefined, noticedAt: '2026-11-09T10:00:00Z' });
  });

  it('is settled by a CodeRabbit review submitted afterwards', () => {
    const state = activity(
      [rateLimitedReply('2026-11-09T10:00:00Z')],
      [review({ submittedAt: '2026-11-09T10:40:00Z' })],
    );

    expect(standingRateLimit(state)).toBeUndefined();
  });

  it('is not settled by an earlier review, an empty one or one of another account', () => {
    const state = activity(
      [rateLimitedReply('2026-11-09T10:00:00Z')],
      [
        review({ submittedAt: '2026-11-09T09:00:00Z' }),
        review({ body: '', submittedAt: '2026-11-09T10:40:00Z' }),
        review({ authorIsBot: false, submittedAt: '2026-11-09T10:40:00Z' }),
      ],
    );

    expect(standingRateLimit(state)).toBeDefined();
  });

  it('is settled by a command CodeRabbit carried out afterwards', () => {
    const state = activity([
      rateLimitedReply('2026-11-09T10:00:00Z'),
      reply('Action performed', '2026-11-09T10:40:00Z'),
    ]);

    expect(standingRateLimit(state)).toBeUndefined();
  });

  it('ignores a look-alike notice from another account', () => {
    const state = activity([rateLimitedReply('2026-11-09T10:00:00Z', '1 minute', { authorIsBot: false })]);

    expect(standingRateLimit(state)).toBeUndefined();
  });
});
