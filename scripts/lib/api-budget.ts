/**
 * Holds an end-to-end group job until the shared GitHub App installation has REST budget left.
 *
 * Every group job's token comes from one installation, whose hourly budget all concurrent Verify
 * runs share. A job that starts on a spent budget fails part-way, after its cases have created
 * scratch state, and its re-run spends budget again. Waiting for the window to reset first costs
 * runner time instead of a failed run. `GET /rate_limit` is not charged against the budget it reports.
 */

/** The REST (`core`) budget as `GET /rate_limit` reports it. */
export interface CoreBudget {
  limit: number;
  remaining: number;
  /** Epoch seconds at which the window resets. */
  reset: number;
}

/** Added to a reset wait to cover clock skew, so the job never wakes a moment before the window reopens. */
const RESET_BUFFER_MS = 5_000;

/** Floor on a wait, so a reset already in the past becomes a short pause rather than a busy loop. */
const MIN_WAIT_MS = 10_000;

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Reads the `core` budget out of a `GET /rate_limit` body.
 *
 * @throws Error when the body has no `resources.core` with integer `limit`, `remaining` and `reset`
 */
export function parseCoreBudget(body: unknown): CoreBudget {
  const core = (body as { resources?: { core?: Record<string, unknown> } } | null)?.resources?.core;
  if (
    core === undefined ||
    !nonNegativeInteger(core['limit']) ||
    !nonNegativeInteger(core['remaining']) ||
    !nonNegativeInteger(core['reset'])
  ) {
    throw new Error('GET /rate_limit returned no readable resources.core.');
  }

  return { limit: core['limit'], remaining: core['remaining'], reset: core['reset'] };
}

/** How long to wait before `budget` has `minRemaining` requests left: 0 when it already has. */
export function budgetWaitMs(budget: CoreBudget, minRemaining: number, nowMs: number): number {
  if (budget.remaining >= minRemaining) {
    return 0;
  }

  return Math.max(MIN_WAIT_MS, budget.reset * 1_000 - nowMs + RESET_BUFFER_MS);
}

export interface WaitForBudgetOptions {
  fetchBudget: () => Promise<CoreBudget>;
  /** The requests the job should find left before it starts. */
  minRemaining: number;
  /** The longest the job may wait in all; past it the job starts anyway, with a warning. */
  maxWaitMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
}

export interface WaitForBudgetResult {
  waitedMs: number;
  /** The budget last read, which may still be short when the wait ran out. */
  budget: CoreBudget;
  /** Whether the job starts with at least `minRemaining` requests left. */
  sufficient: boolean;
}

/**
 * Reads the budget and sleeps until the window resets for as long as fewer than `minRemaining`
 * requests are left, reading it again after each sleep since other runs draw on the same budget.
 * Gives up waiting once another sleep would pass `maxWaitMs`, and reports that rather than failing:
 * a job may still finish on what is left, and a cancelled one would have to start over anyway.
 *
 * @throws whatever `fetchBudget` throws
 */
export async function waitForBudget(options: WaitForBudgetOptions): Promise<WaitForBudgetResult> {
  const { fetchBudget, minRemaining, maxWaitMs, now, sleep, log } = options;
  const start = now();

  for (;;) {
    const budget = await fetchBudget();
    const waitMs = budgetWaitMs(budget, minRemaining, now());
    const waitedMs = now() - start;
    if (waitMs === 0) {
      log(`GitHub API budget: ${budget.remaining}/${budget.limit} left, at least ${minRemaining} needed; starting.`);
      return { waitedMs, budget, sufficient: true };
    }
    if (waitedMs + waitMs > maxWaitMs) {
      return { waitedMs, budget, sufficient: false };
    }
    log(
      `GitHub API budget: ${budget.remaining}/${budget.limit} left, at least ${minRemaining} needed; ` +
        `waiting ${Math.ceil(waitMs / 1_000)}s for the window to reset.`,
    );
    await sleep(waitMs);
  }
}

/**
 * Reads the `core` budget of `token` from `GET {apiUrl}/rate_limit`.
 *
 * @throws Error on a non-2xx response or a body {@link parseCoreBudget} cannot read
 */
export async function fetchCoreBudget(
  token: string,
  apiUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CoreBudget> {
  const response = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/rate_limit`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
  });
  if (!response.ok) {
    throw new Error(`GET /rate_limit answered ${response.status}.`);
  }

  return parseCoreBudget(await response.json());
}

function positiveInteger(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}.`);
  }

  return value;
}

/** Requests a group job should find left when nothing says otherwise: about twice the largest group measured. */
export const DEFAULT_MIN_REMAINING = 1_000;

/** The longest a group job waits when nothing says otherwise: one full hourly window. */
export const DEFAULT_MAX_WAIT_MINUTES = 60;

/**
 * The step: reads `GITHUB_TOKEN`, `MIN_REMAINING`, `MAX_WAIT_MINUTES` and `GITHUB_API_URL` from the
 * environment and waits, logging as it goes. A wait that ran out is logged as a `::warning::` line,
 * so the run shows why the job may fail on the rate limit after all.
 *
 * @throws Error when `GITHUB_TOKEN` is unset or a number is malformed, and whatever reading the budget throws
 */
export async function main(
  env: Readonly<Record<string, string | undefined>>,
  dependencies: Pick<WaitForBudgetOptions, 'now' | 'sleep' | 'log'> & { fetchImpl?: typeof fetch } = {
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (message) => console.log(message),
  },
): Promise<WaitForBudgetResult> {
  const token = env['GITHUB_TOKEN'];
  if (!token) {
    throw new Error('GITHUB_TOKEN is not set; cannot read the GitHub API budget.');
  }
  const minRemaining = positiveInteger('MIN_REMAINING', env['MIN_REMAINING'], DEFAULT_MIN_REMAINING);
  const maxWaitMinutes = positiveInteger('MAX_WAIT_MINUTES', env['MAX_WAIT_MINUTES'], DEFAULT_MAX_WAIT_MINUTES);
  const apiUrl = env['GITHUB_API_URL'] || 'https://api.github.com';

  const result = await waitForBudget({
    fetchBudget: () => fetchCoreBudget(token, apiUrl, dependencies.fetchImpl),
    minRemaining,
    maxWaitMs: maxWaitMinutes * 60_000,
    ...dependencies,
  });
  if (!result.sufficient) {
    dependencies.log(
      `::warning title=GitHub API budget::Only ${result.budget.remaining}/${result.budget.limit} requests left ` +
        `after waiting ${Math.round(result.waitedMs / 60_000)} min, and the next reset is past the ` +
        `${maxWaitMinutes} min limit; starting anyway.`,
    );
  }

  return result;
}
