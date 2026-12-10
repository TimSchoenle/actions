import { afterEach, describe, expect, it, vi } from 'vitest';

import { createReleaseApi } from './github-release.js';

import type { Release } from './release.js';

const request = vi.fn();

vi.mock('actions-util/client', () => ({
  createOctokit: () => ({ request, paginate: { iterator: vi.fn() } }),
}));

const RELEASE: Release = { id: 7, uploadUrl: 'https://uploads.example/assets', assets: [] };
const DATA = Buffer.from('{"terrace_contract":1}\n');

function api() {
  return createReleaseApi('token', 'acme/orders', { retries: 3, sleep: () => Promise.resolve() });
}

/** Routes `octokit.request` by method: uploads fail `failures` times, reads serve `assets`. */
function serve(options: { failures: number; assets?: { id: number; name: string; state: string }[]; bytes?: Buffer }) {
  let failures = options.failures;
  request.mockImplementation((route: unknown) => {
    if (typeof route === 'object' && route !== null && (route as { method?: string }).method === 'POST') {
      if (failures > 0) {
        failures -= 1;

        return Promise.reject(new Error('socket hang up'));
      }

      return Promise.resolve({ data: {} });
    }
    if (typeof route === 'string' && route.startsWith('GET /repos/{owner}/{repo}/releases/{release_id}')) {
      return Promise.resolve({ data: { assets: options.assets ?? [] } });
    }
    if (typeof route === 'string' && route.startsWith('GET /repos/{owner}/{repo}/releases/assets/')) {
      return Promise.resolve({ data: options.bytes ?? DATA });
    }

    return Promise.resolve({ data: {} });
  });
}

function calls(prefix: string): number {
  return request.mock.calls.filter(([route]) =>
    typeof route === 'string'
      ? route.startsWith(prefix)
      : prefix === 'POST' && (route as { method?: string }).method === 'POST',
  ).length;
}

afterEach(() => {
  request.mockReset();
});

describe('uploadAsset', () => {
  it('uploads once without reading the release again when the first attempt succeeds', async () => {
    serve({ failures: 0 });

    await api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json');

    expect(calls('POST')).toBe(1);
    expect(calls('GET /repos/{owner}/{repo}/releases/{release_id}')).toBe(0);
  });

  it('counts a failed upload that landed with these bytes as uploaded', async () => {
    serve({ failures: 1, assets: [{ id: 3, name: 'contract.json', state: 'uploaded' }] });

    await api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json');

    expect(calls('POST')).toBe(1);
  });

  it('retries a failed upload that left nothing behind', async () => {
    serve({ failures: 1, assets: [{ id: 3, name: 'other.json', state: 'uploaded' }] });

    await api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json');

    expect(calls('POST')).toBe(2);
  });

  it('removes an unfinished upload before retrying', async () => {
    serve({ failures: 1, assets: [{ id: 3, name: 'contract.json', state: 'starter' }] });

    await api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json');

    expect(calls('DELETE /repos/{owner}/{repo}/releases/assets/{asset_id}')).toBe(1);
    expect(calls('POST')).toBe(2);
  });

  it('refuses, without retrying, an asset that landed with other bytes', async () => {
    serve({ failures: 1, assets: [{ id: 3, name: 'contract.json', state: 'uploaded' }], bytes: Buffer.from('{}') });

    await expect(api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json')).rejects.toThrow(
      'contract.json landed on the release with other bytes during a failed upload',
    );
    expect(calls('POST')).toBe(1);
  });
});
