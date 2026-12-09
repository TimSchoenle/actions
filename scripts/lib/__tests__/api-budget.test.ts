import { describe, expect, it } from 'vitest';

import { budgetWaitMs, fetchCoreBudget, main, parseCoreBudget, waitForBudget } from '../api-budget.js';

import type { CoreBudget } from '../api-budget.js';

const NOW = 1_800_000_000_000;
const budget = (remaining: number, resetInSeconds = 600): CoreBudget => ({
  limit: 5_000,
  remaining,
  reset: NOW / 1_000 + resetInSeconds,
});

/** A clock that only moves when the code under test sleeps. */
function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void>; slept: number[] } {
  let time = NOW;
  const slept: number[] = [];

  return {
    now: () => time,
    sleep: (ms) => {
      slept.push(ms);
      time += ms;
      return Promise.resolve();
    },
    slept,
  };
}

const rateLimitBody = (core: unknown): unknown => ({ resources: { core } });

describe('parseCoreBudget', () => {
  it('reads resources.core', () => {
    expect(parseCoreBudget(rateLimitBody({ limit: 5000, remaining: 12, reset: 99, used: 4988 }))).toEqual({
      limit: 5000,
      remaining: 12,
      reset: 99,
    });
  });

  it.each([null, {}, { resources: {} }, rateLimitBody({ limit: 5000, remaining: '1', reset: 9 })])(
    'refuses %j',
    (body) => {
      expect(() => parseCoreBudget(body)).toThrow('no readable resources.core');
    },
  );
});

describe('budgetWaitMs', () => {
  it('waits for nothing while enough is left', () => {
    expect(budgetWaitMs(budget(1_000), 1_000, NOW)).toBe(0);
  });

  it('waits for the reset plus a buffer when too little is left', () => {
    expect(budgetWaitMs(budget(999, 600), 1_000, NOW)).toBe(605_000);
  });

  it('waits a short floor when the reset is already past', () => {
    expect(budgetWaitMs(budget(0, -30), 1_000, NOW)).toBe(10_000);
  });
});

describe('waitForBudget', () => {
  it('starts at once with enough budget', async () => {
    const clock = fakeClock();
    const log: string[] = [];

    const result = await waitForBudget({
      fetchBudget: () => Promise.resolve(budget(4_000)),
      minRemaining: 1_000,
      maxWaitMs: 3_600_000,
      ...clock,
      log: (line) => log.push(line),
    });

    expect(result).toEqual({ waitedMs: 0, budget: budget(4_000), sufficient: true });
    expect(clock.slept).toEqual([]);
    expect(log).toEqual(['GitHub API budget: 4000/5000 left, at least 1000 needed; starting.']);
  });

  it('sleeps until the reset and reads the budget again before starting', async () => {
    const clock = fakeClock();
    const reads = [budget(10, 600), { limit: 5_000, remaining: 5_000, reset: NOW / 1_000 + 4_200 }];

    const result = await waitForBudget({
      fetchBudget: () => Promise.resolve(reads.shift() as CoreBudget),
      minRemaining: 1_000,
      maxWaitMs: 3_600_000,
      ...clock,
      log: () => undefined,
    });

    expect(clock.slept).toEqual([605_000]);
    expect(result.sufficient).toBe(true);
    expect(result.waitedMs).toBe(605_000);
  });

  it('starts anyway, reporting the shortfall, once the next reset is past the limit', async () => {
    const clock = fakeClock();

    const result = await waitForBudget({
      fetchBudget: () => Promise.resolve(budget(10, 1_800)),
      minRemaining: 1_000,
      maxWaitMs: 600_000,
      ...clock,
      log: () => undefined,
    });

    expect(clock.slept).toEqual([]);
    expect(result).toEqual({ waitedMs: 0, budget: budget(10, 1_800), sufficient: false });
  });
});

describe('fetchCoreBudget', () => {
  it('asks the API root for the budget with the token', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = ((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(Response.json(rateLimitBody({ limit: 5000, remaining: 7, reset: 1 })));
    }) as typeof fetch;

    await expect(fetchCoreBudget('tok', 'https://ghe.example/api/v3/', fetchImpl)).resolves.toEqual({
      limit: 5000,
      remaining: 7,
      reset: 1,
    });
    expect(calls[0]?.url).toBe('https://ghe.example/api/v3/rate_limit');
    expect((calls[0]?.init?.headers as Record<string, string>)['authorization']).toBe('Bearer tok');
  });

  it('refuses a non-2xx answer', async () => {
    const fetchImpl = (() => Promise.resolve(new Response('nope', { status: 401 }))) as unknown as typeof fetch;

    await expect(fetchCoreBudget('tok', 'https://api.github.com', fetchImpl)).rejects.toThrow('answered 401');
  });
});

describe('main', () => {
  const fetching = (core: unknown): typeof fetch =>
    (() => Promise.resolve(Response.json(rateLimitBody(core)))) as unknown as typeof fetch;

  it('warns when the wait ran out short of the budget', async () => {
    const log: string[] = [];

    const result = await main(
      { GITHUB_TOKEN: 'tok', MIN_REMAINING: '500', MAX_WAIT_MINUTES: '5' },
      {
        ...fakeClock(),
        log: (line) => log.push(line),
        fetchImpl: fetching({ limit: 5000, remaining: 3, reset: NOW / 1_000 + 3_000 }),
      },
    );

    expect(result.sufficient).toBe(false);
    expect(log.at(-1)).toMatch(/^::warning title=GitHub API budget::Only 3\/5000 requests left .* 5 min limit/);
  });

  it('uses the defaults and starts without a warning on a full budget', async () => {
    const log: string[] = [];

    await main(
      { GITHUB_TOKEN: 'tok', MIN_REMAINING: '', GITHUB_API_URL: '' },
      {
        ...fakeClock(),
        log: (line) => log.push(line),
        fetchImpl: fetching({ limit: 5000, remaining: 5000, reset: 1 }),
      },
    );

    expect(log).toEqual(['GitHub API budget: 5000/5000 left, at least 1000 needed; starting.']);
  });

  it('refuses to run without a token or with a malformed number', async () => {
    const dependencies = { ...fakeClock(), log: () => undefined };

    await expect(main({}, dependencies)).rejects.toThrow('GITHUB_TOKEN is not set');
    await expect(main({ GITHUB_TOKEN: 't', MIN_REMAINING: '-1' }, dependencies)).rejects.toThrow(
      'MIN_REMAINING must be a positive integer',
    );
  });
});
