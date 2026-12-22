import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SigningTokenError } from './errors.js';
import { mintSigningToken } from './oidc.js';

import type { TokenRequester } from './oidc.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'release-contract-oidc-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const SERVICE = { url: 'https://token.example/id?api-version=2.0', bearer: 'request-token' };
const noSleep = () => Promise.resolve();

describe('mintSigningToken', () => {
  it('asks for the sigstore audience, masks the token and writes it for the runner user only', async () => {
    const request = vi.fn<TokenRequester>(() => Promise.resolve({ status: 200, body: '{"value":"oidc.jwt"}' }));
    const mask = vi.fn();

    const file = await mintSigningToken(SERVICE, root, { retries: 1, mask, request });

    expect(request).toHaveBeenCalledWith('https://token.example/id?api-version=2.0&audience=sigstore', 'request-token');
    expect(mask).toHaveBeenCalledWith('oidc.jwt');
    await expect(readFile(file, 'utf8')).resolves.toBe('oidc.jwt');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('retries a failed request', async () => {
    const request = vi
      .fn<TokenRequester>()
      .mockResolvedValueOnce({ status: 500, body: '' })
      .mockResolvedValueOnce({ status: 200, body: '{"value":"t"}' });

    await mintSigningToken(SERVICE, root, { retries: 2, mask: vi.fn(), request, sleep: noSleep });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('refuses a job without id-token: write', async () => {
    await expect(
      mintSigningToken({ url: undefined, bearer: undefined }, root, { retries: 1, mask: vi.fn() }),
    ).rejects.toThrow('id-token: write');
  });

  it.each([
    ['not JSON', 'nope', 'other than JSON'],
    ['no value', '{}', 'without a token'],
    ['an empty value', '{"value":""}', 'without a token'],
  ])('refuses an answer with %s', async (_name, body, reason) => {
    const request: TokenRequester = () => Promise.resolve({ status: 200, body });

    await expect(mintSigningToken(SERVICE, root, { retries: 1, mask: vi.fn(), request })).rejects.toThrow(
      SigningTokenError,
    );
    await expect(mintSigningToken(SERVICE, root, { retries: 1, mask: vi.fn(), request })).rejects.toThrow(reason);
  });
});
