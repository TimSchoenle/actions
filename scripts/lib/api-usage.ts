import fs from 'node:fs';

/**
 * Reads the request log `packages/e2e/src/api-usage-recorder.mjs` writes and reduces it to the
 * figures that say how much of the shared GitHub App installation budget a job spent.
 */

/** One line of the recorder's log: one HTTP attempt against the REST API. */
export interface ApiUsageEntry {
  /** Epoch milliseconds when the response finished. */
  t: number;
  pid: number;
  /** HTTP method. */
  m: string;
  /** Request path without its query. */
  p: string;
  /** HTTP status. */
  s: number;
  /** `x-ratelimit-used` after this request, when GitHub sent it. */
  used: number | null;
  /** `x-ratelimit-remaining` after this request, when GitHub sent it. */
  rem: number | null;
  /** `x-ratelimit-resource`: `core` for the REST budget this measures. */
  res: string | null;
  /**
   * Who made the request: `harness:<test file>` for the suite's own calls, `action:<directory>` for
   * the action it spawned. Absent in logs written before sources were recorded.
   */
  src?: string | null;
}

export interface RouteCount {
  route: string;
  count: number;
}

export interface SourceCount {
  source: string;
  count: number;
}

/** Requests per route from one source, so a frequent route can be traced to the suite making it. */
export interface SourceRouteCount {
  source: string;
  route: string;
  count: number;
}

/** The source reported for a request the recorder could not attribute. */
const UNKNOWN_SOURCE = 'unknown';

/** Requests and the lowest remaining budget seen for one rate-limit resource (`core`, `graphql`, …). */
export interface ResourceUsage {
  resource: string;
  requests: number;
  /** The lowest `x-ratelimit-remaining` seen for this resource, or `null` when none was sent. */
  minRemaining: number | null;
}

export interface ApiUsageSummary {
  /** Every recorded attempt, retries included: each one is charged against the budget. */
  total: number;
  /**
   * Requests per rate-limit resource, sorted by name. GitHub budgets `core` (REST) and `graphql`
   * separately, so their remaining budgets are never compared with each other.
   */
  resources: ResourceUsage[];
  /** Attempts GitHub refused for rate limiting (403 with no budget left, or 429). */
  rateLimited: number;
  /** The lowest REST (`core`) `x-ratelimit-remaining` seen, or `null` when no response carried it. */
  minRemaining: number | null;
  /** Wall time from the first to the last recorded request, in seconds. */
  spanSeconds: number;
  /** Attempts per normalized route, most frequent first. */
  routes: RouteCount[];
  /** Attempts per source (test file or action), most frequent first. */
  sources: SourceCount[];
  /** Attempts per source and route, most frequent first. */
  sourceRoutes: SourceRouteCount[];
  /** Lines that were not a recorder entry; non-zero means the counts are a lower bound. */
  malformed: number;
}

const FORBIDDEN = 403;
const TOO_MANY_REQUESTS = 429;

/**
 * Path segments after which the rest of the path is an identifier (a ref, a file path, a base and
 * head pair), collapsed so that routes aggregate across the names each case invents.
 */
const TRAILING_IDENTIFIER_AFTER = new Map([
  ['ref', ':ref'],
  ['refs', ':ref'],
  ['contents', ':path'],
  ['branches', ':branch'],
  ['compare', ':basehead'],
  ['tags', ':tag'],
  ['matching-refs', ':ref'],
]);

/**
 * Path segments followed by exactly one identifier segment, after which the endpoint goes on, as in
 * `commits/{sha}/pulls`: only that segment is collapsed.
 */
const SINGLE_IDENTIFIER_AFTER = new Map([
  ['commits', ':ref'],
  ['labels', ':name'],
]);

/** Top-level segments followed by one identifier, as in `users/{login}`. */
const LEADING_IDENTIFIER_AFTER = new Map([['users', ':user']]);

const NUMERIC = /^\d+$/;
const OBJECT_ID = /^[\da-f]{40}$/i;

/**
 * Collapses the identifiers in a REST path so requests to the same endpoint share one key:
 * `/repos/o/r/git/ref/heads/test/x` becomes `/repos/:owner/:repo/git/ref/:ref`.
 */
export function normalizeRoute(method: string, rawPath: string): string {
  const segments = rawPath.split('/').filter((segment) => segment.length > 0);
  const out = normalizePrefix(segments);

  for (let index = out.length; index < segments.length; index++) {
    const segment = segments[index];
    const hasNext = index > 0 && index + 1 < segments.length;
    const single = SINGLE_IDENTIFIER_AFTER.get(segment);
    if (single !== undefined && hasNext) {
      out.push(segment, single);
      index += 1;
      continue;
    }
    const trailing = TRAILING_IDENTIFIER_AFTER.get(segment);
    if (trailing !== undefined && hasNext) {
      out.push(segment, trailing);
      break;
    }
    out.push(NUMERIC.test(segment) || OBJECT_ID.test(segment) ? ':id' : segment);
  }

  return `${method.toUpperCase()} /${out.join('/')}`;
}

/** The normalized form of a path's owner prefix (`repos/{owner}/{repo}`, `users/{login}`), if it has one. */
function normalizePrefix(segments: readonly string[]): string[] {
  const [first] = segments;
  if (first === 'repos' && segments.length >= 3) {
    return ['repos', ':owner', ':repo'];
  }
  const leading = first === undefined ? undefined : LEADING_IDENTIFIER_AFTER.get(first);

  return leading !== undefined && segments.length >= 2 ? [first, leading] : [];
}

function entrySource(entry: ApiUsageEntry): string {
  return typeof entry.src === 'string' && entry.src !== '' ? entry.src : UNKNOWN_SOURCE;
}

function isEntry(value: unknown): value is ApiUsageEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;

  return (
    typeof entry['t'] === 'number' &&
    typeof entry['m'] === 'string' &&
    typeof entry['p'] === 'string' &&
    typeof entry['s'] === 'number'
  );
}

function isRateLimited(entry: ApiUsageEntry): boolean {
  return entry.s === TOO_MANY_REQUESTS || (entry.s === FORBIDDEN && entry.rem === 0);
}

/** Summarizes the recorder's log text. An empty log is a valid summary of a job with no requests. */
export function summarizeApiUsage(log: string): ApiUsageSummary {
  const entries: ApiUsageEntry[] = [];
  let malformed = 0;

  for (const line of log.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      malformed++;
      continue;
    }
    if (isEntry(parsed)) {
      entries.push(parsed);
    } else {
      malformed++;
    }
  }

  const counts = new Map<string, number>();
  const sources = new Map<string, number>();
  const sourceRoutes = new Map<string, SourceRouteCount>();
  const resources = new Map<string, ResourceUsage>();
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;

  for (const entry of entries) {
    const route = normalizeRoute(entry.m, entry.p);
    counts.set(route, (counts.get(route) ?? 0) + 1);
    const source = entrySource(entry);
    sources.set(source, (sources.get(source) ?? 0) + 1);
    const pairKey = JSON.stringify([source, route]);
    const pair = sourceRoutes.get(pairKey) ?? { source, route, count: 0 };
    pair.count++;
    sourceRoutes.set(pairKey, pair);
    // A response without the header (an upload host, an error page) is charged to `core`, the
    // budget a REST call draws on.
    const name = entry.res ?? 'core';
    const usage = resources.get(name) ?? { resource: name, requests: 0, minRemaining: null };
    usage.requests++;
    if (typeof entry.rem === 'number' && (usage.minRemaining === null || entry.rem < usage.minRemaining)) {
      usage.minRemaining = entry.rem;
    }
    resources.set(name, usage);
    first = Math.min(first, entry.t);
    last = Math.max(last, entry.t);
  }

  return {
    total: entries.length,
    resources: [...resources.values()].sort((a, b) => a.resource.localeCompare(b.resource)),
    rateLimited: entries.filter((entry) => isRateLimited(entry)).length,
    minRemaining: resources.get('core')?.minRemaining ?? null,
    spanSeconds: entries.length === 0 ? 0 : Math.round((last - first) / 1000),
    routes: [...counts.entries()]
      .map(([route, count]) => ({ route, count }))
      .sort((a, b) => b.count - a.count || a.route.localeCompare(b.route)),
    sources: [...sources.entries()]
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source)),
    sourceRoutes: [...sourceRoutes.values()].sort(
      (a, b) => b.count - a.count || a.source.localeCompare(b.source) || a.route.localeCompare(b.route),
    ),
    malformed,
  };
}

/** How many routes the step summary lists before it stops being readable. */
const SUMMARY_ROUTE_LIMIT = 15;

/** The job's step summary section, as Markdown. */
export function renderApiUsageMarkdown(title: string, summary: ApiUsageSummary): string {
  const lines = [
    `### GitHub API usage: ${title}`,
    '',
    `- Requests: **${summary.total}** over ${summary.spanSeconds}s`,
    `- Rate limited: ${summary.rateLimited}`,
    ...summary.resources.map(
      (usage) =>
        `- \`${usage.resource}\`: ${usage.requests} requests, lowest remaining budget seen ${usage.minRemaining ?? 'n/a'}`,
    ),
  ];
  if (summary.malformed > 0) {
    lines.push(`- Unreadable log lines: ${summary.malformed} (the counts are a lower bound)`);
  }
  if (summary.routes.length > 0) {
    lines.push('', '| Requests | Route |', '| ---: | --- |');
    for (const { route, count } of summary.routes.slice(0, SUMMARY_ROUTE_LIMIT)) {
      lines.push(`| ${count} | \`${route}\` |`);
    }
    if (summary.routes.length > SUMMARY_ROUTE_LIMIT) {
      lines.push(`| … | ${summary.routes.length - SUMMARY_ROUTE_LIMIT} more routes |`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * One greppable log line per job, so a whole run can be totalled from its job logs:
 * `github-api-usage job="…" total=… rate_limited=… min_remaining=…`, where `min_remaining` is the REST
 * (`core`) budget and any other resource is appended as `<resource>=<requests>`.
 */
export function renderApiUsageLine(title: string, summary: ApiUsageSummary): string {
  return (
    `github-api-usage job=${JSON.stringify(title)} total=${summary.total} rate_limited=${summary.rateLimited} ` +
    `min_remaining=${summary.minRemaining ?? 'n/a'}` +
    summary.resources
      .filter((usage) => usage.resource !== 'core')
      .map((usage) => ` ${usage.resource}=${usage.requests}`)
      .join('')
  );
}

/**
 * The most frequent routes as greppable log lines, `github-api-usage-route job="…" count=… route="…"`,
 * capped like the summary table. The step summary is not readable through the REST API, so the log
 * is the only place a run's routes can be collected from afterwards.
 */
export function renderApiUsageRouteLines(title: string, summary: ApiUsageSummary): string[] {
  return summary.routes
    .slice(0, SUMMARY_ROUTE_LIMIT)
    .map(
      ({ route, count }) =>
        `github-api-usage-route job=${JSON.stringify(title)} count=${count} route=${JSON.stringify(route)}`,
    );
}

/** How many source and source-route lines a job's log carries. */
const SOURCE_LINE_LIMIT = 25;

/**
 * Who made the requests, as greppable log lines: `github-api-usage-source job="…" count=… source="…"`
 * per source, then `github-api-usage-source-route job="…" count=… source="…" route="…"` for the most
 * frequent pairs, so a costly route can be traced to the suite or action behind it.
 */
export function renderApiUsageSourceLines(title: string, summary: ApiUsageSummary): string[] {
  const job = JSON.stringify(title);

  return [
    ...summary.sources
      .slice(0, SOURCE_LINE_LIMIT)
      .map(({ source, count }) => `github-api-usage-source job=${job} count=${count} source=${JSON.stringify(source)}`),
    ...summary.sourceRoutes
      .slice(0, SOURCE_LINE_LIMIT)
      .map(
        ({ source, route, count }) =>
          `github-api-usage-source-route job=${job} count=${count} source=${JSON.stringify(source)} route=${JSON.stringify(route)}`,
      ),
  ];
}

/**
 * Reports one job's usage from the environment the verify workflow sets: `GITHUB_API_USAGE_LOG` (the
 * recorder's file), `API_USAGE_JOB` (the job title) and the runner's `GITHUB_STEP_SUMMARY`. Returns
 * the log lines to print: the totals line, one line per frequent route, then the source lines.
 *
 * A missing log file means the job made no recorded request and is reported as zero, not as an error:
 * the step runs after failed cases too, and must not turn a test failure into a second one.
 *
 * @throws Error when `GITHUB_API_USAGE_LOG` is unset, which is a workflow misconfiguration.
 */
export function reportApiUsage(env: Readonly<Record<string, string | undefined>>): string {
  const logFile = env['GITHUB_API_USAGE_LOG'];
  if (!logFile) {
    throw new Error('GITHUB_API_USAGE_LOG is not set; nothing to report.');
  }
  const title = env['API_USAGE_JOB'] || 'job';
  const summary = summarizeApiUsage(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '');

  const stepSummary = env['GITHUB_STEP_SUMMARY'];
  if (stepSummary) {
    fs.appendFileSync(stepSummary, renderApiUsageMarkdown(title, summary), 'utf8');
  }

  return [
    renderApiUsageLine(title, summary),
    ...renderApiUsageRouteLines(title, summary),
    ...renderApiUsageSourceLines(title, summary),
  ].join('\n');
}
