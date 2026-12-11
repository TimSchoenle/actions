import { describe, expect, it, vi } from 'vitest';

import { ReleaseError } from './errors.js';
import { checksumFile, publishAssets } from './release.js';

import type { Release, ReleaseApi } from './release.js';

const RELEASE: Release = { id: 7, uploadUrl: 'https://uploads.example/7{?name,label}', assets: [] };

function api(release: Release | undefined, held: Record<number, string> = {}) {
  const uploads: [string, string][] = [];
  const port: ReleaseApi = {
    findRelease: vi.fn(() => Promise.resolve(release)),
    downloadAsset: vi.fn((id: number) => Promise.resolve(Buffer.from(held[id] ?? ''))),
    uploadAsset: vi.fn((_release: Release, name: string, data: Buffer) => {
      uploads.push([name, data.toString()]);

      return Promise.resolve();
    }),
  };

  return { port, uploads };
}

const FILES = [
  { name: 'contract.json', data: Buffer.from('{}'), contentType: 'application/json' },
  { name: 'contract.json.sha256', data: Buffer.from(checksumFile('ab', 'contract.json')), contentType: 'text/plain' },
];

describe('checksumFile', () => {
  it('writes the sha256sum format', () => {
    expect(checksumFile('ab12', 'contract.json')).toBe('ab12  contract.json\n');
  });
});

describe('publishAssets', () => {
  it('uploads every file and a fresh bundle to a release that holds none', async () => {
    const { port, uploads } = api(RELEASE);
    const make = vi.fn(() => Promise.resolve(Buffer.from('bundle')));

    await expect(publishAssets(port, 'v1', FILES, { name: 'contract.json.sigstore.json', make })).resolves.toEqual({
      uploaded: ['contract.json', 'contract.json.sha256', 'contract.json.sigstore.json'],
      kept: [],
    });
    expect(uploads).toEqual([
      ['contract.json', '{}'],
      ['contract.json.sha256', 'ab  contract.json\n'],
      ['contract.json.sigstore.json', 'bundle'],
    ]);
  });

  it('keeps assets that hold the same bytes and an existing bundle, signing nothing', async () => {
    const release = {
      ...RELEASE,
      assets: [
        { id: 1, name: 'contract.json', complete: true },
        { id: 2, name: 'contract.json.sha256', complete: true },
        { id: 3, name: 'contract.json.sigstore.json', complete: true },
      ],
    };
    const { port, uploads } = api(release, { 1: '{}', 2: 'ab  contract.json\n' });
    const make = vi.fn(() => Promise.resolve(Buffer.from('bundle')));

    await expect(publishAssets(port, 'v1', FILES, { name: 'contract.json.sigstore.json', make })).resolves.toEqual({
      uploaded: [],
      kept: ['contract.json', 'contract.json.sha256', 'contract.json.sigstore.json'],
    });
    expect(uploads).toEqual([]);
    expect(make).not.toHaveBeenCalled();
  });

  it('refuses to replace an asset holding other bytes, and uploads nothing', async () => {
    const { port, uploads } = api(
      { ...RELEASE, assets: [{ id: 1, name: 'contract.json', complete: true }] },
      { 1: '{"old":1}' },
    );

    await expect(publishAssets(port, 'v1', FILES)).rejects.toThrow('already holds a different contract.json');
    expect(uploads).toEqual([]);
  });

  it('uploads again what an earlier run left unfinished, the bundle included', async () => {
    const release: Release = {
      ...RELEASE,
      assets: [
        { id: 1, name: 'contract.json', complete: true },
        { id: 2, name: 'contract.json.sha256', complete: false },
        { id: 3, name: 'contract.json.sigstore.json', complete: false },
      ],
    };
    const { port, uploads } = api(release, { 1: '{}' });
    const make = vi.fn(() => Promise.resolve(Buffer.from('bundle')));

    await expect(publishAssets(port, 'v1', FILES, { name: 'contract.json.sigstore.json', make })).resolves.toEqual({
      uploaded: ['contract.json.sha256', 'contract.json.sigstore.json'],
      kept: ['contract.json'],
    });
    expect(uploads.map(([name]) => name)).toEqual(['contract.json.sha256', 'contract.json.sigstore.json']);
    expect(port.downloadAsset).toHaveBeenCalledTimes(1);
  });

  it('refuses a tag with no release', async () => {
    await expect(publishAssets(api(undefined).port, 'v9', FILES)).rejects.toThrow(ReleaseError);
  });
});
