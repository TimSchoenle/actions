import * as core from 'actions-util/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from './action.js';
import { createAppTokenApi } from './github-api.js';
import { testKeyPair } from './test-keys.js';

import type { AppTokenApi } from './github-api.js';

vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  info: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
  setSecret: vi.fn(),
  warning: vi.fn(),
}));

// Only the factory is replaced, so a case can run without an injected API and still reach no network.
vi.mock('./github-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./github-api.js')>()),
  createAppTokenApi: vi.fn(),
}));

const KEY_A = testKeyPair().privateKey;
const KEY_B = testKeyPair().privateKey;
const NOW = new Date('2026-12-09T08:00:00Z');

function setInputs(overrides: Record<string, string> = {}): void {
  const inputs = {
    app_ids: '11\n22',
    owner: 'owner',
    permissions: 'contents: write',
    private_keys: `${KEY_A}\n${KEY_B}`,
    repositories: 'repo',
    ...overrides,
  };
  for (const [name, value] of Object.entries(inputs)) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

function fakeApi(remaining: Record<string, number>, failing = new Set<string>()): AppTokenApi {
  return {
    getCoreBudget: vi.fn(async (token: string) => ({ limit: 5000, remaining: remaining[token] })),
    mint: vi.fn(async (appJwt: string) => {
      const appId = String(JSON.parse(Buffer.from(appJwt.split('.')[1], 'base64url').toString()).iss);
      if (failing.has(appId)) {
        throw new Error('Not Found');
      }
      return { appSlug: `app-${appId}`, installationId: Number(appId) * 10, token: `ghs_${appId}` };
    }),
    revoke: vi.fn(async () => undefined),
  };
}

describe('run', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('outputs the token with the most budget and masks every token and JWT', async () => {
    setInputs();
    const api = fakeApi({ ghs_11: 900, ghs_22: 4100 });

    await run({ api, now: () => NOW });

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(vi.mocked(core.setOutput).mock.calls).toEqual([
      ['token', 'ghs_22'],
      ['app_slug', 'app-22'],
      ['installation_id', '220'],
      ['remaining', '4100'],
    ]);
    const masked = vi.mocked(core.setSecret).mock.calls.map(([value]) => value);
    expect(masked).toEqual(expect.arrayContaining(['ghs_11', 'ghs_22']));
    expect(masked.filter((value) => value.split('.').length === 3)).toHaveLength(2);
    expect(api.mint).toHaveBeenCalledWith(expect.any(String), {
      owner: 'owner',
      permissions: { contents: 'write' },
      repositories: ['repo'],
    });
    expect(api.revoke).toHaveBeenCalledWith('ghs_11');
  });

  it('warns about an App that fails and uses another', async () => {
    setInputs();

    await run({ api: fakeApi({ ghs_22: 10 }, new Set(['11'])), now: () => NOW });

    expect(core.warning).toHaveBeenCalledWith('App 1 (11) produced no token: Not Found');
    expect(core.setOutput).toHaveBeenCalledWith('token', 'ghs_22');
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('warns about an unused token it could not revoke', async () => {
    setInputs();
    const api = fakeApi({ ghs_11: 1, ghs_22: 2 });
    vi.mocked(api.revoke).mockRejectedValue(new Error('refused'));

    await run({ api, now: () => NOW });

    expect(core.warning).toHaveBeenCalledWith(
      'The unused token of App 1 (11) could not be revoked and expires within an hour: refused',
    );
    expect(core.setOutput).toHaveBeenCalledWith('token', 'ghs_22');
  });

  it('fails when no App produces a token, and outputs nothing', async () => {
    setInputs();

    await run({ api: fakeApi({}, new Set(['11', '22'])), now: () => NOW });

    expect(core.setFailed).toHaveBeenCalledWith(
      'None of the 2 App(s) produced a token for owner; see the warnings above.',
    );
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  it('validates every input before any request', async () => {
    setInputs({ app_ids: '11' });
    const api = fakeApi({});

    await run({ api });

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringMatching(/names 1 App\(s\) but private_keys holds 2 key/));
    expect(api.mint).not.toHaveBeenCalled();
  });

  it('builds the real API when none is injected', async () => {
    setInputs();
    vi.mocked(createAppTokenApi).mockReturnValue(fakeApi({ ghs_11: 1, ghs_22: 1 }));

    await run();

    expect(createAppTokenApi).toHaveBeenCalledOnce();
    expect(core.setOutput).toHaveBeenCalledWith('token', 'ghs_11');
  });
});
