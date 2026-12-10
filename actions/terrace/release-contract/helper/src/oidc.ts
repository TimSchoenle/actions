/**
 * One OIDC token for every signature of a run.
 *
 * Each cosign call would otherwise ask the runner for its own, and one failed request would fail the
 * release after part of it was already signed.
 */
import { chmod, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { httpRequest, readBody } from 'actions-util';

import { SigningTokenError } from './errors.js';
import { withRetry } from './retry.js';

import type { OnRetry, Sleep } from './retry.js';

/** The audience Fulcio accepts. */
export const SIGSTORE_AUDIENCE = 'sigstore';

/** Asks the runner's token service; injected so tests need no runner. */
export type TokenRequester = (url: string, bearer: string) => Promise<{ status: number; body: string }>;

/** A response body larger than this is not a token. */
const MAX_TOKEN_RESPONSE_BYTES = 64 * 1024;

const HTTP_OK = 200;

export const requestToken: TokenRequester = async (url, bearer) => {
  const { message } = await httpRequest(url, {
    headers: { authorization: `bearer ${bearer}`, accept: 'application/json' },
  });
  const body = await readBody(message, MAX_TOKEN_RESPONSE_BYTES);

  return { status: message.statusCode ?? 0, body: body.toString('utf8') };
};

/** The token service, as the runner describes it to a job with `id-token: write`. */
export interface TokenService {
  readonly url: string | undefined;
  readonly bearer: string | undefined;
}

/**
 * Mints a token for {@link SIGSTORE_AUDIENCE} and writes it, readable by the runner user only, to a
 * file under `directory`.
 *
 * @param mask called with the token before anything can print it.
 * @returns the file's path, which cosign takes as `--identity-token`.
 * @throws {SigningTokenError} when the job lacks `id-token: write` or every attempt failed.
 */
export async function mintSigningToken(
  service: TokenService,
  directory: string,
  options: {
    retries: number;
    mask: (secret: string) => void;
    request?: TokenRequester;
    sleep?: Sleep;
    onRetry?: OnRetry;
  },
): Promise<string> {
  const { url, bearer } = service;
  if (url === undefined || url === '' || bearer === undefined || bearer === '') {
    throw new SigningTokenError('sign needs the job permission id-token: write.');
  }
  const request = options.request ?? requestToken;
  const target = new URL(url);
  target.searchParams.set('audience', SIGSTORE_AUDIENCE);

  const token = await withRetry(
    async () => {
      const response = await request(target.href, bearer);
      if (response.status !== HTTP_OK) {
        throw new SigningTokenError(`the OIDC token service answered ${response.status}.`);
      }
      let value: unknown;
      try {
        value = (JSON.parse(response.body) as { value?: unknown }).value;
      } catch (error) {
        throw new SigningTokenError('the OIDC token service answered with something other than JSON.', error);
      }
      if (typeof value !== 'string' || value === '') {
        throw new SigningTokenError('the OIDC token service answered without a token.');
      }

      return value;
    },
    options.retries,
    { sleep: options.sleep, onRetry: options.onRetry },
  );

  options.mask(token);
  const file = path.join(directory, 'terrace-release-contract-oidc');
  await writeFile(file, token, { mode: 0o600 });
  await chmod(file, 0o600);

  return file;
}
