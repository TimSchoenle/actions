import { createSign } from 'node:crypto';

/**
 * GitHub rejects an App JWT that lives longer than ten minutes. Nine leaves room for clock drift
 * between the runner and GitHub.
 */
const LIFETIME_SECONDS = 9 * 60;

/** Backdated by a minute, as GitHub recommends, so a runner clock running ahead is not refused. */
const BACKDATE_SECONDS = 60;

const MILLISECONDS_PER_SECOND = 1000;

function base64Url(value: string): string {
  return Buffer.from(value).toString('base64url');
}

/**
 * Signs the short-lived RS256 JWT that authenticates as the App itself, for finding its
 * installation and minting an installation token.
 *
 * @throws if `privateKey` cannot sign, which the input parser already rules out
 */
export function createAppJwt(appId: string, privateKey: string, now: Date): string {
  const issuedAt = Math.floor(now.getTime() / MILLISECONDS_PER_SECOND) - BACKDATE_SECONDS;
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({ exp: issuedAt + LIFETIME_SECONDS, iat: issuedAt, iss: appId }));
  const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(privateKey, 'base64url');

  return `${header}.${payload}.${signature}`;
}
