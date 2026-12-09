import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  normalizeRoute,
  renderApiUsageLine,
  renderApiUsageMarkdown,
  renderApiUsageRouteLines,
  renderApiUsageSourceLines,
  reportApiUsage,
  summarizeApiUsage,
} from '../api-usage.js';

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

describe('sources', () => {
  it('attributes requests to the harness file or the action that made them', () => {
    const log = [
      line({ p: '/repos/o/r/git/ref/heads/a', src: 'harness:actions/x/e2e/x.e2e.test.ts' }),
      line({ p: '/repos/o/r/git/ref/heads/b', src: 'harness:actions/x/e2e/x.e2e.test.ts' }),
      line({ m: 'POST', p: '/repos/o/r/git/refs', src: 'action:actions/x' }),
      line({ p: '/repos/o/r', src: null }),
    ].join('\n');

    const summary = summarizeApiUsage(log);

    expect(summary.sources).toEqual([
      { source: 'harness:actions/x/e2e/x.e2e.test.ts', count: 2 },
      { source: 'action:actions/x', count: 1 },
      { source: 'unknown', count: 1 },
    ]);
    expect(summary.sourceRoutes[0]).toEqual({
      source: 'harness:actions/x/e2e/x.e2e.test.ts',
      route: 'GET /repos/:owner/:repo/git/ref/:ref',
      count: 2,
    });
    expect(renderApiUsageSourceLines('E2E', summary)).toEqual([
      'github-api-usage-source job="E2E" count=2 source="harness:actions/x/e2e/x.e2e.test.ts"',
      'github-api-usage-source job="E2E" count=1 source="action:actions/x"',
      'github-api-usage-source job="E2E" count=1 source="unknown"',
      'github-api-usage-source-route job="E2E" count=2 source="harness:actions/x/e2e/x.e2e.test.ts" route="GET /repos/:owner/:repo/git/ref/:ref"',
      'github-api-usage-source-route job="E2E" count=1 source="action:actions/x" route="POST /repos/:owner/:repo/git/refs"',
      'github-api-usage-source-route job="E2E" count=1 source="unknown" route="GET /repos/:owner/:repo"',
    ]);
  });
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
    ['GET', `/repos/o/r/commits/${'b'.repeat(40)}/pulls`, 'GET /repos/:owner/:repo/commits/:ref/pulls'],
    ['DELETE', '/repos/o/r/labels/bug', 'DELETE /repos/:owner/:repo/labels/:name'],
    ['GET', '/rate_limit', 'GET /rate_limit'],
    ['POST', '/app/installations/9/access_tokens', 'POST /app/installations/:id/access_tokens'],
    ['GET', '/users/actions-test-bot%5Bbot%5D', 'GET /users/:user'],
    ['GET', '/users/octocat/installation', 'GET /users/:user/installation'],
    ['GET', '/users', 'GET /users'],
    ['GET', '/repos/o/r/git/matching-refs/tags%2Ftest%2Fx', 'GET /repos/:owner/:repo/git/matching-refs/:ref'],
  ])('%s %s', (method, path, expected) => {
    expect(normalizeRoute(method, path)).toBe(expected);
  });
});

describe('summarizeApiUsage', () => {
  it('reports an empty log as a job with no requests', () => {
    expect(summarizeApiUsage('')).toEqual({
      total: 0,
      resources: [],
      rateLimited: 0,
      minRemaining: null,
      spanSeconds: 0,
      routes: [],
      sources: [],
      sourceRoutes: [],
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

  it('keeps the GraphQL budget apart from the REST one', () => {
    const log = [line({ rem: 4500 }), line({ m: 'POST', p: '/graphql', res: 'graphql', rem: 100 })].join('\n');

    const summary = summarizeApiUsage(log);

    expect(summary.minRemaining).toBe(4500);
    expect(summary.resources).toEqual([
      { resource: 'core', requests: 1, minRemaining: 4500 },
      { resource: 'graphql', requests: 1, minRemaining: 100 },
    ]);
    expect(renderApiUsageLine('E2E', summary)).toBe(
      'github-api-usage job="E2E" total=2 rate_limited=0 min_remaining=4500 graphql=1',
    );
  });

  it('charges a response without a resource header to core', () => {
    expect(summarizeApiUsage(line({ res: null, rem: null })).resources).toEqual([
      { resource: 'core', requests: 1, minRemaining: null },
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

describe('renderApiUsageMarkdown', () => {
  it('lists the top routes, says how many it left out and flags unreadable lines', () => {
    const log = [
      ...Array.from({ length: 17 }, (_, index) => line({ p: `/route-${String(index).padStart(2, '0')}` })),
      'garbage',
    ].join('\n');

    const markdown = renderApiUsageMarkdown('E2E', summarizeApiUsage(log));

    expect(markdown).toContain('| … | 2 more routes |');
    expect(markdown).toContain('Unreadable log lines: 1');
  });

  it('says n/a when no response carried the remaining budget', () => {
    const summary = summarizeApiUsage(line({ rem: null }));

    expect(renderApiUsageMarkdown('E2E', summary)).toContain('lowest remaining budget seen n/a');
    expect(renderApiUsageLine('E2E', summary)).toContain('min_remaining=n/a');
  });
});

describe('renderApiUsageRouteLines', () => {
  it('logs the most frequent routes first, capped like the summary table', () => {
    const log = [
      ...Array.from({ length: 17 }, (_, index) => line({ p: `/route-${String(index).padStart(2, '0')}` })),
      line({ m: 'POST', p: '/route-16' }),
      line({ m: 'POST', p: '/route-16' }),
    ].join('\n');

    const lines = renderApiUsageRouteLines('E2E', summarizeApiUsage(log));

    expect(lines).toHaveLength(15);
    expect(lines[0]).toBe('github-api-usage-route job="E2E" count=2 route="POST /route-16"');
  });

  it('logs nothing for a job without requests', () => {
    expect(renderApiUsageRouteLines('E2E', summarizeApiUsage(''))).toEqual([]);
  });
});

describe('reportApiUsage', () => {
  const scratch = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'api-usage-'));

  it('reads the log, appends to the step summary and returns the totals and route lines', () => {
    const directory = scratch();
    const log = path.join(directory, 'usage.jsonl');
    const stepSummary = path.join(directory, 'summary.md');
    fs.writeFileSync(log, `${line()}\n${line({ s: 429 })}\n`);

    const result = reportApiUsage({
      GITHUB_API_USAGE_LOG: log,
      API_USAGE_JOB: 'E2E',
      GITHUB_STEP_SUMMARY: stepSummary,
    });

    expect(result).toBe(
      [
        'github-api-usage job="E2E" total=2 rate_limited=1 min_remaining=4999',
        'github-api-usage-route job="E2E" count=2 route="GET /repos/:owner/:repo"',
        'github-api-usage-source job="E2E" count=2 source="unknown"',
        'github-api-usage-source-route job="E2E" count=2 source="unknown" route="GET /repos/:owner/:repo"',
      ].join('\n'),
    );
    expect(fs.readFileSync(stepSummary, 'utf8')).toContain('### GitHub API usage: E2E');
  });

  it('reports a missing log as a job with no requests', () => {
    const result = reportApiUsage({ GITHUB_API_USAGE_LOG: path.join(scratch(), 'absent.jsonl') });

    expect(result).toBe('github-api-usage job="job" total=0 rate_limited=0 min_remaining=n/a');
  });

  it('refuses to run without a log path', () => {
    expect(() => reportApiUsage({})).toThrow('GITHUB_API_USAGE_LOG is not set');
  });
});
