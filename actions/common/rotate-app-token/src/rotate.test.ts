import { describe, expect, it, vi } from 'vitest';

import { rotate } from './rotate.js';
import { testKeyPair } from './test-keys.js';

import type { AppTokenApi, CoreBudget } from './github-api.js';
import type { AppCredential } from './inputs.js';

const KEY = testKeyPair().privateKey;
const NOW = new Date('2026-12-09T08:00:00Z');
const REQUEST = { owner: 'owner', permissions: { contents: 'write' }, repositories: ['repo'] };

function credentials(count: number): AppCredential[] {
  return Array.from({ length: count }, (_, index) => ({ appId: String(index + 1), privateKey: KEY }));
}

/** An API where App `n` mints `token-n` and has `remaining[n - 1]` requests left; an Error fails the step. */
function fakeApi(
  remaining: (number | Error)[],
  { mintFails = new Set<number>(), revokeFails = false } = {},
): AppTokenApi {
  return {
    getCoreBudget: vi.fn(async (token: string): Promise<CoreBudget> => {
      const value = remaining[Number(token.slice('token-'.length)) - 1];
      if (value instanceof Error) {
        throw value;
      }
      return { limit: 5000, remaining: value };
    }),
    mint: vi.fn(async (appJwt: string) => {
      const appId = Number(JSON.parse(Buffer.from(appJwt.split('.')[1], 'base64url').toString()).iss);
      if (mintFails.has(appId)) {
        throw new Error(`Bad credentials ${appId}`);
      }
      return { appSlug: `app-${appId}`, installationId: 100 + appId, token: `token-${appId}` };
    }),
    revoke: vi.fn(async () => {
      if (revokeFails) {
        throw new Error('revoke refused');
      }
    }),
  };
}

describe('rotate', () => {
  it('keeps the token with the most budget left and revokes the others', async () => {
    const api = fakeApi([1200, 4800, 300]);

    const result = await rotate(api, credentials(3), REQUEST, NOW);

    expect(result.chosen).toEqual({
      appSlug: 'app-2',
      installationId: 102,
      limit: 5000,
      position: 2,
      remaining: 4800,
      token: 'token-2',
    });
    expect(api.mint).toHaveBeenCalledWith(expect.any(String), REQUEST);
    expect(
      vi
        .mocked(api.revoke)
        .mock.calls.map(([token]) => token)
        .sort(),
    ).toEqual(['token-1', 'token-3']);
    expect(result.failures).toEqual([]);
    expect(result.revokeFailures).toEqual([]);
  });

  it('gives a tie to the App listed first', async () => {
    const result = await rotate(fakeApi([2000, 2000]), credentials(2), REQUEST, NOW);

    expect(result.chosen?.position).toBe(1);
  });

  it('revokes nothing with a single App', async () => {
    const api = fakeApi([10]);

    const result = await rotate(api, credentials(1), REQUEST, NOW);

    expect(result.chosen?.token).toBe('token-1');
    expect(api.revoke).not.toHaveBeenCalled();
  });

  it('skips an App that cannot mint, reporting why', async () => {
    const result = await rotate(fakeApi([4000, 100]), credentials(2), REQUEST, NOW);
    const failing = await rotate(fakeApi([4000, 100], { mintFails: new Set([1]) }), credentials(2), REQUEST, NOW);

    expect(result.chosen?.position).toBe(1);
    expect(failing.chosen?.position).toBe(2);
    expect(failing.failures).toEqual([{ appId: '1', position: 1, reason: 'Bad credentials 1' }]);
  });

  it('revokes and skips a token whose budget cannot be read', async () => {
    const api = fakeApi([new Error('timeout'), 100]);

    const result = await rotate(api, credentials(2), REQUEST, NOW);

    expect(result.chosen?.position).toBe(2);
    expect(result.failures).toEqual([{ appId: '1', position: 1, reason: 'its budget could not be read: timeout' }]);
    expect(api.revoke).toHaveBeenCalledWith('token-1');
  });

  it('chooses nothing when every App fails', async () => {
    const result = await rotate(fakeApi([1, 1], { mintFails: new Set([1, 2]) }), credentials(2), REQUEST, NOW);

    expect(result.chosen).toBeUndefined();
    expect(result.failures.map((failure) => failure.position)).toEqual([1, 2]);
  });

  it('reports a token it could not revoke without failing the rotation', async () => {
    const result = await rotate(fakeApi([1, 2], { revokeFails: true }), credentials(2), REQUEST, NOW);

    expect(result.chosen?.position).toBe(2);
    expect(result.revokeFailures).toEqual([{ appId: '1', position: 1, reason: 'revoke refused' }]);
  });
});
