import { afterEach, describe, expect, it, vi } from 'vitest';

import { createReleaseApi } from './github-release.js';

import type { Release } from './release.js';

const request = vi.fn();
const iterator = vi.fn();

vi.mock('actions-util/client', () => ({
  createOctokit: () => ({ request, paginate: { iterator } }),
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
  iterator.mockReset();
});

interface ListedRelease {
  id: number;
  tag_name: string;
  draft: boolean;
  upload_url: string;
  assets: { id: number; name: string; state: string }[];
}

function listed(id: number, tag: string, extra: Partial<ListedRelease> = {}): ListedRelease {
  return { id, tag_name: tag, draft: false, upload_url: `https://uploads.example/${id}`, assets: [], ...extra };
}

/** Serves `pages` through the paginate iterator, one page per yield. */
function pages(...data: ListedRelease[][]): void {
  iterator.mockImplementation(async function* () {
    for (const page of data) {
      yield { data: page };
    }
  });
}

describe('findRelease', () => {
  it('finds a tag on a later page', async () => {
    pages([listed(1, 'v3'), listed(2, 'v2')], [listed(3, 'v1')]);

    await expect(api().findRelease('v1')).resolves.toEqual({
      id: 3,
      uploadUrl: 'https://uploads.example/3',
      assets: [],
    });
  });

  it('finds a draft, which the tag lookup would not return', async () => {
    pages([listed(4, 'v2', { draft: true, assets: [{ id: 9, name: 'contract.json', state: 'uploaded' }] })]);

    await expect(api().findRelease('v2')).resolves.toEqual({
      id: 4,
      uploadUrl: 'https://uploads.example/4',
      assets: [{ id: 9, name: 'contract.json', complete: true }],
    });
  });

  it('marks an asset GitHub never finished as incomplete', async () => {
    pages([listed(5, 'v1', { assets: [{ id: 9, name: 'contract.json', state: 'starter' }] })]);

    const release = await api().findRelease('v1');

    expect(release?.assets).toEqual([{ id: 9, name: 'contract.json', complete: false }]);
  });

  it('answers undefined for a tag no release carries', async () => {
    pages([listed(1, 'v2')], []);

    await expect(api().findRelease('v1')).resolves.toBeUndefined();
  });

  it('matches the tag exactly', async () => {
    pages([listed(1, 'v1.0'), listed(2, 'v1')]);

    await expect(api().findRelease('v1')).resolves.toMatchObject({ id: 2 });
  });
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

  it('clears an unfinished asset the release already lists before the first upload', async () => {
    serve({ failures: 0, assets: [{ id: 3, name: 'contract.json', state: 'starter' }] });

    await api().uploadAsset(
      { ...RELEASE, assets: [{ id: 3, name: 'contract.json', complete: false }] },
      'contract.json',
      DATA,
      'application/json',
    );

    expect(calls('DELETE /repos/{owner}/{repo}/releases/assets/{asset_id}')).toBe(1);
    expect(calls('POST')).toBe(1);
  });

  it('refuses, without retrying, an asset that landed with other bytes', async () => {
    serve({ failures: 1, assets: [{ id: 3, name: 'contract.json', state: 'uploaded' }], bytes: Buffer.from('{}') });

    await expect(api().uploadAsset(RELEASE, 'contract.json', DATA, 'application/json')).rejects.toThrow(
      'contract.json landed on the release with other bytes during a failed upload',
    );
    expect(calls('POST')).toBe(1);
  });
});
