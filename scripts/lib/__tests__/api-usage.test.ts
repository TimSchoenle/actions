import { describe, expect, it } from 'vitest';

import { normalizeRoute, renderApiUsageLine, renderApiUsageMarkdown, summarizeApiUsage } from '../api-usage.js';

const line = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    t: 1_000,
    pid: 1,
    m: 'GET',
    p: '/repos/o/r',
    s: 200,
    used: 1,
    rem: 4999,
    res: 'core',
    ...overrides,
  });

describe('normalizeRoute', () => {
  it.each([
    ['GET', '/repos/o/r', 'GET /repos/:owner/:repo'],
    ['get', '/repos/o/r/git/ref/heads/test/run-1/x', 'GET /repos/:owner/:repo/git/ref/:ref'],
    ['DELETE', '/repos/o/r/git/refs/tags/v1', 'DELETE /repos/:owner/:repo/git/refs/:ref'],
    ['POST', '/repos/o/r/git/refs', 'POST /repos/:owner/:repo/git/refs'],
    ['GET', '/repos/o/r/pulls/12/reviews', 'GET /repos/:owner/:repo/pulls/:id/reviews'],
    ['PUT', '/repos/o/r/contents/a/b.txt', 'PUT /repos/:owner/:repo/contents/:path'],
    ['GET', '/repos/o/r/compare/main...head', 'GET /repos/:owner/:repo/compare/:basehead'],
    ['GET', `/repos/o/r/git/commits/${'a'.repeat(40)}`, 'GET /repos/:owner/:repo/git/commits/:ref'],
    ['GET', '/repos/o/r/labels', 'GET /repos/:owner/:repo/labels'],
    ['GET', '/rate_limit', 'GET /rate_limit'],
    ['POST', '/app/installations/9/access_tokens', 'POST /app/installations/:id/access_tokens'],
  ])('%s %s', (method, path, expected) => {
    expect(normalizeRoute(method, path)).toBe(expected);
  });
});

describe('summarizeApiUsage', () => {
  it('reports an empty log as a job with no requests', () => {
    expect(summarizeApiUsage('')).toEqual({
      total: 0,
      rateLimited: 0,
      minRemaining: null,
      spanSeconds: 0,
      routes: [],
      malformed: 0,
    });
  });

  it('counts every attempt, aggregates routes and finds the lowest remaining budget', () => {
    const log = [
      line({ t: 1_000, p: '/repos/o/r/git/ref/heads/a', rem: 120 }),
      line({ t: 2_000, p: '/repos/o/r/git/ref/heads/b', rem: 80 }),
      line({ t: 31_000, m: 'POST', p: '/repos/o/r/pulls', rem: 100 }),
      '',
    ].join('\n');

    const summary = summarizeApiUsage(log);

    expect(summary.total).toBe(3);
    expect(summary.minRemaining).toBe(80);
    expect(summary.spanSeconds).toBe(30);
    expect(summary.routes).toEqual([
      { route: 'GET /repos/:owner/:repo/git/ref/:ref', count: 2 },
      { route: 'POST /repos/:owner/:repo/pulls', count: 1 },
    ]);
  });

  it('counts 429s and budget-exhausted 403s as rate limited, but not a permission 403', () => {
    const log = [line({ s: 429, rem: 10 }), line({ s: 403, rem: 0 }), line({ s: 403, rem: 4000 })].join('\n');

    expect(summarizeApiUsage(log).rateLimited).toBe(2);
  });

  it('counts lines it cannot read instead of failing', () => {
    const summary = summarizeApiUsage([line(), '{not json', '{"t":"x"}'].join('\n'));

    expect(summary.total).toBe(1);
    expect(summary.malformed).toBe(2);
  });
});

describe('rendering', () => {
  it('writes one greppable line and a summary section', () => {
    const summary = summarizeApiUsage(line());

    expect(renderApiUsageLine('End-to-end (contents write)', summary)).toBe(
      'github-api-usage job="End-to-end (contents write)" total=1 rate_limited=0 min_remaining=4999',
    );
    expect(renderApiUsageMarkdown('E2E', summary)).toContain('| 1 | `GET /repos/:owner/:repo` |');
  });
});
